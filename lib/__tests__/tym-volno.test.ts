import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { setTeamDriverForTests, type TeamDriver, type TeamRow } from '@/lib/team/db'

/**
 * Tým TM08b (R-214, D-T14, migrace 206): volno pro klienty člověka z týmu
 * a konzultace z /klient u jeho zakázky, proti skutečnému Postgresu
 * (123, 144, 162, 163, 184, 195–202 a 206 dvakrát).
 *
 * Hlídá: volno je na člověka (Kryštofovo a cizí nevidí ani nesmaže, Zpět jen
 * vlastní); zakázka s člověkem, který má volno, nabídne klientovi jeho časy,
 * jinak Kryštofovy; rezervace jde do diáře člověka (událost s organizátorem,
 * bez Hovorů) a Kryštof může mít konzultaci ve stejný čas; Kryštofovo volno,
 * /p a weby dál jen jeho a schůzky týmu ho neblokují. Meet, přesun a zrušení
 * jdou v Googlu toho člověka; bez propojení potvrzení ze ZakazIQ. Člověk
 * konzultaci posune a zruší svou schůzkou, admin ji nezmění, Kryštofovi
 * nechodí připomínky ani se mu neukazuje jako jeho.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')
const M206 = read('migrations', '206_tym_volno.sql')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1' // zakázka Petra
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1' // Kryštofova zakázka téhož klienta
const TA = 'aaaaaaaa-0000-4000-8000-00000000ea01' // Petr z týmu
const TB = 'bbbbbbbb-0000-4000-8000-00000000eb01' // Jana z týmu
const MEET = 'https://meet.google.com/abc-defg-hij'

let db: PGlite

const mail = vi.fn(async (_m: unknown) => ({ ok: true as const, id: 'resend-k' }))
const notifyMock = vi.fn(async (_n: unknown) => {})

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, adminActorEmail: async () => 'admin@example.cz' }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: async () => true }))
vi.mock('@/lib/notifications', () => ({ createNotification: (n: unknown) => notifyMock(n) }))
vi.mock('@/lib/admin/vizeon-mail', () => ({ sendVizeonMail: (m: unknown) => mail(m), vizeonMailConfigured: () => true }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { encryptSecret } from '@/lib/admin/google/crypto'
import { finishConsultationBooking, finishConsultationCancel, finishConsultationMove, consultationTeamMember } from '@/lib/admin/consultations'
import { resetTeamGoogleCacheForTests } from '@/lib/team/google'
import { addTeamAvailability, loadTeamAvailability, removeTeamAvailability, restoreTeamAvailability } from '@/lib/team/availability'
import { availabilitySchema } from '@/lib/team/availability-model'
import { cancelTeamMeeting, moveTeamMeeting } from '@/lib/team/meetings'
import { processUpcomingReminders } from '@/lib/admin/upcoming-reminders'
import { loadCalendarWindow } from '@/lib/admin/calendar'
import { addDays, pragueToday, pragueToUtc } from '@/lib/ws/time'

const DAY = addDays(pragueToday(), 3)
const at = (h: number, m = 0) => pragueToUtc(DAY, h * 60 + m).toISOString()
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

async function asRole<T = Record<string, unknown>>(role: string, setup: [string, string] | null, text: string, params: unknown[] = []): Promise<T[]> {
  await db.exec('BEGIN')
  try {
    await db.exec(`SET LOCAL ROLE ${role}`)
    if (setup) await db.query('SELECT set_config($1, $2, true)', setup)
    const res = await db.query<T>(text, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}
const asTeam = <T = Record<string, unknown>>(m: string, t: string, p: unknown[] = []) => asRole<T>('team_app', ['app.member_id', m], t, p)
const asClient = <T = Record<string, unknown>>(t: string, p: unknown[] = []) => asRole<T>('portal_app', ['app.client_id', A], t, p)
const asAdmin = <T = Record<string, unknown>>(t: string, p: unknown[] = []) => asRole<T>('admin_app', null, t, p)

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

/** Podvržený Google: zapisuje volání a token (access-<obnovovací token>). */
type GoogleCall = { method: string; url: string; auth: string | null; body: Record<string, unknown> | null }
function fakeGoogle() {
  const calls: GoogleCall[] = []
  let n = 0
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const headers = (init?.headers ?? {}) as Record<string, string>
    const raw = typeof init?.body === 'string' ? init.body : null
    if (url.includes('oauth2.googleapis.com/token')) {
      const refresh = new URLSearchParams(raw ?? '').get('refresh_token')
      return new Response(JSON.stringify({ access_token: `access-${refresh}`, expires_in: 3600 }), { status: 200 })
    }
    calls.push({ method, url, auth: headers.Authorization ?? null, body: raw?.startsWith('{') ? (JSON.parse(raw) as Record<string, unknown>) : null })
    if (method === 'POST') {
      n += 1
      return new Response(JSON.stringify({ id: `g${n}`, hangoutLink: MEET }), { status: 200 })
    }
    if (method === 'DELETE') return new Response(null, { status: 204 })
    return new Response(JSON.stringify({ id: 'g1' }), { status: 200 })
  }) as typeof fetch
  return { impl, calls }
}

async function connect(member: string, refresh: string) {
  await asTeam(member, 'SELECT team.save_google($1, $2, $3)', [
    `${refresh}@vizeon.cz`,
    encryptSecret(refresh),
    'openid email https://www.googleapis.com/auth/calendar.events',
  ])
}

async function addFree(member: string, from = '09:00', to = '12:00', slot = 30, repeat = false) {
  const input = availabilitySchema.parse({ day: DAY, from, to, slotMinutes: slot, repeat, until: null })
  const res = await addTeamAvailability(member, input)
  if (!res.ok) throw new Error(res.error)
  return res.id
}

async function kristofFree(from = '13:00', to = '16:00') {
  await db.query(
    `INSERT INTO client_availability (day, start_time, end_time, slot_minutes) VALUES ($1::date, $2::time, $3::time, 30)`,
    [DAY, from, to],
  )
}

const slotsFor = async (project: string) =>
  (await asClient<{ starts_at: Date }>(`SELECT starts_at FROM portal.free_consultation_slots_for($1, now(), now() + interval '30 days')`, [project]))
    .map((r) => new Date(r.starts_at).toISOString())

async function book(project: string, startsAt: string, topic = 'Projít návrh webu') {
  const [{ id }] = await asClient<{ id: string }>('SELECT portal.book_consultation($1, $2, $3, $4) AS id', [project, MA, startsAt, topic])
  const ev = await db.query<{ id: string }>('SELECT id::text FROM calendar_events WHERE consultation_slot_id = $1', [id])
  return { slot: id, event: ev.rows[0]?.id }
}

beforeAll(async () => {
  vi.stubEnv('GOOGLE_TOKEN_KEY', randomBytes(32).toString('base64'))
  vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client')
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-secret')
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://www.zakaziq.cz')
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app NOLOGIN; CREATE ROLE team_app NOLOGIN; CREATE ROLE portal_app NOLOGIN;
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text, client_phone text,
      company text, service_type text, closed_at timestamptz, paid boolean NOT NULL DEFAULT false, deposit_amount numeric,
      description text, focus text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE client_feedback (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, nps integer NOT NULL, content text, created_at timestamptz DEFAULT now());
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text, phone text, source text,
      merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO admin_settings (id) VALUES (true);
  `)
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await preparePortalMoneyTables(db)
  await prepareConsultationTables(db)
  await db.exec(`
    ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS estimated_value numeric;
    CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_lead_id_key ON calendar_events (lead_id) WHERE lead_id IS NOT NULL;
  `)
  for (const m of [
    '096_portal_requests_messages', '113_portal_supabase_auth', '121_sluzby_a_etapy', '122_portal_penize_faktury',
    '123_konzultace_z_volna', '124_chat_s_klientem', '125_prehled_klienta', '126_poptavky_z_webu', '144_konzultace_vratit',
    '146_portal_prihlaseni_emailem', '114_hovory_od_asistenta', '128_schuzky_pripominky', '157_ucast_na_schuzce',
    '158_fronta_odkladu', '159_zruseni_schuzky', '162_schuzky_hoste', '163_konzultace_schuzky', '184_kalendar_druh_terminu',
  ]) await db.exec(read('migrations', `${m}.sql`))
  await preparePortalStudio(db)
  for (const m of ['195_tym', '196_tym_zakazky', '197_tym_chat', '198_tym_ukoly', '199_tym_prace', '200_tym_prehled', '201_tym_hovory', '202_tym_schuzky', '203_tym_statistiky']) {
    await db.exec(read('migrations', `${m}.sql`))
  }
  await db.exec(M206)
  await db.exec(M206) // idempotence
  for (const file of ['portal-grants.sql', 'team-grants.sql']) {
    for (const stmt of read('scripts', file).split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
      await db.exec(stmt)
    }
  }
  await db.exec(`
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO admin_app;
    GRANT SELECT, INSERT ON team.notifications TO admin_app;
  `)

  await db.query(`INSERT INTO projects (id, client_name, client_email) VALUES ($1, 'Salon Anna', 'zakazka@example.cz'), ($2, 'Salon Anna', 'zakazka@example.cz')`, [PA, PB])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A')", [A])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [A, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES ($1, $2, 'sb-a', 'jana.klientka@example.cz', 'Jana Klientka', 'owner')`,
    [MA, A],
  )
  setAdminDbForTests(pgliteAdminDriver(db))
  setTeamDriverForTests(teamDriver)
}, 120_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setTeamDriverForTests(null)
  vi.unstubAllEnvs()
  await db.close()
})

beforeEach(async () => {
  mail.mockClear()
  notifyMock.mockClear()
  resetTeamGoogleCacheForTests()
  await db.exec(`
    DELETE FROM meeting_reminders; DELETE FROM meeting_guests; DELETE FROM client_leads; DELETE FROM calendar_events;
    DELETE FROM consultation_slots; DELETE FROM consultation_cancellations; DELETE FROM client_availability;
    DELETE FROM team.google_oauth; UPDATE projects SET team_member_id = NULL;
    DELETE FROM team.notifications; DELETE FROM team.audit; DELETE FROM team.members;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, status, activated_at) VALUES
      ($1, 'u-a', 'petr@example.cz', 'Petr Novák', 'active', now()),
      ($2, 'u-b', 'jana@example.cz', 'Jana Malá', 'active', now())`,
    [TA, TB],
  )
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TA, PA])
})

describe('volno člověka z týmu', () => {
  it('jen vlastní: přidat, smazat den i celé, Zpět; cizí ani Kryštofovo nevidí ani nesmaže', async () => {
    await kristofFree()
    const id = await addFree(TA, '09:00', '12:00', 30, true)
    expect((await loadTeamAvailability(TA, DAY, DAY))?.map((a) => a.id)).toEqual([id])
    expect(await loadTeamAvailability(TB, DAY, DAY)).toEqual([])

    // Admin kreslí jen Kryštofovo volno.
    const kr = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM client_availability_occurrences($1::date, $1::date)', [DAY])
    expect(kr.rows[0].n).toBe(1)

    expect((await removeTeamAvailability(TB, id, null)).ok).toBe(false)
    const day = await removeTeamAvailability(TA, id, DAY)
    expect(day.ok && day.snapshot.kind).toBe('skip')
    expect(await loadTeamAvailability(TA, DAY, DAY)).toEqual([])
    if (!day.ok) throw new Error()
    expect((await restoreTeamAvailability(TA, day.snapshot)).ok).toBe(true)
    expect((await loadTeamAvailability(TA, DAY, DAY))?.length).toBe(1)

    const all = await removeTeamAvailability(TA, id, null)
    if (!all.ok) throw new Error(all.error)
    expect((await restoreTeamAvailability(TB, all.snapshot)).ok).toBe(false)
    expect((await restoreTeamAvailability(TA, all.snapshot)).ok).toBe(true)
    expect((await restoreTeamAvailability(TA, all.snapshot)).ok).toBe(false) // jen jednou

    expect(await code(asTeam(TA, 'SELECT team.add_availability($1::date, $2::time, $3::time, 25, false, NULL)', [DAY, '09:00', '10:00']))).toBe('P0001')
    expect(await code(asTeam(TA, 'SELECT * FROM client_availability'))).toBe('42501')
  })

  it('klient u zakázky Petra vidí jeho časy, jinde Kryštofovy; bez volna nebo vypnutý Petr = Kryštof', async () => {
    await kristofFree('13:00', '14:00')
    expect(await slotsFor(PA)).toEqual([at(13), at(13, 30)])
    await addFree(TA, '09:00', '10:00')
    expect(await slotsFor(PA)).toEqual([at(9), at(9, 30)])
    expect(await slotsFor(PB)).toEqual([at(13), at(13, 30)])
    const team = await asClient<{ project_id: string }>(`SELECT DISTINCT project_id::text FROM portal.team_consultation_slots(now(), now() + interval '30 days')`)
    expect(team.map((r) => r.project_id)).toEqual([PA])
    // /p, weby a dosavadní funkce dál jen Kryštofovo.
    const old = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM consultation_free_slots(now(), now() + interval '30 days')`)
    expect(old.rows[0].n).toBe(2)

    await db.query("UPDATE team.members SET status = 'disabled', disabled_at = now() WHERE id = $1", [TA])
    expect(await slotsFor(PA)).toEqual([at(13), at(13, 30)])
    // Cizí zakázka: nenalezeno.
    expect(await code(asClient(`SELECT * FROM portal.free_consultation_slots_for(gen_random_uuid(), now(), now() + interval '1 day')`))).toBe('P0002')
  })

  it('rezervace jde do diáře Petra (bez Hovorů), Kryštof může mít konzultaci ve stejný čas; schůzky týmu Kryštofa neblokují', async () => {
    await kristofFree('09:00', '10:00')
    await addFree(TA, '09:00', '10:00')
    const petr = await book(PA, at(9))
    const slot = await db.query<{ team_member_id: string }>('SELECT team_member_id::text FROM consultation_slots WHERE id = $1', [petr.slot])
    expect(slot.rows[0].team_member_id).toBe(TA)
    const ev = await db.query<{ organizer_member_id: string; invite_to: string; lead_id: string | null }>(
      'SELECT organizer_member_id::text, invite_to, lead_id::text FROM calendar_events WHERE id = $1',
      [petr.event],
    )
    expect(ev.rows[0]).toMatchObject({ organizer_member_id: TA, invite_to: 'jana.klientka@example.cz', lead_id: null })
    expect((await db.query('SELECT 1 FROM client_leads')).rows.length).toBe(0)

    // Kryštofova konzultace ve stejný čas u jiné zakázky projde.
    const kr = await book(PB, at(9))
    expect(kr.slot).toBeTruthy()
    // Petrův čas je obsazený: druhá rezervace na 9:00 u jeho zakázky ne.
    expect(await code(book(PA, at(9)))).toBe('23P01')
    // Petrova konzultace v Kryštofových volných časech nechybí a naopak.
    expect(await slotsFor(PA)).toEqual([at(9, 30)])
    expect(await slotsFor(PB)).toEqual([at(9, 30)])
  })
})

describe('Meet, přesun a zrušení v Googlu člověka', () => {
  it('Meet z Petrova účtu, pozvánka od Googlu, žádný e-mail ze ZakazIQ; zvonek Petrovi i Kryštofovi', async () => {
    await connect(TA, 'refresh-petr-0001')
    await addFree(TA)
    const { slot, event } = await book(PA, at(10))
    const g = fakeGoogle()
    await finishConsultationBooking(slot, {}, { teamFetch: g.impl, googleReady: () => true })

    expect(g.calls.map((c) => c.method)).toEqual(['POST', 'PATCH'])
    expect(g.calls.every((c) => c.auth === 'Bearer access-refresh-petr-0001')).toBe(true)
    expect(JSON.stringify(g.calls[1].body)).toContain('jana.klientka@example.cz')
    const ev = await db.query<{ meet_url: string; google_event_id: string }>('SELECT meet_url, google_event_id FROM calendar_events WHERE id = $1', [event])
    expect(ev.rows[0]).toEqual({ meet_url: MEET, google_event_id: 'g1' })
    const s = await db.query<{ meet_status: string; meeting_link: string; confirmation_sent_at: Date | null }>(
      'SELECT meet_status, meeting_link, confirmation_sent_at FROM consultation_slots WHERE id = $1',
      [slot],
    )
    expect(s.rows[0]).toMatchObject({ meet_status: 'ready', meeting_link: MEET })
    expect(s.rows[0].confirmation_sent_at).not.toBeNull()
    expect(mail).not.toHaveBeenCalled()
    const bell = await db.query<{ type: string; link: string }>('SELECT type, link FROM team.notifications WHERE member_id = $1', [TA])
    expect(bell.rows).toEqual([{ type: 'consultation_booked', link: '/tym/kalendar' }])
    expect(JSON.stringify(notifyMock.mock.calls[0][0])).toContain('Petr Novák')
    // Klient vidí odkaz v prostoru.
    const pc = await asClient<{ meet_url: string }>('SELECT meet_url FROM portal.consultations WHERE id = $1', [slot])
    expect(pc[0].meet_url).toBe(MEET)
  })

  it('bez propojeného Googlu: konzultace platí, potvrzení ze ZakazIQ bez odkazu, upozornění oběma', async () => {
    await addFree(TA)
    const { slot } = await book(PA, at(10))
    await finishConsultationBooking(slot, {}, { teamFetch: fakeGoogle().impl, googleReady: () => true })
    const s = await db.query<{ meet_status: string }>('SELECT meet_status FROM consultation_slots WHERE id = $1', [slot])
    expect(s.rows[0].meet_status).toBe('failed')
    expect(mail).toHaveBeenCalledTimes(1)
    expect((mail.mock.calls[0][0] as { to: string }).to).toBe('jana.klientka@example.cz')
    const bell = await db.query<{ type: string }>('SELECT type FROM team.notifications WHERE member_id = $1 ORDER BY created_at', [TA])
    expect(bell.rows.map((r) => r.type)).toEqual(['consultation_meet_failed', 'consultation_booked'])
  })

  it('klient přesune a zruší: Google Petra s oznámením hostovi, ZakazIQ nic nepíše', async () => {
    await connect(TA, 'refresh-petr-0001')
    await addFree(TA)
    const { slot, event } = await book(PA, at(10))
    const g = fakeGoogle()
    const deps = { teamFetch: g.impl, googleReady: () => true }
    await finishConsultationBooking(slot, {}, deps)

    const [moved] = await asClient<{ google_event_id: string; minutes: number }>('SELECT * FROM portal.move_consultation($1, $2, $3)', [slot, MA, at(11)])
    expect(moved.google_event_id).toBe('g1')
    await finishConsultationMove(slot, { googleEventId: moved.google_event_id, minutes: moved.minutes }, deps)
    const patch = g.calls.at(-1)!
    expect(patch.method).toBe('PATCH')
    expect(patch.url).toContain('sendUpdates=all')
    expect(patch.auth).toBe('Bearer access-refresh-petr-0001')
    const ev = await db.query<{ starts_at: Date }>('SELECT starts_at FROM calendar_events WHERE id = $1', [event])
    expect(new Date(ev.rows[0].starts_at).toISOString()).toBe(at(11))
    expect(mail).not.toHaveBeenCalled()

    expect(await consultationTeamMember(slot)).toBe(TA)
    const [c] = await asClient<{ g: string }>('SELECT portal.cancel_consultation($1, $2) AS g', [slot, MA])
    await finishConsultationCancel({ googleEventId: c.g, projectId: PA, clientName: 'Salon Anna', startsAt: at(11), teamMemberId: TA }, deps)
    const del = g.calls.at(-1)!
    expect(del.method).toBe('DELETE')
    expect(del.auth).toBe('Bearer access-refresh-petr-0001')
    const types = await db.query<{ type: string }>('SELECT type FROM team.notifications WHERE member_id = $1 ORDER BY created_at', [TA])
    expect(types.rows.map((r) => r.type)).toEqual(['consultation_booked', 'consultation_moved', 'consultation_cancelled'])
  })

  it('Petr konzultaci posune a zruší svou schůzkou; rezervace i prostor klienta jdou s ní', async () => {
    await connect(TA, 'refresh-petr-0001')
    await addFree(TA)
    const { slot, event } = await book(PA, at(10))
    const g = fakeGoogle()
    await finishConsultationBooking(slot, {}, { teamFetch: g.impl, googleReady: () => true })

    const res = await moveTeamMeeting(TA, { id: event, day: DAY, time: '15:00', minutes: 30 }, { fetchImpl: g.impl })
    expect(res.ok).toBe(true)
    const s = await db.query<{ scheduled_at: Date }>('SELECT scheduled_at FROM consultation_slots WHERE id = $1', [slot])
    expect(new Date(s.rows[0].scheduled_at).toISOString()).toBe(at(15))
    const pc = await asClient<{ starts_at: Date }>('SELECT starts_at FROM portal.consultations WHERE id = $1', [slot])
    expect(new Date(pc[0].starts_at).toISOString()).toBe(at(15))
    expect((await moveTeamMeeting(TA, { id: event, day: DAY, time: '15:00', minutes: 240 }, { fetchImpl: g.impl })).ok).toBe(false)

    expect((await cancelTeamMeeting(TA, event, { fetchImpl: g.impl })).ok).toBe(true)
    expect((await db.query('SELECT 1 FROM consultation_slots WHERE id = $1', [slot])).rows.length).toBe(0)
    expect((await asClient('SELECT 1 FROM portal.consultations WHERE id = $1', [slot])).length).toBe(0)
  })
})

describe('Kryštof', () => {
  it('konzultaci týmu nezmění, nemá ji v seznamu konzultací a nechodí mu k ní připomínky', async () => {
    await connect(TA, 'refresh-petr-0001')
    await addFree(TA)
    const { slot, event } = await book(PA, at(10))
    await finishConsultationBooking(slot, {}, { teamFetch: fakeGoogle().impl, googleReady: () => true })

    expect(await code(asAdmin('SELECT * FROM admin_consultation_move($1, $2)', [slot, at(11)]))).toBe('42501')
    // Host smí admin z události sundat (pozvánka neodešla), čas ne.
    expect(await code(asAdmin('UPDATE calendar_events SET invite_to = NULL WHERE id = $1', [event]))).toBe('ok')

    const win = await loadCalendarWindow({ from: DAY, to: DAY })
    expect(win.consultations.map((c: { id: string }) => c.id)).not.toContain(slot)

    await db.query("UPDATE consultation_slots SET scheduled_at = now() + interval '21 hours' WHERE id = $1", [slot])
    await processUpcomingReminders()
    const r = await db.query<{ reminder_day_before_sent: boolean }>('SELECT reminder_day_before_sent FROM consultation_slots WHERE id = $1', [slot])
    expect(r.rows[0].reminder_day_before_sent).toBe(false)
  })
})
