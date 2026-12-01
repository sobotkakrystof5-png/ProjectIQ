import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Sekce Schůzky a panel schůzky (R-177, SC03) proti Postgresu se SQL z migrací
 * 114, 115, 128, 157, 158, 159 a 162.
 *
 * Hlídá: výpis schůzek podle okna, kontaktu (hlavní i host), zakázky a jedné
 * události, s nahrávkou Voice, jedním kolem do databáze; přiřazení nahrávky ke
 * schůzce a odpojení (cizí id neprojde); panel a přidání či odebrání hosta přes
 * server action (pozvánka nebo zpráva jen jemu, Zpět).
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

import { setAdminDbForTests, type AdminDriver } from '@/lib/admin/db'
import {
  assignRecording,
  createMeeting,
  listMeetings,
  recordingMeetingSuggestions,
  recordingsWithoutMeeting,
} from '@/lib/admin/meetings'
import { resetVoiceProbeForTests } from '@/lib/admin/meetings/schema'
import {
  addMeetingGuest,
  assignRecordingToMeeting,
  getMeetingPanel,
  removeMeetingGuest,
  restoreMeetingGuest,
  undoAddMeetingGuest,
} from '@/app/meeting-actions'
import { groupUpcoming } from '@/lib/admin/meetings/group'
import { processDueDeferredJobs } from '@/lib/admin/deferred-jobs'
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
CREATE TABLE voice_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid, title text, started_at timestamptz NOT NULL, ended_at timestamptz,
  status text NOT NULL DEFAULT 'done', contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  summary jsonb, updated_at timestamptz NOT NULL DEFAULT now()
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
  '162_schuzky_hoste.sql',
]

let rounds = 0

function inDays(days: number, hourUtc = 13): Date {
  const d = new Date(Date.now() + days * 86_400_000)
  d.setUTCHours(hourUtc, 0, 0, 0)
  return d
}

const invite = { subject: 'Pozvánka na schůzku', intro: 'Dobrý den,\n\nposílám odkaz na schůzku.', demoUrl: null }

async function meeting(overrides: Partial<Parameters<typeof createMeeting>[0]> = {}): Promise<string> {
  const res = await createMeeting({
    title: 'Schůzka k webu',
    startsAt: inDays(2).toISOString(),
    durationMin: 45,
    note: 'Projdeme návrh',
    guests: [
      { name: 'Jana Nováková', email: 'jana@example.cz', phone: '777 111 222' },
      { name: 'Petr Svoboda', email: 'petr@example.cz', phone: null },
    ],
    source: 'schuzky',
    reminders: true,
    sendInvites: true,
    invite,
    ...overrides,
  })
  if (!res.ok) throw new Error(res.error)
  return res.eventId
}

async function contactOf(email: string): Promise<string> {
  return (await db.query<{ id: string }>(`SELECT id::text FROM contacts WHERE email = $1`, [email])).rows[0].id
}

async function deliverInvites() {
  await db.exec(`
    UPDATE admin_deferred SET send_after = now() - interval '1 minute' WHERE status = 'pending';
    UPDATE meeting_guests SET invite_send_after = now() - interval '1 minute' WHERE invite_status = 'pending';
  `)
  await processDueDeferredJobs()
}

beforeAll(async () => {
  vi.stubEnv('GOOGLE_TOKEN_KEY', randomBytes(32).toString('base64'))
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of BEFORE) await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8'))
  const driver = pgliteAdminDriver(db)
  const counting: AdminDriver = {
    transaction(queries) {
      rounds++
      return driver.transaction(queries)
    },
  }
  setAdminDbForTests(counting)
  resetVoiceProbeForTests()
})

afterAll(async () => {
  setAdminDbForTests(null)
  vi.unstubAllEnvs()
  await db.close()
})

beforeEach(async () => {
  for (const f of [createMeet, moveMeet, deleteMeet, mail, sms, notifyMock]) f.mockClear()
  afterCallbacks.length = 0
  await db.exec(
    `DELETE FROM voice_meetings; DELETE FROM admin_deferred; DELETE FROM meeting_reminders; DELETE FROM calendar_events;
     DELETE FROM client_leads; DELETE FROM projects; DELETE FROM contacts;`,
  )
})

const FAR = { from: '1970-01-01T00:00:00Z', to: '9999-01-01T00:00:00Z' }

describe('výpis schůzek (Schůzky, Kontakt, panel)', () => {
  it('okno, hlavní kontakt i host, zakázka, jedna událost a pořadí', async () => {
    const first = await meeting()
    const project = (await db.query<{ id: string }>(
      `INSERT INTO projects (client_name, service_type) VALUES ('Novák s.r.o.', 'Web') RETURNING id::text`,
    )).rows[0].id
    const second = await meeting({
      title: 'Předání webu',
      startsAt: inDays(10).toISOString(),
      guests: [{ name: 'Petr Svoboda', email: 'petr@example.cz', phone: null }],
      projectId: project,
    })

    const soon = await listMeetings({ from: new Date().toISOString(), to: inDays(5).toISOString() })
    expect(soon.map((m) => m.id)).toEqual([first])
    expect(soon[0]).toMatchObject({ note: 'Projdeme návrh', consultation: false, recordings: [] })
    expect(soon[0].guests.map((g) => g.email)).toEqual(['jana@example.cz', 'petr@example.cz'])

    expect((await listMeetings({ ...FAR, contactId: await contactOf('jana@example.cz') })).map((m) => m.id)).toEqual([first])
    expect((await listMeetings({ ...FAR, contactId: await contactOf('petr@example.cz') })).map((m) => m.id)).toEqual([first, second])
    const byProject = await listMeetings({ ...FAR, projectId: project })
    expect(byProject.map((m) => m.id)).toEqual([second])
    expect(byProject[0].projectName).toBe('Novák s.r.o. · Web')
    expect((await listMeetings({ ...FAR, eventId: second })).map((m) => m.id)).toEqual([second])
    expect((await listMeetings({ ...FAR, order: 'desc', limit: 1 })).map((m) => m.id)).toEqual([second])
  })

  it('obyčejná událost bez Meetu se neukáže', async () => {
    await db.query(`INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Oběd', now() + interval '1 day', now() + interval '25 hours')`)
    expect(await listMeetings(FAR)).toEqual([])
  })

  it('nahrávka Voice je u své schůzky a výpis stojí jedno kolo do databáze', async () => {
    const eventId = await meeting()
    await db.query(
      `INSERT INTO voice_meetings (title, started_at, calendar_event_id, summary) VALUES ('Nahrávka', now(), $1, '{"title":"x"}'::jsonb)`,
      [eventId],
    )
    await listMeetings(FAR) // sondy na schéma jsou po prvním volání zapamatované
    rounds = 0
    const [m] = await listMeetings(FAR)
    expect(rounds).toBe(1)
    expect(m.recordings).toEqual([expect.objectContaining({ title: 'Nahrávka', hasSummary: true })])
  })

  it('Nadcházející: Dnes, Tento týden, Později podle pražského dne', () => {
    // Středa 2. 12. 2026: týden končí v neděli 6. 12.
    const groups = groupUpcoming(
      [
        { id: 'a', startsAt: '2026-12-02T08:00:00Z' },
        { id: 'b', startsAt: '2026-12-06T20:00:00Z' },
        { id: 'c', startsAt: '2026-12-06T23:30:00Z' }, // v Praze už pondělí 7. 12.
      ],
      '2026-12-02',
    )
    expect(groups.map((g) => [g.label, g.meetings.map((m) => m.id)])).toEqual([
      ['Dnes', ['a']],
      ['Tento týden', ['b']],
      ['Později', ['c']],
    ])
  })
})

describe('nahrávka u schůzky', () => {
  async function voice(startedAt: Date, contactId: string | null = null): Promise<string> {
    return (await db.query<{ id: string }>(
      `INSERT INTO voice_meetings (title, started_at, contact_id) VALUES ('Nahrávka', $1, $2) RETURNING id::text`,
      [startedAt.toISOString(), contactId],
    )).rows[0].id
  }

  it('přiřadí, doplní kontakt ze schůzky a jde odpojit', async () => {
    const eventId = await meeting()
    const rec = await voice(new Date(inDays(2).getTime() + 5 * 60_000))
    expect((await recordingMeetingSuggestions(rec)).map((s) => s.eventId)).toEqual([eventId])
    expect((await recordingsWithoutMeeting()).map((r) => r.id)).toEqual([rec])

    expect(await assignRecordingToMeeting(rec, eventId)).toEqual({ ok: true })
    const row = (await db.query<{ calendar_event_id: string; contact_id: string }>(
      `SELECT calendar_event_id::text, contact_id::text FROM voice_meetings WHERE id = $1`, [rec],
    )).rows[0]
    const main = (await db.query<{ contact_id: string }>(`SELECT contact_id::text FROM calendar_events WHERE id = $1`, [eventId])).rows[0]
    expect(row).toEqual({ calendar_event_id: eventId, contact_id: main.contact_id })
    expect(await recordingsWithoutMeeting()).toEqual([])
    expect((await getMeetingPanel(eventId))?.recordings.map((r) => r.id)).toEqual([rec])

    expect(await assignRecordingToMeeting(rec, null)).toEqual({ ok: true })
    expect((await db.query(`SELECT 1 FROM voice_meetings WHERE id = $1 AND calendar_event_id IS NULL`, [rec])).rows).toHaveLength(1)
  })

  it('cizí nebo neexistující id neprojde, událost bez Meetu taky ne', async () => {
    const rec = await voice(new Date())
    const plain = (await db.query<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Oběd', now(), now() + interval '1 hour') RETURNING id::text`,
    )).rows[0].id
    expect(await assignRecording(rec, plain)).toBe('no-meeting')
    expect(await assignRecording(rec, '00000000-0000-4000-8000-000000000000')).toBe('no-meeting')
    expect(await assignRecording('00000000-0000-4000-8000-000000000000', null)).toBe('no-recording')
    expect(await assignRecordingToMeeting('nesmysl', null)).toMatchObject({ ok: false })
    expect(await assignRecordingToMeeting(rec, "x' OR '1'='1")).toMatchObject({ ok: false })
  })
})

describe('panel schůzky: hosté přes server action', () => {
  let eventId: string
  beforeEach(async () => {
    eventId = await meeting()
    await deliverInvites()
    mail.mockClear()
  })

  it('panel nese hosty a nadcházející schůzku; obyčejná událost ani nesmysl panel nemají', async () => {
    const panel = await getMeetingPanel(eventId)
    expect(panel).toMatchObject({ id: eventId, past: false, title: 'Schůzka k webu' })
    expect(panel?.guests.map((g) => g.inviteStatus)).toEqual(['sent', 'sent'])
    const plain = (await db.query<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Oběd', now(), now() + interval '1 hour') RETURNING id::text`,
    )).rows[0].id
    expect(await getMeetingPanel(plain)).toBeNull()
    expect(await getMeetingPanel('nesmysl')).toBeNull()
  })

  it('Přidat kontakt: pozvánka jen jemu; Zpět do 15 s nic nepošle a hosta smaže', async () => {
    const added = await addMeetingGuest({ eventId, guest: { name: 'Eva Malá', email: 'eva@example.cz', phone: null } })
    if (!added.ok) throw new Error(added.error)
    expect(added.inviteQueued).toBe(true)
    expect(await undoAddMeetingGuest(added.guestId)).toEqual({ ok: true })
    await deliverInvites()
    expect(mail).not.toHaveBeenCalled()
    expect((await getMeetingPanel(eventId))?.guests.map((g) => g.email)).toEqual(['jana@example.cz', 'petr@example.cz'])

    const again = await addMeetingGuest({ eventId, guest: { contactId: await contactOf('eva@example.cz') } })
    expect(again).toMatchObject({ ok: true, inviteQueued: true })
    await deliverInvites()
    expect(mail).toHaveBeenCalledTimes(1)
    expect((mail.mock.calls[0][0] as { to: string }).to).toBe('eva@example.cz')
  })

  it('Odebrat hosta s pozvánkou: zpráva o zrušení jen jemu, Zpět ho vrátí a zprávu zastaví', async () => {
    const jana = (await getMeetingPanel(eventId))!.guests[0]
    expect(await removeMeetingGuest(jana.id, true)).toEqual({ ok: true, mode: 'removed', noticeQueued: true })
    expect((await getMeetingPanel(eventId))?.guests.map((g) => g.email)).toEqual(['petr@example.cz'])
    expect(await restoreMeetingGuest(jana.id)).toEqual({ ok: true })
    await deliverInvites()
    expect(mail).not.toHaveBeenCalled()
    expect((await getMeetingPanel(eventId))?.guests.map((g) => g.email)).toEqual(['jana@example.cz', 'petr@example.cz'])

    await removeMeetingGuest(jana.id, true)
    await deliverInvites()
    expect(mail.mock.calls.map((c) => (c[0] as { to: string }).to)).toEqual(['jana@example.cz'])
  })

  it('odmítne špatný e-mail a cizí id', async () => {
    expect(await addMeetingGuest({ eventId, guest: { name: 'X', email: 'nejde', phone: null } })).toMatchObject({ ok: false })
    expect(await addMeetingGuest({ eventId: 'nesmysl', guest: { name: 'X', email: null, phone: null } })).toMatchObject({ ok: false })
    expect(await removeMeetingGuest('nesmysl', true)).toMatchObject({ ok: false })
    expect(await removeMeetingGuest('00000000-0000-4000-8000-000000000000', true)).toMatchObject({ ok: false })
  })
})
