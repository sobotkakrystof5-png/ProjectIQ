import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

/**
 * Poptávka z webu → kontakt, Hovory, schůzka (2026-12-01).
 *
 * Každá poptávka má kontakt; z inboxu jde přesunout do Hovorů s termínem
 * hovoru (v kalendáři se ukáže sám), nebo z ní vznikne schůzka. Text poptávky
 * se přitom neztratí a dvojklik nezaloží dva řádky.
 */

import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { finishWebLeadMeeting, linkWebLeadContact, moveWebLeadToCalls, webLeadNote } from '@/lib/admin/web-lead-handoff'
import { pragueDateTimeToISO } from '@/lib/prague-time'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text, phone text,
      source text, last_seen_at timestamptz, merged_into uuid REFERENCES contacts(id)
    );
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text, client_phone text,
      service_type text, description text, status text NOT NULL DEFAULT 'new', source text, lead_origin text,
      created_at timestamptz NOT NULL DEFAULT now(), lead_confirmed boolean NOT NULL DEFAULT false,
      contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
      lead_pending boolean GENERATED ALWAYS AS (source IS NOT NULL AND source <> 'manual' AND NOT lead_confirmed) STORED
    );
    CREATE TABLE calendar_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, description text,
      starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, event_type text NOT NULL DEFAULT 'manual',
      project_id uuid REFERENCES projects(id) ON DELETE SET NULL, lead_origin text
    );
    CREATE TABLE client_leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
      lead_status text NOT NULL DEFAULT 'cold', next_action text, next_action_date date, next_action_time time,
      next_action_type text, notes text, estimated_value numeric, contact_id uuid REFERENCES contacts(id),
      calendar_event_id uuid REFERENCES calendar_events(id) ON DELETE SET NULL,
      updated_at timestamptz DEFAULT now()
    );
    ALTER TABLE calendar_events ADD COLUMN lead_id uuid REFERENCES client_leads(id) ON DELETE SET NULL;
    CREATE UNIQUE INDEX calendar_events_lead_id_key ON calendar_events(lead_id) WHERE lead_id IS NOT NULL;
    CREATE UNIQUE INDEX client_leads_calendar_event_id_key ON client_leads(calendar_event_id) WHERE calendar_event_id IS NOT NULL;
  `)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
}, 60_000)

afterAll(() => setAdminDbForTests(null))

beforeEach(async () => {
  await db.exec('UPDATE calendar_events SET lead_id = NULL; DELETE FROM client_leads; DELETE FROM calendar_events; DELETE FROM projects; DELETE FROM contacts;')
})

async function insertLead(over: Partial<{ name: string; email: string | null; phone: string | null; description: string | null }> = {}): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO projects (client_name, client_email, client_phone, service_type, description, source, lead_origin, created_at)
     VALUES ($1, $2, $3, 'Nový web', $4, 'vizeon_web', 'vizeon', '2026-12-01T09:00:00Z') RETURNING id::text`,
    [over.name ?? 'Jana Nováková', over.email === undefined ? 'jana@gmail.com' : over.email, over.phone === undefined ? '+420777123456' : over.phone, over.description === undefined ? 'Chci web pro kadeřnictví.' : over.description],
  )
  return rows[0].id
}

describe('kontakt z každé poptávky', () => {
  it('poptávka bez webu firmy (gmail) dostane kontakt s telefonem a e-mailem', async () => {
    const id = await insertLead()
    const contactId = await linkWebLeadContact(id, { name: 'Jana Nováková', email: 'jana@gmail.com', phone: '777 123 456' })
    expect(contactId).not.toBeNull()
    const { rows } = await db.query<{ email: string; phone: string; source: string; linked: string }>(
      `SELECT c.email, c.phone, c.source, p.contact_id::text AS linked FROM contacts c, projects p WHERE p.id = $1`, [id])
    expect(rows[0]).toMatchObject({ email: 'jana@gmail.com', phone: '+420777123456', source: 'web', linked: contactId })
  })

  it('druhá poptávka téhož člověka najde stejný kontakt a nic mu nepřepíše', async () => {
    const a = await insertLead()
    const first = await linkWebLeadContact(a, { name: 'Jana Nováková', email: 'jana@gmail.com', phone: '777 123 456' })
    const b = await insertLead({ email: 'cizi@example.cz' })
    const second = await linkWebLeadContact(b, { name: 'Někdo jiný', email: 'cizi@example.cz', phone: '777123456' })
    expect(second).toBe(first)
    const { rows } = await db.query<{ n: number; email: string }>(`SELECT count(*)::int AS n, max(email) AS email FROM contacts`)
    expect(rows[0]).toEqual({ n: 1, email: 'jana@gmail.com' })
  })
})

describe('poptávka do Hovorů', () => {
  it('založí hovor s termínem, poznámkou a kontaktem a poptávku smaže', async () => {
    const id = await insertLead()
    const contactId = await linkWebLeadContact(id, { name: 'Jana Nováková', email: 'jana@gmail.com', phone: '+420777123456' })
    const at = pragueDateTimeToISO('2026-12-03', '14:30')!

    const res = await moveWebLeadToCalls(id, at)
    expect(res.ok).toBe(true)

    const { rows } = await db.query<Record<string, unknown>>(
      `SELECT company_name, phone, email, lead_status, next_action_type, next_action_date::text AS d,
              next_action_time::text AS t, notes, contact_id::text AS contact_id, calendar_event_id FROM client_leads`)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      company_name: 'Jana Nováková', phone: '+420777123456', email: 'jana@gmail.com', lead_status: 'warm',
      next_action_type: 'call', d: '2026-12-03', t: '14:30:00', contact_id: contactId, calendar_event_id: null,
    })
    expect(rows[0].notes).toContain('Poptávka z vizeon.cz')
    expect(rows[0].notes).toContain('Nový web')
    expect(rows[0].notes).toContain('Chci web pro kadeřnictví.')
    expect((await db.query(`SELECT 1 FROM projects WHERE id = $1`, [id])).rows).toHaveLength(0)
  })

  it('termín z objednávky se stane dvojicí hovoru a posune se se stejnou délkou', async () => {
    const id = await insertLead()
    const { rows: ev } = await db.query<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at, project_id)
       VALUES ('Poptávka: Jana', '2026-12-04T09:00:00Z', '2026-12-04T10:30:00Z', $1) RETURNING id::text`, [id])
    const at = pragueDateTimeToISO('2026-12-05', '11:00')!

    const res = await moveWebLeadToCalls(id, at)
    expect(res.ok).toBe(true)

    const { rows } = await db.query<{ lead_id: string; project_id: string | null; starts_at: Date; ends_at: Date; pair: string }>(
      `SELECT e.lead_id::text, e.project_id, e.starts_at, e.ends_at, l.calendar_event_id::text AS pair
         FROM calendar_events e JOIN client_leads l ON l.id = e.lead_id WHERE e.id = $1`, [ev[0].id])
    expect(rows[0].pair).toBe(ev[0].id)
    expect(rows[0].project_id).toBeNull()
    expect(new Date(rows[0].starts_at).toISOString()).toBe(at)
    expect(new Date(rows[0].ends_at).getTime() - new Date(rows[0].starts_at).getTime()).toBe(90 * 60_000)
  })

  it('dvojklik nezaloží druhý řádek', async () => {
    const id = await insertLead()
    const at = pragueDateTimeToISO('2026-12-03', '14:30')!
    const [a, b] = await Promise.all([moveWebLeadToCalls(id, at), moveWebLeadToCalls(id, at)])
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1)
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows).toHaveLength(1)
  })

  it('potvrzená poptávka (už zakázka) se do Hovorů nepřesune', async () => {
    const id = await insertLead()
    await db.query(`UPDATE projects SET lead_confirmed = true WHERE id = $1`, [id])
    const res = await moveWebLeadToCalls(id, pragueDateTimeToISO('2026-12-03', '14:30')!)
    expect(res.ok).toBe(false)
    expect((await db.query(`SELECT 1 FROM projects WHERE id = $1`, [id])).rows).toHaveLength(1)
  })
})

describe('schůzka z poptávky', () => {
  it('k řádku v Hovorech u schůzky připíše text poptávky a kontakt a poptávku smaže', async () => {
    const id = await insertLead()
    const contactId = await linkWebLeadContact(id, { name: 'Jana Nováková', email: 'jana@gmail.com', phone: '+420777123456' })
    // Tak, jak dvojici zakládá okno kalendáře (scheduleCalendarMeeting).
    const { rows: lead } = await db.query<{ id: string }>(
      `INSERT INTO client_leads (company_name, phone, email, next_action_type, notes) VALUES ('Jana Nováková', '+420777123456', 'jana@gmail.com', 'meeting', 'Domluveno telefonem') RETURNING id::text`)
    const { rows: ev } = await db.query<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at, lead_id) VALUES ('Jana Nováková', '2026-12-04T09:00:00Z', '2026-12-04T10:00:00Z', $1) RETURNING id::text`, [lead[0].id])
    await db.query(`UPDATE client_leads SET calendar_event_id = $1 WHERE id = $2`, [ev[0].id, lead[0].id])

    const res = await finishWebLeadMeeting(id, ev[0].id)
    expect(res).toEqual({ ok: true, leadId: lead[0].id })

    const { rows } = await db.query<{ notes: string; contact_id: string; lead_status: string }>(
      `SELECT notes, contact_id::text, lead_status FROM client_leads WHERE id = $1`, [lead[0].id])
    expect(rows[0].notes.startsWith('Domluveno telefonem\n\nPoptávka z vizeon.cz')).toBe(true)
    expect(rows[0].contact_id).toBe(contactId)
    expect(rows[0].lead_status).toBe('warm')
    expect((await db.query(`SELECT 1 FROM projects WHERE id = $1`, [id])).rows).toHaveLength(0)

    // Podruhé už poptávka není a nic se nepřipíše dvakrát.
    expect((await finishWebLeadMeeting(id, ev[0].id)).ok).toBe(false)
  })
})

describe('text poptávky', () => {
  it('nese web, den, druh práce a zprávu', () => {
    const note = webLeadNote({ lead_origin: 'vizeon', created_at: '2026-12-01T09:00:00Z', service_type: 'Nový web', description: 'Zpráva' })
    expect(note).toBe('Poptávka z vizeon.cz (1. 12. 2026): Nový web\n\nZpráva')
  })
})
