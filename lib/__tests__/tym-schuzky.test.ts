import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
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
const who = vi.hoisted(() => ({ memberId: 'aaaaaaaa-0000-4000-8000-00000000ea01' as string | null }))
vi.mock('@/lib/team/context', () => ({ getTeamContext: async () => (who.memberId ? { memberId: who.memberId } : null) }))

import { encryptSecret } from '@/lib/admin/google/crypto'
import { cancelTeamMeeting, createTeamMeeting, loadTeamMeetings, moveTeamMeeting } from '@/lib/team/meetings'
import { resetTeamGoogleCacheForTests, teamAccessToken, teamGoogleStatus } from '@/lib/team/google'
import { loadCalendarWindow } from '@/lib/admin/calendar'
import { addDays, pragueToday } from '@/lib/ws/time'

/**
 * Tým TM08 (R-214, migrace 202): schůzky s klientem z Google účtu člověka.
 * Token na člověka (jeden nepoužije token druhého, vypnutý o něj přijde),
 * team_app tabulku tokenů nečte, Kryštof vidí jen, kdo má propojeno.
 * Schůzku zakládá, posouvá a ruší jen ten člověk a jen u své zakázky;
 * Kryštofův kalendář neblokuje, admin ji nezmění (kromě výmazu GDPR).
 * Pořadí v Googlu: událost bez hostů → zápis u nás → pozvánka hostovi.
 * Migrace 202 dvakrát.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PC = 'cccccccc-0000-4000-8000-0000000000c1'
const TA = 'aaaaaaaa-0000-4000-8000-00000000ea01' // Petr z týmu
const TB = 'bbbbbbbb-0000-4000-8000-00000000eb01' // Jana z týmu
const uuid = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`
const MEET = 'https://meet.google.com/abc-defg-hij'

process.env.GOOGLE_TOKEN_KEY = randomBytes(32).toString('base64')
process.env.GOOGLE_CLIENT_ID = 'test-client'
process.env.GOOGLE_CLIENT_SECRET = 'test-secret'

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

/** Podvržený Google: zapisuje, co se volalo a s jakým tokenem. */
type GoogleCall = { method: string; url: string; auth: string | null; body: Record<string, unknown> | null }
function fakeGoogle(opts: { failPatch?: boolean; failCreate?: boolean } = {}) {
  const calls: GoogleCall[] = []
  let n = 0
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const headers = (init?.headers ?? {}) as Record<string, string>
    const raw = typeof init?.body === 'string' ? init.body : null
    let body: Record<string, unknown> | null = null
    if (raw && raw.startsWith('{')) body = JSON.parse(raw) as Record<string, unknown>
    if (url.includes('oauth2.googleapis.com/token')) {
      const refresh = new URLSearchParams(raw ?? '').get('refresh_token')
      calls.push({ method, url: 'token', auth: refresh, body: null })
      return new Response(JSON.stringify({ access_token: `access-${refresh}`, expires_in: 3600 }), { status: 200 })
    }
    calls.push({ method, url, auth: headers.Authorization ?? null, body })
    if (method === 'POST') {
      if (opts.failCreate) return new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 500 })
      n += 1
      return new Response(JSON.stringify({ id: `g${n}`, hangoutLink: MEET }), { status: 200 })
    }
    if (method === 'PATCH' && opts.failPatch) return new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 500 })
    if (method === 'DELETE') return new Response(null, { status: 204 })
    return new Response(JSON.stringify({ id: 'g1' }), { status: 200 })
  }) as typeof fetch
  return { impl, calls, api: () => calls.filter((c) => c.url !== 'token') }
}

async function connect(member: string, refresh: string) {
  await asTeam(member, 'SELECT team.save_google($1, $2, $3)', [
    `${refresh}@vizeon.cz`,
    encryptSecret(refresh),
    'openid email https://www.googleapis.com/auth/calendar.events',
  ])
}

const inDays = (d: number) => addDays(pragueToday(), d)

function meetingInput(o: Partial<{ id: string; project: string; day: string; time: string; minutes: number; guest: string | null }> = {}) {
  return {
    id: o.id ?? uuid(seq++),
    projectId: o.project ?? PA,
    title: 'Úvodní schůzka k webu',
    day: o.day ?? inDays(3),
    time: o.time ?? '10:00',
    minutes: o.minutes ?? 60,
    note: 'Projdeme texty',
    guest: o.guest === undefined ? 'anna@example.cz' : o.guest,
  }
}

const eventRow = async (id: string) =>
  (await db.query<{ starts_at: Date; organizer_member_id: string | null; invite_to: string | null; google_event_id: string | null }>(
    'SELECT starts_at, organizer_member_id::text, invite_to, google_event_id FROM calendar_events WHERE id = $1',
    [id],
  )).rows[0]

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
  const m202 = read('migrations', '202_tym_schuzky.sql')
  await db.exec(m202)
  await db.exec(m202) // idempotence

  await db.query(`INSERT INTO projects (id, client_name, company, price) VALUES ($1, 'Anna', 'Salon Anna', 25000), ($2, 'Bára', NULL, 40000), ($3, 'Cyril', NULL, 9000)`, [PA, PB, PC])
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
  resetTeamGoogleCacheForTests()
  await db.exec(`
    DELETE FROM calendar_events; DELETE FROM team.google_oauth;
    UPDATE projects SET team_member_id = NULL;
    DELETE FROM team.notifications; DELETE FROM team.audit; DELETE FROM team.members;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, status, activated_at) VALUES
      ($1, 'u-a', 'petr@example.cz', 'Petr Novák', 'active', now()),
      ($2, 'u-b', 'jana@example.cz', 'Jana Malá', 'active', now())`,
    [TA, TB],
  )
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id IN ($2, $3)', [TA, PA, PC])
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PB])
})

describe('migrace 202 a práva', () => {
  it('team_app tokeny nečte, Kryštof vidí jen kdo má propojeno; žádné peníze (D-T2)', async () => {
    await connect(TA, 'refresh-petr-0001')
    expect(await code(asTeam(TA, 'SELECT * FROM team.google_oauth'))).toBe('42501')
    expect(await code(asAdmin('SELECT member_id, email, connected_at FROM team.google_oauth'))).toBe('ok')
    expect(await code(asAdmin('SELECT refresh_token FROM team.google_oauth'))).toBe('42501')
    const rows = await db.query<{ proname: string; out: string }>(`
      SELECT p.proname, pg_get_function_result(p.oid) AS out
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'team' AND has_function_privilege('team_app', p.oid, 'EXECUTE')
    `)
    const names = rows.rows.map((r) => r.proname)
    expect(names).toEqual(expect.arrayContaining(['save_google', 'my_google', 'forget_google', 'add_meeting', 'move_meeting', 'cancel_meeting', 'my_meetings', 'add_call', 'add_work_log']))
    expect(names).not.toContain('guard_team_meeting')
    expect(names).not.toContain('forget_google_on_disable')
    for (const r of rows.rows) expect(r.out, r.proname).not.toMatch(/price|deposit|paid|invoice|amount|faktur/i)
    expect(await code(asTeam(TA, 'SELECT team.save_google($1, $2, $3)', ['x', encryptSecret('refresh-0000000001'), 'openid email']))).toBe('P0001')
  })

  it('token na člověka: Petr čte jen svůj, Jana žádný; vypnutý o token přijde', async () => {
    await connect(TA, 'refresh-petr-0001')
    expect((await asTeam(TA, 'SELECT email FROM team.my_google()')).length).toBe(1)
    expect((await asTeam(TB, 'SELECT email FROM team.my_google()')).length).toBe(0)
    who.memberId = TB
    await expect(teamAccessToken(TB, fakeGoogle().impl)).rejects.toThrow(/není propojený/)
    expect(await teamGoogleStatus(TB)).toEqual({ configured: true, connected: false })
    const g = fakeGoogle()
    expect(await teamAccessToken(TA, g.impl)).toBe('access-refresh-petr-0001')
    await db.query("UPDATE team.members SET status = 'disabled' WHERE id = $1", [TA])
    expect((await db.query('SELECT 1 FROM team.google_oauth')).rows.length).toBe(0)
  })
})

describe('schůzky', () => {
  it('pořadí v Googlu: událost bez hostů, zápis, pak pozvánka; vše tokenem Petra', async () => {
    await connect(TA, 'refresh-petr-0001')
    const g = fakeGoogle()
    const input = meetingInput()
    const res = await createTeamMeeting(TA, input, { fetchImpl: g.impl })
    expect(res).toMatchObject({ ok: true, invited: true, meetUrl: MEET })
    const api = g.api()
    expect(api.map((c) => c.method)).toEqual(['POST', 'PATCH'])
    expect(api[0].body?.attendees).toBeUndefined()
    expect(api[0].url).toContain('sendUpdates=none')
    expect(api[1].url).toContain('sendUpdates=all')
    expect(api[1].body?.attendees).toEqual([{ email: 'anna@example.cz' }])
    for (const c of api) expect(c.auth).toBe('Bearer access-refresh-petr-0001')
    const row = await eventRow(input.id)
    expect(row).toMatchObject({ organizer_member_id: TA, invite_to: 'anna@example.cz', google_event_id: 'g1' })
    const mine = await loadTeamMeetings(TA)
    expect(mine.map((m) => m.id)).toEqual([input.id])
    expect(mine[0]).toMatchObject({ projectName: 'Salon Anna', meetUrl: MEET, guest: 'anna@example.cz' })
    expect(await loadTeamMeetings(TB)).toEqual([])
  })

  it('cizí zakázka: událost v Googlu se smaže, klient nic nedostane', async () => {
    await connect(TA, 'refresh-petr-0001')
    const g = fakeGoogle()
    const res = await createTeamMeeting(TA, meetingInput({ project: PB }), { fetchImpl: g.impl })
    expect(res.ok).toBe(false)
    expect(g.api().map((c) => c.method)).toEqual(['POST', 'DELETE'])
    expect((await db.query('SELECT 1 FROM calendar_events')).rows.length).toBe(0)
  })

  it('bez propojeného Googlu nic nevznikne', async () => {
    const g = fakeGoogle()
    const res = await createTeamMeeting(TA, meetingInput(), { fetchImpl: g.impl })
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/Propojte ho v Profilu/) })
    expect(g.api()).toEqual([])
    // A ani přímo databází (bez řádku v google_oauth).
    expect(await code(asTeam(TA, 'SELECT team.add_meeting($1, $2, $3, now() + interval \'1 day\', now() + interval \'25 hours\', NULL, NULL, $4, $5)',
      [uuid(seq++), PA, 'Schůzka', 'g9', MEET]))).toBe('P0409')
  })

  it('kolize jen s vlastními schůzkami; Kryštofův kalendář neblokuje', async () => {
    await connect(TA, 'refresh-petr-0001')
    await connect(TB, 'refresh-jana-0001')
    const day = inDays(4)
    // Kryštof má v tu dobu vlastní událost.
    await db.query(`INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Kryštof', $1::timestamptz, $2::timestamptz)`, [
      new Date(`${day}T08:00:00Z`).toISOString(), new Date(`${day}T12:00:00Z`).toISOString(),
    ])
    const first = await createTeamMeeting(TA, meetingInput({ day, time: '10:00' }), { fetchImpl: fakeGoogle().impl })
    expect(first.ok).toBe(true)
    // Jana ve stejný čas taky (jiný člověk).
    const jana = await createTeamMeeting(TB, meetingInput({ project: PB, day, time: '10:00' }), { fetchImpl: fakeGoogle().impl })
    expect(jana.ok).toBe(true)
    // Petr podruhé ve stejný čas ne.
    const g = fakeGoogle()
    const again = await createTeamMeeting(TA, meetingInput({ project: PC, day, time: '10:30' }), { fetchImpl: g.impl })
    expect(again).toEqual({ ok: false, error: 'V tom čase už máte jinou schůzku.' })
    expect(g.api().map((c) => c.method)).toEqual(['POST', 'DELETE'])
    // Kryštof si přes schůzky týmu může zapsat novou událost.
    await db.query("DELETE FROM calendar_events WHERE title = 'Kryštof'")
    expect(await code(db.query(`INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Kryštof 2', $1::timestamptz, $2::timestamptz)`, [
      new Date(`${day}T08:30:00Z`).toISOString(), new Date(`${day}T09:30:00Z`).toISOString(),
    ]))).toBe('ok')
  })

  it('přesun a zrušení jen vlastní; Google selže → čas se vrátí', async () => {
    await connect(TA, 'refresh-petr-0001')
    await connect(TB, 'refresh-jana-0001')
    const input = meetingInput({ day: inDays(5), time: '09:00' })
    await createTeamMeeting(TA, input, { fetchImpl: fakeGoogle().impl })
    const before = (await eventRow(input.id)).starts_at.toISOString()

    expect((await moveTeamMeeting(TB, { id: input.id, day: inDays(6), time: '11:00', minutes: 60 }, { fetchImpl: fakeGoogle().impl })).ok).toBe(false)
    expect((await cancelTeamMeeting(TB, input.id, { fetchImpl: fakeGoogle().impl })).ok).toBe(false)

    const failing = fakeGoogle({ failPatch: true })
    const failed = await moveTeamMeeting(TA, { id: input.id, day: inDays(6), time: '11:00', minutes: 60 }, { fetchImpl: failing.impl })
    expect(failed.ok).toBe(false)
    expect((await eventRow(input.id)).starts_at.toISOString()).toBe(before)

    const g = fakeGoogle()
    expect((await moveTeamMeeting(TA, { id: input.id, day: inDays(6), time: '11:00', minutes: 30 }, { fetchImpl: g.impl })).ok).toBe(true)
    expect(g.api()[0]).toMatchObject({ method: 'PATCH' })
    expect(g.api()[0].url).toContain('sendUpdates=all')
    expect((await eventRow(input.id)).starts_at.toISOString()).not.toBe(before)

    const del = fakeGoogle()
    expect(await cancelTeamMeeting(TA, input.id, { fetchImpl: del.impl })).toEqual({ ok: true, googleFailed: false })
    expect(del.api().map((c) => c.method)).toEqual(['DELETE'])
    expect(del.api()[0].url).toContain('sendUpdates=all')
    expect(await eventRow(input.id)).toBeUndefined()
  })

  it('po přeřazení zakázky: Jana Petrovu schůzku nevidí, Petr ji vidí bez zakázky', async () => {
    await connect(TA, 'refresh-petr-0001')
    const input = meetingInput({ day: inDays(2) })
    await createTeamMeeting(TA, input, { fetchImpl: fakeGoogle().impl })
    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PA])
    const from = pragueToday()
    const to = inDays(10)
    const jana = await asTeam<{ kind: string; ref_id: string }>(TB, 'SELECT kind, ref_id::text FROM team.my_calendar($1::date, $2::date)', [from, to])
    expect(jana.filter((r) => r.kind === 'meeting')).toEqual([])
    const petr = await loadTeamMeetings(TA)
    expect(petr[0]).toMatchObject({ id: input.id, projectId: null, projectName: null })
    const cal = await asTeam<{ kind: string; title: string }>(TA, 'SELECT kind, title FROM team.my_calendar($1::date, $2::date)', [from, to])
    expect(cal.filter((r) => r.kind === 'meeting').map((r) => r.title)).toEqual(['Úvodní schůzka k webu'])
  })
})

describe('Kryštof a schůzky týmu', () => {
  it('admin schůzku týmu nepřesune ani nesmaže; výmaz GDPR projde', async () => {
    await connect(TA, 'refresh-petr-0001')
    const input = meetingInput()
    await createTeamMeeting(TA, input, { fetchImpl: fakeGoogle().impl })
    expect(await code(asAdmin("UPDATE calendar_events SET starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' WHERE id = $1", [input.id]))).toBe('42501')
    expect(await code(asAdmin('DELETE FROM calendar_events WHERE id = $1', [input.id]))).toBe('42501')
    expect(await code(asAdmin("UPDATE calendar_events SET title = 'Jiný' WHERE id = $1", [input.id]))).toBe('42501')
    expect(await code(asAdmin(
      "UPDATE calendar_events SET title = 'Schůzka se smazaným klientem', description = NULL, invite_to = NULL, google_event_id = NULL, meet_url = NULL WHERE id = $1",
      [input.id],
    ))).toBe('ok')
    expect(await eventRow(input.id)).toMatchObject({ invite_to: null, google_event_id: null })
  })

  it('v Kryštofově kalendáři se jménem člověka', async () => {
    await connect(TA, 'refresh-petr-0001')
    const input = meetingInput({ day: inDays(3) })
    await createTeamMeeting(TA, input, { fetchImpl: fakeGoogle().impl })
    const data = await loadCalendarWindow({ from: pragueToday(), to: inDays(7) })
    const ev = data.events.find((e) => e.id === input.id)
    expect(ev).toMatchObject({ organizer_member_id: TA, organizer_name: 'Petr Novák', meet_url: MEET })
  })

  it('kód: Kryštofův výpis schůzek a přiřazení nahrávek schůzky týmu vynechá, kalendář je ukáže jen ke čtení', () => {
    expect(read('lib', 'admin', 'meetings', 'service.ts')).toMatch(/organizer_member_id' IS NULL/)
    expect(read('lib', 'admin', 'meetings', 'recordings.ts').match(/organizer_member_id' IS NULL/g)?.length).toBe(2)
    const cal = read('components', 'SmartCalendar.tsx')
    expect(cal).toMatch(/!teamMember/)
    expect(cal).toMatch(/Schůzka týmu:/)
  })
})
