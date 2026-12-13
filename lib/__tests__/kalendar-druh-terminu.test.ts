import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Druh termínu v kalendáři a kolize jen mezi schůzkami (R-197, migrace 184)
 * proti skutečnému Postgresu.
 *
 *  - schůzka × schůzka (i blokace a konzultace z prostoru) ne,
 *  - schůzka × telefonát ano,
 *  - telefonát × telefonát ano,
 *  - starší události bez druhu se hlídají jako dřív.
 */

let db: PGlite

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    const res = await db.query(text, params as unknown[])
    return res.rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/admin/contacts', () => ({ ensureContact: async () => null }))

import {
  createCalendarEvent,
  deleteCalendarEvent,
  restoreCalendarEvent,
  saveCalendarEvent,
  updateCalendarEvent,
} from '@/app/calendar-actions'
import { loadCalendarWindow } from '@/lib/admin/calendar'

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')
const M184 = read('184_kalendar_druh_terminu.sql')

/** Kostra tabulek ve stavu po migracích 051 a 105 (jen to, na co se tu sahá). */
const SCHEMA = `
  CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    client_name text NOT NULL,
    deadline date
  );
  CREATE TABLE calendar_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    description text,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    event_type text NOT NULL DEFAULT 'manual',
    project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
    lead_origin text NOT NULL DEFAULT 'vizeon',
    meet_url text,
    created_at timestamptz DEFAULT now()
  );
  CREATE TABLE client_leads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_name text NOT NULL,
    contact_name text,
    phone text,
    email text,
    lead_status text DEFAULT 'cold',
    next_action text,
    next_action_date date,
    next_action_time time,
    next_action_type text,
    notes text,
    estimated_value numeric,
    reminder_day_before_sent boolean DEFAULT false,
    reminder_2h_before_sent boolean DEFAULT false,
    contact_id uuid,
    calendar_event_id uuid REFERENCES calendar_events(id) ON DELETE SET NULL,
    updated_at timestamptz
  );
  ALTER TABLE calendar_events ADD COLUMN lead_id uuid REFERENCES client_leads(id) ON DELETE SET NULL;
  CREATE UNIQUE INDEX calendar_events_lead_id_key ON calendar_events(lead_id) WHERE lead_id IS NOT NULL;
  CREATE UNIQUE INDEX client_leads_calendar_event_id_key ON client_leads(calendar_event_id) WHERE calendar_event_id IS NOT NULL;
  CREATE TABLE consultation_slots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    scheduled_at timestamptz NOT NULL UNIQUE,
    channel text NOT NULL DEFAULT 'phone',
    channel_other_text text,
    client_wish text NOT NULL DEFAULT '',
    meeting_link text,
    client_email text,
    contact_id uuid,
    created_at timestamptz DEFAULT now()
  );
`

// 14. 12. 2026, pražský čas = UTC + 1 h.
const T = (hhmm: string) => `2026-12-14T${hhmm}:00.000Z`

const meeting = (title: string, from: string, to: string) => ({
  title,
  description: null,
  starts_at: T(from),
  ends_at: T(to),
  event_type: 'manual' as const,
  appointment_type: 'meeting' as const,
})
const call = (title: string, from: string, to: string) => ({ ...meeting(title, from, to), appointment_type: 'call' as const })

const OVERLAP = 'V tomhle čase už máte schůzku nebo blokovaný čas. Dvě schůzky se překrývat nesmí, telefonát ano.'

async function one<T extends Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T> {
  const res = await db.query<T>(text, params)
  return res.rows[0]
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(read('008_calendar_overlap_guard.sql'))
  await db.exec(read('044_cross_table_overlap_guard.sql'))
  await db.exec(read('105_propojeni_kalendar_hovory.sql'))
  await db.exec(M184)
  setAdminDbForTests(pgliteAdminDriver(db))
}, 60_000)

afterAll(() => setAdminDbForTests(null))

beforeEach(async () => {
  await db.exec(`
    UPDATE calendar_events SET lead_id = NULL;
    DELETE FROM client_leads; DELETE FROM consultation_slots; DELETE FROM calendar_events; DELETE FROM projects;
  `)
})

describe('migrace 184', () => {
  it('jde pustit znovu', async () => {
    await expect(db.exec(M184)).resolves.toBeDefined()
  })

  it('schůzka s Meetem z doby před migrací dostane druh online', async () => {
    const ev = await one<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at, meet_url) VALUES ('Meet', $1, $2, 'https://meet.google.com/abc-defg-hij') RETURNING id::text`,
      [T('07:00'), T('08:00')],
    )
    await db.exec(M184)
    const row = await one<{ appointment_type: string | null }>(`SELECT appointment_type FROM calendar_events WHERE id = $1`, [ev.id])
    expect(row.appointment_type).toBe('online')
  })

  it('blokace druh mít nesmí', async () => {
    await expect(
      db.query(
        `INSERT INTO calendar_events (title, starts_at, ends_at, event_type, appointment_type) VALUES ('Dovolená', $1, $2, 'block', 'call')`,
        [T('07:00'), T('08:00')],
      ),
    ).rejects.toMatchObject({ code: '23514' })
  })
})

describe('kolize podle druhu', () => {
  it('telefonát jde přidat do času schůzky, a to opakovaně', async () => {
    await createCalendarEvent(meeting('Schůzka Novák', '09:00', '10:00'))
    await expect(createCalendarEvent(call('Zavolat Dvořákovi', '09:15', '09:30'))).resolves.toMatchObject({ id: expect.any(String) })
    await expect(createCalendarEvent(call('Zavolat Svobodové', '09:15', '09:30'))).resolves.toMatchObject({ id: expect.any(String) })
    await expect(createCalendarEvent(call('Zavolat Malé', '09:00', '10:00'))).resolves.toMatchObject({ id: expect.any(String) })
    const n = await one<{ n: number }>(`SELECT count(*)::int AS n FROM calendar_events`)
    expect(n.n).toBe(4)
  })

  it('schůzka se schůzkou ne, i když mezi nimi leží telefonát', async () => {
    await createCalendarEvent(meeting('Schůzka Novák', '09:00', '10:00'))
    await createCalendarEvent(call('Zavolat Dvořákovi', '09:30', '09:45'))
    await expect(createCalendarEvent(meeting('Online s Kovářem', '09:30', '10:30'))).rejects.toThrow(OVERLAP)
    await expect(
      createCalendarEvent({ ...meeting('Online s Kovářem', '09:30', '10:30'), appointment_type: 'online' }),
    ).rejects.toThrow(OVERLAP)
  })

  it('okno dostane kolizi textem, ne vyhozenou chybou', async () => {
    await createCalendarEvent(meeting('Schůzka Novák', '09:00', '10:00'))
    await expect(saveCalendarEvent(null, meeting('Druhá schůzka', '09:30', '10:30'))).resolves.toEqual({ ok: false, error: OVERLAP })
    await expect(saveCalendarEvent(null, call('Zavolat', '09:30', '09:45'))).resolves.toMatchObject({ ok: true })
  })

  it('schůzka do času telefonátu jde, telefonát ji neblokuje', async () => {
    await createCalendarEvent(call('Zavolat Dvořákovi', '11:00', '11:15'))
    await expect(createCalendarEvent(meeting('Schůzka Novák', '11:00', '12:00'))).resolves.toMatchObject({ id: expect.any(String) })
  })

  it('blokace: schůzka přes ni ne, telefonát ano', async () => {
    await createCalendarEvent({ ...meeting('Dovolená', '13:00', '15:00'), event_type: 'block', appointment_type: null })
    await expect(createCalendarEvent(meeting('Schůzka', '14:00', '14:30'))).rejects.toThrow(OVERLAP)
    await expect(createCalendarEvent(call('Zavolat', '14:00', '14:15'))).resolves.toMatchObject({ id: expect.any(String) })
  })

  it('starší události bez druhu se hlídají jako dřív', async () => {
    await createCalendarEvent({ ...meeting('Stará', '09:00', '10:00'), appointment_type: undefined })
    await expect(
      createCalendarEvent({ ...meeting('Taky stará', '09:30', '10:30'), appointment_type: undefined }),
    ).rejects.toThrow(OVERLAP)
    // Telefonát přes starou událost jde.
    await expect(createCalendarEvent(call('Zavolat', '09:30', '09:45'))).resolves.toMatchObject({ id: expect.any(String) })
  })

  it('konzultace z prostoru: v čase telefonátu jde, v čase schůzky ne', async () => {
    const p = await one<{ id: string }>(`INSERT INTO projects (client_name) VALUES ('Klient') RETURNING id::text`)
    await createCalendarEvent(call('Zavolat', '15:00', '15:15'))
    await createCalendarEvent(meeting('Schůzka', '16:00', '17:00'))
    await expect(
      db.query(`INSERT INTO consultation_slots (project_id, scheduled_at) VALUES ($1, $2)`, [p.id, T('15:00')]),
    ).resolves.toBeDefined()
    await expect(
      db.query(`INSERT INTO consultation_slots (project_id, scheduled_at) VALUES ($1, $2)`, [p.id, T('16:00')]),
    ).rejects.toMatchObject({ code: '23P01' })
  })
})

describe('úprava a Zpět', () => {
  it('z telefonátu nejde udělat schůzku v čase jiné schůzky', async () => {
    await createCalendarEvent(meeting('Schůzka Novák', '09:00', '10:00'))
    const { id } = await createCalendarEvent(call('Zavolat', '09:00', '09:15'))
    await expect(updateCalendarEvent(id!, meeting('Zavolat', '09:00', '09:15'))).rejects.toThrow(OVERLAP)
    // Mimo schůzku to jde.
    await updateCalendarEvent(id!, meeting('Zavolat', '10:00', '10:15'))
    const row = await one<{ appointment_type: string }>(`SELECT appointment_type FROM calendar_events WHERE id = $1`, [id])
    expect(row.appointment_type).toBe('meeting')
  })

  it('úprava bez druhu (asistent) druh nechá', async () => {
    const { id } = await createCalendarEvent(call('Zavolat', '09:00', '09:15'))
    await updateCalendarEvent(id!, { ...call('Zavolat znovu', '09:30', '09:45'), appointment_type: undefined })
    const row = await one<{ appointment_type: string; lead_type: string }>(
      `SELECT e.appointment_type, l.next_action_type AS lead_type
         FROM calendar_events e JOIN client_leads l ON l.id = e.lead_id WHERE e.id = $1`,
      [id],
    )
    expect(row).toEqual({ appointment_type: 'call', lead_type: 'call' })
  })

  it('kontakt v Hovorech dostane stejný druh a změní ho s úpravou', async () => {
    const { id } = await createCalendarEvent(call('Zavolat', '09:00', '09:15'))
    const lead = async () =>
      (await one<{ t: string }>(`SELECT next_action_type AS t FROM client_leads WHERE calendar_event_id = $1`, [id])).t
    expect(await lead()).toBe('call')
    await updateCalendarEvent(id!, { ...meeting('Zavolat', '09:00', '09:15'), appointment_type: 'online' })
    expect(await lead()).toBe('online')
  })

  it('smazaný telefonát se přes Zpět vrátí jako telefonát i do času schůzky', async () => {
    await createCalendarEvent(meeting('Schůzka Novák', '09:00', '10:00'))
    const { id } = await createCalendarEvent(call('Zavolat', '09:15', '09:30'))
    const snapshot = await deleteCalendarEvent(id!)
    expect(snapshot?.appointment_type).toBe('call')
    await restoreCalendarEvent(JSON.parse(JSON.stringify(snapshot)))
    const row = await one<{ appointment_type: string }>(`SELECT appointment_type FROM calendar_events WHERE id = $1`, [id])
    expect(row.appointment_type).toBe('call')
  })

  it('neznámý druh server odmítne', async () => {
    await expect(
      createCalendarEvent({ ...meeting('X', '09:00', '10:00'), appointment_type: 'pizza' as never }),
    ).rejects.toThrow('Neznámý druh termínu.')
  })
})

describe('kalendář čte druh', () => {
  it('okno kalendáře vrátí druh události', async () => {
    await createCalendarEvent(call('Zavolat Dvořákovi', '09:15', '09:30'))
    const data = await loadCalendarWindow({ from: '2026-12-14', to: '2026-12-14' })
    expect(data.events.find((e) => e.title === 'Zavolat Dvořákovi')?.appointment_type).toBe('call')
  })
})
