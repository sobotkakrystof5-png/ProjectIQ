import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createWsTestDb, ids, pgCode } from '@/lib/ws/__tests__/helpers/ws-pglite'

// SP05 (D-S6, DECISIONS #064): role admin_app pro admin konzoli. Bez BYPASSRLS
// a bez DDL, ale čte Workspace a klientský prostor přes všechny účty (politika
// jen pro tuhle roli) a zapisuje jen to, co admin skutečně zapisuje.

const ROOT = path.resolve(__dirname, '../..')
const require = createRequire(import.meta.url)
const { splitSql } = require(path.join(ROOT, 'scripts/admin-create-role.js')) as { splitSql: (raw: string) => string[] }
const GRANTS = fs.readFileSync(path.join(ROOT, 'scripts/admin-grants.sql'), 'utf8')

let db: PGlite

async function applyGrants() {
  for (const stmt of splitSql(GRANTS)) await db.exec(stmt)
}

function asAdmin<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE admin_app')
    return fn(tx)
  })
}

beforeAll(async () => {
  ;({ db } = await createWsTestDb())
  // Minimální kousek klientského prostoru se stejným vzorem RLS jako migrace 095.
  await db.exec(`
    CREATE ROLE admin_app NOLOGIN NOBYPASSRLS;
    CREATE TABLE public.notifications (id serial PRIMARY KEY, title text);
    CREATE SCHEMA IF NOT EXISTS portal;
    CREATE TABLE portal.clients (id uuid PRIMARY KEY, name text);
    ALTER TABLE portal.clients ENABLE ROW LEVEL SECURITY;
    CREATE POLICY clients_own ON portal.clients USING (id::text = current_setting('app.client_id', true));
    INSERT INTO portal.clients VALUES
      ('aaaaaaaa-0000-4000-8000-00000000c001', 'Klient A'),
      ('bbbbbbbb-0000-4000-8000-00000000c002', 'Klient B');
  `)
  await applyGrants()
  await applyGrants() // idempotence
}, 60000)

afterAll(async () => {
  await db?.close()
})

describe('scripts/admin-grants.sql', () => {
  it('se rozdělí na příkazy i s blokem DO $$', () => {
    const stmts = splitSql(GRANTS)
    expect(stmts.some((s) => s.startsWith('DO $$') && s.includes('CREATE POLICY'))).toBe(true)
    expect(stmts.every((s) => !s.startsWith('--'))).toBe(true)
  })
})

describe('role admin_app', () => {
  it('neobchází RLS a nic nevlastní', async () => {
    const [r] = (await db.query<{ bypass: boolean; owns: number }>(`
      SELECT r.rolbypassrls AS bypass, (SELECT count(*)::int FROM pg_class c WHERE c.relowner = r.oid) AS owns
      FROM pg_roles r WHERE r.rolname = 'admin_app'`)).rows
    expect(r).toEqual({ bypass: false, owns: 0 })
  })

  it('vidí všechny účty Workspace a všechny klienty prostoru, ws_app bez účtu nic', async () => {
    const n = await asAdmin(async (tx) => ({
      accounts: (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM ws.accounts')).rows[0].n,
      customers: (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM ws.customers')).rows[0].n,
      clients: (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM portal.clients')).rows[0].n,
    }))
    expect(n).toEqual({ accounts: 2, customers: 2, clients: 2 })
    const wsApp = await db.transaction(async (tx) => {
      await tx.exec('SET LOCAL ROLE ws_app')
      return (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM ws.accounts')).rows[0].n
    })
    expect(wsApp).toBe(0)
  })

  it('zapisuje admin data, klientský prostor, novinky a audit', async () => {
    const a = ids('a')
    await asAdmin(async (tx) => {
      await tx.query("INSERT INTO public.notifications (title) VALUES ('test')")
      await tx.query("UPDATE portal.clients SET name = name || '' ")
      await tx.query("INSERT INTO ws.product_news (title, body) VALUES ('Novinka', 'Text')")
      await tx.query(
        "INSERT INTO ws.audit_log (account_id, actor, action) VALUES ($1, 'admin', 'admin.test')",
        [a.account],
      )
    })
  })

  it('data klientů Workspace nepřepíše a DDL neudělá', async () => {
    const tries: Array<[string, string]> = [
      ['UPDATE ws.customers', "UPDATE ws.customers SET name = 'x'"],
      ['DELETE ws.accounts', 'DELETE FROM ws.accounts'],
      ['TRUNCATE public.projects', 'TRUNCATE public.projects'],
      ['CREATE TABLE public', 'CREATE TABLE public.admin_probe (id int)'],
      ['CREATE TABLE ws', 'CREATE TABLE ws.admin_probe (id int)'],
      ['ALTER TABLE', 'ALTER TABLE ws.accounts DISABLE ROW LEVEL SECURITY'],
      ['DROP TABLE', 'DROP TABLE public.notifications'],
      ['CREATE ROLE', 'CREATE ROLE admin_probe'],
    ]
    for (const [label, sqlText] of tries) {
      const code = await pgCode(asAdmin((tx) => tx.query(sqlText)))
      expect(code, label).toBe('42501')
    }
  })

  it('nová tabulka z migrace dostane práva sama, politiku po novém běhu skriptu', async () => {
    await db.exec(`
      CREATE TABLE public.admin_new (id int); INSERT INTO public.admin_new VALUES (1);
      CREATE TABLE ws.admin_new (id int, account_id uuid);
      INSERT INTO ws.admin_new VALUES (1, '${ids('a').account}'), (2, '${ids('b').account}');
      ALTER TABLE ws.admin_new ENABLE ROW LEVEL SECURITY;
      CREATE POLICY own ON ws.admin_new USING (account_id = ws.current_account());
    `)
    const before = await asAdmin(async (tx) => ({
      pub: (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM public.admin_new')).rows[0].n,
      ws: (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM ws.admin_new')).rows[0].n,
    }))
    expect(before).toEqual({ pub: 1, ws: 0 })
    await applyGrants()
    const after = await asAdmin(async (tx) => (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM ws.admin_new')).rows[0].n)
    expect(after).toBe(2)
  })
})
