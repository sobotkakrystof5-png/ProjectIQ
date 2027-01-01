import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Warm Calls (R-219) proti skutečnému Postgresu se SQL z migrací schůzek,
 * cold callingu a 213; Google a Resend podstrčené.
 *
 * Hlídá: Warm call z cold callingu je v Hovorech i ve Warm Calls a Zpět vrátí
 * obojí. Každý výsledek hovoru zapíše termín do Hovorů a Zpět vrátí přesně to,
 * co bylo. Domluvenou schůzku výsledek hovoru nepřepíše. Smazaný řádek Hovorů
 * vezme osobní údaje i odsud. Čísla v přehledu sedí. Bez migrace nic nespadne.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite
let signedIn = true

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({
  requireAuth: async () => {
    if (!signedIn) throw new Error('NEPRIHLASEN')
  },
  adminActorEmail: async () => 'admin@example.cz',
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: vi.fn(async () => true) }))
vi.mock('@/lib/invoices', () => ({ parseInvoiceForm: vi.fn(), insertInvoice: vi.fn() }))
vi.mock('@/lib/notifications', () => ({ createNotification: vi.fn(async () => {}) }))
vi.mock('@/lib/admin/vizeon-mail', () => ({ sendVizeonMail: async () => ({ ok: true, id: 'r-1' }), vizeonMailConfigured: () => true }))
vi.mock('@/lib/admin/sms', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/sms')>()),
  sendSms: vi.fn(async () => ({ ok: true as const, id: null })),
}))
vi.mock('@/lib/admin/google/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/google/calendar')>()),
  createMeetEvent: async () => ({ googleEventId: `g-${Math.random().toString(36).slice(2)}`, meetUrl: 'https://meet.google.com/abc-defg-hij' }),
  moveGoogleEvent: async () => {},
  deleteGoogleEvent: async () => {},
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { cancelMeeting, moveMeeting, restoreMeeting } from '@/lib/admin/meetings'
import { domluvitSchuzku, undoCalendarMeeting } from '@/app/meeting-actions'
import { convertLeadToProject } from '@/app/calls-actions'
import { recordColdCall, undoColdCall } from '@/lib/admin/cold/calls'
import { loadWarmMeetingsToConfirm, recordWarmCall, setWarmMeetingOutcome, undoWarmCall } from '@/lib/admin/warm/calls'
import * as manage from '@/lib/admin/warm/manage'
import { loadWarmPeople, loadWarmPerson, loadWarmQueue, loadWarmToday, WARM_SORT, type WarmGroup } from '@/lib/admin/warm/people'
import { loadWarmOverview } from '@/lib/admin/warm/overview'
import type { WarmOutcome } from '@/lib/admin/warm/model'
import * as actions from '@/app/warm-calls-actions'
import { parseTableParams } from '@/lib/admin-table'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text, phone text, source text NOT NULL DEFAULT 'manual',
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
  last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz
);
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO admin_settings (id) VALUES (true);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text NOT NULL DEFAULT 'cold', call_answered boolean DEFAULT false,
  next_action text, next_action_type text, next_action_date date, next_action_time time,
  notes text, estimated_value numeric,
  reminder_day_before_sent boolean DEFAULT false, reminder_2h_before_sent boolean DEFAULT false,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  updated_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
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
  consultation_slot_id uuid, created_at timestamptz NOT NULL DEFAULT now()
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
  '166_cold_stejne_obory.sql',
  '172_cold_vysledky.sql',
]
const read = (f: string) => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8')
const find = (n: string) => fs.readdirSync(path.join(ROOT, 'migrations')).find((f) => f.startsWith(`${n}_`))!

const one = async <T,>(text: string, params: unknown[] = []) => (await db.query<T>(text, params)).rows[0]
const count = async (from: string, params: unknown[] = []) => (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${from}`, params)).n

const NOW = new Date()
const inDays = (d: number, hourUtc = 9) => {
  const x = new Date(NOW.getTime() + d * 86_400_000)
  x.setUTCHours(hourUtc, 0, 0, 0)
  return x
}
const prague = (d: Date) => ({
  date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(d),
  time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit', hour12: false }).format(d),
})

type Hovory = {
  lead_status: string
  next_action: string | null
  next_action_type: string | null
  d: string | null
  t: string | null
  call_answered: boolean | null
  calendar_event_id: string | null
}
const hovory = (id: string) =>
  one<Hovory>(
    `SELECT lead_status, next_action, next_action_type, next_action_date::text AS d, left(next_action_time::text, 5) AS t, call_answered,
            calendar_event_id::text AS calendar_event_id FROM client_leads WHERE id = $1`,
    [id],
  )
type Warm = { status: string; attempts: number; meeting_booked_at: Date | null; meeting_outcome: string | null; meeting_event_id: string | null; list_id: string | null; client_lead_id: string | null; won_project_id: string | null }
const warm = (id: string) =>
  one<Warm>(
    `SELECT status, attempts, meeting_booked_at, meeting_outcome, meeting_event_id::text AS meeting_event_id, list_id::text AS list_id,
            client_lead_id::text AS client_lead_id, won_project_id::text AS won_project_id FROM warm_leads WHERE id = $1`,
    [id],
  )

async function coldFirm(company = 'Kadeřnictví Lenka', phone = '+420777222333'): Promise<string> {
  return (
    await one<{ id: string }>(
      `INSERT INTO cold_leads (company, contact_name, phone, industry, industry_key) VALUES ($1, 'Lenka Malá', $2, 'Kadeřnictví', 'kadernictvi') RETURNING id::text AS id`,
      [company, phone],
    )
  ).id
}
let n = 0
async function person(over: Partial<manage.NewWarmPerson> = {}): Promise<{ id: string; lead: string }> {
  n++
  const r = await manage.addWarmPerson({
    company: `Salon ${n}`, contactName: 'Jana Nová', phone: `777 100 ${String(100 + n)}`, email: `salon${n}@example.cz`,
    note: null, listId: null, callAt: null, talkedOn: null, ...over,
  })
  if (!r.ok) throw new Error(r.error)
  return { id: r.id, lead: (await warm(r.id)).client_lead_id! }
}
const call = (leadId: string, outcome: WarmOutcome, over: Partial<Parameters<typeof recordWarmCall>[0]> = {}) =>
  recordWarmCall({ leadId, outcome, note: null, callbackAt: null, callerId: null, durationS: null, ...over })
const params = (sort?: string) => parseTableParams(sort ? { sort } : {}, { allowed: WARM_SORT, defaultSort: 'dalsi', tiebreak: 'w.id' })
const people = (group: WarmGroup = 'aktivni', list: string | null = null, q: string | null = null) => loadWarmPeople(params(), { group, list, q })

let meetingDay = 5
function form(leadId: string, over: Record<string, unknown> = {}) {
  const at = prague(inDays(meetingDay++, 13))
  return {
    context: { kind: 'warm', leadId, callerId: null, callNote: 'Chce web', durationS: 120 },
    title: 'Schůzka: Salon', date: at.date, time: at.time, minutes: 45, note: null,
    guests: [{ name: 'Jana Nová', email: 'jana@example.cz', phone: '777 222 333' }],
    projectId: null, clientVisible: false, sendInvites: true, subject: 'Pozvánka na schůzku', intro: 'Dobrý den,\n\nposílám odkaz.',
    demoUrl: null, reminders: true, ...over,
  }
}

beforeAll(async () => {
  vi.stubEnv('GOOGLE_TOKEN_KEY', randomBytes(32).toString('base64'))
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of MIGRATIONS) await db.exec(read(fs.existsSync(path.join(ROOT, 'migrations', m)) ? m : find(m.slice(0, 3))))
  await db.exec(`CREATE TABLE voice_meetings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), calendar_event_id uuid)`)
  // Z migrace 105 jen funkce, která posouvá termín Hovorů i kalendáře.
  const fn = read('105_propojeni_kalendar_hovory.sql').match(/CREATE OR REPLACE FUNCTION admin_lead_reschedule[\s\S]*?\n\$\$;/)
  await db.exec(fn![0])
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})
afterAll(async () => {
  setAdminDbForTests(null)
  vi.unstubAllEnvs()
  await db.close()
})

// Pořadí záleží: dokud 213 není, `warmReady` to nesmí zapamatovat.
describe('Bez migrace 213', () => {
  it('sekce čeká na databázi a Warm call z cold callingu jde do Hovorů jako dřív', async () => {
    expect(await loadWarmQueue(null)).toEqual({ available: false })
    expect(await people()).toEqual({ available: false })
    expect(await loadWarmOverview('30', null)).toEqual({ available: false })
    expect(await loadWarmToday()).toBeNull()
    expect(await manage.warmListOptions()).toBeNull()
    expect((await manage.createWarmList('A')).ok).toBe(false)
    const id = await coldFirm('Zkušební bez migrace', '+420777000111')
    const r = await recordColdCall({ leadId: id, outcome: 'warm', note: null, callbackAt: null, warmAt: inDays(1), callerId: null, durationS: null })
    expect(r.ok).toBe(true)
    expect(await count('client_leads')).toBe(1)
  })

  it('migrace jde pustit dvakrát a zařadí firmy, které už Warm jsou', async () => {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE admin_app;
      ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon, authenticated; ALTER DEFAULT PRIVILEGES GRANT ALL ON FUNCTIONS TO anon, authenticated;`)
    await db.exec(read('213_warm_calls.sql'))
    await db.exec(read('213_warm_calls.sql'))
    for (const role of ['anon', 'authenticated']) {
      for (const table of ['warm_lists', 'warm_leads', 'warm_calls']) {
        expect((await one<{ ok: boolean }>('SELECT has_table_privilege($1, $2, $3) AS ok', [role, table, 'SELECT'])).ok).toBe(false)
      }
      expect((await one<{ ok: boolean }>(`SELECT has_function_privilege($1, 'warm_forget_client_lead()', 'EXECUTE') AS ok`, [role])).ok).toBe(false)
    }
    expect((await one<{ ok: boolean }>(`SELECT has_table_privilege('admin_app', 'warm_calls', 'INSERT') AS ok`)).ok).toBe(true)
    expect(await count(`warm_leads WHERE source = 'cold' AND status = 'new'`)).toBe(1)
    const s = await people()
    expect(s.available && s.rows[0]).toMatchObject({ company: 'Zkušební bez migrace' })
    expect(s.available && s.rows[0].lastTalkAt).not.toBeNull()
  })
})

describe('Warm Calls', () => {
  beforeEach(async () => {
    signedIn = true
    await db.exec(`
      DELETE FROM meeting_guests; DELETE FROM admin_deferred; UPDATE client_leads SET calendar_event_id = NULL;
      DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM warm_calls; DELETE FROM warm_leads; DELETE FROM warm_lists;
      DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM projects; DELETE FROM contacts;
    `)
  })

  describe('z cold callingu', () => {
    it('Warm call je v Hovorech i ve vybraném seznamu; Zpět smaže obojí', async () => {
      const list = await manage.createWarmList('Volat v lednu')
      if (!list.ok) throw new Error()
      const id = await coldFirm()
      const at = inDays(2)
      const r = await recordColdCall({ leadId: id, outcome: 'warm', note: 'Chce to probrat', callbackAt: null, warmAt: at, warmListId: list.id, callerId: null, durationS: 60 })
      if (!r.ok) throw new Error(r.error)
      expect(await count('client_leads')).toBe(1)
      const s = await people('aktivni', list.id)
      if (!s.available) throw new Error()
      expect(s.rows).toHaveLength(1)
      expect(s.rows[0]).toMatchObject({ company: 'Kadeřnictví Lenka', status: 'new', listName: 'Volat v lednu', coldLeadId: id, dueAt: at.toISOString() })
      expect(s.rows[0].lastTalkAt).not.toBeNull()
      expect(s.rows[0].calls[0]).toMatchObject({ outcome: 'warm', origin: 'cold', note: 'Chce to probrat' })
      expect(s.lists[0].active).toBe(1)

      expect((await undoColdCall(r.callId)).ok).toBe(true)
      expect(await count('client_leads')).toBe(0)
      expect(await count('warm_leads')).toBe(0)
    })

    it('uzavřený výsledek platí i pro firmu v cold callingu a Zpět ho vrátí', async () => {
      const id = await coldFirm()
      await recordColdCall({ leadId: id, outcome: 'warm', note: null, callbackAt: null, warmAt: null, callerId: null, durationS: null })
      const w = (await one<{ id: string }>('SELECT id::text AS id FROM warm_leads')).id
      const r = await call(w, 'do_not_call')
      if (!r.ok) throw new Error(r.error)
      expect((await one<{ status: string }>('SELECT status FROM cold_leads WHERE id = $1', [id])).status).toBe('do_not_call')
      expect((await undoWarmCall(r.callId)).ok).toBe(true)
      expect((await one<{ status: string }>('SELECT status FROM cold_leads WHERE id = $1', [id])).status).toBe('warm')
    })
  })

  describe('výsledky hovoru', () => {
    it.each<[WarmOutcome, string, string, boolean]>([
      ['no_answer', 'no_answer', 'warm', false],
      ['callback', 'later', 'warm', true],
      ['not_interested', 'not_interested', 'lost', true],
      ['no_point', 'no_point', 'lost', true],
      ['do_not_call', 'do_not_call', 'lost', true],
    ])('%s → %s, v Hovorech %s, a Zpět vrátí všechno', async (outcome, status, leadStatus, answered) => {
      const p = await person({ callAt: inDays(1) })
      const before = await hovory(p.lead)
      const r = await call(p.id, outcome, { note: 'Poznámka' })
      if (!r.ok) throw new Error(r.error)
      expect(await warm(p.id)).toMatchObject({ status, attempts: 1 })
      const h = await hovory(p.lead)
      expect(h).toMatchObject({ lead_status: leadStatus, call_answered: answered })
      if (outcome === 'no_answer') expect(h.t).toBe('09:00')
      else expect(h.d).toBeNull()
      expect(await count('lead_notes')).toBe(1)
      expect((await undoWarmCall(r.callId)).ok).toBe(true)
      expect(await hovory(p.lead)).toEqual(before)
      expect(await warm(p.id)).toMatchObject({ status: 'new', attempts: 0 })
      expect(await count('lead_notes')).toBe(0)
      expect(await count('warm_calls')).toBe(0)
    })

    it('Zavolat jindy zapíše pražský termín do Hovorů a člověk do té doby není ve frontě', async () => {
      const p = await person()
      const q0 = await loadWarmQueue(null)
      expect(q0.available && q0.queue.map((x) => x.id)).toEqual([p.id])
      const at = inDays(3, 13)
      const r = await call(p.id, 'callback', { callbackAt: at })
      expect(r.ok && r.nextCallAt).toBe(at.toISOString())
      expect(await hovory(p.lead)).toMatchObject({ d: prague(at).date, t: prague(at).time, next_action: 'Zavolat', next_action_type: 'call' })
      const q1 = await loadWarmQueue(null)
      expect(q1.available && q1.remaining).toBe(0)
      const q2 = await loadWarmQueue(null, new Date(at.getTime() + 60_000))
      expect(q2.available && q2.queue[0]).toMatchObject({ id: p.id, status: 'callback' })
    })

    it('starší hovor vrátit nejde, dokud je po něm novější', async () => {
      const p = await person()
      const a = await call(p.id, 'no_answer', { now: new Date(NOW.getTime() - 60_000) })
      const b = await call(p.id, 'callback')
      if (!a.ok || !b.ok) throw new Error()
      expect((await undoWarmCall(a.callId)).ok).toBe(false)
      expect((await undoWarmCall(b.callId)).ok).toBe(true)
      expect((await undoWarmCall(a.callId)).ok).toBe(true)
    })

    it('obyčejný termín v kalendáři se posune nebo smaže a Zpět ho vrátí', async () => {
      const p = await person()
      const start = inDays(4)
      const ev = (
        await one<{ id: string }>(
          `INSERT INTO calendar_events (title, starts_at, ends_at, lead_id) VALUES ('Zavolat', $1, $2, $3) RETURNING id::text AS id`,
          [start.toISOString(), new Date(start.getTime() + 15 * 60_000).toISOString(), p.lead],
        )
      ).id
      await db.query(`UPDATE client_leads SET calendar_event_id = $1, next_action_date = $2::date, next_action_time = $3::time WHERE id = $4`, [ev, prague(start).date, prague(start).time, p.lead])
      const at = inDays(6)
      const moved = await call(p.id, 'callback', { callbackAt: at })
      if (!moved.ok) throw new Error(moved.error)
      const row = await one<{ starts_at: Date; ends_at: Date }>('SELECT starts_at, ends_at FROM calendar_events WHERE id = $1', [ev])
      expect(new Date(row.starts_at).toISOString()).toBe(at.toISOString())
      expect(new Date(row.ends_at).getTime() - new Date(row.starts_at).getTime()).toBe(15 * 60_000)
      await undoWarmCall(moved.callId)
      expect(new Date((await one<{ starts_at: Date }>('SELECT starts_at FROM calendar_events WHERE id = $1', [ev])).starts_at).toISOString()).toBe(start.toISOString())

      const closed = await call(p.id, 'not_interested')
      if (!closed.ok) throw new Error(closed.error)
      expect(await count('calendar_events')).toBe(0)
      await undoWarmCall(closed.callId)
      expect(await count('calendar_events WHERE id = $1 AND lead_id = $2', [ev, p.lead])).toBe(1)
      expect((await hovory(p.lead)).calendar_event_id).toBe(ev)
    })
  })

  describe('schůzka', () => {
    const book = async (id: string, over: Record<string, unknown> = {}) => {
      const r = await domluvitSchuzku(form(id, over))
      if (!r.ok) throw new Error(r.error)
      return r
    }

    it('z formuláře vznikne u téhož řádku v Hovorech a Zpět vrátí i hovor', async () => {
      const p = await person()
      const r = await book(p.id)
      expect(await count('client_leads')).toBe(1)
      expect(await warm(p.id)).toMatchObject({ status: 'meeting', attempts: 1, meeting_event_id: r.eventId })
      expect(await count(`warm_calls WHERE outcome = 'meeting' AND calendar_event_id = $1`, [r.eventId])).toBe(1)
      expect((await one<{ source: string }>('SELECT source FROM calendar_events WHERE id = $1', [r.eventId])).source).toBe('warm')
      expect((await hovory(p.lead)).lead_status).toBe('hot')
      const back = await undoCalendarMeeting(r.eventId, r.undo)
      expect(back.ok).toBe(true)
      expect(await warm(p.id)).toMatchObject({ status: 'new', attempts: 0, meeting_booked_at: null, meeting_event_id: null })
      expect(await count('warm_calls')).toBe(0)
      expect(await hovory(p.lead)).toMatchObject({ lead_status: 'warm', calendar_event_id: null })
    })

    it('domluvenou schůzku jiný výsledek nepřepíše, Nevzal to ano a schůzka zůstane', async () => {
      const p = await person()
      const r = await book(p.id)
      expect((await call(p.id, 'not_interested')).ok).toBe(false)
      expect((await call(p.id, 'no_answer')).ok).toBe(true)
      expect(await warm(p.id)).toMatchObject({ status: 'meeting', attempts: 2 })
      expect((await hovory(p.lead)).calendar_event_id).toBe(r.eventId)
    })

    it('přesun drží čas, zrušení vrátí člověka k zavolání a obnovení zpět', async () => {
      const p = await person()
      const r = await book(p.id)
      const to = inDays(40, 10)
      const moved = await moveMeeting(r.eventId, { startsAt: to.toISOString() })
      expect(moved.ok).toBe(true)
      expect((await loadWarmPerson(p.id))?.meetingAt).toBe(to.toISOString())
      const snapshot = await cancelMeeting(r.eventId)
      if (!snapshot) throw new Error('nezrušeno')
      expect(await warm(p.id)).toMatchObject({ status: 'callback', meeting_outcome: 'cancelled' })
      expect((await warm(p.id)).meeting_booked_at).not.toBeNull()
      await restoreMeeting(snapshot)
      expect(await warm(p.id)).toMatchObject({ status: 'meeting', meeting_outcome: null })
    })

    it('Proběhla?: Nepřišel vrátí člověka k zavolání a další termín starou schůzku neposune', async () => {
      const p = await person()
      const r = await book(p.id)
      const past = inDays(-1)
      await db.query(`UPDATE calendar_events SET starts_at = $1, ends_at = $2 WHERE id = $3`, [past.toISOString(), new Date(past.getTime() + 1_800_000).toISOString(), r.eventId])
      await db.query(`UPDATE warm_leads SET meeting_at = $1 WHERE id = $2`, [past.toISOString(), p.id])
      expect((await loadWarmMeetingsToConfirm(new Date())).map((m) => m.leadId)).toEqual([p.id])
      await setWarmMeetingOutcome(p.id, 'no_show')
      expect(await warm(p.id)).toMatchObject({ status: 'callback', meeting_outcome: 'no_show' })
      expect(await loadWarmMeetingsToConfirm(new Date())).toEqual([])
      const again = await call(p.id, 'callback', { callbackAt: inDays(2) })
      expect(again.ok).toBe(true)
      expect(new Date((await one<{ starts_at: Date }>('SELECT starts_at FROM calendar_events WHERE id = $1', [r.eventId])).starts_at).toISOString()).toBe(past.toISOString())
      if (again.ok) await undoWarmCall(again.callId)
      expect((await hovory(p.lead)).calendar_event_id).toBe(r.eventId)
      await setWarmMeetingOutcome(p.id, null)
      expect(await warm(p.id)).toMatchObject({ status: 'meeting', meeting_outcome: null })
    })

    it('převod na zakázku v Hovorech udělá klienta', async () => {
      const p = await person()
      await convertLeadToProject(p.lead)
      const w = await warm(p.id)
      expect(w.status).toBe('won')
      expect(w.won_project_id).not.toBeNull()
    })
  })

  describe('seznamy a lidé', () => {
    it('seznam jde založit, přejmenovat, smazat i vrátit s lidmi', async () => {
      const a = await manage.createWarmList('Leden')
      if (!a.ok) throw new Error()
      expect((await manage.createWarmList(' leden ')).ok).toBe(false)
      const p = await person({ listId: a.id })
      expect((await manage.renameWarmList(a.id, 'Únor')).ok).toBe(true)
      const d = await manage.deleteWarmList(a.id)
      if (!d.ok) throw new Error()
      expect((await warm(p.id)).list_id).toBeNull()
      const none = await people('aktivni', 'bez')
      expect(none.available && none.withoutList).toBe(1)
      expect((await manage.restoreWarmList(d.deleted)).ok).toBe(true)
      expect((await warm(p.id)).list_id).toBe(a.id)
      expect(await manage.setWarmLeadList(p.id, null)).toMatchObject({ ok: true, previous: a.id })
    })

    it('ruční přidání nezdvojí člověka, který už v Hovorech je, a Zpět ho tam nechá', async () => {
      await db.query(`INSERT INTO client_leads (company_name, phone, lead_status) VALUES ('Salon Iva', '+420777555666', 'cold')`)
      const p = await person({ company: 'Iva', phone: '777 555 666', email: null })
      expect(await count('client_leads')).toBe(1)
      expect((await hovory(p.lead)).lead_status).toBe('warm')
      expect((await manage.undoAddWarm(p.id, null)).ok).toBe(true)
      expect(await count('warm_leads')).toBe(0)
      expect(await count('client_leads')).toBe(1)
      const fresh = await manage.addWarmPerson({ company: 'Nový', contactName: null, phone: '777 999 888', email: null, note: null, listId: null, callAt: null, talkedOn: '2026-12-01' })
      if (!fresh.ok) throw new Error()
      expect((await loadWarmPerson(fresh.id))?.lastTalkAt).toBe('2026-12-01T12:00:00.000Z')
      await manage.undoAddWarm(fresh.id, fresh.createdClientLead)
      expect(await count('client_leads')).toBe(1)
    })

    it('z Hovorů najednou jen lidé se zájmem a telefonem, Zpět je zase vyřadí', async () => {
      await db.exec(`INSERT INTO client_leads (company_name, phone, lead_status) VALUES
        ('A', '+420777000001', 'warm'), ('B', '+420777000002', 'hot'), ('C', NULL, 'warm'), ('D', '+420777000004', 'lost')`)
      const s = await people()
      expect(s.available && s.fromHovory).toBe(2)
      const r = await manage.addAllFromHovory(null)
      if (!r.ok) throw new Error()
      expect(r.ids).toHaveLength(2)
      await manage.undoAddAll(r.ids)
      expect(await count('warm_leads')).toBe(0)
      expect(await count('client_leads')).toBe(4)
    })

    it('hledání podle jména i telefonu, řazení a odebrání se Zpět', async () => {
      const a = await person({ company: 'Barber Petr' })
      await person({ company: 'Nehty Eva', phone: '603 111 222' })
      for (const [query, name] of [['petr', 'Barber Petr'], ['603 111', 'Nehty Eva']] as const) {
        const s = await people('aktivni', null, query)
        expect(s.available && s.rows.map((x) => x.company)).toEqual([name])
      }
      for (const sort of Object.keys(WARM_SORT)) {
        const s = await loadWarmPeople(params(sort), { group: 'aktivni', list: null, q: null })
        expect(s.available && s.rows).toHaveLength(2)
      }
      const rm = await manage.removeWarmLead(a.id)
      expect(rm).toMatchObject({ ok: true, previous: 'new' })
      const closed = await people('uzavreni')
      expect(closed.available && closed.rows.map((x) => x.id)).toEqual([a.id])
      await manage.returnWarmLead(a.id)
      expect((await warm(a.id)).status).toBe('new')
    })

    it('smazaný řádek v Hovorech vezme osobní údaje, čísla zůstanou', async () => {
      const p = await person()
      const quiet = await person()
      await call(p.id, 'callback', { note: 'soukromé' })
      await db.query('DELETE FROM client_leads WHERE id = ANY($1::uuid[])', [[p.lead, quiet.lead]])
      expect(await count('warm_leads')).toBe(1)
      expect(await one('SELECT note, lead_before FROM warm_calls')).toEqual({ note: null, lead_before: null })
      const s = await people('uzavreni')
      expect(s.available && s.rows).toEqual([])
      const o = await loadWarmOverview('vse', null)
      expect(o.available && o.metrics.totals.calls).toBe(1)
    })
  })

  it('přehled počítá jako cold calling a srovná se studenými hovory', async () => {
    const a = await person()
    const b = await person()
    const c = await person()
    await call(a.id, 'no_answer', { now: new Date(NOW.getTime() - 120_000) })
    await domluvitSchuzku(form(a.id))
    await call(b.id, 'callback')
    await call(c.id, 'no_answer')
    const firm = await coldFirm()
    await recordColdCall({ leadId: firm, outcome: 'not_interested', note: null, callbackAt: null, callerId: null, durationS: null })
    const o = await loadWarmOverview('30', null)
    if (!o.available) throw new Error()
    expect(o.metrics.totals).toMatchObject({ calls: 4, firms: 3, reachedFirms: 2, meetings: 1 })
    expect(o.metrics.totals.bookRate).toMatchObject({ n: 1, of: 2 })
    expect(o.attempts.map((x) => x.count)).toEqual([0, 1, 0, 0])
    expect(o.coldCalls).toBe(1)
    expect(o.added).toBe(3)
    expect(o.versus[1].cold).toMatchObject({ n: 0, of: 1 })
  })

  it('Dnes ukáže jen toho, komu termín nastal', async () => {
    const p = await person({ callAt: new Date(Date.now() + 60_000) })
    await person({ callAt: inDays(3) })
    const t = await loadWarmToday(new Date(Date.now() + 120_000))
    expect(t?.due).toBeGreaterThanOrEqual(1)
    expect(t?.next[0].id).toBe(p.id)
  })

  describe('akce', () => {
    it('bez přihlášení neprojde nic', async () => {
      signedIn = false
      for (const fn of Object.values(actions)) await expect((fn as (x: unknown) => Promise<unknown>)(null)).rejects.toThrow('NEPRIHLASEN')
    })
    it('ověří vstup, minulý termín a schůzku mimo formulář', async () => {
      const p = await person()
      expect(await actions.recordWarmCallAction({ leadId: 'x', outcome: 'no_answer' })).toMatchObject({ ok: false })
      expect(await actions.recordWarmCallAction({ leadId: p.id, outcome: 'meeting' })).toMatchObject({ ok: false })
      expect(await actions.recordWarmCallAction({ leadId: p.id, outcome: 'callback', callbackAt: inDays(-2).toISOString() })).toMatchObject({ ok: false })
      expect(await actions.recordWarmCallAction({ leadId: p.id, outcome: 'meeting_existing' })).toMatchObject({ ok: true, status: 'meeting' })
      expect(await actions.warmLinkAction(p.lead)).toBe(p.id)
      expect((await actions.addWarmPersonAction({ company: 'X', phone: '12' })).ok).toBe(false)
    })
  })
})
