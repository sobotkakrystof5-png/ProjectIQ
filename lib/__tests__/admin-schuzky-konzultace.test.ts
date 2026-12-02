import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'

/**
 * Konzultace z klientského prostoru jako normální schůzka (R-177, D-S5, SC04)
 * proti skutečnému Postgresu: migrace 123 a 144 (konzultace), 162 (hosté)
 * a 163 (konzultace ve službě schůzek) dvakrát po sobě.
 *
 * Hlídá: rezervace klientem udělá ze zrcadlové události schůzku s hostem,
 * pozvánkou s `.ics` a odkazem na účast a připomínkami z `meeting_reminders`;
 * starý systém připomínek ji přeskočí, nic nepřijde dvakrát. Admin konzultaci
 * posune (i do 24 h, kam klient nesmí) a zruší; klient dostane zprávu a změnu
 * vidí v prostoru, kontakt v Hovorech zůstane. Konzultace z doby před SC04 se
 * převezme jednou a bez dvojích připomínek.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')
const M163 = read('migrations', '163_konzultace_schuzky.sql')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const MEET = 'https://meet.google.com/kon-zult-ace'

let db: PGlite

const createMeet = vi.fn(async (_i: { title: string; description: string; startsAt: string; endsAt: string }) => ({
  googleEventId: 'g-kons',
  meetUrl: MEET,
}))
const moveMeet = vi.fn(async (_id: string, _t: { startsAt: string; endsAt: string }) => {})
const deleteMeet = vi.fn(async (_id: string) => {})
const mail = vi.fn(async (_m: unknown) => ({ ok: true as const, id: 'resend-k' }))
const branded = vi.fn(async (_m: { to: string; subject: string }) => true)
const notifyMock = vi.fn(async (_n: unknown) => {})
const afterCallbacks: (() => unknown)[] = []

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, adminActorEmail: async () => 'admin@example.cz' }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/server', () => ({ after: (cb: () => unknown) => void afterCallbacks.push(cb) }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: (m: { to: string; subject: string }) => branded(m) }))
vi.mock('@/lib/notifications', () => ({ createNotification: (n: unknown) => notifyMock(n) }))
vi.mock('@/lib/lead-origins', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/lead-origins')>()),
  adminEmail: () => 'admin@example.cz',
}))
vi.mock('@/lib/admin/vizeon-mail', () => ({ sendVizeonMail: (m: unknown) => mail(m), vizeonMailConfigured: () => true }))
vi.mock('@/lib/admin/sms', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/sms')>()),
  sendSms: async () => ({ ok: true as const, id: null }),
}))
vi.mock('@/lib/admin/google/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/google/calendar')>()),
  createMeetEvent: (i: { title: string; description: string; startsAt: string; endsAt: string }) => createMeet(i),
  moveGoogleEvent: (id: string, t: { startsAt: string; endsAt: string }) => moveMeet(id, t),
  deleteGoogleEvent: (id: string) => deleteMeet(id),
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { finishConsultationBooking, finishConsultationCancel, finishConsultationMove } from '@/lib/admin/consultations'
import { adoptLegacyConsultations, cancelMeeting, moveMeeting, restoreMeeting } from '@/lib/admin/meetings'
import { processDueDeferredJobs } from '@/lib/admin/deferred-jobs'
import { processDueReminders } from '@/lib/admin/meeting-reminders'
import { processUpcomingReminders } from '@/lib/admin/upcoming-reminders'
import { addIsoDays, getPragueTodayISO, pragueWallClockToISO } from '@/lib/prague-time'
import { loadCalendarWindow } from '@/lib/admin/calendar'
import { loadTodayData } from '@/lib/admin-today-queries'
import { deleteCalendarEvent, moveCalendarEvent, restoreCalendarEvent } from '@/app/calendar-actions'

const DAY = addIsoDays(getPragueTodayISO(), 3)
const [Y, M, D] = DAY.split('-').map(Number)
const at = (h: number, m = 0) => pragueWallClockToISO(Y, M, D, h, m)
const deps = { createMeet, deleteMeet, moveMeet, notify: notifyMock, googleReady: () => true }

async function asClient<T = Record<string, unknown>>(sqlText: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE portal_app')
    await db.query("SELECT set_config('app.client_id', $1, true)", [A])
    const res = await db.query<T>(sqlText, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

async function book(startsAt = at(14), topic = 'Projít návrh webu'): Promise<{ slot: string; event: string }> {
  const [{ id }] = await asClient<{ id: string }>('SELECT portal.book_consultation($1, $2, $3, $4) AS id', [PA, MA, startsAt, topic])
  const ev = await db.query<{ id: string }>('SELECT id::text FROM calendar_events WHERE consultation_slot_id = $1', [id])
  return { slot: id, event: ev.rows[0].id }
}

/** Jako by uplynul odklad na „Zpět" a spouštěč vzal frontu. */
async function deliverDeferred() {
  await db.exec(`
    UPDATE admin_deferred SET send_after = now() - interval '1 minute' WHERE status = 'pending';
    UPDATE meeting_guests SET invite_send_after = now() - interval '1 minute' WHERE invite_status = 'pending';
  `)
  await processDueDeferredJobs()
}

type Mail = { to: string; subject: string; text: string; attachments?: { filename: string }[] }
const mails = () => mail.mock.calls.map((c) => c[0] as Mail)

beforeAll(async () => {
  vi.stubEnv('GOOGLE_TOKEN_KEY', randomBytes(32).toString('base64'))
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://www.zakaziq.cz')
  db = new PGlite()
  await db.exec(`
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      description text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE client_feedback (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, nps integer NOT NULL, content text, created_at timestamptz DEFAULT now());
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      display_name text NOT NULL, company text, email text, phone text, source text,
      merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
      last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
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
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS service_type text;
    CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_lead_id_key ON calendar_events (lead_id) WHERE lead_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS client_leads_calendar_event_id_key ON client_leads (calendar_event_id) WHERE calendar_event_id IS NOT NULL;
  `)
  for (let i = 0; i < 2; i++) {
    for (const m of [
      '095_portal_schema.sql', '096_portal_requests_messages.sql', '113_portal_supabase_auth.sql', '121_sluzby_a_etapy.sql',
      '122_portal_penize_faktury.sql', '123_konzultace_z_volna.sql', '124_chat_s_klientem.sql', '125_prehled_klienta.sql',
      '126_poptavky_z_webu.sql', '144_konzultace_vratit.sql', '146_portal_prihlaseni_emailem.sql',
    ]) await db.exec(read('migrations', m))
  }
  for (const m of [
    '114_hovory_od_asistenta.sql', '128_schuzky_pripominky.sql', '157_ucast_na_schuzce.sql',
    '158_fronta_odkladu.sql', '159_zruseni_schuzky.sql', '162_schuzky_hoste.sql',
  ]) await db.exec(read('migrations', m))
  await db.exec(M163)
  await db.exec(M163) // idempotence

  await db.exec('CREATE ROLE portal_app NOLOGIN')
  await preparePortalStudio(db)
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }

  await db.query(`INSERT INTO projects (id, client_name, client_email) VALUES ($1, 'Firma A', 'zakazka-a@example.cz')`, [PA])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A')", [A])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES ($1, $2, 'sb-a', 'jana@example.cz', 'Jana Nováková', 'owner')`,
    [MA, A],
  )
  setAdminDbForTests(pgliteAdminDriver(db))
}, 90_000)

afterAll(async () => {
  setAdminDbForTests(null)
  vi.unstubAllEnvs()
  await db.close()
})

beforeEach(async () => {
  for (const f of [createMeet, moveMeet, deleteMeet, mail, branded, notifyMock]) f.mockClear()
  afterCallbacks.length = 0
  await db.exec(`
    DELETE FROM admin_deferred; DELETE FROM meeting_reminders; DELETE FROM meeting_guests;
    DELETE FROM client_leads; DELETE FROM calendar_events; DELETE FROM consultation_slots;
    DELETE FROM consultation_cancellations; DELETE FROM client_availability; DELETE FROM contacts;
    UPDATE projects SET contact_id = NULL;
  `)
  await db.query(
    `INSERT INTO client_availability (day, start_time, end_time, slot_minutes) VALUES ($1::date, '14:00', '16:00', 30)`,
    [DAY],
  )
})

describe('rezervace klientem', () => {
  it('z události udělá schůzku s hostem, pozvánkou s .ics a účastí; podruhé nic nezopakuje', async () => {
    const { slot, event } = await book()
    await finishConsultationBooking(slot, {}, deps)
    await finishConsultationBooking(slot, { notify: false }, deps) // denní pojistka

    expect(createMeet).toHaveBeenCalledTimes(1)
    const ev = (await db.query<Record<string, unknown>>(
      `SELECT meet_url, google_event_id, source, reminders_on, invite_subject FROM calendar_events WHERE id = $1`, [event],
    )).rows[0]
    expect(ev).toMatchObject({ meet_url: MEET, google_event_id: 'g-kons', source: 'prostor', reminders_on: true })
    expect(String(ev.invite_subject)).toContain('Konzultace')

    const guests = (await db.query<{ email: string; name: string; invite_status: string; token: string | null }>(
      `SELECT email, name, invite_status, attendance_token::text AS token FROM meeting_guests WHERE event_id = $1`, [event],
    )).rows
    expect(guests).toEqual([{ email: 'jana@example.cz', name: 'Jana Nováková', invite_status: 'pending', token: expect.any(String) }])

    const s = (await db.query<{ meeting_link: string; meet_status: string; confirmation_sent_at: Date | null }>(
      'SELECT meeting_link, meet_status, confirmation_sent_at FROM consultation_slots WHERE id = $1', [slot],
    )).rows[0]
    expect(s).toMatchObject({ meeting_link: MEET, meet_status: 'ready' })
    expect(s.confirmation_sent_at).not.toBeNull()
    const portal = await asClient<{ meet_url: string }>('SELECT meet_url FROM portal.consultations WHERE id = $1', [slot])
    expect(portal[0].meet_url).toBe(MEET)

    // Pozvánka odejde až po odkladu, jednou, s .ics a odkazem na účast; staré potvrzení ne.
    expect(mail).not.toHaveBeenCalled()
    await deliverDeferred()
    await deliverDeferred()
    expect(mails()).toHaveLength(1)
    const [invite] = mails()
    expect(invite.to).toBe('jana@example.cz')
    expect(invite.text).toContain(MEET)
    expect(invite.text).toContain(`/schuzka/${guests[0].token}`)
    expect(invite.text).toContain(`https://www.zakaziq.cz/klient/projekt/${PA}`)
    expect(invite.text).toContain('Projít návrh webu')
    expect(invite.attachments?.map((a) => a.filename)).toEqual(['schuzka.ics'])
    expect(notifyMock.mock.calls.map((c) => (c[0] as { type: string }).type)).toEqual(['consultation_booked'])

    // Připomínky na hosta: den předem a hodinu předem e-mailem (bez telefonu bez SMS).
    const reminders = (await db.query<{ kind: string; channel: string }>(
      `SELECT kind, channel FROM meeting_reminders WHERE event_id = $1 AND kind <> 'changed' ORDER BY kind`, [event],
    )).rows
    expect(reminders).toEqual([{ kind: 'h1', channel: 'email' }, { kind: 'h24', channel: 'email' }])
  })

  it('kontakt v Hovorech: použije otevřený kontakt zakázky, typ schůzka', async () => {
    const contact = (await db.query<{ id: string }>(
      `INSERT INTO contacts (display_name, email) VALUES ('Firma A', 'zakazka-a@example.cz') RETURNING id::text`,
    )).rows[0].id
    await db.query('UPDATE projects SET contact_id = $1 WHERE id = $2', [contact, PA])
    const lead = (await db.query<{ id: string }>(
      `INSERT INTO client_leads (company_name, lead_status, contact_id, next_action) VALUES ('Firma A', 'warm', $1, 'Zavolat') RETURNING id::text`,
      [contact],
    )).rows[0].id
    const { event } = await book()
    const leads = (await db.query<{ id: string; next_action_type: string; calendar_event_id: string; lead_status: string }>(
      'SELECT id::text, next_action_type, calendar_event_id::text, lead_status FROM client_leads',
    )).rows
    expect(leads).toEqual([{ id: lead, next_action_type: 'meeting', calendar_event_id: event, lead_status: 'warm' }])
    const ev = (await db.query<{ lead_id: string; contact_id: string }>('SELECT lead_id::text, contact_id::text FROM calendar_events WHERE id = $1', [event])).rows[0]
    expect(ev).toEqual({ lead_id: lead, contact_id: contact })
  })

  it('odkaz /p s Meetem: host je e-mail zakázky, ne adresa z formuláře', async () => {
    const res = await db.query<{ id: string }>(
      `SELECT consultation_book($1, $2, 'meet', NULL, 'Dotaz', 'cizi@example.cz', NULL, 'odkaz', NULL)::text AS id`, [PA, at(15)],
    )
    await finishConsultationBooking(res.rows[0].id, {}, deps)
    const emails = (await db.query<{ email: string }>('SELECT email FROM meeting_guests')).rows.map((r) => r.email)
    expect(emails).toEqual(['zakazka-a@example.cz'])
  })

  it('Meet se nepovede: rezervace platí, staré potvrzení bez odkazu, upozornění', async () => {
    const { slot, event } = await book()
    await finishConsultationBooking(slot, { notify: false }, {
      ...deps,
      createMeet: vi.fn(async () => { throw new Error('Google 500') }),
    })
    expect((await db.query('SELECT 1 FROM meeting_guests WHERE event_id = $1', [event])).rows).toHaveLength(0)
    expect(notifyMock.mock.calls.map((c) => (c[0] as { type: string }).type)).toEqual(['consultation_meet_failed'])
    expect(mails()[0].text).toContain('Odkaz na Google Meet vám pošlu ještě před začátkem.')
  })
})

describe('připomínky bez dvojích zpráv', () => {
  it('konzultace se schůzkou je jen v meeting_reminders; starý systém ji přeskočí', async () => {
    const { slot, event } = await book()
    await finishConsultationBooking(slot, { notify: false }, deps)
    // Admin ji posune na zítřek (klient by nesměl) — do okna „den předem" starého systému.
    const soon = new Date(Date.now() + 22 * 3_600_000)
    soon.setUTCSeconds(0, 0)
    expect(await moveMeeting(event, { startsAt: soon.toISOString() })).toMatchObject({ ok: true })
    const upcoming = await processUpcomingReminders()
    expect(upcoming.day_before).toBe(0)
    expect(branded.mock.calls.filter(([m]) => m.to === 'jana@example.cz')).toHaveLength(0)
    const h24 = (await db.query<{ status: string }>(`SELECT status FROM meeting_reminders WHERE event_id = $1 AND kind = 'h24'`, [event])).rows
    expect(h24).toEqual([{ status: 'skipped' }])
  })

  it('konzultace z doby před SC04 se převezme jednou; co poslal starý systém, se přeskočí', async () => {
    const start = new Date(Date.now() + 22 * 3_600_000)
    start.setUTCSeconds(0, 0)
    const slot = (await db.query<{ id: string }>(
      `INSERT INTO consultation_slots (project_id, scheduled_at, channel, client_wish, booked_via, portal_member_id, duration_minutes,
                                       meet_status, meeting_link, confirmation_sent_at, reminder_day_before_sent)
       VALUES ($1, $2, 'meet', 'Stará', 'prostor', $3, 30, 'ready', $4, now(), true) RETURNING id::text`,
      [PA, start.toISOString(), MA, MEET],
    )).rows[0].id
    await db.query('SELECT admin_slot_ensure_event($1)', [slot])
    await db.query(`UPDATE calendar_events SET meet_url = $1, google_event_id = 'g-old' WHERE consultation_slot_id = $2`, [MEET, slot])

    expect(await adoptLegacyConsultations()).toBe(1)
    expect(await adoptLegacyConsultations()).toBe(0)
    const g = (await db.query<{ email: string; invite_status: string }>('SELECT email, invite_status FROM meeting_guests')).rows
    expect(g).toEqual([{ email: 'jana@example.cz', invite_status: 'sent' }])
    const pending = (await db.query<{ kind: string }>(`SELECT kind FROM meeting_reminders WHERE status = 'pending' ORDER BY kind`)).rows
    expect(pending.map((r) => r.kind)).toEqual(['h1'])
    const upcoming = await processUpcomingReminders()
    // Klientovi starý systém nic nepošle; Kryštof má dál připomínku z Hovorů.
    expect(upcoming.day_before).toBe(0)
    expect(branded.mock.calls.map(([m]) => m.to)).toEqual(['admin@example.cz'])
  })
})

describe('admin konzultaci posune a zruší', () => {
  async function bookedAndInvited() {
    const b = await book()
    await finishConsultationBooking(b.slot, { notify: false }, deps)
    await deliverDeferred()
    mail.mockClear()
    return b
  }

  it('přesun: rezervace, prostor klienta, Google, nový odkaz a zpráva klientovi; klient do 24 h nesmí, admin smí', async () => {
    const { slot, event } = await bookedAndInvited()
    const before = (await db.query<{ token: string }>('SELECT attendance_token::text AS token FROM meeting_guests')).rows[0].token
    const soon = new Date(Date.now() + 20 * 3_600_000)
    soon.setUTCSeconds(0, 0)
    const res = await moveMeeting(event, { startsAt: soon.toISOString(), notify: true, noticeDelaySeconds: 0 })
    expect(res).toMatchObject({ ok: true, noticeQueued: true, previousStartsAt: at(14), startsAt: soon.toISOString() })
    expect(moveMeet).toHaveBeenCalledWith('g-kons', { startsAt: soon.toISOString(), endsAt: new Date(soon.getTime() + 30 * 60_000).toISOString() })

    const s = (await db.query<{ scheduled_at: Date; move_count: number }>('SELECT scheduled_at, move_count FROM consultation_slots WHERE id = $1', [slot])).rows[0]
    expect(new Date(s.scheduled_at).toISOString()).toBe(soon.toISOString())
    expect(s.move_count).toBe(0)
    const portal = await asClient<{ starts_at: Date }>('SELECT starts_at FROM portal.consultations WHERE id = $1', [slot])
    expect(new Date(portal[0].starts_at).toISOString()).toBe(soon.toISOString())

    await db.exec(`UPDATE meeting_reminders SET send_at = now() - interval '1 minute' WHERE kind = 'changed'`)
    expect(await processDueReminders()).toMatchObject({ sent: 1, failed: 0 })
    const after = (await db.query<{ token: string }>('SELECT attendance_token::text AS token FROM meeting_guests')).rows[0].token
    expect(after).not.toBe(before)
    expect(mails().map((m) => m.to)).toEqual(['jana@example.cz'])
    expect(mails()[0].text).toContain(`/schuzka/${after}`)

    // Klient do 24 h už nic nezmění; admin ano, i zpět.
    expect(await code(asClient('SELECT * FROM portal.move_consultation($1, $2, $3)', [slot, MA, at(15)]))).toBe('P0422')
    expect(await moveMeeting(event, { startsAt: at(15) })).toMatchObject({ ok: true })
  })

  it('přesun do obsazeného času neprojde', async () => {
    const { event } = await bookedAndInvited()
    await db.query(`INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Jiná', $1, $2)`, [at(16), at(17)])
    expect(await moveMeeting(event, { startsAt: at(16) })).toEqual({ ok: false, error: 'V tomhle čase už máte v kalendáři něco jiného.' })
  })

  it('zrušení: klient ji nevidí, zrušení se zapíše, kontakt v Hovorech zůstane a klient dostane zprávu; Zpět ji vrátí', async () => {
    const { slot, event } = await bookedAndInvited()
    const cancelled = await cancelMeeting(event, { notify: true })
    if (!cancelled) throw new Error('chybí snímek')
    expect(cancelled.consultation).toBe(true)
    expect(cancelled.clientNotice).toBe(true)
    expect((await db.query('SELECT 1 FROM consultation_slots')).rows).toHaveLength(0)
    expect(await asClient('SELECT id FROM portal.consultations')).toHaveLength(0)
    const cc = (await db.query<{ project_id: string; has_slot: boolean }>(
      'SELECT project_id::text, slot IS NOT NULL AS has_slot FROM consultation_cancellations',
    )).rows
    expect(cc).toEqual([{ project_id: PA, has_slot: true }])
    const lead = (await db.query<{ next_action: string }>('SELECT next_action FROM client_leads')).rows
    expect(lead).toEqual([{ next_action: 'Domluvit nový termín' }])

    // Zpět: rezervace se stejným id, klient ji zase vidí, snímek zmizí, zpráva neodejde.
    await restoreMeeting(cancelled)
    expect((await db.query<{ id: string }>('SELECT id::text FROM consultation_slots')).rows).toEqual([{ id: slot }])
    expect((await asClient<{ id: string }>('SELECT id FROM portal.consultations')).map((r) => r.id)).toEqual([slot])
    expect((await db.query('SELECT 1 FROM consultation_cancellations')).rows).toHaveLength(0)
    const relinked = (await db.query<{ slot: string }>('SELECT consultation_slot_id::text AS slot FROM calendar_events WHERE id = $1', [event])).rows[0]
    expect(relinked.slot).toBe(slot)
    await deliverDeferred()
    expect(mail).not.toHaveBeenCalled()
    expect(deleteMeet).not.toHaveBeenCalled()

    // Bez Zpět: zpráva o zrušení klientovi a Google pryč.
    await cancelMeeting(event, { notify: true })
    await deliverDeferred()
    expect(mails().map((m) => m.to)).toEqual(['jana@example.cz'])
    expect(deleteMeet).toHaveBeenCalledWith('g-kons')
  })
})

describe('klient přesune a zruší sám', () => {
  it('přesun: Google, nový odkaz a zpráva o změně, staré potvrzení ne', async () => {
    const { slot } = await book()
    await finishConsultationBooking(slot, { notify: false }, deps)
    await deliverDeferred()
    mail.mockClear()
    const [moved] = await asClient<{ google_event_id: string; minutes: number }>(
      'SELECT * FROM portal.move_consultation($1, $2, $3)', [slot, MA, at(15)],
    )
    await finishConsultationMove(slot, { googleEventId: moved.google_event_id, minutes: Number(moved.minutes) }, deps)
    expect(moveMeet).toHaveBeenCalledWith('g-kons', { startsAt: at(15), endsAt: at(15, 30) })
    await processDueReminders()
    expect(mails().map((m) => m.to)).toEqual(['jana@example.cz'])
    expect(mails()[0].subject).not.toContain('přesunutá')
    const s = (await db.query<{ confirmation_sent_at: Date | null }>('SELECT confirmation_sent_at FROM consultation_slots')).rows[0]
    expect(s.confirmation_sent_at).not.toBeNull()
  })

  it('zrušení: kontakt v Hovorech zůstane (D-S6), Google se smaže', async () => {
    const { slot } = await book()
    await finishConsultationBooking(slot, { notify: false }, deps)
    const [{ google_event_id }] = await asClient<{ google_event_id: string }>(
      'SELECT portal.cancel_consultation($1, $2) AS google_event_id', [slot, MA],
    )
    await finishConsultationCancel({ googleEventId: google_event_id, projectId: PA, clientName: 'Firma A', startsAt: at(14) }, deps)
    expect(deleteMeet).toHaveBeenCalledWith('g-kons')
    expect((await db.query('SELECT 1 FROM calendar_events')).rows).toHaveLength(0)
    expect((await db.query<{ next_action: string }>('SELECT next_action FROM client_leads')).rows).toEqual([
      { next_action: 'Domluvit nový termín' },
    ])
  })
})

describe('z kalendáře adminu', () => {
  it('karta konzultace nese svou událost se stavem pozvánky; událost se nekreslí podruhé', async () => {
    const { event } = await book()
    await finishConsultationBooking((await db.query<{ id: string }>('SELECT id::text FROM consultation_slots')).rows[0].id, { notify: false }, deps)
    await deliverDeferred()
    const data = await loadCalendarWindow({ from: DAY, to: DAY })
    expect(data.consultations).toHaveLength(1)
    expect(data.consultations[0].event).toMatchObject({ id: event, meet_url: MEET, invite_status: 'sent', invite_to: 'jana@example.cz' })
    expect(data.events.map((e) => e.id)).not.toContain(event)
  })

  it('konzultace, kontakt v Hovorech a událost jsou jeden řádek v kalendáři i na Dnes, s Připojit se', async () => {
    const { slot, event } = await book()
    await finishConsultationBooking(slot, { notify: false }, deps)
    // Kontakt v Hovorech má na tentýž čas i další akci (jako po převzetí z Hovorů).
    await db.query(
      `UPDATE client_leads SET next_action_date = $1::date, next_action_time = '14:00' WHERE calendar_event_id = $2`,
      [DAY, event],
    )
    expect((await db.query('SELECT 1 FROM client_leads WHERE calendar_event_id = $1', [event])).rows).toHaveLength(1)

    const cal = await loadCalendarWindow({ from: DAY, to: DAY })
    expect(cal.consultations).toHaveLength(1)
    expect(cal.events.map((e) => e.id)).not.toContain(event)
    expect(cal.leads).toHaveLength(0)

    const today = await loadTodayData()
    const rows = today.upcoming.filter((u) => u.at.slice(0, 10) === new Date(at(14)).toISOString().slice(0, 10))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: `meeting-${event}`, joinUrl: MEET, href: '/dashboard/schuzky' })
    expect(rows[0].label).toMatch(/^Konzultace: /)
  })

  it('posun z detailu přes akci kalendáře pohne i rezervací', async () => {
    const { slot, event } = await book()
    await finishConsultationBooking(slot, { notify: false }, deps)
    const res = await moveCalendarEvent(event, at(15))
    expect(res).toMatchObject({ previousStartsAt: at(14), startsAt: at(15) })
    const s = (await db.query<{ scheduled_at: Date }>('SELECT scheduled_at FROM consultation_slots WHERE id = $1', [slot])).rows[0]
    expect(new Date(s.scheduled_at).toISOString()).toBe(at(15))
  })

  it('zrušení konzultace bez Meetu zruší i rezervaci; Zpět ji vrátí', async () => {
    const { slot, event } = await book()
    await finishConsultationBooking(slot, { notify: false }, {
      ...deps,
      createMeet: vi.fn(async () => { throw new Error('Google 500') }),
    })
    const snapshot = await deleteCalendarEvent(event, { notifyClient: true })
    if (!snapshot) throw new Error('chybí snímek')
    expect(snapshot).toMatchObject({ consultation: true, meeting: null, clientNotice: false })
    expect((await db.query('SELECT 1 FROM consultation_slots')).rows).toHaveLength(0)
    expect(await asClient('SELECT id FROM portal.consultations')).toHaveLength(0)
    expect((await db.query('SELECT 1 FROM consultation_cancellations')).rows).toHaveLength(1)

    // Snímek jde přes prohlížeč (JSON) zpět do akce.
    await restoreCalendarEvent(JSON.parse(JSON.stringify(snapshot)))
    expect((await db.query<{ id: string }>('SELECT id::text FROM consultation_slots')).rows).toEqual([{ id: slot }])
    expect((await asClient<{ id: string }>('SELECT id FROM portal.consultations')).map((r) => r.id)).toEqual([slot])
    const back = (await db.query<{ slot: string }>('SELECT consultation_slot_id::text AS slot FROM calendar_events WHERE id = $1', [event])).rows
    expect(back).toEqual([{ slot }])
  })
})
