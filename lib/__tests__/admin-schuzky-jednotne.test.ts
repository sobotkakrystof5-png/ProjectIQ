import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Jednotné schůzky s víc hosty (R-177, SC01) proti skutečnému Postgresu se SQL
 * z migrací 114, 115, 128, 157, 158, 159 a 161.
 *
 * Hlídá: migrace jde pustit dvakrát a přenese dnešní schůzku do hosta i s tokenem,
 * `createMeeting` dá jednu událost, hosty a jeden kontakt v Hovorech (a použije
 * otevřený), pozvánky jdou každému zvlášť a „Zpět" je zastaví, přidaný host dostane
 * pozvánku sám, přesun dá všem nový odkaz a zprávu, zrušení kontakt v Hovorech nechá
 * a „Zpět" vrátí hosty i s odkazy, připomínky jsou na hosta a nepřijdou dvakrát.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

const createMeet = vi.fn(async (_i: { title: string; description: string; startsAt: string; endsAt: string }) => ({
  googleEventId: 'g-new',
  meetUrl: 'https://meet.google.com/new-meet-abc',
}))
const moveMeet = vi.fn(async (_id: string, _t: { startsAt: string; endsAt: string }) => {})
const deleteMeet = vi.fn(async (_id: string) => {})
const mail = vi.fn(async (_m: unknown) => ({ ok: true as const, id: 'resend-1' }))
const sms = vi.fn(async (_i: { to: string; text: string }) => ({ ok: true as const, id: null }))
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
vi.mock('@/lib/email', () => ({ sendBrandedEmail: vi.fn(async () => true) }))
vi.mock('@/lib/invoices', () => ({ parseInvoiceForm: vi.fn(), insertInvoice: vi.fn() }))
vi.mock('@/lib/notifications', () => ({ createNotification: (n: unknown) => notifyMock(n) }))
vi.mock('@/lib/admin/vizeon-mail', () => ({ sendVizeonMail: (m: unknown) => mail(m), vizeonMailConfigured: () => true }))
vi.mock('@/lib/admin/sms', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/sms')>()),
  sendSms: (i: { to: string; text: string }) => sms(i),
}))
vi.mock('@/lib/admin/google/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/google/calendar')>()),
  createMeetEvent: (i: { title: string; description: string; startsAt: string; endsAt: string }) => createMeet(i),
  moveGoogleEvent: (id: string, t: { startsAt: string; endsAt: string }) => moveMeet(id, t),
  deleteGoogleEvent: (id: string) => deleteMeet(id),
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  addGuest,
  cancelMeeting,
  createMeeting,
  listMeetings,
  moveMeeting,
  removeGuest,
  restoreGuest,
  undoMeeting,
} from '@/lib/admin/meetings'
import { resetGuestsProbeForTests } from '@/lib/admin/meetings/schema'
import { createCalendarMeeting } from '@/app/meeting-actions'
import { deleteCalendarEvent, restoreCalendarEvent } from '@/app/calendar-actions'
import { processDueDeferredJobs } from '@/lib/admin/deferred-jobs'
import { processDueReminders } from '@/lib/admin/meeting-reminders'
import { loadPublicMeeting, respondAttendance } from '@/lib/admin/attendance'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text, phone text, source text,
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
  last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO admin_settings (id) VALUES (true);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text NOT NULL DEFAULT 'new',
  next_action text, next_action_type text, next_action_date date, next_action_time time,
  notes text, estimated_value numeric,
  reminder_day_before_sent boolean DEFAULT false, reminder_2h_before_sent boolean DEFAULT false,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL, description text,
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  event_type text NOT NULL DEFAULT 'manual' CHECK (event_type IN ('manual', 'block')),
  lead_origin text, project_id uuid,
  lead_id uuid REFERENCES client_leads(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE client_leads ADD COLUMN calendar_event_id uuid REFERENCES calendar_events(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX calendar_events_lead_id_key ON calendar_events (lead_id) WHERE lead_id IS NOT NULL;
CREATE UNIQUE INDEX client_leads_calendar_event_id_key ON client_leads (calendar_event_id) WHERE calendar_event_id IS NOT NULL;
`

const BEFORE = [
  '114_hovory_od_asistenta.sql',
  '115_schuzky_google_meet.sql',
  '128_schuzky_pripominky.sql',
  '157_ucast_na_schuzce.sql',
  '158_fronta_odkladu.sql',
  '159_zruseni_schuzky.sql',
]
const M161 = fs.readFileSync(path.join(ROOT, 'migrations', '161_schuzky_hoste.sql'), 'utf8')
const OLD_MEET = 'https://meet.google.com/abc-defg-hij'

function inDays(days: number, hourUtc = 13): Date {
  const d = new Date(Date.now() + days * 86_400_000)
  d.setUTCHours(hourUtc, 0, 0, 0)
  return d
}

const invite = { subject: 'Pozvánka na schůzku', intro: 'Dobrý den,\n\nposílám odkaz na schůzku.', demoUrl: null }

function input(overrides: Partial<Parameters<typeof createMeeting>[0]> = {}): Parameters<typeof createMeeting>[0] {
  return {
    title: 'Schůzka k webu',
    startsAt: inDays(3).toISOString(),
    durationMin: 45,
    note: 'Projdeme návrh',
    guests: [
      { name: 'Jana Nováková', email: 'jana@example.cz', phone: '777 111 222' },
      { name: 'Petr Svoboda', email: 'petr@example.cz', phone: null },
    ],
    source: 'kalendar',
    reminders: true,
    sendInvites: true,
    invite,
    ...overrides,
  }
}

type GuestRow = { id: string; email: string | null; invite_status: string | null; attendance_token: string | null; removed_at: string | null }

async function guests(eventId: string): Promise<GuestRow[]> {
  return (
    await db.query<GuestRow>(
      `SELECT id::text, email, invite_status, attendance_token::text AS attendance_token, removed_at
         FROM meeting_guests WHERE event_id = $1 ORDER BY created_at, id`,
      [eventId],
    )
  ).rows
}

async function deferred(kind?: string) {
  return (
    await db.query<{ kind: string; ref_id: string; status: string; payload: string }>(
      `SELECT kind, ref_id::text, status, payload::text AS payload FROM admin_deferred
        ${kind ? 'WHERE kind = $1' : ''} ORDER BY created_at, ref_id`,
      kind ? [kind] : [],
    )
  ).rows
}

/** Jako by uplynul odklad na „Zpět" (i 20 s, po kterých bere frontu spouštěč). */
async function makeDue() {
  await db.exec(`
    UPDATE admin_deferred SET send_after = now() - interval '1 minute' WHERE status = 'pending';
    UPDATE meeting_guests SET invite_send_after = now() - interval '1 minute' WHERE invite_status = 'pending';
  `)
}

async function deliverInvites() {
  await makeDue()
  await processDueDeferredJobs()
}

beforeAll(async () => {
  vi.stubEnv('GOOGLE_TOKEN_KEY', randomBytes(32).toString('base64'))
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of BEFORE) await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8'))
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  vi.unstubAllEnvs()
  await db.close()
})

beforeEach(async () => {
  for (const f of [createMeet, moveMeet, deleteMeet, mail, sms, notifyMock]) f.mockClear()
  afterCallbacks.length = 0
})

// ─── Migrace ─────────────────────────────────────────────────────────────────

describe('migrace 161', () => {
  it('jde pustit dvakrát a dnešní schůzku přenese do hosta se stejným odkazem', async () => {
    const start = inDays(2)
    const contact = (
      await db.query<{ id: string }>(
        `INSERT INTO contacts (display_name, email, phone) VALUES ('Jan Novák', 'jan@example.cz', '+420777000111') RETURNING id::text`,
      )
    ).rows[0].id
    const old = (
      await db.query<{ id: string; token: string }>(
        `WITH lead AS (
           INSERT INTO client_leads (company_name, contact_name, email, contact_id) VALUES ('Novák s.r.o.', 'Jan Novák', 'jan@example.cz', $4)
           RETURNING id
         )
         INSERT INTO calendar_events (title, starts_at, ends_at, lead_id, meet_url, google_event_id, invite_status, invite_to,
                                      invite_subject, invite_body, invite_sent_at, meeting_phone, reminders_on)
         SELECT 'Stará schůzka', $1, $2, lead.id, $3, 'g-old', 'sent', 'jan@example.cz', 'Předmět', 'Text', now(), '+420777000111', true
           FROM lead
         RETURNING id::text, attendance_token::text AS token`,
        [start.toISOString(), new Date(start.getTime() + 3_600_000).toISOString(), OLD_MEET, contact],
      )
    ).rows[0]
    await db.query(`UPDATE client_leads SET calendar_event_id = $1 WHERE contact_id = $2`, [old.id, contact])
    // Připomínka na úrovni události, jak ji naplánoval starý kód.
    await db.query(
      `INSERT INTO meeting_reminders (event_id, kind, channel, send_at) VALUES ($1, 'h1', 'email', $2)`,
      [old.id, new Date(start.getTime() - 3_600_000).toISOString()],
    )

    await db.exec(M161)
    await db.exec(M161) // idempotence
    resetGuestsProbeForTests()

    const [g] = await guests(old.id)
    expect(g).toMatchObject({ email: 'jan@example.cz', invite_status: 'sent', attendance_token: old.token })
    expect((await guests(old.id)).length).toBe(1)
    const ev = (await db.query<{ source: string; contact_id: string }>(
      `SELECT source, contact_id::text FROM calendar_events WHERE id = $1`, [old.id],
    )).rows[0]
    expect(ev).toEqual({ source: 'kalendar', contact_id: contact })
    const rem = (await db.query<{ guest_id: string }>(`SELECT guest_id::text FROM meeting_reminders WHERE event_id = $1`, [old.id])).rows
    expect(rem).toEqual([{ guest_id: g.id }])

    // Starý odkaz z rozeslaného e-mailu otevře stránku účasti (přes hosta).
    const page = await loadPublicMeeting(old.token)
    expect(page).toMatchObject({ attendance: 'pending', past: false })
    expect(await respondAttendance(old.token, 'confirmed', null, notifyMock)).toEqual({ ok: true, changed: true })
    const after = (await db.query<{ attendance: string }>(`SELECT attendance FROM meeting_guests WHERE id = $1`, [g.id])).rows[0]
    expect(after.attendance).toBe('confirmed')

    await db.exec('DELETE FROM meeting_reminders; DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM contacts;')
  })

  it('token jen na události (host bez kopie) dál funguje', async () => {
    const start = inDays(2)
    const ev = (
      await db.query<{ id: string; token: string }>(
        `INSERT INTO calendar_events (title, starts_at, ends_at, meet_url) VALUES ('Bez adresy', $1, $2, $3)
         RETURNING id::text, attendance_token::text AS token`,
        [start.toISOString(), new Date(start.getTime() + 3_600_000).toISOString(), OLD_MEET],
      )
    ).rows[0]
    expect(await guests(ev.id)).toEqual([])
    expect(await loadPublicMeeting(ev.token)).toMatchObject({ attendance: 'pending' })
    await db.exec('DELETE FROM calendar_events')
  })
})

// ─── Založení a Zpět ─────────────────────────────────────────────────────────

describe('createMeeting', () => {
  beforeEach(async () => {
    await db.exec(
      'DELETE FROM admin_deferred; DELETE FROM meeting_reminders; DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM contacts;',
    )
  })

  it('dva hosté: jedna událost, dva hosté, jeden kontakt v Hovorech, dvě pozvánky ve frontě', async () => {
    const res = await createMeeting(input())
    if (!res.ok) throw new Error(res.error)
    expect(createMeet).toHaveBeenCalledTimes(1)
    expect(res).toMatchObject({ leadCreated: true, invitesQueued: 2 })

    const events = (await db.query<{ id: string; source: string; lead_id: string; meet_url: string }>(
      `SELECT id::text, source, lead_id::text, meet_url FROM calendar_events`,
    )).rows
    expect(events).toEqual([{ id: res.eventId, source: 'kalendar', lead_id: res.leadId, meet_url: res.meetUrl }])
    const gs = await guests(res.eventId)
    expect(gs.map((g) => g.email)).toEqual(['jana@example.cz', 'petr@example.cz'])
    expect(gs.every((g) => g.invite_status === 'pending' && g.attendance_token)).toBe(true)
    const leads = (await db.query<{ calendar_event_id: string; next_action_type: string; email: string }>(
      `SELECT calendar_event_id::text, next_action_type, email FROM client_leads`,
    )).rows
    expect(leads).toEqual([{ calendar_event_id: res.eventId, next_action_type: 'meeting', email: 'jana@example.cz' }])
    expect((await deferred('meeting_invite')).map((d) => d.ref_id).sort()).toEqual(gs.map((g) => g.id).sort())
    // Ve frontě jen id, žádné adresy.
    expect((await deferred('meeting_invite')).every((d) => !d.payload.includes('@'))).toBe(true)

    // Připomínky na každého hosta: Jana e-mail i SMS, Petr jen e-mail.
    const rem = (await db.query<{ email: string; channel: string; n: number }>(
      `SELECT g.email, r.channel, count(*)::int AS n FROM meeting_reminders r JOIN meeting_guests g ON g.id = r.guest_id
        GROUP BY g.email, r.channel ORDER BY g.email, r.channel`,
    )).rows
    expect(rem).toEqual([
      { email: 'jana@example.cz', channel: 'email', n: 2 },
      { email: 'jana@example.cz', channel: 'sms', n: 2 },
      { email: 'petr@example.cz', channel: 'email', n: 2 },
    ])

    // Po odkladu odejde každému jeho pozvánka s jeho odkazem na účast.
    await deliverInvites()
    expect(mail).toHaveBeenCalledTimes(2)
    const sent = mail.mock.calls.map((c) => c[0] as { to: string; text: string; idempotencyKey: string })
    for (const g of gs) {
      const m = sent.find((x) => x.to === g.email)
      expect(m?.text).toContain(`/schuzka/${g.attendance_token}`)
      expect(m?.idempotencyKey).toBe(`meeting-invite:${g.id}`)
    }
    expect((await guests(res.eventId)).every((g) => g.invite_status === 'sent')).toBe(true)

    // A druhý běh nic nezdvojí.
    await deliverInvites()
    expect(mail).toHaveBeenCalledTimes(2)
  })

  it('kontakt s otevřeným kontaktem v Hovorech: nový nevznikne, Zpět ho vrátí do stavu před', async () => {
    const contact = (await db.query<{ id: string }>(
      `INSERT INTO contacts (display_name, email) VALUES ('Jana Nováková', 'jana@example.cz') RETURNING id::text`,
    )).rows[0].id
    const lead = (await db.query<{ id: string }>(
      `INSERT INTO client_leads (company_name, contact_id, lead_status, next_action, next_action_type, next_action_date, next_action_time)
       VALUES ('Nováková', $1, 'hot', 'Zavolat kvůli ceně', 'call', '2030-01-02', '09:30') RETURNING id::text`,
      [contact],
    )).rows[0].id

    const res = await createMeeting(input({ guests: [{ contactId: contact }] }))
    if (!res.ok) throw new Error(res.error)
    expect(res).toMatchObject({ leadCreated: false, leadId: lead })
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows.length).toBe(1)

    expect(await undoMeeting(res.eventId, 'delete')).toEqual({ ok: true })
    const back = (await db.query<Record<string, string | null>>(
      `SELECT next_action, next_action_type, next_action_date::text AS d, to_char(next_action_time, 'HH24:MI') AS t, calendar_event_id::text AS ev
         FROM client_leads WHERE id = $1`,
      [lead],
    )).rows[0]
    expect(back).toEqual({ next_action: 'Zavolat kvůli ceně', next_action_type: 'call', d: '2030-01-02', t: '09:30', ev: null })
  })

  it('Zpět do 15 s nic nepošle, smaže Meet, událost, hosty i nový kontakt v Hovorech', async () => {
    const res = await createMeeting(input())
    if (!res.ok) throw new Error(res.error)
    expect(await undoMeeting(res.eventId, 'delete')).toEqual({ ok: true })
    expect(deleteMeet).toHaveBeenCalledWith('g-new')
    expect((await db.query(`SELECT 1 FROM calendar_events`)).rows).toEqual([])
    expect((await db.query(`SELECT 1 FROM meeting_guests`)).rows).toEqual([])
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows).toEqual([])

    await deliverInvites()
    expect(mail).not.toHaveBeenCalled()
    expect((await deferred('meeting_invite')).every((d) => d.status === 'cancelled')).toBe(true)
  })

  it('po odeslané pozvánce už Zpět nejde', async () => {
    const res = await createMeeting(input())
    if (!res.ok) throw new Error(res.error)
    await deliverInvites()
    expect(await undoMeeting(res.eventId, 'delete')).toMatchObject({ ok: false })
    expect((await db.query(`SELECT 1 FROM calendar_events`)).rows.length).toBe(1)
  })

  it('selže-li zápis, Meet se smaže a nic nezůstane', async () => {
    await db.exec(`
      CREATE FUNCTION fake_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'překryv' USING ERRCODE = '23P01'; END $$;
      CREATE TRIGGER fake_overlap BEFORE INSERT ON calendar_events FOR EACH ROW EXECUTE FUNCTION fake_overlap();
    `)
    try {
      expect(await createMeeting(input())).toMatchObject({ ok: false, error: expect.stringMatching(/překrývá/) })
    } finally {
      await db.exec('DROP TRIGGER fake_overlap ON calendar_events; DROP FUNCTION fake_overlap();')
    }
    expect(deleteMeet).toHaveBeenCalledWith('g-new')
    expect((await db.query(`SELECT 1 FROM meeting_guests`)).rows).toEqual([])
    expect(await deferred('meeting_invite')).toEqual([])
  })

  it('odmítne minulost a délku mimo 15 minut až 12 hodin, Google nevolá', async () => {
    expect(await createMeeting(input({ startsAt: '2020-01-01T10:00:00Z' }))).toMatchObject({ ok: false })
    expect(await createMeeting(input({ durationMin: 10 }))).toMatchObject({ ok: false })
    expect(await createMeeting(input({ durationMin: 721 }))).toMatchObject({ ok: false })
    expect(createMeet).not.toHaveBeenCalled()
  })

  it('stejný e-mail dvakrát je jeden host', async () => {
    const res = await createMeeting(
      input({ guests: [{ name: 'Jana', email: 'jana@example.cz' }, { name: 'Jana znovu', email: 'JANA@example.cz' }] }),
    )
    if (!res.ok) throw new Error(res.error)
    expect((await guests(res.eventId)).length).toBe(1)
  })
})

// ─── Hosté, přesun, zrušení ──────────────────────────────────────────────────

describe('hosté, přesun a zrušení', () => {
  let eventId: string
  beforeEach(async () => {
    await db.exec(
      'DELETE FROM admin_deferred; DELETE FROM meeting_reminders; DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM contacts;',
    )
    const res = await createMeeting(input())
    if (!res.ok) throw new Error(res.error)
    eventId = res.eventId
    await deliverInvites()
    mail.mockClear()
  })

  it('přidaný host dostane pozvánku jen on', async () => {
    const res = await addGuest(eventId, { name: 'Eva Malá', email: 'eva@example.cz' }, { sendInvite: true })
    expect(res).toMatchObject({ ok: true, inviteQueued: true })
    await deliverInvites()
    expect(mail).toHaveBeenCalledTimes(1)
    expect((mail.mock.calls[0][0] as { to: string }).to).toBe('eva@example.cz')
    expect(await addGuest(eventId, { email: 'eva@example.cz' }, { sendInvite: true })).toMatchObject({ ok: false })
  })

  it('odebraný host po pozvánce: zůstane v historii, nic dalšího nedostane, zpráva o zrušení jen jemu; Zpět ho vrátí', async () => {
    const [jana] = await guests(eventId)
    const res = await removeGuest(jana.id, { notify: true })
    expect(res).toEqual({ ok: true, mode: 'removed', noticeQueued: true })
    const pending = (await db.query(
      `SELECT 1 FROM meeting_reminders WHERE guest_id = $1 AND status = 'pending'`, [jana.id],
    )).rows
    expect(pending).toEqual([])

    expect(await restoreGuest(jana.id)).toEqual({ ok: true })
    await deliverInvites()
    expect(mail).not.toHaveBeenCalled()

    await removeGuest(jana.id, { notify: true })
    await deliverInvites()
    expect(mail).toHaveBeenCalledTimes(1)
    expect((mail.mock.calls[0][0] as { to: string; subject: string }).to).toBe('jana@example.cz')
    expect(sms).toHaveBeenCalledTimes(1)
  })

  it('přesun dá oběma nový odkaz na účast a zprávu o změně', async () => {
    const before = await guests(eventId)
    const res = await moveMeeting(eventId, { startsAt: inDays(4).toISOString(), notify: true })
    expect(res).toMatchObject({ ok: true, noticeQueued: true, warning: null })
    expect(moveMeet).toHaveBeenCalledWith('g-new', expect.anything())
    const after = await guests(eventId)
    for (let i = 0; i < before.length; i++) {
      expect(after[i].attendance_token).not.toBe(before[i].attendance_token)
    }
    expect(await loadPublicMeeting(before[0].attendance_token as string)).toBeNull()

    const changed = (await db.query<{ email: string; channel: string }>(
      `SELECT g.email, r.channel FROM meeting_reminders r JOIN meeting_guests g ON g.id = r.guest_id
        WHERE r.kind = 'changed' ORDER BY g.email, r.channel`,
    )).rows
    expect(changed).toEqual([
      { email: 'jana@example.cz', channel: 'email' },
      { email: 'jana@example.cz', channel: 'sms' },
      { email: 'petr@example.cz', channel: 'email' },
    ])
    await db.exec(`UPDATE meeting_reminders SET send_at = now() - interval '1 minute' WHERE kind = 'changed'`)
    expect(await processDueReminders()).toMatchObject({ sent: 3, failed: 0 })
    const to = mail.mock.calls.map((c) => (c[0] as { to: string; text: string }).to).sort()
    expect(to).toEqual(['jana@example.cz', 'petr@example.cz'])
    const janaMail = mail.mock.calls.find((c) => (c[0] as { to: string }).to === 'jana@example.cz')?.[0] as { text: string }
    expect(janaMail.text).toContain(`/schuzka/${after[0].attendance_token}`)
  })

  it('zrušení nechá kontakt v Hovorech s „Domluvit nový termín", zprávu dostane každý host; Zpět vrátí schůzku i odkazy', async () => {
    const before = await guests(eventId)
    const lead = (await db.query<{ id: string }>(`SELECT id::text FROM client_leads`)).rows[0].id
    const snapshot = await deleteCalendarEvent(eventId, { notifyClient: true })
    if (!snapshot) throw new Error('chybí snímek')
    expect(snapshot.clientNotice).toBe(true)
    expect(snapshot.guests?.length).toBe(2)

    const leadNow = (await db.query<{ next_action: string; next_action_date: string | null; calendar_event_id: string | null }>(
      `SELECT next_action, next_action_date::text, calendar_event_id::text FROM client_leads WHERE id = $1`, [lead],
    )).rows[0]
    expect(leadNow).toEqual({ next_action: 'Domluvit nový termín', next_action_date: null, calendar_event_id: null })
    const notices = await deferred('meeting_cancel_notice')
    expect(notices.map((n) => n.ref_id).sort()).toEqual(before.map((g) => g.id).sort())
    expect(notices.every((n) => !n.payload.includes('@'))).toBe(true)

    // Zpět: stejné id, hosté, odkazy, kontakt v Hovorech znovu napojený, zprávy se zastaví.
    await restoreCalendarEvent(snapshot)
    const back = await guests(eventId)
    expect(back.map((g) => g.attendance_token)).toEqual(before.map((g) => g.attendance_token))
    expect(back.every((g) => g.invite_status === 'sent')).toBe(true)
    const relinked = (await db.query<{ calendar_event_id: string; next_action_type: string }>(
      `SELECT calendar_event_id::text, next_action_type FROM client_leads WHERE id = $1`, [lead],
    )).rows[0]
    expect(relinked).toEqual({ calendar_event_id: eventId, next_action_type: 'meeting' })
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows.length).toBe(1)
    await deliverInvites()
    expect(mail).not.toHaveBeenCalled()
    expect(deleteMeet).not.toHaveBeenCalled()
  })

  it('zrušení bez Zpět: každý host dostane svůj e-mail o zrušení, Google se smaže', async () => {
    await cancelMeeting(eventId, { notify: true })
    await deliverInvites()
    const keys = mail.mock.calls.map((c) => (c[0] as { idempotencyKey: string }).idempotencyKey)
    expect(new Set(keys).size).toBe(2)
    expect(deleteMeet).toHaveBeenCalledWith('g-new')
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows.length).toBe(1)
  })

  it('připomínka den předem jde každému hostovi jednou, odebranému ne', async () => {
    const [jana] = await guests(eventId)
    await removeGuest(jana.id, { notify: false })
    await db.exec(`UPDATE meeting_reminders SET send_at = now() - interval '1 minute' WHERE kind = 'h24' AND status = 'pending'`)
    await db.query(`UPDATE calendar_events SET starts_at = now() + interval '20 hours', ends_at = now() + interval '21 hours' WHERE id = $1`, [eventId])
    await db.exec(`UPDATE meeting_reminders SET send_at = now() - interval '1 minute' WHERE kind = 'h24' AND status = 'pending'`)
    await processDueReminders()
    await processDueReminders()
    const to = mail.mock.calls.map((c) => (c[0] as { to: string }).to)
    expect(to).toEqual(['petr@example.cz'])
    expect(sms).not.toHaveBeenCalled()
  })

  it('výpis schůzek: hosté u schůzky, filtr podle kontaktu hosta', async () => {
    const from = new Date(Date.now() - 86_400_000).toISOString()
    const to = inDays(10).toISOString()
    const all = await listMeetings({ from, to })
    expect(all.length).toBe(1)
    expect(all[0].guests.map((g) => g.email)).toEqual(['jana@example.cz', 'petr@example.cz'])
    const petr = (await db.query<{ contact_id: string }>(
      `SELECT contact_id::text FROM meeting_guests WHERE email = 'petr@example.cz'`,
    )).rows[0].contact_id
    expect((await listMeetings({ from, to, contactId: petr })).length).toBe(1)
    expect((await listMeetings({ from, to, contactId: '00000000-0000-4000-8000-000000000000' })).length).toBe(0)
  })
})

// ─── Kalendář na službě ──────────────────────────────────────────────────────

describe('kalendář jde přes službu', () => {
  beforeEach(async () => {
    await db.exec(
      'DELETE FROM admin_deferred; DELETE FROM meeting_reminders; DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM contacts;',
    )
  })

  it('nová schůzka z okna kalendáře má hosta, zdroj a pozvánku ve frontě', async () => {
    const start = inDays(5)
    const res = await createCalendarMeeting({
      title: 'Konzultace',
      description: null,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 30 * 60_000).toISOString(),
      contactName: 'Jan Novák',
      draft: { email: 'jan@example.cz', phone: '777 000 111', subject: 'Pozvánka', intro: 'Text', demoUrl: null, reminders: true },
    })
    if (!res.ok) throw new Error(res.error)
    const [g] = await guests(res.eventId)
    expect(g).toMatchObject({ email: 'jan@example.cz', invite_status: 'pending' })
    const ev = (await db.query<{ source: string; invite_status: string | null }>(
      `SELECT source, invite_status FROM calendar_events WHERE id = $1`, [res.eventId],
    )).rows[0]
    // Pozvánka na úrovni události se nepoužívá — jinak by ji poslala i stará pojistka.
    expect(ev).toEqual({ source: 'kalendar', invite_status: null })
    expect((await deferred('meeting_invite')).length).toBe(1)
  })

  it('obyčejná událost bez Meetu se dál maže i s kontaktem v Hovorech', async () => {
    const lead = (await db.query<{ id: string }>(`INSERT INTO client_leads (company_name) VALUES ('X') RETURNING id::text`)).rows[0].id
    const start = inDays(1)
    const ev = (await db.query<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at, lead_id) VALUES ('Oběd', $1, $2, $3) RETURNING id::text`,
      [start.toISOString(), new Date(start.getTime() + 3_600_000).toISOString(), lead],
    )).rows[0].id
    await db.query(`UPDATE client_leads SET calendar_event_id = $1 WHERE id = $2`, [ev, lead])
    await deleteCalendarEvent(ev)
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows).toEqual([])
  })
})
