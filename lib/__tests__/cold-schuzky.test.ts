import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Cold calling a zbytek adminu (R-179, CC03) proti skutečnému Postgresu se SQL
 * z migrací schůzek (114–162) a cold callingu (165), Google a Resend podstrčené.
 *
 * Hlídá: Schůzka z volacího režimu dá událost se zdrojem `cold`, kontakt
 * v Kontaktech i v Hovorech a schůzku u firmy; Zpět vrátí všechno. Warm založí
 * kontakt v Hovorech a Zpět ho smaže. Schůzka domluvená později v Hovorech se
 * firmě přičte jen jednou. Přesun drží čas, zrušení výsledek Zrušena a čísla
 * nechá. Proběhla? se zapíše a vrátí. Převod na zakázku udělá z firmy Klienta.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

const createMeet = vi.fn(async (_i: { title: string; description: string; startsAt: string; endsAt: string }) => ({
  googleEventId: `g-${Math.random().toString(36).slice(2)}`,
  meetUrl: 'https://meet.google.com/abc-defg-hij',
}))
const moveMeet = vi.fn(async (_id: string, _t: { startsAt: string; endsAt: string }) => {})
const deleteMeet = vi.fn(async (_id: string) => {})
const mail = vi.fn(async (_m: unknown) => ({ ok: true as const, id: 'resend-1' }))

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, adminActorEmail: async () => 'admin@example.cz' }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: vi.fn(async () => true) }))
vi.mock('@/lib/invoices', () => ({ parseInvoiceForm: vi.fn(), insertInvoice: vi.fn() }))
vi.mock('@/lib/notifications', () => ({ createNotification: vi.fn(async () => {}) }))
vi.mock('@/lib/admin/vizeon-mail', () => ({ sendVizeonMail: (m: unknown) => mail(m), vizeonMailConfigured: () => true }))
vi.mock('@/lib/admin/sms', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/sms')>()),
  sendSms: vi.fn(async () => ({ ok: true as const, id: null })),
}))
vi.mock('@/lib/admin/google/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/google/calendar')>()),
  createMeetEvent: (i: { title: string; description: string; startsAt: string; endsAt: string }) => createMeet(i),
  moveGoogleEvent: (id: string, t: { startsAt: string; endsAt: string }) => moveMeet(id, t),
  deleteGoogleEvent: (id: string) => deleteMeet(id),
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { cancelMeeting, createMeeting, moveMeeting, restoreMeeting, undoMeeting } from '@/lib/admin/meetings'
import { domluvitSchuzku, undoCalendarMeeting } from '@/app/meeting-actions'
import { convertLeadToProject } from '@/app/calls-actions'
import { recordColdCall, undoColdCall } from '@/lib/admin/cold/calls'
import {
  coldLeadIdFor,
  coldMeetingsToConfirmQuery,
  mapColdMeetingsToConfirm,
  restoreColdMeetingOutcome,
  setColdMeetingOutcome,
} from '@/lib/admin/cold/handoff'
import { adminDb } from '@/lib/admin/db'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text, phone text, source text NOT NULL DEFAULT 'manual',
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
  last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO admin_settings (id) VALUES (true);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text NOT NULL DEFAULT 'cold',
  next_action text, next_action_type text, next_action_date date, next_action_time time,
  notes text, estimated_value numeric,
  reminder_day_before_sent boolean DEFAULT false, reminder_2h_before_sent boolean DEFAULT false,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  updated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE lead_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid REFERENCES client_leads(id) ON DELETE CASCADE,
  content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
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
  service_type text, description text, notes text, status text NOT NULL DEFAULT 'new', progress int, price numeric,
  paid boolean, source text, lead_origin text, public_token uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(), lead_confirmed boolean NOT NULL DEFAULT false,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL
);
CREATE TABLE project_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid, content text, created_at timestamptz);
ALTER TABLE client_leads ADD COLUMN calendar_event_id uuid REFERENCES calendar_events(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX calendar_events_lead_id_key ON calendar_events (lead_id) WHERE lead_id IS NOT NULL;
CREATE UNIQUE INDEX client_leads_calendar_event_id_key ON client_leads (calendar_event_id) WHERE calendar_event_id IS NOT NULL;
`

const MIGRATIONS = [
  '114_hovory_od_asistenta.sql',
  '115_schuzky_google_meet.sql',
  '128_schuzky_pripominky.sql',
  '157_ucast_na_schuzce.sql',
  '158_fronta_odkladu.sql',
  '159_zruseni_schuzky.sql',
  '162_schuzky_hoste.sql',
  '165_cold_calling.sql',
]

function inDays(days: number, hourUtc = 13): Date {
  const d = new Date(Date.now() + days * 86_400_000)
  d.setUTCHours(hourUtc, 0, 0, 0)
  return d
}

let day = 3
function form(context: unknown, over: Record<string, unknown> = {}) {
  const start = inDays(day++)
  return {
    context,
    title: 'Schůzka: Kadeřnictví Lenka',
    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(start),
    time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit', hour12: false }).format(start),
    minutes: 45,
    note: null,
    guests: [{ name: 'Lenka Malá', email: 'lenka@example.cz', phone: '777 222 333' }],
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

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]
const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).n

type Firm = {
  status: string
  attempts: number
  client_lead_id: string | null
  contact_id: string | null
  meeting_booked_at: Date | null
  meeting_at: Date | null
  meeting_event_id: string | null
  meeting_outcome: string | null
  won_project_id: string | null
}
const firm = (id: string) =>
  one<Firm>(
    `SELECT status, attempts, client_lead_id::text AS client_lead_id, contact_id::text AS contact_id, meeting_booked_at, meeting_at,
            meeting_event_id::text AS meeting_event_id, meeting_outcome, won_project_id::text AS won_project_id
       FROM cold_leads WHERE id = $1`,
    [id],
  )

async function coldLead(company = 'Kadeřnictví Lenka', phone = '+420777222333'): Promise<string> {
  return (
    await one<{ id: string }>(
      `INSERT INTO cold_leads (company, contact_name, phone, email, industry, industry_key)
       VALUES ($1, 'Lenka Malá', $2, 'lenka@example.cz', 'Kadeřnictví', 'kadernictvi') RETURNING id::text`,
      [company, phone],
    )
  ).id
}

const coldCtx = (leadId: string) => ({ kind: 'cold', leadId, callerId: null, callNote: 'Chce web s rezervacemi', durationS: 95 })

beforeAll(async () => {
  vi.stubEnv('GOOGLE_TOKEN_KEY', randomBytes(32).toString('base64'))
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of MIGRATIONS) await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8'))
  // Nahrávky Voice jen v rozsahu, který čte Proběhla? (celá tabulka má migrace 139 a 162).
  await db.exec(`CREATE TABLE voice_meetings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), calendar_event_id uuid)`)
  // 165 jde pustit podruhé.
  await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', '165_cold_calling.sql'), 'utf8'))
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  vi.unstubAllEnvs()
  await db.close()
})

beforeEach(async () => {
  for (const f of [createMeet, moveMeet, deleteMeet, mail]) f.mockClear()
  await db.exec(`
    DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM meeting_guests; DELETE FROM admin_deferred;
    UPDATE client_leads SET calendar_event_id = NULL; DELETE FROM calendar_events; DELETE FROM client_leads;
    DELETE FROM projects; DELETE FROM contacts;
  `)
})

describe('Schůzka z volacího režimu', () => {
  it('dá událost se zdrojem cold, kontakt, řádek v Hovorech a schůzku u firmy', async () => {
    const id = await coldLead()
    await recordColdCall({ leadId: id, outcome: 'no_answer', note: 'nebrala', callbackAt: null, callerId: null, durationS: null })
    const res = await domluvitSchuzku(form(coldCtx(id)))
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const ev = await one<{ source: string; lead_id: string | null; contact_id: string }>(
      `SELECT source, lead_id::text AS lead_id, contact_id::text AS contact_id FROM calendar_events WHERE id = $1`,
      [res.eventId],
    )
    expect(ev.source).toBe('cold')
    const lead = await one<{ id: string; company_name: string; notes: string; contact_id: string }>(
      `SELECT id::text, company_name, notes, contact_id::text AS contact_id FROM client_leads WHERE calendar_event_id = $1`,
      [res.eventId],
    )
    expect(lead.company_name).toBe('Kadeřnictví Lenka')
    expect(lead.notes).toContain('Z cold callingu:')
    expect(lead.notes).toContain('Nezvedl: nebrala')
    expect(lead.notes).toContain('Schůzka: Chce web s rezervacemi')
    const contact = await one<{ id: string; source: string; company: string }>(`SELECT id::text, source, company FROM contacts`)
    expect(contact).toMatchObject({ source: 'cold', company: 'Kadeřnictví Lenka' })
    expect(await count('contacts')).toBe(1)

    const f = await firm(id)
    expect(f).toMatchObject({ status: 'meeting', attempts: 2, client_lead_id: lead.id, contact_id: contact.id, meeting_event_id: res.eventId })
    expect(f.meeting_booked_at).not.toBeNull()
    const call = await one<{ outcome: string; calendar_event_id: string; duration_s: number }>(
      `SELECT outcome, calendar_event_id::text AS calendar_event_id, duration_s FROM cold_calls WHERE outcome = 'meeting'`,
    )
    expect(call).toEqual({ outcome: 'meeting', calendar_event_id: res.eventId, duration_s: 95 })
  })

  it('řádek v Hovorech má Velký zájem, ne Studený kontakt (R-192)', async () => {
    const id = await coldLead()
    const res = await domluvitSchuzku(form(coldCtx(id)))
    if (!res.ok) throw new Error(res.error)
    const lead = await one<{ lead_status: string }>(`SELECT lead_status FROM client_leads WHERE calendar_event_id = $1`, [res.eventId])
    expect(lead.lead_status).toBe('hot')
  })

  it('schůzka u firmy s Warm v Hovorech dá Velký zájem a Zpět vrátí Warm (R-192)', async () => {
    const id = await coldLead()
    const warm = await recordColdCall({ leadId: id, outcome: 'warm', note: null, callbackAt: null, callerId: null, durationS: null, now: new Date(Date.now() - 60_000) })
    if (!warm.ok) throw new Error(warm.error)
    const leadId = (await firm(id)).client_lead_id as string
    const res = await domluvitSchuzku(form(coldCtx(id)))
    if (!res.ok) throw new Error(res.error)
    const status = async () => (await one<{ lead_status: string }>(`SELECT lead_status FROM client_leads WHERE id = $1`, [leadId])).lead_status
    expect(await status()).toBe('hot')
    expect((await undoCalendarMeeting(res.eventId, res.undo)).ok).toBe(true)
    expect(await status()).toBe('warm')
    expect((await firm(id)).status).toBe('warm')
  })

  it('e-mail napsaný u schůzky se uloží k firmě, kontaktu i do Hovorů (R-192)', async () => {
    const id = await coldLead('Barber Kuba', '+420777222444')
    await db.query(`UPDATE cold_leads SET email = NULL WHERE id = $1`, [id])
    const res = await domluvitSchuzku(form(coldCtx(id), { guests: [{ name: 'Kuba', email: 'kuba@barber.cz', phone: '777 222 444' }] }))
    if (!res.ok) throw new Error(res.error)
    expect((await one<{ email: string }>(`SELECT email FROM cold_leads WHERE id = $1`, [id])).email).toBe('kuba@barber.cz')
    expect((await one<{ email: string }>(`SELECT email FROM contacts`)).email).toBe('kuba@barber.cz')
    expect((await one<{ email: string }>(`SELECT email FROM client_leads WHERE calendar_event_id = $1`, [res.eventId])).email).toBe('kuba@barber.cz')
  })

  it('Zpět smaže Meet, událost, řádek v Hovorech i hovor a vrátí firmu', async () => {
    const id = await coldLead()
    const before = await firm(id)
    const res = await domluvitSchuzku(form(coldCtx(id)))
    if (!res.ok) throw new Error(res.error)
    expect(await undoCalendarMeeting(res.eventId, 'delete')).toEqual({ ok: true })
    expect(deleteMeet).toHaveBeenCalledTimes(1)
    expect(await count('calendar_events')).toBe(0)
    expect(await count('client_leads')).toBe(0)
    expect(await count('cold_calls')).toBe(0)
    expect(await firm(id)).toEqual(before)
  })

  it('Nevolat firmu na schůzku nepustí a Google nevolá', async () => {
    const id = await coldLead()
    await db.query(`UPDATE cold_leads SET status = 'do_not_call' WHERE id = $1`, [id])
    const res = await domluvitSchuzku(form(coldCtx(id)))
    expect(res.ok).toBe(false)
    expect(createMeet).not.toHaveBeenCalled()
  })
})

describe('Warm', () => {
  it('založí kontakt a řádek v Hovorech s poznámkou ze všech hovorů, Zpět ho smaže', async () => {
    const id = await coldLead()
    const now = new Date()
    await recordColdCall({ leadId: id, outcome: 'no_answer', note: null, callbackAt: null, callerId: null, durationS: null, now: new Date(now.getTime() - 60_000) })
    const res = await recordColdCall({ leadId: id, outcome: 'warm', note: 'Ozvat se po Novém roce', callbackAt: null, callerId: null, durationS: 60, now })
    if (!res.ok) throw new Error(res.error)

    const lead = await one<{ id: string; lead_status: string; next_action: string; next_action_type: string; notes: string; contact_id: string }>(
      `SELECT id::text, lead_status, next_action, next_action_type, notes, contact_id::text AS contact_id FROM client_leads`,
    )
    expect(lead).toMatchObject({ lead_status: 'warm', next_action: 'Zavolat', next_action_type: 'call' })
    expect(lead.notes.split('\n').slice(1)).toEqual([expect.stringContaining('Nezvedl'), expect.stringContaining('Warm call: Ozvat se po Novém roce')])
    expect(await firm(id)).toMatchObject({ status: 'warm', client_lead_id: lead.id, contact_id: lead.contact_id })
    expect(await coldLeadIdFor({ clientLeadId: lead.id })).toBe(id)
    expect(await coldLeadIdFor({ contactId: lead.contact_id })).toBe(id)

    expect((await undoColdCall(res.callId)).ok).toBe(true)
    expect(await count('client_leads')).toBe(0)
    expect(await firm(id)).toMatchObject({ status: 'no_answer', client_lead_id: null, contact_id: null })
    // Kontakt v Kontaktech zůstává: je to člověk, ne hovor.
    expect(await count('contacts')).toBe(1)
  })

  it('druhý Warm u firmy s řádkem v Hovorech dá termín a poznámku tam, Zpět je vrátí (R-192)', async () => {
    const id = await coldLead()
    const first = await recordColdCall({ leadId: id, outcome: 'warm', note: null, callbackAt: null, callerId: null, durationS: null, now: new Date(Date.now() - 60_000) })
    if (!first.ok) throw new Error(first.error)
    const leadId = (await firm(id)).client_lead_id as string
    await db.query(`UPDATE cold_leads SET status = 'callback', next_call_at = now() WHERE id = $1`, [id])

    const at = inDays(2, 9)
    const res = await recordColdCall({ leadId: id, outcome: 'warm', note: 'Volat majitelce', callbackAt: null, warmAt: at, callerId: null, durationS: 40 })
    if (!res.ok) throw new Error(res.error)
    expect(await count('client_leads')).toBe(1)
    const lead = await one<{ lead_status: string; next_action: string; next_action_date: string | null }>(
      `SELECT lead_status, next_action, next_action_date::text AS next_action_date FROM client_leads WHERE id = $1`,
      [leadId],
    )
    expect(lead.lead_status).toBe('warm')
    expect(lead.next_action).toBe('Zavolat')
    expect(lead.next_action_date).toBe(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(at))
    expect((await one<{ content: string }>(`SELECT content FROM lead_notes WHERE lead_id = $1`, [leadId])).content).toContain('Volat majitelce')

    expect((await undoColdCall(res.callId)).ok).toBe(true)
    expect(await count('client_leads')).toBe(1)
    expect(await count('lead_notes')).toBe(0)
    const back = await one<{ next_action_date: string | null }>(`SELECT next_action_date::text AS next_action_date FROM client_leads WHERE id = $1`, [leadId])
    expect(back.next_action_date).toBeNull()
  })

  it('schůzka domluvená později v Hovorech se firmě přičte jen jednou', async () => {
    const id = await coldLead()
    await recordColdCall({ leadId: id, outcome: 'warm', note: null, callbackAt: null, callerId: null, durationS: null })
    const leadId = (await firm(id)).client_lead_id as string

    const first = await domluvitSchuzku(form({ kind: 'hovory', leadId }))
    if (!first.ok) throw new Error(first.error)
    const after1 = await firm(id)
    expect(after1).toMatchObject({ status: 'meeting', meeting_event_id: first.eventId })

    // Druhá schůzka (třeba po zrušení té první) čísla nemění.
    await cancelMeeting(first.eventId)
    const second = await createMeeting({
      title: 'Druhá schůzka',
      startsAt: inDays(20).toISOString(),
      durationMin: 30,
      guests: [{ name: 'Lenka Malá', email: 'lenka@example.cz', phone: null }],
      source: 'hovory',
      leadId,
      reminders: false,
      sendInvites: false,
    })
    if (!second.ok) throw new Error(second.error)
    const after2 = await firm(id)
    expect(after2.meeting_booked_at).toEqual(after1.meeting_booked_at)
    expect(after2.meeting_event_id).toBe(first.eventId)
    expect(after2.meeting_outcome).toBe('cancelled')
  })

  it('Zpět u schůzky z Hovorů ji od firmy odepíše a vrátí Warm', async () => {
    const id = await coldLead()
    await recordColdCall({ leadId: id, outcome: 'warm', note: null, callbackAt: null, callerId: null, durationS: null })
    const leadId = (await firm(id)).client_lead_id as string
    const res = await domluvitSchuzku(form({ kind: 'hovory', leadId }))
    if (!res.ok) throw new Error(res.error)
    expect(await undoMeeting(res.eventId)).toEqual({ ok: true })
    expect(await firm(id)).toMatchObject({ status: 'warm', meeting_booked_at: null, meeting_event_id: null, client_lead_id: leadId })
  })
})

describe('přesun, zrušení a Proběhla?', () => {
  it('přesun drží čas, zrušení dá Zrušena a čísla nechá, Zpět výsledek vrátí', async () => {
    const id = await coldLead()
    const res = await domluvitSchuzku(form(coldCtx(id)))
    if (!res.ok) throw new Error(res.error)

    const later = inDays(30)
    const moved = await moveMeeting(res.eventId, { startsAt: later.toISOString() })
    expect(moved.ok).toBe(true)
    expect((await firm(id)).meeting_at?.toISOString()).toBe(later.toISOString())

    const snapshot = await cancelMeeting(res.eventId)
    if (!snapshot) throw new Error('nezrušeno')
    const cancelled = await firm(id)
    expect(cancelled).toMatchObject({ status: 'meeting', meeting_outcome: 'cancelled', meeting_event_id: res.eventId })
    expect(cancelled.meeting_booked_at).not.toBeNull()

    await restoreMeeting(snapshot)
    expect((await firm(id)).meeting_outcome).toBeNull()
  })

  it('po termínu se ptá Proběhla?, nahrávka napoví, zápis i Zpět', async () => {
    const id = await coldLead()
    const res = await domluvitSchuzku(form(coldCtx(id)))
    if (!res.ok) throw new Error(res.error)
    const ask = async () => mapColdMeetingsToConfirm((await adminDb.batch([coldMeetingsToConfirmQuery(new Date())]))[0])

    expect(await ask()).toEqual([])
    await db.query(`UPDATE cold_leads SET meeting_at = now() - interval '2 hours' WHERE id = $1`, [id])
    await db.query(`INSERT INTO voice_meetings (calendar_event_id) VALUES ($1)`, [res.eventId])
    expect(await ask()).toEqual([expect.objectContaining({ leadId: id, company: 'Kadeřnictví Lenka', recorded: true, eventId: res.eventId })])

    const set = await setColdMeetingOutcome(id, 'held')
    if (!set.ok) throw new Error(set.error)
    expect((await firm(id)).meeting_outcome).toBe('held')
    expect(await ask()).toEqual([])

    expect(await restoreColdMeetingOutcome(id, set.previous)).toBe(true)
    expect((await firm(id)).meeting_outcome).toBeNull()
  })

  it('Proběhla? u firmy bez schůzky nejde', async () => {
    const id = await coldLead()
    expect(await setColdMeetingOutcome(id, 'held')).toEqual({ ok: false, error: 'Tahle firma schůzku nemá.' })
  })
})

describe('klient', () => {
  it('převod kontaktu z Hovorů na zakázku udělá z firmy Klienta', async () => {
    const id = await coldLead()
    await recordColdCall({ leadId: id, outcome: 'warm', note: null, callbackAt: null, callerId: null, durationS: null })
    const leadId = (await firm(id)).client_lead_id as string
    await convertLeadToProject(leadId)
    const project = await one<{ id: string }>(`SELECT id::text FROM projects`)
    expect(await firm(id)).toMatchObject({ status: 'won', won_project_id: project.id })
  })
})
