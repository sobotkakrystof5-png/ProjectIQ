import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Nahrávka ZakazIQ Voice u schůzky z kalendáře (R-196) proti Postgresu se SQL
 * z migrací 114, 115, 128, 157–159, 138, 139 a 162.
 *
 * Hlídá: přiřazení podle časového překryvu (jen schůzky s Meetem, největší
 * překryv vyhrává, ruční přiřazení zůstane), kontakt ze schůzky nebo hosta
 * (sloučený jako kořen), hromadné přiřazení a Zpět, kontext pro přepis
 * (lidé, téma, předchozí věty) a data nahrávky v panelu schůzky.
 */

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

import { setAdminDbForTests } from '@/lib/admin/db'
import { resetVoiceProbeForTests } from '@/lib/admin/meetings/schema'
import { linkRecordingsToCalendar, linkableRecordingsCount, unlinkRecordings } from '@/lib/admin/meetings/recordings'
import { loadMeetingSttContext } from '@/lib/admin/voice/meetings'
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

const MIGRATIONS = [
  '114_hovory_od_asistenta.sql',
  '115_schuzky_google_meet.sql',
  '128_schuzky_pripominky.sql',
  '157_ucast_na_schuzce.sql',
  '158_fronta_odkladu.sql',
  '159_zruseni_schuzky.sql',
  '138_zakaziq_voice.sql',
  '139_voice_schuzky.sql',
  '162_schuzky_hoste.sql',
]

/** Pevný den, ať čas schůzek nezávisí na dnešku. */
const at = (hhmm: string) => `2026-12-10T${hhmm}:00Z`

async function contact(name: string, company: string | null = null, email: string | null = null): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO contacts (display_name, company, email) VALUES ($1, $2, $3) RETURNING id::text`,
    [name, company, email],
  )
  return rows[0].id
}

async function event(
  title: string,
  from: string,
  to: string,
  opts: { meet?: boolean; contactId?: string | null } = {},
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO calendar_events (title, starts_at, ends_at, meet_url, contact_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING id::text`,
    [title, at(from), at(to), opts.meet === false ? null : `https://meet.google.com/${title.length}-abc`, opts.contactId ?? null],
  )
  return rows[0].id
}

async function guest(eventId: string, name: string, contactId: string | null = null, email: string | null = null) {
  await db.query(`INSERT INTO meeting_guests (event_id, name, contact_id, email) VALUES ($1, $2, $3, $4)`, [
    eventId,
    name,
    contactId,
    email,
  ])
}

async function recording(from: string, to: string | null, opts: { contactId?: string | null; eventId?: string | null; title?: string | null } = {}): Promise<string> {
  const durationMs = to ? new Date(at(to)).getTime() - new Date(at(from)).getTime() : null
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO voice_meetings (id, title, started_at, ended_at, duration_ms, status, contact_id, calendar_event_id)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7) RETURNING id::text`,
    [opts.title ?? null, at(from), to ? at(to) : null, durationMs, to ? 'done' : 'recording', opts.contactId ?? null, opts.eventId ?? null],
  )
  return rows[0].id
}

async function linked(voiceId: string): Promise<{ event: string | null; contact: string | null }> {
  const { rows } = await db.query<{ event: string | null; contact: string | null }>(
    `SELECT calendar_event_id::text AS event, contact_id::text AS contact FROM voice_meetings WHERE id = $1`,
    [voiceId],
  )
  return rows[0]
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of MIGRATIONS) await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8'))
  setAdminDbForTests(pgliteAdminDriver(db))
  resetVoiceProbeForTests()
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await db.exec(`DELETE FROM voice_meetings; DELETE FROM meeting_guests; DELETE FROM calendar_events; DELETE FROM contacts;`)
})

describe('nahrávka u schůzky z kalendáře (R-196)', () => {
  it('přiřadí ke schůzce s Meetem, která se s nahrávkou kryje, a převezme její kontakt', async () => {
    const jana = await contact('Jana Horáková', 'Ateliér Horák')
    const meeting = await event('Nový web', '10:00', '11:00', { contactId: jana })
    await event('Další klient', '11:00', '12:00')
    await event('Bez Meetu', '10:00', '11:00', { meet: false })
    const rec = await recording('10:03', '10:52')

    const links = await linkRecordingsToCalendar([rec])
    expect(links).toEqual([{ voiceId: rec, eventId: meeting, previousContactId: null }])
    expect(await linked(rec)).toEqual({ event: meeting, contact: jana })
  })

  it('vyhrává největší překryv; nahrávka mimo kalendář zůstane bez schůzky', async () => {
    await event('Krátká', '10:00', '10:30')
    const long = await event('Dlouhá', '10:15', '11:15')
    const rec = await recording('10:20', '11:00')
    const lonely = await recording('15:00', '15:40')

    await linkRecordingsToCalendar([rec, lonely])
    expect((await linked(rec)).event).toBe(long)
    expect((await linked(lonely)).event).toBeNull()
  })

  it('ručně přiřazenou nahrávku a vlastní kontakt nemění', async () => {
    const petr = await contact('Petr Svoboda')
    const jana = await contact('Jana Horáková')
    const mine = await event('Moje volba', '08:00', '09:00')
    await event('Souběžná', '10:00', '11:00', { contactId: jana })
    const manual = await recording('10:00', '10:40', { eventId: mine })
    const withContact = await recording('10:05', '10:45', { contactId: petr })

    expect(await linkRecordingsToCalendar([manual])).toEqual([])
    expect((await linked(manual)).event).toBe(mine)
    await linkRecordingsToCalendar([withContact])
    expect((await linked(withContact)).contact).toBe(petr)
  })

  it('bez kontaktu u schůzky vezme prvního hosta s kontaktem, sloučený jako kořen', async () => {
    const root = await contact('Jana Horáková', 'Ateliér Horák')
    const merged = await contact('J. Horáková')
    await db.query(`UPDATE contacts SET merged_into = $1 WHERE id = $2`, [root, merged])
    const meeting = await event('Schůzka bez kontaktu', '13:00', '14:00')
    await guest(meeting, 'Jana', merged)
    const rec = await recording('13:01', '13:30')

    await linkRecordingsToCalendar([rec])
    expect(await linked(rec)).toEqual({ event: meeting, contact: root })
  })

  it('hromadně přiřadí starší nahrávky a Zpět je vrátí, jen dokud jsou u téže schůzky', async () => {
    const a = await event('Ráno', '09:00', '10:00')
    const b = await event('Odpoledne', '14:00', '15:00')
    const r1 = await recording('09:02', '09:50')
    const r2 = await recording('14:10', null) // Mac neposlal konec
    await recording('20:00', '20:30')

    expect(await linkableRecordingsCount()).toBe(2)
    const links = await linkRecordingsToCalendar()
    expect(links.map((l) => l.eventId).sort()).toEqual([a, b].sort())
    expect(await linkableRecordingsCount()).toBe(0)

    // Mezitím r2 Kryštof přiřadil jinam: Zpět ji nechá.
    const other = await event('Jinam', '18:00', '19:00')
    await db.query(`UPDATE voice_meetings SET calendar_event_id = $1 WHERE id = $2`, [other, r2])
    expect(await unlinkRecordings(links)).toBe(1)
    expect((await linked(r1)).event).toBeNull()
    expect((await linked(r2)).event).toBe(other)
  })

  it('kontext přepisu: lidé, téma a předchozí věty před promluvou', async () => {
    const jana = await contact('Jana Horáková', 'Ateliér Horák')
    const meeting = await event('Nový web pro ateliér', '10:00', '11:00', { contactId: jana })
    await guest(meeting, 'Jana Horáková', jana)
    await guest(meeting, 'Petr Horák')
    await guest(meeting, 'Nový web pro ateliér') // starý záznam: jméno hosta = název schůzky
    const rec = await recording('10:01', null, { eventId: meeting })
    await db.query(
      `INSERT INTO voice_meeting_turns (meeting_id, track, idx, start_ms, duration_ms, status, text) VALUES
        ($1, 'me', 0, 0, 3000, 'ok', 'Dobrý den, paní Horáková.'),
        ($1, 'other', 0, 4000, 3000, 'ok', 'Dobrý den, jak to vypadá s webem?'),
        ($1, 'me', 1, 8000, 2000, 'blocked', NULL),
        ($1, 'other', 1, 20000, 3000, 'ok', 'Tohle zaznělo až potom.')`,
      [rec],
    )

    const ctx = await loadMeetingSttContext(rec, { previousBeforeMs: 12_000 })
    expect(ctx.people).toEqual(['Jana Horáková (Ateliér Horák)', 'Petr Horák'])
    expect(ctx.topic).toBe('Nový web pro ateliér')
    expect(ctx.previous).toBe('Dobrý den, paní Horáková. Dobrý den, jak to vypadá s webem?')
  })

  it('kontext bez přiřazení: schůzka s Meetem, která v tu chvíli běží; bez ní jen nahrávka', async () => {
    const jana = await contact('Jana Horáková', 'Ateliér Horák')
    await event('Konzultace e-shopu', '16:00', '17:00', { contactId: jana })
    const during = await recording('16:05', null, { title: 'Nahrávka' })
    const later = await recording('19:00', null, { title: 'Večerní hovor' })

    const ctx = await loadMeetingSttContext(during, { previousBeforeMs: 0 })
    expect(ctx.people).toEqual(['Jana Horáková (Ateliér Horák)'])
    expect(ctx.topic).toBe('Konzultace e-shopu')
    expect(await loadMeetingSttContext(later)).toEqual({ people: [], topic: 'Večerní hovor', previous: '' })
  })

  it('chyba databáze kontext jen vynechá, přepis nezastaví', async () => {
    const ctx = await loadMeetingSttContext('00000000-0000-0000-0000-000000000000', { previousBeforeMs: 0 })
    expect(ctx).toEqual({ people: [], topic: null, previous: '' })
  })
})
