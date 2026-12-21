import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Jednotné schůzky s víc hosty (R-177, SC01) proti skutečnému Postgresu se SQL
 * z migrací 114, 115, 128, 157, 158, 159 a 162.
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
vi.mock('next/navigation', () => ({ redirect: vi.fn(), unstable_rethrow: () => {} }))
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
import { domluvitSchuzku, makeEventMeeting, undoCalendarMeeting } from '@/app/meeting-actions'
import { deleteLead, updateLead, type LeadPayload } from '@/app/calls-actions'
import { canSendInvites, validateMeetingForm, type GuestDraft } from '@/lib/admin/meetings/form'
import {
  callLaterInsteadOfMeeting,
  deleteCalendarEvent,
  restoreCalendarEvent,
  undoCallLaterInsteadOfMeeting,
  updateCalendarEvent,
} from '@/app/calendar-actions'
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
  consultation_slot_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text, client_phone text,
  service_type text, description text, status text NOT NULL DEFAULT 'new', source text, lead_origin text,
  created_at timestamptz NOT NULL DEFAULT now(), lead_confirmed boolean NOT NULL DEFAULT false,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  lead_pending boolean GENERATED ALWAYS AS (source IS NOT NULL AND source <> 'manual' AND NOT lead_confirmed) STORED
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
const M162 = fs.readFileSync(path.join(ROOT, 'migrations', '162_schuzky_hoste.sql'), 'utf8')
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

describe('migrace 162', () => {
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

    await db.exec(M162)
    await db.exec(M162) // idempotence
    // Druh termínu (R-197): úprava v okně kalendáře ho zapisuje.
    await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', '184_kalendar_druh_terminu.sql'), 'utf8'))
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

  it('Zavolat později: schůzka zmizí, kontakt v Hovorech má Zavolat na zvolený čas; Zpět vrátí obojí', async () => {
    const lead = (await db.query<{ id: string }>(`SELECT id::text FROM client_leads`)).rows[0].id
    await db.query(`UPDATE client_leads SET lead_status = 'waiting' WHERE id = $1`, [lead])
    const callAt = '2027-01-12T08:30:00.000Z' // 9:30 v Praze
    const res = await callLaterInsteadOfMeeting(eventId, callAt)
    if (!res.ok) throw new Error(res.error)
    expect(res.data.createdLeadId).toBeNull()
    expect(res.data.snapshot.clientNotice).toBe(false)
    expect((await db.query(`SELECT 1 FROM calendar_events WHERE id = $1`, [eventId])).rows.length).toBe(0)
    const call = (await db.query(
      `SELECT next_action, next_action_type, next_action_date::text, to_char(next_action_time, 'HH24:MI') AS t,
              lead_status, calendar_event_id::text FROM client_leads WHERE id = $1`, [lead],
    )).rows[0]
    expect(call).toEqual({
      next_action: 'Zavolat', next_action_type: 'call', next_action_date: '2027-01-12', t: '09:30',
      lead_status: 'warm', calendar_event_id: null,
    })
    expect(await deferred('meeting_cancel_notice')).toEqual([])

    const back = await undoCallLaterInsteadOfMeeting(res.data.snapshot, res.data.createdLeadId)
    expect(back.ok).toBe(true)
    const relinked = (await db.query(
      `SELECT calendar_event_id::text, next_action_type, lead_status FROM client_leads WHERE id = $1`, [lead],
    )).rows[0]
    expect(relinked).toEqual({ calendar_event_id: eventId, next_action_type: 'meeting', lead_status: 'waiting' })
    expect((await guests(eventId)).length).toBe(2)
    await deliverInvites()
    expect(deleteMeet).not.toHaveBeenCalled()
  })

  it('Zavolat později u schůzky bez kontaktu v Hovorech založí kontakt z hosta, Zpět ho smaže', async () => {
    await db.exec(`UPDATE calendar_events SET lead_id = NULL; DELETE FROM client_leads;`)
    const res = await callLaterInsteadOfMeeting(eventId, inDays(2).toISOString(), { notifyClient: true })
    if (!res.ok) throw new Error(res.error)
    expect(res.data.snapshot.clientNotice).toBe(true)
    const created = (await db.query(
      `SELECT id::text, company_name, contact_name, phone, email, next_action FROM client_leads`,
    )).rows
    expect(created).toEqual([{
      id: res.data.createdLeadId, company_name: 'k webu', contact_name: 'Jana Nováková',
      phone: expect.any(String), email: 'jana@example.cz', next_action: 'Zavolat',
    }])
    await undoCallLaterInsteadOfMeeting(res.data.snapshot, res.data.createdLeadId)
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows.length).toBe(0)
    expect((await db.query(`SELECT 1 FROM calendar_events WHERE id = $1`, [eventId])).rows.length).toBe(1)
  })

  it('Zavolat později odmítne čas v minulosti a nic nezmění', async () => {
    const res = await callLaterInsteadOfMeeting(eventId, new Date(Date.now() - 86_400_000).toISOString())
    expect(res).toEqual({ ok: false, error: 'Vyberte čas, který ještě nebyl.' })
    expect((await db.query(`SELECT 1 FROM calendar_events WHERE id = $1`, [eventId])).rows.length).toBe(1)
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

  async function plainEvent(start: Date, minutes = 30): Promise<string> {
    return (await db.query<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Konzultace', $1, $2) RETURNING id::text`,
      [start.toISOString(), new Date(start.getTime() + minutes * 60_000).toISOString()],
    )).rows[0].id
  }
  const draft = { email: 'jan@example.cz', phone: '777 000 111', subject: 'Pozvánka', intro: 'Text', demoUrl: null, reminders: true }

  it('existující událost se stane schůzkou službou (host, zdroj, pozvánka ve frontě) a Zpět ji vrátí', async () => {
    const id = await plainEvent(inDays(5))
    const res = await makeEventMeeting({ eventId: id, draft })
    if (!res.ok) throw new Error(res.error)
    const [g] = await guests(id)
    expect(g).toMatchObject({ email: 'jan@example.cz', invite_status: 'pending' })
    const ev = (await db.query<{ meet_url: string | null; invite_status: string | null }>(
      `SELECT meet_url, invite_status FROM calendar_events WHERE id = $1`, [id],
    )).rows[0]
    // Pozvánka na úrovni události se nepoužívá — jinak by ji poslala i stará pojistka.
    expect(ev).toEqual({ meet_url: res.meetUrl, invite_status: null })
    expect((await deferred('meeting_invite')).length).toBe(1)

    expect(await undoCalendarMeeting(id, 'revert')).toEqual({ ok: true })
    expect(await guests(id)).toEqual([])
    expect((await db.query(`SELECT meet_url FROM calendar_events WHERE id = $1`, [id])).rows[0]).toEqual({ meet_url: null })
    expect(deleteMeet).toHaveBeenCalledTimes(1)
  })

  it('úprava času v okně kalendáře posune schůzku službou: Google, délka, nový odkaz na účast', async () => {
    const id = await plainEvent(inDays(5))
    const res = await makeEventMeeting({ eventId: id, draft })
    if (!res.ok) throw new Error(res.error)
    const before = (await guests(id))[0].attendance_token
    const start = inDays(6)
    const end = new Date(start.getTime() + 60 * 60_000)
    const out = await updateCalendarEvent(id, {
      title: 'Konzultace k webu', description: null, starts_at: start.toISOString(), ends_at: end.toISOString(),
      event_type: 'manual', contact_name: 'Jan', phone: null, email: 'jan@example.cz',
    })
    expect(out).toEqual({ warning: null, noticeQueued: false })
    expect(moveMeet).toHaveBeenCalledWith(expect.any(String), { startsAt: start.toISOString(), endsAt: end.toISOString() })
    const ev = (await db.query<{ title: string; starts_at: Date; ends_at: Date }>(
      `SELECT title, starts_at, ends_at FROM calendar_events WHERE id = $1`, [id],
    )).rows[0]
    expect(ev.title).toBe('Konzultace k webu')
    expect(new Date(ev.starts_at).toISOString()).toBe(start.toISOString())
    expect(new Date(ev.ends_at).toISOString()).toBe(end.toISOString())
    expect((await guests(id))[0].attendance_token).not.toBe(before)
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

// ─── Jeden formulář všude (SC02) ─────────────────────────────────────────────

describe('jeden formulář schůzky všude (SC02)', () => {
  beforeAll(async () => {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text, client_phone text,
        service_type text, description text, status text NOT NULL DEFAULT 'new', source text, lead_origin text,
        created_at timestamptz NOT NULL DEFAULT now(), lead_confirmed boolean NOT NULL DEFAULT false,
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
        lead_pending boolean GENERATED ALWAYS AS (source IS NOT NULL AND source <> 'manual' AND NOT lead_confirmed) STORED
      );
      ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS client_visible boolean NOT NULL DEFAULT false;
      ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS call_answered boolean;
    `)
  })

  beforeEach(async () => {
    await db.exec(
      `DELETE FROM admin_deferred; DELETE FROM meeting_reminders; DELETE FROM calendar_events; DELETE FROM client_leads;
       DELETE FROM outreach_leads; DELETE FROM projects; DELETE FROM contacts;`,
    )
  })

  const q1 = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]
  const newId = async (sql: string, params: unknown[] = []) => (await q1<{ id: string }>(sql, params)).id

  let day = 6
  function form(context: unknown, over: Record<string, unknown> = {}) {
    const start = inDays(day++)
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(start)
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit', hour12: false }).format(start)
    return {
      context,
      title: 'Schůzka k webu',
      date,
      time,
      minutes: 45,
      note: null,
      guests: [{ name: 'Jana Nováková', email: 'jana@example.cz', phone: '777 111 222' }],
      projectId: null,
      clientVisible: false,
      sendInvites: true,
      subject: 'Pozvánka na schůzku',
      intro: 'Dobrý den,\n\nposílám odkaz.',
      demoUrl: null,
      reminders: true,
      ...over,
    }
  }

  /** Co vznikne: tvar řádků bez id a zdroje. */
  async function shape(eventId: string) {
    const ev = await q1<{ source: string; meet_url: string | null; lead_id: string | null }>(
      `SELECT source, meet_url, lead_id::text AS lead_id FROM calendar_events WHERE id = $1`, [eventId],
    )
    const paired = await q1<{ n: number }>(`SELECT count(*)::int AS n FROM client_leads WHERE calendar_event_id = $1`, [eventId])
    const gs = await guests(eventId)
    return {
      source: ev.source,
      shape: {
        meet: ev.meet_url !== null,
        lead: ev.lead_id !== null || paired.n === 1,
        guests: gs.map((g) => ({ email: g.email, invite: g.invite_status })),
        invitesQueued: (await deferred('meeting_invite')).length,
      },
    }
  }

  it('kalendář, kontakt, Hovory, asistent, e-mail a poptávka vytvoří totéž, liší se jen zdroj', async () => {
    const contactId = await newId(
      `INSERT INTO contacts (display_name, email, phone) VALUES ('Jana Nováková', 'jana@example.cz', '+420777111222') RETURNING id::text`,
    )
    const leadId = await newId(`INSERT INTO client_leads (company_name, email) VALUES ('Firma Jana', 'jana@example.cz') RETURNING id::text`)
    const outreachId = await newId(
      `INSERT INTO outreach_leads (source_updated_at, status, external_id, company_name, contact_name, email) VALUES (now(), 'called', gen_random_uuid()::text, 'Dílna', 'Jana Nováková', 'jana@example.cz') RETURNING id::text`,
    )
    const projectId = await newId(
      `INSERT INTO projects (client_name, client_email, client_phone, source, lead_origin, service_type, description)
       VALUES ('Jana Nováková', 'jana@example.cz', '777 111 222', 'web_contact_form', 'vizeon', 'Web', 'Chci nový web') RETURNING id::text`,
    )
    const contexts = [
      { kind: 'kalendar' },
      { kind: 'kontakt', contactId },
      { kind: 'hovory', leadId },
      { kind: 'asistent', outreachId },
      { kind: 'email', target: { kind: 'contact', id: contactId } },
      { kind: 'poptavka', projectId },
    ]
    const seen: { source: string; shape: unknown }[] = []
    for (const context of contexts) {
      await db.exec('DELETE FROM admin_deferred')
      const res = await domluvitSchuzku(form(context))
      if (!res.ok) throw new Error(`${(context as { kind: string }).kind}: ${res.error}`)
      seen.push(await shape(res.eventId))
    }
    expect(seen.map((x) => x.source)).toEqual(['kalendar', 'kontakt', 'hovory', 'asistent', 'email', 'poptavka'])
    for (const x of seen) {
      expect(x.shape).toEqual({ meet: true, lead: true, guests: [{ email: 'jana@example.cz', invite: 'pending' }], invitesQueued: 1 })
    }
    expect(createMeet).toHaveBeenCalledTimes(6)
    // Nic neodešlo hned: pozvánky čekají na „Zpět".
    expect(mail).not.toHaveBeenCalled()
  })

  it('Hovory: schůzka patří danému kontaktu v Hovorech, nový nevznikne a dostane kontakt hosta', async () => {
    const leadId = await newId(`INSERT INTO client_leads (company_name, lead_status) VALUES ('Kavárna', 'warm') RETURNING id::text`)
    const res = await domluvitSchuzku(form({ kind: 'hovory', leadId }))
    if (!res.ok) throw new Error(res.error)
    expect((await q1<{ n: number }>(`SELECT count(*)::int AS n FROM client_leads`)).n).toBe(1)
    const lead = await q1<{ calendar_event_id: string; contact_id: string | null; next_action_type: string }>(
      `SELECT calendar_event_id::text AS calendar_event_id, contact_id::text AS contact_id, next_action_type FROM client_leads`,
    )
    expect(lead).toMatchObject({ calendar_event_id: res.eventId, next_action_type: 'meeting' })
    expect(lead.contact_id).not.toBeNull()
  })

  it('asistent: firma převzatá, událost ji nese, Zpět nechá kontakt v Hovorech s „Domluvit schůzku"', async () => {
    const outreachId = await newId(
      `INSERT INTO outreach_leads (source_updated_at, status, external_id, company_name, contact_name, email, demo_url) VALUES (now(), 'called', gen_random_uuid()::text, 'Dílna', 'Petr', 'dilna@example.cz', 'https://ukazka.cz') RETURNING id::text`,
    )
    const res = await domluvitSchuzku(form({ kind: 'asistent', outreachId }, { guests: [{ name: 'Petr', email: 'dilna@example.cz', phone: null }] }))
    if (!res.ok) throw new Error(res.error)
    const firm = await q1<{ handled_reason: string; client_lead_id: string }>(
      `SELECT handled_reason, client_lead_id::text AS client_lead_id FROM outreach_leads`,
    )
    expect(firm.handled_reason).toBe('prevzato')
    // Kontakt firmy v Kontaktech vznikl (sloupec outreach_leads.contact_id tahle databáze nemá).
    expect((await db.query(`SELECT 1 FROM contacts WHERE email = 'dilna@example.cz'`)).rows.length).toBe(1)
    const ev = await q1<{ outreach_lead_id: string }>(`SELECT outreach_lead_id::text AS outreach_lead_id FROM calendar_events`)
    expect(ev.outreach_lead_id).toBe(outreachId)
    const lead = await q1<{ id: string; notes: string; lead_status: string }>(`SELECT id::text, notes, lead_status FROM client_leads`)
    expect(lead).toMatchObject({ id: firm.client_lead_id, lead_status: 'new' })
    expect(lead.notes).toContain('Z Growth OS')

    expect((await undoMeeting(res.eventId, res.undo, { deleteMeet })).ok).toBe(true)
    const after = await q1<{ next_action: string; next_action_date: string | null }>(`SELECT next_action, next_action_date FROM client_leads`)
    expect(after).toEqual({ next_action: 'Domluvit schůzku', next_action_date: null })
    expect((await db.query(`SELECT 1 FROM calendar_events`)).rows).toEqual([])
  })

  it('e-mail firmě od asistenta jde stejně jako z asistenta, jen se zdrojem email', async () => {
    const outreachId = await newId(`INSERT INTO outreach_leads (source_updated_at, status, external_id, company_name, email) VALUES (now(), 'called', gen_random_uuid()::text, 'Dílna', 'dilna@example.cz') RETURNING id::text`)
    const res = await domluvitSchuzku(form({ kind: 'email', target: { kind: 'outreach', id: outreachId } }))
    if (!res.ok) throw new Error(res.error)
    const ev = await q1<{ source: string; outreach_lead_id: string }>(`SELECT source, outreach_lead_id::text AS outreach_lead_id FROM calendar_events`)
    expect(ev).toEqual({ source: 'email', outreach_lead_id: outreachId })
  })

  it('poptávka: host je kontakt poptávky, text jde do Hovorů, poptávka zmizí, Zpět nechá událost bez Meetu', async () => {
    const projectId = await newId(
      `INSERT INTO projects (client_name, client_email, client_phone, source, lead_origin, service_type, description)
       VALUES ('Jana Nováková', 'jana@example.cz', '777 111 222', 'web_contact_form', 'vizeon', 'Web', 'Chci nový web') RETURNING id::text`,
    )
    const res = await domluvitSchuzku(form({ kind: 'poptavka', projectId }))
    if (!res.ok) throw new Error(res.error)
    expect(res.undo).toBe('revert')
    expect((await db.query(`SELECT 1 FROM projects`)).rows).toEqual([])
    const contact = await q1<{ id: string }>(`SELECT id::text FROM contacts`)
    const [g] = (await db.query<{ contact_id: string }>(`SELECT contact_id::text FROM meeting_guests`)).rows
    expect(g.contact_id).toBe(contact.id)
    const lead = await q1<{ notes: string }>(`SELECT notes FROM client_leads`)
    expect(lead.notes).toContain('Chci nový web')

    expect((await undoMeeting(res.eventId, 'revert', { deleteMeet })).ok).toBe(true)
    const ev = await q1<{ meet_url: string | null }>(`SELECT meet_url FROM calendar_events WHERE id = $1`, [res.eventId])
    expect(ev.meet_url).toBeNull()
    expect((await q1<{ n: number }>(`SELECT count(*)::int AS n FROM client_leads`)).n).toBe(1)
  })

  it('poptávka s termínem z objednávky: termín se upraví na schůzku, druhý nevznikne', async () => {
    const projectId = await newId(
      `INSERT INTO projects (client_name, client_email, source, lead_origin) VALUES ('Jana', 'jana@example.cz', 'web_booking', 'vizeon') RETURNING id::text`,
    )
    const booked = inDays(9)
    const eventId = await newId(
      `INSERT INTO calendar_events (title, starts_at, ends_at, project_id) VALUES ('Rezervace', $1, $2, $3) RETURNING id::text`,
      [booked.toISOString(), new Date(booked.getTime() + 3_600_000).toISOString(), projectId],
    )
    const res = await domluvitSchuzku(form({ kind: 'poptavka', projectId }, { title: 'Schůzka s Janou', minutes: 30 }))
    if (!res.ok) throw new Error(res.error)
    expect(res.eventId).toBe(eventId)
    const rows = (await db.query<{ title: string; source: string; minutes: number }>(
      `SELECT title, source, extract(epoch FROM ends_at - starts_at)::int / 60 AS minutes FROM calendar_events`,
    )).rows
    expect(rows).toEqual([{ title: 'Schůzka s Janou', source: 'poptavka', minutes: 30 }])
  })

  it('odmítne formulář bez kontaktu a host s nečitelným e-mailem, Google nevolá', async () => {
    expect((await domluvitSchuzku(form({ kind: 'kalendar' }, { guests: [] }))).ok).toBe(false)
    expect((await domluvitSchuzku(form({ kind: 'kalendar' }, { guests: [{ name: 'X', email: 'neni-email', phone: null }] }))).ok).toBe(false)
    expect((await domluvitSchuzku(form({ kind: 'kalendar' }, { minutes: 721 }))).ok).toBe(false)
    expect(createMeet).not.toHaveBeenCalled()
  })

  describe('Hovory přesouvají a ruší přes službu', () => {
    const payload = (lead: { company_name: string }, date: string | null, time: string | null): LeadPayload => ({
      company_name: lead.company_name,
      contact_name: null,
      phone: null,
      email: 'jana@example.cz',
      lead_status: 'warm',
      next_action: 'Schůzka',
      next_action_date: date,
      next_action_time: time,
      next_action_type: 'meeting',
      notes: null,
      estimated_value: null,
      call_answered: null,
    })

    async function meetingFromCalls() {
      const leadId = await newId(`INSERT INTO client_leads (company_name, email) VALUES ('Kavárna', 'jana@example.cz') RETURNING id::text`)
      const res = await domluvitSchuzku(form({ kind: 'hovory', leadId }))
      if (!res.ok) throw new Error(res.error)
      await deliverInvites()
      mail.mockClear()
      await db.exec(`DELETE FROM admin_deferred`)
      return { leadId, eventId: res.eventId }
    }

    it('přesun v Hovorech posune Google i hosty; bez přání klientovi nic, s přáním zpráva', async () => {
      const { leadId, eventId } = await meetingFromCalls()
      const tokenBefore = (await guests(eventId))[0].attendance_token
      const later = inDays(day++, 14)
      const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(later)
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit', hour12: false }).format(later)

      const silent = await updateLead(leadId, payload({ company_name: 'Kavárna' }, date, time))
      expect(silent.meetingMove).toMatchObject({ eventId, noticeQueued: false })
      expect(moveMeet).toHaveBeenCalledTimes(1)
      const ev = await q1<{ starts_at: string }>(`SELECT starts_at FROM calendar_events WHERE id = $1`, [eventId])
      expect(new Date(ev.starts_at).toISOString()).toBe(later.toISOString())
      expect((await guests(eventId))[0].attendance_token).not.toBe(tokenBefore)
      expect((await db.query(`SELECT 1 FROM meeting_reminders WHERE kind = 'changed'`)).rows).toEqual([])

      const again = inDays(day++, 15)
      const d2 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(again)
      const t2 = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit', hour12: false }).format(again)
      const loud = await updateLead(leadId, payload({ company_name: 'Kavárna' }, d2, t2), { notifyClient: true })
      expect(loud.meetingMove?.noticeQueued).toBe(true)
      expect((await db.query(`SELECT 1 FROM meeting_reminders WHERE kind = 'changed'`)).rows.length).toBeGreaterThan(0)
      expect(mail).not.toHaveBeenCalled()
    })

    it('smazání kontaktu se schůzkou bez souhlasu klientovi nic nepošle, schůzka zmizí i z Googlu', async () => {
      const { leadId, eventId } = await meetingFromCalls()
      await deleteLead(leadId)
      expect((await db.query(`SELECT 1 FROM calendar_events WHERE id = $1`, [eventId])).rows).toEqual([])
      expect((await db.query(`SELECT 1 FROM client_leads`)).rows).toEqual([])
      expect(await deferred('meeting_cancel_notice')).toEqual([])
      expect((await deferred('google_event_delete')).length).toBe(1)
      await makeDue()
      await processDueDeferredJobs()
      expect(mail).not.toHaveBeenCalled()
    })

    it('smazání se souhlasem pošle hostovi zprávu o zrušení', async () => {
      const { leadId } = await meetingFromCalls()
      await deleteLead(leadId, { notifyClient: true })
      expect((await deferred('meeting_cancel_notice')).length).toBe(1)
    })
  })

  describe('pravidla formuláře', () => {
    const g = (over: Partial<GuestDraft> = {}): GuestDraft => ({ key: 'a', contactId: null, name: 'Jana', email: 'jana@example.cz', phone: '', ...over })
    const state = (over: Record<string, unknown> = {}) => ({
      title: 'Schůzka', date: '2026-12-10', time: '10:00', minutes: 30, guests: [g()], sendInvites: true, subject: 'S', intro: 'T', ...over,
    })

    it('odmítne prázdný čas a formulář bez kontaktu', () => {
      expect(validateMeetingForm(state({ time: '' }))).toMatch(/den a čas/)
      expect(validateMeetingForm(state({ date: '' }))).toMatch(/den a čas/)
      expect(validateMeetingForm(state({ guests: [] }))).toMatch(/kontakt/)
      expect(validateMeetingForm(state())).toBeNull()
    })

    it('host bez e-mailu vypne Poslat pozvánku, jiný host s e-mailem ji zapne', () => {
      expect(canSendInvites([g({ email: '' })])).toBe(false)
      expect(canSendInvites([g({ email: '' }), g({ key: 'b', email: 'petr@example.cz' })])).toBe(true)
      expect(validateMeetingForm(state({ guests: [g({ email: 'spatne' })] }))).toMatch(/nejde přečíst/)
    })
  })
})
