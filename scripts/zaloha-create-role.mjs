#!/usr/bin/env node
// Založí v Supabase roli zaloha_ro pro noční zálohu databáze (R-201) a ověří ji.
//
//   node scripts/zaloha-create-role.mjs                 založí roli (pokud není) + práva + kontrola
//   node scripts/zaloha-create-role.mjs --rotate        nové heslo (třeba po úniku secretu v GitHubu)
//   node scripts/zaloha-create-role.mjs --env <soubor>  připojení vlastníka odjinud než z .env.presun.local
//
// Pouští se rolí postgres (SUPABASE_POSTGRES_URL, session pooler 5432). Role zálohy:
//   - LOGIN, BYPASSRLS (pg_dump jinak tabulky s RLS odmítne), člen pg_read_all_data,
//   - default_transaction_read_only = on: zapisovat nesmí, ani kdyby ji někdo zneužil,
//   - žádné jiné členství, žádné CREATE.
//
// Heslo se nevypisuje. Připojení (session pooler 5432, jméno zaloha_ro.<ref>) se zapíše
// do .migrace/zaloha.env jako ZALOHA_DATABASE_URL; odtud ho `gh secret set` vezme do soukromého
// repa se zálohami (docs/SUPABASE-DB-PLAN.md → Záloha).

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { clientConfig } from './lib/pg-neon.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROLE = 'zaloha_ro'
const OUT = path.join(ROOT, '.migrace', 'zaloha.env')

const args = process.argv.slice(2)
const rotate = args.includes('--rotate')
const envFile = (() => {
  const i = args.indexOf('--env')
  return path.resolve(ROOT, i >= 0 ? args[i + 1] : '.env.presun.local')
})()

function loadEnv(file) {
  if (!fs.existsSync(file)) throw new Error(`Chybí ${path.relative(ROOT, file)} (SUPABASE_POSTGRES_URL).`)
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
}

/** Připojení role zálohy: session pooler (5432), protože pg_dump drží jednu dlouhou transakci. */
function roleUrl(ownerUrl, password) {
  const url = new URL(ownerUrl)
  if (!/\.pooler\.supabase\.com$/.test(url.hostname)) throw new Error('SUPABASE_POSTGRES_URL nemíří na pooler Supabase.')
  const ref = decodeURIComponent(url.username).split('.')[1]
  if (!ref) throw new Error('Jméno v SUPABASE_POSTGRES_URL nenese ref projektu (postgres.<ref>).')
  url.username = `${ROLE}.${ref}`
  url.password = password
  url.port = '5432'
  url.search = ''
  return url.toString()
}

async function connect(url) {
  const c = new pg.Client(clientConfig(url))
  await c.connect()
  return c
}

async function main() {
  loadEnv(envFile)
  const owner = process.env.SUPABASE_POSTGRES_URL
  if (!owner) throw new Error('Chybí SUPABASE_POSTGRES_URL.')

  const c = await connect(owner)
  let password = null
  try {
    const exists = (await c.query('select 1 from pg_roles where rolname = $1', [ROLE])).rowCount > 0
    if (!exists || rotate) password = crypto.randomBytes(32).toString('hex')
    // DDL neumí parametry: heslo do příkazu vloží až databáze přes format('%L'),
    // jméno role je pevně v textu. Skript tak SQL z proměnných neskládá (sql-guard).
    const ddl = async (template) => (await c.query('select format($1, $2::text) as s', [template, password])).rows[0].s
    if (!exists) {
      await c.query(await ddl('create role zaloha_ro login bypassrls password %L'))
      console.log(`Role ${ROLE} založená.`)
    } else if (rotate) {
      await c.query(await ddl('alter role zaloha_ro password %L'))
      console.log(`Role ${ROLE}: nové heslo.`)
    } else {
      console.log(`Role ${ROLE} už je, heslo beze změny (nové: --rotate).`)
    }
    await c.query('alter role zaloha_ro login bypassrls nocreatedb nocreaterole inherit')
    await c.query('alter role zaloha_ro set default_transaction_read_only = on')
    await c.query("alter role zaloha_ro set statement_timeout = '15min'")
    await c.query('grant pg_read_all_data to zaloha_ro')

    const extra = await c.query(
      `select b.rolname from pg_auth_members m join pg_roles r on r.oid = m.member join pg_roles b on b.oid = m.roleid
        where r.rolname = $1 and b.rolname <> 'pg_read_all_data'`,
      [ROLE],
    )
    if (extra.rowCount) throw new Error(`Role ${ROLE} je navíc členem: ${extra.rows.map((r) => r.rolname).join(', ')}`)
  } finally {
    await c.end()
  }

  if (password) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true, mode: 0o700 })
    fs.writeFileSync(OUT, `ZALOHA_DATABASE_URL=${roleUrl(owner, password)}\n`, { mode: 0o600 })
    console.log(`Připojení zapsané do ${path.relative(ROOT, OUT)} (heslo se nevypisuje).`)
  }

  // Kontrola pod rolí zálohy: čte všechno, zapsat nesmí.
  const url = fs.readFileSync(OUT, 'utf8').match(/^ZALOHA_DATABASE_URL=(.*)$/m)?.[1]
  if (!url) throw new Error(`V ${path.relative(ROOT, OUT)} chybí ZALOHA_DATABASE_URL (spusť s --rotate).`)
  const r = await connect(url)
  try {
    const who = (await r.query('select current_user as u, current_setting($1) as ro', ['default_transaction_read_only'])).rows[0]
    const counts = (
      await r.query(
        `select (select count(*) from public.admin_settings)::int as admin,
                (select count(*) from ws.accounts)::int as ws,
                (select count(*) from portal.members)::int as portal`,
      )
    ).rows[0]
    let blocked = false
    try {
      await r.query('update public.admin_settings set reminders_tick_at = reminders_tick_at where false')
    } catch {
      blocked = true
    }
    if (who.u !== ROLE || who.ro !== 'on' || !blocked) throw new Error(`Kontrola role selhala: ${JSON.stringify({ ...who, blocked })}`)
    console.log(`Kontrola: přihlášení jako ${who.u}, jen čtení, zápis odmítnut, čte admin ${counts.admin} / ws ${counts.ws} / portal ${counts.portal} řádků.`)
  } finally {
    await r.end()
  }
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
