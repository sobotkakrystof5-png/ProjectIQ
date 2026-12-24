import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth', () => ({ adminActorEmail: async () => 'krystof@vizeon.cz' }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => undefined }))
vi.mock('@/lib/admin/deferred', () => ({ cancelDeferred: async () => 1 }))
vi.mock('@/lib/portal/client-space-invite', () => ({ portalAppUrl: () => 'https://www.zakaziq.cz' }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setMemberEnabled } from '@/lib/admin/team/service'
import { purgeDepartedTeamMembers } from '@/lib/admin/team/retention'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Tým (R-214, migrace 205): člověk, který z týmu odešel, má tři roky po vypnutí
 * smazané jméno, e-mail, telefon a fotku (fotka do fronty úklidu úložiště),
 * pozvánky pryč. Kratší dobu vypnutý a aktivní člověk beze změny. Anonymizovaného
 * nejde zapnout. Spustit smí jen admin_app. Migrace 205 dvakrát.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const OLD = 'aaaaaaaa-0000-4000-8000-00000000d001' // vypnutý před 4 lety
const RECENT = 'aaaaaaaa-0000-4000-8000-00000000d002' // vypnutý před rokem
const ACTIVE = 'aaaaaaaa-0000-4000-8000-00000000d003'
const PHOTO = `tym/${OLD}/foto-abcdefgh.jpg`

let db: PGlite

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

async function asRole(role: string, text: string) {
  await db.exec('BEGIN')
  try {
    await db.exec(`SET LOCAL ROLE ${role}`)
    const res = await db.query(text)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

beforeAll(async () => {
  process.env.TEAM_INVITE_PEPPER = 'x'.repeat(40)
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app NOLOGIN;
    CREATE ROLE team_app NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL DEFAULT '', company text,
      description text, service_type text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, closed_at timestamptz, client_email text, client_phone text,
      price numeric, paid boolean NOT NULL DEFAULT false, deposit_amount numeric, notes text, public_token text
    );
    CREATE TABLE storage_deletions (path text PRIMARY KEY, bucket text NOT NULL, queued_at timestamptz NOT NULL DEFAULT now());
    GRANT SELECT, INSERT, UPDATE, DELETE ON projects TO admin_app;
  `)
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  await db.exec(read('migrations', '195_tym.sql'))
  await db.exec(read('migrations', '196_tym_zakazky.sql'))
  const m205 = read('migrations', '205_tym_odchod.sql')
  await db.exec(m205)
  await db.exec(m205)
  await db.exec('GRANT USAGE ON SCHEMA team TO admin_app')
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM storage_deletions; DELETE FROM team.invites; DELETE FROM team.audit; DELETE FROM team.members;`)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, chat_name, phone, status, nda_on, disabled_at, photo_path, photo_mime) VALUES
      ($1, 'user-old', 'petr@example.cz', 'Petr Novák', 'Petr', '+420777111222', 'disabled', '2022-01-10', now() - interval '4 years', $4, 'image/jpeg'),
      ($2, 'user-recent', 'jana@example.cz', 'Jana Malá', NULL, '+420777333444', 'disabled', NULL, now() - interval '1 year', NULL, NULL),
      ($3, 'user-active', 'eva@example.cz', 'Eva Dlouhá', NULL, NULL, 'active', NULL, NULL, NULL, NULL)`,
    [OLD, RECENT, ACTIVE, PHOTO],
  )
  await db.query(
    `INSERT INTO team.invites (member_id, code_hash, email, expires_at) VALUES ($1, repeat('a', 64), 'petr@example.cz', now() - interval '4 years')`,
    [OLD],
  )
})

describe('anonymizace člověka po odchodu z týmu', () => {
  it('po třech letech smaže údaje, fotku zařadí k úklidu a pozvánky odstraní', async () => {
    expect(await purgeDepartedTeamMembers()).toEqual({ anonymized: 1 })

    const { rows } = await db.query<Record<string, unknown>>(
      `SELECT id::text AS id, email, name, chat_name, phone, auth_user_id, nda_on, photo_path, anonymized_at IS NOT NULL AS anon
         FROM team.members ORDER BY id`,
    )
    const old = rows.find((r) => r.id === OLD)!
    expect(old).toMatchObject({
      email: `byvaly-${OLD}@anonym.invalid`, name: 'Bývalý člen týmu', chat_name: null, phone: null,
      auth_user_id: null, nda_on: null, photo_path: null, anon: true,
    })
    expect(rows.find((r) => r.id === RECENT)).toMatchObject({ name: 'Jana Malá', phone: '+420777333444', anon: false })
    expect(rows.find((r) => r.id === ACTIVE)).toMatchObject({ name: 'Eva Dlouhá', anon: false })

    const files = await db.query<{ path: string; bucket: string }>('SELECT path, bucket FROM storage_deletions')
    expect(files.rows).toEqual([{ path: PHOTO, bucket: 'chat-prilohy' }])
    const invites = await db.query('SELECT 1 FROM team.invites')
    expect(invites.rows).toHaveLength(0)
  })

  it('druhý běh už nic nemění', async () => {
    await purgeDepartedTeamMembers()
    expect(await purgeDepartedTeamMembers()).toEqual({ anonymized: 0 })
  })

  it('anonymizovaného člověka nejde zapnout, kratší dobu vypnutého ano', async () => {
    await purgeDepartedTeamMembers()
    const refused = await setMemberEnabled(OLD, true)
    expect(refused.ok).toBe(false)
    const { rows } = await db.query<{ status: string }>('SELECT status FROM team.members WHERE id = $1', [OLD])
    expect(rows[0].status).toBe('disabled')
    expect((await setMemberEnabled(RECENT, true)).ok).toBe(true)
  })

  it('spustit smí jen admin_app', async () => {
    expect(await code(asRole('admin_app', 'SELECT team.purge_departed_members()'))).toBe('ok')
    expect(await code(asRole('team_app', 'SELECT team.purge_departed_members()'))).toBe('42501')
    expect(await code(asRole('anon', 'SELECT team.purge_departed_members()'))).toBe('42501')
    expect(await code(asRole('authenticated', 'SELECT team.purge_departed_members()'))).toBe('42501')
  })
})
