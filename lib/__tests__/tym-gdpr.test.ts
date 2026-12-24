import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { setTeamDriverForTests, type TeamDriver, type TeamRow } from '@/lib/team/db'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => undefined }))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
const who = vi.hoisted(() => ({ memberId: 'aaaaaaaa-0000-4000-8000-00000000ea01' as string | null }))
vi.mock('@/lib/team/context', () => ({ getTeamContext: async () => (who.memberId ? { memberId: who.memberId } : null) }))

import { eraseContact, exportContactData } from '@/lib/admin/contact-gdpr'

/**
 * Tým TM10 (R-214, migrace 204): data týmu při výmazu a exportu kontaktu
 * klienta (GDPR). Hovory týmu u zakázek kontaktu pryč, zápisy práce a úkoly
 * bez textu a souborů (čas a čísla zůstanou), soubory do fronty úklidu,
 * upozornění pryč; jiné zakázky beze změny. Schůzka týmu se v Googlu smaže
 * tokenem toho člověka, ne Kryštofovým. team_app výmaz spustit nesmí.
 * Export obsahuje hovory, zápisy, úkoly a schůzky týmu. Migrace 204 dvakrát.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const TA = 'aaaaaaaa-0000-4000-8000-00000000ea01' // Petr z týmu
const TB = 'bbbbbbbb-0000-4000-8000-00000000eb01' // Jana z týmu
const CONTACT = 'eeeeeeee-0000-4000-8000-0000000000c1'
const LOG_A = 'aaaaaaaa-0000-4000-8000-0000000010a1'
const LOG_B = 'bbbbbbbb-0000-4000-8000-0000000010b1'
const TASK_A = 'aaaaaaaa-0000-4000-8000-00000000a5a1'
const FILE = 'aaaaaaaa-0000-4000-8000-00000000f1a1'
const DFILE = 'aaaaaaaa-0000-4000-8000-00000000f2a1'
const DELIV = 'aaaaaaaa-0000-4000-8000-00000000d1a1'

let db: PGlite
let seq = 1

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

async function asTeam<T = Record<string, unknown>>(member: string, text: string, params: unknown[] = []): Promise<T[]> {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE team_app')
    await db.query('SELECT set_config($1, $2, true)', ['app.member_id', member])
    const res = await db.query<T>(text, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const teamDriver: TeamDriver = {
  async transaction(queries) {
    await db.exec('BEGIN')
    try {
      await db.exec('SET LOCAL ROLE team_app')
      const out: TeamRow[][] = []
      for (const q of queries) out.push((await db.query(q.text, [...q.params])).rows as TeamRow[])
      await db.exec('COMMIT')
      return out
    } catch (err) {
      await db.exec('ROLLBACK')
      throw err
    }
  },
}


async function asAdmin<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE admin_app')
    const res = await db.query<T>(text, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app NOLOGIN;
    CREATE ROLE team_app NOLOGIN;
    CREATE ROLE portal_app NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text, client_phone text,
      company text, service_type text, closed_at timestamptz, paid boolean NOT NULL DEFAULT false, deposit_amount numeric,
      description text, focus text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE client_feedback (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, nps integer NOT NULL, content text, created_at timestamptz DEFAULT now());
  `)
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await preparePortalMoneyTables(db)
  await prepareConsultationTables(db)
  for (const m of ['096_portal_requests_messages', '113_portal_supabase_auth', '121_sluzby_a_etapy', '122_portal_penize_faktury',
    '123_konzultace_z_volna', '124_chat_s_klientem', '125_prehled_klienta', '126_poptavky_z_webu', '146_portal_prihlaseni_emailem']) {
    await db.exec(read('migrations', `${m}.sql`))
  }
  await preparePortalStudio(db)
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  for (const m of ['195_tym', '196_tym_zakazky', '197_tym_chat', '198_tym_ukoly']) await db.exec(read('migrations', `${m}.sql`))
  const m199 = read('migrations', '199_tym_prace.sql')
  await db.exec(m199)
  const m200 = read('migrations', '200_tym_prehled.sql')
  await db.exec(m200)
  await db.exec(m200)
  const m201 = read('migrations', '201_tym_hovory.sql')
  await db.exec(m201)
  await db.exec(`
    ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS appointment_type text;
    ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS invite_to text;
    ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS estimated_value numeric;
    GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_events TO admin_app;
    GRANT USAGE ON SCHEMA team TO admin_app;
  `)
  await db.exec(read('migrations', '202_tym_schuzky.sql'))
  // Novinky: ws.product_news ve stavu po 182 (jen sloupce, které 203 a team.news potřebují).
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS ws;
    CREATE TABLE IF NOT EXISTS ws.product_news (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, body text NOT NULL, tag text NOT NULL DEFAULT 'new',
      link_url text, audience text NOT NULL DEFAULT 'workspace', published_at timestamptz, emailed_at timestamptz,
      CONSTRAINT product_news_audience_check CHECK (audience IN ('workspace', 'klient'))
    );
  `)
  await db.exec(read('migrations', '203_tym_statistiky.sql'))
  // Kontakty jako po 104/185 (jen sloupce, které výmaz a export čtou) a náhradní
  // admin_erase_contact: skutečný výmaz kontaktu testuje admin-gdpr-kontakt,
  // tady jde o krok týmu a pořadí kroků.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, email text, phone text,
      merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL);
    CREATE TABLE IF NOT EXISTS contact_addresses (contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, kind text NOT NULL, value text NOT NULL);
    CREATE OR REPLACE FUNCTION admin_erase_cold_for_contact(p uuid) RETURNS integer LANGUAGE sql AS 'SELECT 0';
    CREATE OR REPLACE FUNCTION admin_erase_contact(p uuid) RETURNS jsonb LANGUAGE plpgsql AS $f$
    DECLARE g text[];
    BEGIN
      SELECT coalesce(array_agg(google_event_id) FILTER (WHERE google_event_id IS NOT NULL), '{}') INTO g FROM calendar_events;
      UPDATE calendar_events SET title = 'Schůzka se smazaným klientem', invite_to = NULL, google_event_id = NULL, meet_url = NULL;
      UPDATE projects SET client_name = 'Smazaný klient', client_email = NULL, contact_id = NULL WHERE contact_id = p;
      DELETE FROM contacts WHERE id = p;
      RETURN jsonb_build_object('google_event_ids', to_jsonb(g), 'projects', 1);
    END $f$;
    GRANT SELECT, INSERT, UPDATE, DELETE ON contacts TO admin_app;
  `)
  const m204 = read('migrations', '204_tym_gdpr.sql')
  await db.exec(m204)
  await db.exec(m204) // idempotence

  await db.query(`INSERT INTO projects (id, client_name, company, price) VALUES ($1, 'Anna', 'Salon Anna', 25000), ($2, 'Bára', NULL, 40000)`, [PA, PB])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A')", [A])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  setAdminDbForTests(pgliteAdminDriver(db))
  setTeamDriverForTests(teamDriver)
}, 90_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setTeamDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    DELETE FROM storage_deletions; DELETE FROM calendar_events; DELETE FROM team.calls; DELETE FROM team.work_log_files; DELETE FROM team.work_log;
    DELETE FROM team.delivery_files; DELETE FROM team.deliveries; DELETE FROM team.tasks; DELETE FROM contacts;
    UPDATE projects SET team_member_id = NULL, contact_id = NULL, client_email = NULL;
    DELETE FROM team.notifications; DELETE FROM team.audit; DELETE FROM team.members;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, status, activated_at) VALUES
      ($1, 'u-a', 'petr@example.cz', 'Petr Novák', 'active', now()), ($2, 'u-b', 'jana@example.cz', 'Jana Malá', 'active', now())`,
    [TA, TB],
  )
  await db.query("INSERT INTO contacts (id, display_name, email) VALUES ($1, 'Anna Klientka', 'anna@example.cz')", [CONTACT])
  await db.query("UPDATE projects SET team_member_id = $1, contact_id = $2, client_email = 'anna@example.cz' WHERE id = $3", [TA, CONTACT, PA])
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PB])
  await db.query(
    `INSERT INTO team.calls (id, member_id, project_id, called_at, direction, minutes, summary) VALUES
      (gen_random_uuid(), $1, $2, now() - interval '1 day', 'out', 10, 'Anna chce růžové logo'), (gen_random_uuid(), $3, $4, now(), 'in', 5, 'Bára volala')`,
    [TA, PA, TB, PB],
  )
  await db.query(
    `INSERT INTO team.work_log (id, member_id, project_id, day, what, how, place, link, minutes) VALUES
      ($1, $2, $3, current_date, 'Fotky Anny do galerie', 'ořez', 'Galerie', 'https://anna.example.cz', 30),
      ($4, $5, $6, current_date, 'Bářin web', NULL, NULL, NULL, 15)`,
    [LOG_A, TA, PA, LOG_B, TB, PB],
  )
  await db.query(
    `INSERT INTO team.work_log_files (id, log_id, storage_path, mime, filename, size_bytes) VALUES ($1, $2, $3, 'image/png', 'anna.png', 10)`,
    [FILE, LOG_A, `tym-prace/${TA}/${FILE}`],
  )
  await db.query(
    `INSERT INTO team.tasks (id, member_id, project_id, title, brief, status, due_on, submitted_at, approved_at)
     VALUES ($1, $2, $3, 'Galerie pro Annu', 'Anna poslala fotky z dovolené', 'approved', current_date + 1, now(), now())`,
    [TASK_A, TA, PA],
  )
  await db.query(`INSERT INTO team.deliveries (id, task_id, member_id, what, links) VALUES ($1, $2, $3, 'Hotovo pro Annu', '["https://anna.example.cz"]')`, [DELIV, TASK_A, TA])
  await db.query(
    `INSERT INTO team.delivery_files (id, delivery_id, task_id, storage_path, mime, filename, size_bytes) VALUES ($1, $2, $3, $4, 'image/png', 'x.png', 10)`,
    [DFILE, DELIV, TASK_A, `tym-ukoly/${TASK_A}/${DFILE}`],
  )
  await db.query(`INSERT INTO team.notifications (member_id, type, title, project_id) VALUES ($1, 'client_message', 'Anna napsala', $2)`, [TA, PA])
  await db.query(
    `INSERT INTO calendar_events (title, starts_at, ends_at, project_id, meet_url, google_event_id, organizer_member_id, appointment_type, invite_to) VALUES
      ('Schůzka s Annou', now() + interval '1 day', now() + interval '25 hours', $1, 'https://meet.google.com/abc-defg-hij', 'g-petr', $2, 'online', 'anna@example.cz'),
      ('Kryštof a Anna', now() + interval '2 days', now() + interval '49 hours', $1, 'https://meet.google.com/abc-defg-hik', 'g-krystof', NULL, 'online', 'anna@example.cz')`,
    [PA, TA],
  )
})

describe('export kontaktu', () => {
  it('obsahuje hovory, zápisy, úkoly a schůzky týmu jen u zakázek kontaktu', async () => {
    const ex = await exportContactData(CONTACT)
    expect(ex?.sections.tym_hovory.map((r) => r.summary)).toEqual(['Anna chce růžové logo'])
    expect(ex?.sections.tym_zapisy_prace.map((r) => r.what)).toEqual(['Fotky Anny do galerie'])
    expect(ex?.sections.tym_ukoly.map((r) => r.title)).toEqual(['Galerie pro Annu'])
    expect(ex?.sections.tym_schuzky.map((r) => r.who)).toEqual(['Petr Novák'])
  })
})

describe('výmaz kontaktu', () => {
  it('data týmu u zakázek kontaktu pryč nebo bez textu; Googlu se schůzka týmu smaže tokenem člověka', async () => {
    const kryštof: string[] = []
    const team: string[] = []
    const res = await eraseContact(CONTACT, {
      deleteGoogle: async (id) => void kryštof.push(id),
      deleteTeamGoogle: async (member, id) => void team.push(`${member}:${id}`),
    })
    expect(res).toMatchObject({ ok: true, googleFailed: 0 })
    if (!res.ok) return
    expect(res.counts).toMatchObject({ team_calls: 1, team_work_logs: 1, team_tasks: 1, team_notifications: 1, team_meetings: 1, google_events: 2 })
    expect(kryštof).toEqual(['g-krystof'])
    expect(team).toEqual([`${TA}:g-petr`])

    const calls = await db.query<{ summary: string }>('SELECT summary FROM team.calls')
    expect(calls.rows.map((r) => r.summary)).toEqual(['Bára volala'])
    const logs = await db.query<{ id: string; what: string; how: string | null; link: string | null; minutes: number }>(
      'SELECT id::text, what, how, link, minutes FROM team.work_log ORDER BY id',
    )
    expect(logs.rows.find((r) => r.id === LOG_A)).toEqual({ id: LOG_A, what: 'Práce u smazaného klienta', how: null, link: null, minutes: 30 })
    expect(logs.rows.find((r) => r.id === LOG_B)?.what).toBe('Bářin web')
    expect((await db.query('SELECT 1 FROM team.work_log_files')).rows.length).toBe(0)
    const task = (await db.query<{ title: string; brief: string | null; status: string }>('SELECT title, brief, status FROM team.tasks')).rows[0]
    expect(task).toEqual({ title: 'Úkol u smazaného klienta', brief: null, status: 'approved' })
    const deliv = (await db.query<{ what: string; links: unknown }>('SELECT what, links FROM team.deliveries')).rows[0]
    expect(deliv).toEqual({ what: 'Odevzdáno u smazaného klienta', links: [] })
    const queued = (await db.query<{ path: string }>('SELECT path FROM storage_deletions ORDER BY path')).rows.map((r) => r.path)
    expect(queued).toEqual([`tym-prace/${TA}/${FILE}`, `tym-ukoly/${TASK_A}/${DFILE}`])
    expect((await db.query('SELECT 1 FROM team.notifications')).rows.length).toBe(0)
  })

  it('team_app výmaz spustit nesmí', async () => {
    expect(await code(asTeam(TA, 'SELECT team.erase_for_contact($1)', [CONTACT]))).toBe('42501')
  })

  it('neexistující kontakt: krok týmu nic nesmaže', async () => {
    const r = await db.query<{ r: { meetings: unknown[] } }>("SELECT team.erase_for_contact('eeeeeeee-0000-4000-8000-0000000000ff') AS r")
    expect(r.rows[0].r.meetings).toEqual([])
    expect((await db.query('SELECT 1 FROM team.calls')).rows.length).toBe(2)
  })
})
