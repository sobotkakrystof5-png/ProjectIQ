#!/usr/bin/env node
// Přesun celé databáze ZakazIQ z Neonu do Supabase (R-200).
//
// Kroky jdou po jednom a každý se dá zopakovat:
//
//   node scripts/presun-do-supabase.mjs kontrola     obě databáze: verze, velikost, počty
//   node scripts/presun-do-supabase.mjs priprava     Supabase: smaže staré prázdné kopie (ověří, že jsou prázdné)
//   node scripts/presun-do-supabase.mjs dump         Neon → .migrace/zakaziq.sql (jen čte)
//   node scripts/presun-do-supabase.mjs obnova       .migrace/zakaziq.sql → Supabase v JEDNÉ transakci
//   node scripts/presun-do-supabase.mjs zabezpeceni  práva PUBLIC → naše role, anon/authenticated nic, ANALYZE
//   node scripts/presun-do-supabase.mjs prava        jen kontrola: anon/authenticated nesmí k datům
//   node scripts/presun-do-supabase.mjs porovnani    přesné počty řádků a sekvence Neon × Supabase
//
// Adresy v ignorovaném souboru (výchozí .env.presun.local, jiný přes --env):
//   NEON_OWNER_URL         vlastník databáze v Neonu (neondb_owner), přímý host bez -pooler
//   SUPABASE_POSTGRES_URL  role postgres v Supabase přes session pooler (port 5432), ne transakční 6543
//
// Kroky `priprava`, `obnova` a `zabezpeceni` zapisují jen s --ano; bez něj ukážou, co by udělaly.
// Dump obsahuje osobní údaje klientů: složka .migrace/ je v .gitignore a po přesunu se maže.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { clientConfig } from './lib/pg-neon.mjs'
import { SUPABASE_ROOT_CA } from '../lib/pg/ca.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WORK = path.join(ROOT, '.migrace')
const DUMP = path.join(WORK, 'zakaziq.sql')
const SCHEMAS = ['public', 'ws', 'portal']
// Co v Supabase patří Supabase nebo přihlášení a nesmí se smazat (R-106).
const KEEP_FUNCTIONS = new Set(['before_user_created_jen_admin'])

const args = process.argv.slice(2)
const step = args.find((a) => !a.startsWith('--'))
const yes = args.includes('--ano')
const envFile = (() => {
  const i = args.indexOf('--env')
  return path.resolve(ROOT, i >= 0 ? args[i + 1] : '.env.presun.local')
})()

function loadEnv(file) {
  if (!fs.existsSync(file)) throw new Error(`Chybí ${path.relative(ROOT, file)} (NEON_OWNER_URL, SUPABASE_POSTGRES_URL).`)
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
}

const say = (...x) => console.log(...x)
const host = (url) => new URL(url).hostname

async function connect(url) {
  const client = new pg.Client(clientConfig(url))
  await client.connect()
  return client
}

/** Adresa pro pg_dump/psql: ověřený TLS (libpq), Supabase s vlastní CA. */
function libpqUrl(url) {
  const u = new URL(url)
  u.searchParams.delete('channel_binding')
  if (/\.supabase\.(com|co)$/.test(u.hostname)) {
    fs.mkdirSync(WORK, { recursive: true, mode: 0o700 })
    const ca = path.join(WORK, 'supabase-ca.crt')
    fs.writeFileSync(ca, SUPABASE_ROOT_CA)
    u.searchParams.set('sslmode', 'verify-full')
    u.searchParams.set('sslrootcert', ca)
  } else {
    u.searchParams.set('sslmode', 'verify-full')
    u.searchParams.set('sslrootcert', 'system')
  }
  // URLSearchParams kóduje mezeru jako +, libpq rozumí jen %20 (cesta k projektu má mezeru).
  u.search = u.search.replace(/\+/g, '%20')
  return u.toString()
}

const TABLES_SQL = `
  SELECT n.nspname AS schema, c.relname AS name
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r','p') AND n.nspname = ANY($1)
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  ORDER BY 1, 2`

async function exactCounts(client) {
  const { rows } = await client.query(TABLES_SQL, [SCHEMAS])
  const out = new Map()
  for (const r of rows) {
    const q = `SELECT count(*)::bigint AS n FROM ${pg.escapeIdentifier(r.schema)}.${pg.escapeIdentifier(r.name)}`
    out.set(`${r.schema}.${r.name}`, Number((await client.query(q)).rows[0].n))
  }
  return out
}

async function sequences(client) {
  const { rows } = await client.query(
    `SELECT schemaname || '.' || sequencename AS name, last_value FROM pg_sequences WHERE schemaname = ANY($1)`,
    [SCHEMAS],
  )
  return new Map(rows.map((r) => [r.name, r.last_value === null ? null : String(r.last_value)]))
}

async function objectCounts(client) {
  const { rows } = await client.query(
    `SELECT
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = ANY($1) AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
            AND NOT (n.nspname = 'public' AND p.proname = ANY($2))) AS funkce,
       (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE NOT t.tgisinternal AND n.nspname = ANY($1)) AS triggery,
       (SELECT count(*) FROM pg_policies WHERE schemaname = ANY($1)) AS politiky,
       (SELECT count(*) FROM pg_indexes WHERE schemaname = ANY($1)) AS indexy,
       (SELECT count(*) FROM pg_constraint co JOIN pg_namespace n ON n.oid = co.connamespace WHERE n.nspname = ANY($1) AND co.contype <> 'n') AS omezeni, -- NOT NULL je v PG18 omezení, v PG17 jen u sloupce
       (SELECT count(*) FROM pg_views WHERE schemaname = ANY($1)) AS pohledy`,
    [SCHEMAS, [...KEEP_FUNCTIONS]],
  )
  return rows[0]
}

// ─── kroky ───────────────────────────────────────────────────────────────────

async function kontrola() {
  for (const [label, url] of [['Neon', process.env.NEON_OWNER_URL], ['Supabase', process.env.SUPABASE_POSTGRES_URL]]) {
    const c = await connect(url)
    const { rows } = await c.query(
      `SELECT version() AS v, current_user AS u, pg_size_pretty(pg_database_size(current_database())) AS size`,
    )
    say(`\n== ${label} (${host(url)}) — ${rows[0].u}\n${rows[0].v}\nvelikost databáze: ${rows[0].size}`)
    const counts = await exactCounts(c)
    const total = [...counts.values()].reduce((a, b) => a + b, 0)
    say(`tabulek: ${counts.size}, řádků celkem: ${total}`)
    const big = await c.query(
      `SELECT n.nspname || '.' || c.relname AS t, pg_size_pretty(pg_total_relation_size(c.oid)) AS s
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind = 'r' AND n.nspname = ANY($1) ORDER BY pg_total_relation_size(c.oid) DESC LIMIT 5`,
      [SCHEMAS],
    )
    say('největší tabulky: ' + big.rows.map((r) => `${r.t} ${r.s}`).join(', '))
    const ext = await c.query(`SELECT extname, extnamespace::regnamespace::text AS s FROM pg_extension ORDER BY 1`)
    say('rozšíření: ' + ext.rows.map((r) => `${r.extname}@${r.s}`).join(', '))
    if (label === 'Neon') {
      const cron = await c.query(`SELECT to_regclass('cron.job') IS NOT NULL AS has`).then((r) => r.rows[0].has)
      say(`pg_cron v Neonu: ${cron ? 'ano — úlohy převést ručně' : 'ne'}`)
    }
    await c.end()
  }
}

async function priprava() {
  const c = await connect(process.env.SUPABASE_POSTGRES_URL)
  const counts = await exactCounts(c)
  const nonEmpty = [...counts].filter(([, n]) => n > 0)
  if (nonEmpty.length) {
    say('Supabase už má data — nic nemažu:\n' + nonEmpty.map(([t, n]) => `  ${t}: ${n}`).join('\n'))
    process.exitCode = 1
    return c.end()
  }
  const funcs = await c.query(
    `SELECT p.oid::regprocedure::text AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
  )
  const dropFuncs = funcs.rows.filter((r) => !KEEP_FUNCTIONS.has(r.proname)).map((r) => r.sig)
  const publicTables = [...counts.keys()].filter((t) => t.startsWith('public.'))
  const types = await c.query(
    `SELECT t.oid::regtype::text AS t FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typtype IN ('e','d','c') AND t.typrelid = 0
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e')`,
  )
  const statements = [
    ...publicTables.map((t) => `DROP TABLE IF EXISTS ${t.split('.').map((x) => pg.escapeIdentifier(x)).join('.')} CASCADE`),
    ...dropFuncs.map((f) => `DROP FUNCTION IF EXISTS ${f} CASCADE`),
    ...types.rows.map((r) => `DROP TYPE IF EXISTS ${r.t} CASCADE`),
    'DROP SCHEMA IF EXISTS ws CASCADE',
    'DROP SCHEMA IF EXISTS portal CASCADE',
    // Rozšíření jako v Neonu; v Supabase patří do schématu extensions.
    'CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions',
    'CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions',
    // Role aplikace bez hesla a bez přihlášení — heslo a práva nastaví scripts/*-create-role.js.
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') THEN CREATE ROLE admin_app NOLOGIN NOBYPASSRLS; END IF; END $$`,
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ws_app') THEN CREATE ROLE ws_app NOLOGIN NOBYPASSRLS; END IF; END $$`,
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN CREATE ROLE portal_app NOLOGIN NOBYPASSRLS; END IF; END $$`,
  ]
  say(`Supabase: ${publicTables.length} prázdných tabulek v public, ${dropFuncs.length} starých funkcí, ${types.rows.length} typů, schémata ws a portal (vše ověřeně prázdné).`)
  say(`Zůstává: ${[...KEEP_FUNCTIONS].join(', ')}, auth, storage, vault, cron.`)
  if (!yes) {
    say('\nNáhled (spusť s --ano):\n' + statements.map((s) => '  ' + s).join(';\n') + ';')
    return c.end()
  }
  await c.query('BEGIN')
  try {
    for (const s of statements) await c.query(s)
    await c.query('COMMIT')
    say('Hotovo — Supabase je připravený na obnovu.')
  } catch (err) {
    await c.query('ROLLBACK')
    throw err
  } finally {
    await c.end()
  }
}

function dump() {
  fs.mkdirSync(WORK, { recursive: true, mode: 0o700 })
  const src = new URL(process.env.NEON_OWNER_URL)
  // pg_dump přes pgbouncer (transakční režim) nejde — přímý host Neonu.
  src.hostname = src.hostname.replace('-pooler.', '.')
  const out = DUMP + '.raw'
  say(`pg_dump z ${src.hostname} (schémata ${SCHEMAS.join(', ')}) …`)
  execFileSync(
    'pg_dump',
    [
      '--format=plain', '--no-owner', '--quote-all-identifiers', '--no-comments', '--file', out,
      ...SCHEMAS.flatMap((s) => ['--schema', s]),
      '--dbname', libpqUrl(src.toString()),
    ],
    { stdio: 'inherit' },
  )
  fs.chmodSync(out, 0o600)
  // Úpravy pro Supabase. Každá je vypsaná, nic se neděje potichu.
  let text = fs.readFileSync(out, 'utf8')
  const report = []
  const rewrite = (label, re, to) => {
    const n = (text.match(re) || []).length
    if (n) report.push(`${label}: ${n}×`)
    text = text.replace(re, to)
  }
  // public schéma už v Supabase je.
  rewrite('CREATE SCHEMA "public" vynecháno', /^CREATE SCHEMA "public";\n/gm, '')
  // Rozšíření jsou v Supabase ve schématu extensions (krok priprava).
  rewrite('CREATE EXTENSION vynecháno', /^CREATE EXTENSION IF NOT EXISTS .*;\n/gm, '')
  rewrite('COMMENT ON EXTENSION vynecháno', /^COMMENT ON EXTENSION .*;\n/gm, '')
  rewrite('operátorové třídy public. → extensions.', /"public"\."(gin_trgm_ops|gist_trgm_ops|gist_[a-z0-9_]+_ops)"/g, '"extensions"."$1"')
  // Výchozí práva vlastníka Neonu → vlastník v Supabase (postgres).
  rewrite('FOR ROLE neondb_owner → postgres', /FOR ROLE "neondb_owner"/g, 'FOR ROLE "postgres"')
  // Práva pro role, které v Supabase nejsou.
  rewrite('GRANT/REVOKE pro neondb_owner a neon_superuser vynecháno', /^(GRANT|REVOKE) [^\n]*"(neondb_owner|neon_superuser|cloud_admin|neon_service)"[^\n]*;\n/gm, '')
  // Interní značka Neonu u sloupců (attoptions); Postgres v Supabase ji nezná a nic nedělá.
  rewrite('ALTER COLUMN … SET (pg_attver) vynecháno', /^ALTER TABLE ONLY "[a-z_]+"\."[a-z0-9_]+" ALTER COLUMN "[a-z0-9_]+" SET \(pg_attver=[0-9]+\);\n/gm, '')
  // Výchozí práva interních rolí Neonu (cloud_admin → neon_superuser).
  rewrite('DEFAULT PRIVILEGES rolí Neonu vynecháno', /^ALTER DEFAULT PRIVILEGES [^\n]*"(neondb_owner|neon_superuser|cloud_admin|neon_service)"[^\n]*;\n/gm, '')
  fs.writeFileSync(DUMP, text, { mode: 0o600 })
  fs.unlinkSync(out)
  const leftovers = text.split('\n').filter((l) => /neon/i.test(l) && !/^--/.test(l))
  say('Úpravy: ' + (report.join(', ') || 'žádné'))
  say(`Řádků se zmínkou „neon" po úpravě: ${leftovers.length}`)
  for (const l of leftovers.slice(0, 20)) say('  ' + l.slice(0, 200))
  say(`Dump: ${path.relative(ROOT, DUMP)} (${(fs.statSync(DUMP).size / 1048576).toFixed(1)} MB)`)
}

function obnova() {
  if (!fs.existsSync(DUMP)) throw new Error('Nejdřív krok dump.')
  const target = libpqUrl(process.env.SUPABASE_POSTGRES_URL)
  if (process.argv.includes('--zkouska')) {
    // Nanečisto: celý dump v transakci, která skončí ROLLBACK. Ověří, že Supabase vše přijme.
    const wrap = path.join(path.dirname(DUMP), 'zkouska.sql')
    fs.writeFileSync(wrap, `BEGIN;\n\\i '${DUMP.replace(/'/g, "''")}'\nROLLBACK;\n`, { mode: 0o600 })
    const r = spawnSync('psql', ['--no-psqlrc', '-v', 'ON_ERROR_STOP=1', '--quiet', '--file', wrap, target], { stdio: 'inherit' })
    fs.unlinkSync(wrap)
    if (r.status !== 0) throw new Error(`Zkouška selhala (psql ${r.status}) — v Supabase nezůstalo nic.`)
    say('Zkouška prošla: Supabase přijal celý dump, transakce vrácená, nic nezůstalo.')
    return
  }
  if (!yes) {
    say(`Obnova ${path.relative(ROOT, DUMP)} do ${host(process.env.SUPABASE_POSTGRES_URL)} v jedné transakci. Spusť s --ano (nebo --zkouska nanečisto).`)
    return
  }
  // Jedna transakce: chyba kdekoli = v Supabase nezůstane nic napůl.
  const r = spawnSync('psql', ['--no-psqlrc', '--single-transaction', '-v', 'ON_ERROR_STOP=1', '--quiet', '--file', DUMP, target], {
    stdio: 'inherit',
  })
  if (r.status !== 0) throw new Error(`psql skončil s kódem ${r.status} — Supabase zůstal beze změny (celé v jedné transakci).`)
  say('Obnova prošla.')
}

// V Neonu se nikdo cizí nepřihlásil, takže práva pro PUBLIC nevadila. V Supabase do PUBLIC patří
// i role API (anon, authenticated = přihlášení klienti). Proto: co má PUBLIC, dostanou výslovně
// naše tři role (aplikace má přesně stejný přístup jako v Neonu) a PUBLIC to ztratí.
const APP_ROLES = 'admin_app, ws_app, portal_app'

async function zabezpeceni() {
  const c = await connect(process.env.SUPABASE_POSTGRES_URL)
  const keep = [...KEEP_FUNCTIONS]
  const publicFuncs = await c.query(
    `SELECT p.oid::regprocedure::text AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = ANY($1) AND NOT (n.nspname = 'public' AND p.proname = ANY($2))
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
       AND EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0)`,
    [SCHEMAS, keep],
  )
  const publicRels = await c.query(
    `SELECT format('%I.%I', n.nspname, c.relname) AS rel, c.relkind AS kind,
            string_agg(DISTINCT a.privilege_type, ', ') AS privs
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
     WHERE n.nspname = ANY($1) AND c.relkind IN ('r','p','v','m','S') AND a.grantee = 0
     GROUP BY 1, 2`,
    [SCHEMAS],
  )
  const statements = []
  for (const f of publicFuncs.rows) {
    statements.push(`GRANT EXECUTE ON FUNCTION ${f.sig} TO ${APP_ROLES}`, `REVOKE EXECUTE ON FUNCTION ${f.sig} FROM PUBLIC`)
  }
  for (const r of publicRels.rows) {
    const what = r.kind === 'S' ? 'SEQUENCE' : 'TABLE'
    statements.push(`GRANT ${r.privs} ON ${what} ${r.rel} TO ${APP_ROLES}`, `REVOKE ALL ON ${what} ${r.rel} FROM PUBLIC`)
  }
  for (const s of SCHEMAS) {
    const id = pg.escapeIdentifier(s)
    statements.push(
      `REVOKE ALL ON ALL TABLES IN SCHEMA ${id} FROM anon, authenticated`,
      `REVOKE ALL ON ALL SEQUENCES IN SCHEMA ${id} FROM anon, authenticated`,
      `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${id} FROM anon, authenticated`,
      // Nové objekty z dalších migrací: PUBLIC ani API nic nedostanou samo.
      `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA ${id} REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA ${id} REVOKE ALL ON TABLES FROM anon, authenticated`,
      `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA ${id} REVOKE ALL ON SEQUENCES FROM anon, authenticated`,
    )
  }
  // Schémata s daty: přístup jen naše role (public zůstává Supabase kvůli jeho vlastním funkcím).
  for (const s of ['ws', 'portal']) {
    const has = await c.query(
      `SELECT EXISTS (SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = $1 AND a.grantee = 0) AS p`,
      [s],
    )
    if (has.rows[0].p) statements.push(`GRANT USAGE ON SCHEMA ${s} TO ${APP_ROLES}`, `REVOKE ALL ON SCHEMA ${s} FROM PUBLIC`)
    statements.push(`REVOKE ALL ON SCHEMA ${s} FROM anon, authenticated`)
  }
  // Funkce, které zůstávají v public jen kvůli Supabase, se odebranými právy neomezí.
  say(`Funkcí s právem PUBLIC: ${publicFuncs.rows.length}, tabulek/sekvencí s PUBLIC: ${publicRels.rows.length}.`)
  if (!yes) {
    say(`Náhled: ${statements.length} příkazů. Spusť s --ano.`)
    for (const st of statements.slice(0, 12)) say('  ' + st)
    await c.end()
    return
  }
  await c.query('BEGIN')
  try {
    for (const st of statements) await c.query(st)
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK')
    throw err
  }
  await c.query('ANALYZE')
  await kontrolaPrav(c)
  await c.end()
}

/** Na data nesmí dosáhnout anon ani authenticated, ani přes PUBLIC. */
async function kontrolaPrav(c) {
  const rel = await c.query(
    `SELECT format('%I.%I', n.nspname, c.relname) AS objekt, r.rolname AS role
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, (VALUES ('anon'), ('authenticated')) AS r(rolname)
     WHERE n.nspname = ANY($1) AND c.relkind IN ('r','p','v','m')
       AND (has_table_privilege(r.rolname, c.oid, 'SELECT') OR has_table_privilege(r.rolname, c.oid, 'INSERT')
            OR has_table_privilege(r.rolname, c.oid, 'UPDATE') OR has_table_privilege(r.rolname, c.oid, 'DELETE'))
     LIMIT 20`,
    [SCHEMAS],
  )
  const fn = await c.query(
    `SELECT p.oid::regprocedure::text AS objekt, r.rolname AS role
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, (VALUES ('anon'), ('authenticated')) AS r(rolname)
     WHERE n.nspname = ANY($1) AND NOT (n.nspname = 'public' AND p.proname = ANY($2))
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
       AND has_function_privilege(r.rolname, p.oid, 'EXECUTE')
     LIMIT 20`,
    [SCHEMAS, [...KEEP_FUNCTIONS]],
  )
  say(`Tabulky dostupné pro anon/authenticated: ${rel.rows.length}`)
  say(`Funkce spustitelné pro anon/authenticated: ${fn.rows.length}`)
  for (const r of [...rel.rows, ...fn.rows]) say(`  ! ${r.role}: ${r.objekt}`)
  if (rel.rows.length || fn.rows.length) process.exitCode = 1
}

async function porovnani() {
  const neon = await connect(process.env.NEON_OWNER_URL)
  const supa = await connect(process.env.SUPABASE_POSTGRES_URL)
  const [a, b] = await Promise.all([exactCounts(neon), exactCounts(supa)])
  const [sa, sb] = await Promise.all([sequences(neon), sequences(supa)])
  const [oa, ob] = await Promise.all([objectCounts(neon), objectCounts(supa)])
  let bad = 0
  for (const t of new Set([...a.keys(), ...b.keys()])) {
    if (a.get(t) !== b.get(t)) {
      bad++
      say(`  ✗ ${t}: Neon ${a.get(t) ?? '—'} × Supabase ${b.get(t) ?? '—'}`)
    }
  }
  for (const s of new Set([...sa.keys(), ...sb.keys()])) {
    if (sa.get(s) !== sb.get(s)) {
      bad++
      say(`  ✗ sekvence ${s}: Neon ${sa.get(s)} × Supabase ${sb.get(s)}`)
    }
  }
  for (const k of Object.keys(oa)) {
    const same = String(oa[k]) === String(ob[k])
    if (!same) bad++
    say(`  ${same ? '✓' : '✗'} ${k}: Neon ${oa[k]} × Supabase ${ob[k]}`)
  }
  const rows = [...a.values()].reduce((x, y) => x + y, 0)
  say(`\nTabulek ${a.size}, řádků ${rows}, sekvencí ${sa.size}. Rozdílů: ${bad}.`)
  if (bad) process.exitCode = 1
  await Promise.all([neon.end(), supa.end()])
}

async function prava() {
  const c = await connect(process.env.SUPABASE_POSTGRES_URL)
  await kontrolaPrav(c)
  await c.end()
}

const steps = { kontrola, priprava, dump, obnova, zabezpeceni, prava, porovnani }
if (!steps[step]) {
  say('Krok: ' + Object.keys(steps).join(' | ') + '  [--ano] [--env soubor]')
  process.exit(1)
}
loadEnv(envFile)
await steps[step]()
