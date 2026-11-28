#!/usr/bin/env node
// Založí DB roli admin_app pro admin konzoli a nastaví jí práva (SP05, D-S6, DECISIONS #064).
//
//   node scripts/admin-create-role.js                   založí roli (pokud není) + práva + kontrola
//   node scripts/admin-create-role.js --rotate          nastaví nové heslo (např. po úniku)
//   node scripts/admin-create-role.js --env <soubor>    vezme připojení vlastníka odjinud než z .env.local
//
// Pouští se rolí vlastníka tabulek (ta, která pouští migrace): DATABASE_URL_OWNER,
// a když chybí, DATABASE_URL. Po přepnutí aplikace na admin_app je DATABASE_URL
// ve Vercelu už admin_app — připojení vlastníka pak zůstává jen lokálně jako
// DATABASE_URL_OWNER (migrace, tvorba rolí).
//
// Proč skript a ne Neon konzole: role založené v konzoli dostanou členství
// v neon_superuser (BYPASSRLS). Role založená přes SQL ho nemá. Skript to ověří.
//
// Heslo se nikdy nevypisuje: connection string se zapíše do .env.local (nebo do
// souboru z --env) jako DATABASE_URL_ADMIN. Do Vercelu ho zkopírujte odtamtud
// jako DATABASE_URL (Production).

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const GRANTS_FILE = path.join(__dirname, 'admin-grants.sql')

function envFile() {
  const i = process.argv.indexOf('--env')
  return i !== -1 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : path.join(__dirname, '..', '.env.local')
}

// Env soubor se čte ručně — dotenv není v závislostech projektu.
function loadEnv(file) {
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

function writeEnvValue(file, name, value) {
  const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const line = `${name}=${value}`
  const re = new RegExp(`^\\s*${name}\\s*=.*$`, 'm')
  const next = re.test(raw) ? raw.replace(re, () => line) : `${raw}${raw.endsWith('\n') || raw === '' ? '' : '\n'}${line}\n`
  fs.writeFileSync(file, next, { mode: 0o600 })
}

/**
 * Rozdělí SQL na příkazy po středníku, ale ne uvnitř bloku $$ … $$ a ne v komentářích.
 * Soubor s právy obsahuje jeden blok DO $$ (politiky pro tabulky s RLS).
 */
function splitSql(raw) {
  const out = []
  let cur = ''
  let tag = null
  for (const rawLine of raw.split('\n')) {
    let rest = tag === null && rawLine.trim().startsWith('--') ? '' : rawLine
    while (rest.length > 0) {
      if (tag) {
        const end = rest.indexOf(tag)
        if (end === -1) { cur += rest; rest = ''; break }
        cur += rest.slice(0, end + tag.length)
        rest = rest.slice(end + tag.length)
        tag = null
        continue
      }
      const open = rest.match(/\$[A-Za-z_]*\$/)
      const semi = rest.indexOf(';')
      if (open && (semi === -1 || open.index < semi)) {
        cur += rest.slice(0, open.index + open[0].length)
        rest = rest.slice(open.index + open[0].length)
        tag = open[0]
        continue
      }
      if (semi === -1) { cur += rest; rest = ''; break }
      cur += rest.slice(0, semi)
      if (cur.trim()) out.push(cur.trim())
      cur = ''
      rest = rest.slice(semi + 1)
    }
    cur += '\n'
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const grantStatements = () => splitSql(fs.readFileSync(GRANTS_FILE, 'utf8'))

// base64url = jen [A-Za-z0-9_-], bezpečné vložit do SQL literálu.
function newPassword() {
  const password = crypto.randomBytes(32).toString('base64url')
  // Do DDL se heslo vkládá jako literál (parametr tam nejde), proto pojistka tvaru.
  if (!/^[A-Za-z0-9_-]{43}$/.test(password)) throw new Error('Heslo má neočekávaný tvar.')
  return password
}

/** Kontrola po založení: přihlášení jako admin_app a co role smí a nesmí. */
async function verifyRole(app) {
  const problems = []
  const [me] = await app`
    SELECT current_user AS name, r.rolbypassrls AS bypass, r.rolsuper AS super,
      r.rolcreaterole AS createrole, r.rolcreatedb AS createdb,
      EXISTS (
        SELECT 1 FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid
        WHERE m.member = r.oid AND g.rolname = 'neon_superuser'
      ) AS neon_superuser,
      has_schema_privilege('public', 'CREATE') AS c_public,
      has_schema_privilege('ws', 'CREATE') AS c_ws,
      has_schema_privilege('portal', 'CREATE') AS c_portal,
      (SELECT count(*)::int FROM pg_class c WHERE c.relowner = r.oid) AS owns
    FROM pg_roles r WHERE r.rolname = current_user
  `
  if (me.name !== 'admin_app') problems.push(`přihlášen jako ${me.name}, ne admin_app`)
  if (me.bypass || me.super || me.neon_superuser) problems.push('role obchází RLS (BYPASSRLS / superuser / neon_superuser)')
  if (me.createrole || me.createdb) problems.push('role smí zakládat role nebo databáze')
  if (me.c_public || me.c_ws || me.c_portal) problems.push('role smí zakládat objekty ve schématu (CREATE)')
  if (me.owns > 0) problems.push('role něco vlastní (mohla by to měnit nebo mazat)')

  // Čtení: admin musí vidět všechny účty Workspace a všechny klienty prostoru.
  const [{ accounts }] = await app`SELECT count(*)::int AS accounts FROM ws.accounts`
  const [{ clients }] = await app`SELECT count(*)::int AS clients FROM portal.clients`
  await app`SELECT 1 FROM public.projects LIMIT 1`

  // Zápis do ws (mimo novinky a audit) musí selhat. WHERE false: i kdyby právo omylem
  // bylo, nic se nezmění. TRUNCATE a ALTER se nezkoušejí, jen se ověří práva
  // (ALTER smí jen vlastník a role nic nevlastní — viz `owns`).
  try {
    await app`UPDATE ws.accounts SET name = name WHERE false`
    problems.push('UPDATE ws.accounts prošlo, mělo být zakázané')
  } catch (e) {
    if (e.code !== '42501') problems.push(`UPDATE ws.accounts: nečekaná chyba ${e.code ?? e.message}`)
  }
  const [priv] = await app`
    SELECT
      bool_or(has_table_privilege(c.oid, 'TRUNCATE')) AS truncate,
      bool_or(has_table_privilege(c.oid, 'TRIGGER')) AS trigger,
      bool_or(has_table_privilege(c.oid, 'REFERENCES')) AS refs
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'ws', 'portal')
  `
  if (priv.truncate || priv.trigger || priv.refs) problems.push('role má TRUNCATE, TRIGGER nebo REFERENCES na některé tabulce')
  return { problems, accounts, clients }
}

async function main() {
  const file = envFile()
  loadEnv(file)
  const ownerUrl = process.env.DATABASE_URL_OWNER || process.env.DATABASE_URL
  if (!ownerUrl) {
    console.error('Chybí DATABASE_URL_OWNER i DATABASE_URL (připojení vlastníka tabulek).')
    process.exit(1)
  }
  const { neon } = require('@neondatabase/serverless')
  const rotate = process.argv.includes('--rotate')
  const owner = neon(ownerUrl)

  const [state] = await owner`
    SELECT
      current_user AS me,
      has_schema_privilege(current_user, 'ws', 'CREATE') AND has_schema_privilege(current_user, 'portal', 'CREATE') AS is_owner,
      EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_app') AS has_role
  `
  if (state.me === 'admin_app' || !state.is_owner) {
    console.error('Připojení není vlastník tabulek (ws, portal). Nastavte DATABASE_URL_OWNER na připojení, kterým se pouštějí migrace.')
    process.exit(1)
  }

  let password = null
  if (!state.has_role) {
    password = newPassword()
    await owner.query(`CREATE ROLE admin_app LOGIN NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${password}'`)
    console.log('✓ role admin_app založena')
  } else if (rotate || !process.env.DATABASE_URL_ADMIN) {
    if (!rotate) {
      console.error('Role admin_app existuje, ale chybí DATABASE_URL_ADMIN. Spusťte s --rotate (nastaví nové heslo).')
      process.exit(1)
    }
    password = newPassword()
    await owner.query(`ALTER ROLE admin_app WITH LOGIN NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${password}'`)
    console.log('✓ heslo role admin_app změněno')
  } else {
    console.log('· role admin_app už existuje, heslo beze změny')
  }

  for (const stmt of grantStatements()) await owner.query(stmt)
  console.log('✓ práva a politiky z scripts/admin-grants.sql nastavené')

  if (password) {
    const url = new URL(ownerUrl)
    url.username = 'admin_app'
    url.password = password
    writeEnvValue(file, 'DATABASE_URL_ADMIN', url.toString())
    process.env.DATABASE_URL_ADMIN = url.toString()
    console.log(`✓ DATABASE_URL_ADMIN zapsáno do ${path.basename(file)} (hodnota se nevypisuje) — ve Vercelu jako DATABASE_URL`)
  }

  const app = neon(process.env.DATABASE_URL_ADMIN)
  const [{ accounts: ownerAccounts }] = await owner`SELECT count(*)::int AS accounts FROM ws.accounts`
  const { problems, accounts, clients } = await verifyRole(app)
  if (accounts !== ownerAccounts) problems.push(`vidí ${accounts} účtů Workspace z ${ownerAccounts}`)
  if (problems.length) {
    console.error('✗ kontrola selhala:\n  - ' + problems.join('\n  - '))
    process.exit(1)
  }
  console.log(`✓ kontrola: admin_app bez BYPASSRLS a bez DDL, vidí všech ${accounts} účtů Workspace a ${clients} klientů prostoru, ws nepřepíše`)
}

module.exports = { splitSql, grantStatements }

if (require.main === module) {
  main().catch((e) => {
    console.error(`✗ ${e.message}${e.code ? ` (${e.code})` : ''}`)
    process.exit(1)
  })
}
