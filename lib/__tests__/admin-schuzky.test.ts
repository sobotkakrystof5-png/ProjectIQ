import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Firma od AI asistenta (R-112): „Schůzka domluvena" a pozvánka staré schůzky
 * s Meetem (před migrací 162). Schůzku s Meetem zakládá služba, testy jsou
 * v `admin-schuzky-jednotne`. Proti skutečnému
 * Postgresu se SQL z migrací 114 a 115 a s vazbami kalendář ↔ Hovory
 * z migrace 051 (ON DELETE SET NULL, jedna událost na kontakt).
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('@/lib/db', () => ({ sql: async () => [] }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { ingestOutreachLeads, loadOutreachQueue } from '@/lib/admin/outreach'
import {
  undoOutreachMeeting as cancelMeeting,
  recordArrangedMeeting,
  sendDueInvite,
  sendOverdueInvites,
} from '@/lib/admin/meetings'
import { outreachPayloadSchema } from '@/types/outreach'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text, phone text, source text,
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
  last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text NOT NULL DEFAULT 'new',
  next_action text, next_action_type text, next_action_date date, next_action_time time,
  notes text, estimated_value numeric,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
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
CREATE UNIQUE INDEX calendar_events_lead_id_key ON calendar_events(lead_id) WHERE lead_id IS NOT NULL;
CREATE UNIQUE INDEX client_leads_calendar_event_id_key ON client_leads(calendar_event_id) WHERE calendar_event_id IS NOT NULL;
`

const FUTURE = new Date(Date.now() + 3 * 86_400_000)
FUTURE.setUTCHours(13, 0, 0, 0)
const START = FUTURE.toISOString()

const createMeet = vi.fn(async () => ({ googleEventId: 'g-1', meetUrl: 'https://meet.google.com/abc-defg-hij' }))
const deleteMeet = vi.fn(async () => {})
const deps = { deleteMeet }

async function firm(overrides: Record<string, unknown> = {}): Promise<string> {
  const lead = outreachPayloadSchema.parse({
    version: 1,
    leads: [
      {
        external_id: 'vizeon-outreach:1',
        updated_at: new Date().toISOString(),
        company: 'Topenářství Testové',
        contact_name: 'Jan Test',
        phone: '+420777000001',
        email: 'jan@example.cz',
        status: 'demo_ready',
        demo: { url: 'https://navrhy.vizeon.cz/topeni/', status: 'ready', views: 0 },
        ...overrides,
      },
    ],
  }).leads[0]
  await ingestOutreachLeads([lead])
  return (await loadOutreachQueue()).rows[0].id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of ['114_hovory_od_asistenta.sql', '115_schuzky_google_meet.sql']) {
    const sql = fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8')
    await db.exec(sql)
    await db.exec(sql) // idempotence
  }
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  createMeet.mockClear()
  deleteMeet.mockClear()
  await db.exec('DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM outreach_leads; DELETE FROM contacts;')
})

/**
 * Schůzka s Meetem z doby před migrací 162: pozvánka visí na události
 * (`invite_status`), ne na hostovi. Nové takové schůzky už nevznikají
 * (R-177, SC05), ale ty staré musí pozvánku doručit a „Zpět" je zastavit.
 */
async function oldMeeting(outreachId: string): Promise<{ eventId: string; leadId: string }> {
  const result = await recordArrangedMeeting({ outreachId, startsAt: START, minutes: 30, note: '' })
  if (!result.ok) throw new Error(result.error)
  await db.query(
    `UPDATE calendar_events
        SET meet_url = 'https://meet.google.com/abc-defg-hij', google_event_id = 'g-1',
            invite_status = 'pending', invite_to = 'jan@example.cz', invite_subject = 'Naše schůzka',
            invite_body = 'Dobrý den,\n\nposílám odkaz.', invite_demo_url = 'https://navrhy.vizeon.cz/topeni/',
            invite_send_after = now() + interval '15 seconds'
      WHERE id = $1`,
    [result.eventId],
  )
  return result
}

describe('pozvánka staré schůzky (před migrací 162)', () => {
  it('dokud neuběhl odklad, e-mail neodejde', async () => {
    const result = await oldMeeting(await firm())
    const send = vi.fn(async () => ({ ok: true as const, id: 'email_1' }))
    expect(await sendDueInvite(result.eventId, send)).toBe('skipped')
    expect(send).not.toHaveBeenCalled()
  })

  it('po odkladu e-mail odejde právě jednou, s odkazem na Meet a ukázkou', async () => {
    const result = await oldMeeting(await firm())
    await db.query(`UPDATE calendar_events SET invite_send_after = now() - interval '1 second'`)

    const send = vi.fn(async (_m: { to: string; text: string; idempotencyKey?: string }) => ({ ok: true as const, id: 'email_1' }))
    expect(await sendDueInvite(result.eventId, send)).toBe('sent')
    expect(await sendDueInvite(result.eventId, send)).toBe('skipped')
    expect(send).toHaveBeenCalledTimes(1)
    const mail = send.mock.calls[0][0]
    expect(mail.to).toBe('jan@example.cz')
    expect(mail.text).toContain('https://meet.google.com/abc-defg-hij')
    expect(mail.text).toContain('https://navrhy.vizeon.cz/topeni/')
    expect(mail.idempotencyKey).toBe(`meeting-invite:${result.eventId}`)

    // Odeslanou schůzku už „Zpět" nezruší.
    expect(await cancelMeeting(result.eventId, deps)).toMatchObject({ ok: false })
  })

  it('„Zpět" zastaví e-mail, smaže událost i v Googlu a kontakt zůstane bez termínu', async () => {
    const result = await oldMeeting(await firm())
    expect(await cancelMeeting(result.eventId, deps)).toEqual({ ok: true })
    expect(deleteMeet).toHaveBeenCalledWith('g-1')
    expect((await db.query(`SELECT 1 FROM calendar_events`)).rows).toHaveLength(0)
    const lead = await db.query<{ next_action: string; next_action_date: string | null }>(
      `SELECT next_action, next_action_date::text FROM client_leads`,
    )
    expect(lead.rows[0]).toEqual({ next_action: 'Domluvit schůzku', next_action_date: null })
  })

  it('denní pojistka pošle e-mail, který po odkladu zůstal viset', async () => {
    await oldMeeting(await firm())
    await db.query(`UPDATE calendar_events SET invite_send_after = now() - interval '10 minutes'`)
    vi.stubEnv('VIZEON_RESEND_API_KEY', '')
    // Bez klíče se e-mail neodešle a skončí jako „failed" — pojistka ho ale zkusila.
    expect(await sendOverdueInvites()).toBe(0)
    const ev = await db.query<{ invite_status: string; invite_error: string }>(`SELECT invite_status, invite_error FROM calendar_events`)
    expect(ev.rows[0].invite_status).toBe('failed')
    expect(ev.rows[0].invite_error).toContain('VIZEON_RESEND_API_KEY')
  })
})

describe('schůzka domluvena (jen do kalendáře)', () => {
  const arranged = (outreachId: string, extra: Record<string, unknown> = {}) => ({
    outreachId,
    startsAt: START,
    minutes: 60,
    note: 'U nich v provozovně',
    ...extra,
  })

  it('zapíše událost a kontakt v Hovorech bez Googlu a bez e-mailu, firma odejde z fronty', async () => {
    const id = await firm()
    const result = await recordArrangedMeeting(arranged(id))
    expect(result).toMatchObject({ ok: true })
    if (!result.ok) return
    expect(createMeet).not.toHaveBeenCalled()

    const ev = await db.query<{
      title: string
      description: string
      meet_url: string | null
      invite_status: string | null
      lead_id: string
      outreach_lead_id: string
      minutes: number
    }>(
      `SELECT title, description, meet_url, invite_status, lead_id::text, outreach_lead_id::text,
              extract(epoch FROM ends_at - starts_at)::int / 60 AS minutes
         FROM calendar_events`,
    )
    expect(ev.rows).toHaveLength(1)
    expect(ev.rows[0]).toMatchObject({
      title: 'Schůzka: Topenářství Testové',
      meet_url: null,
      invite_status: null,
      lead_id: result.leadId,
      outreach_lead_id: id,
      minutes: 60,
    })
    expect(ev.rows[0].description).toContain('U nich v provozovně')

    const lead = await db.query<{ calendar_event_id: string; next_action_type: string; next_action: string }>(
      `SELECT calendar_event_id::text, next_action_type, next_action FROM client_leads`,
    )
    expect(lead.rows[0]).toEqual({
      calendar_event_id: result.eventId,
      next_action_type: 'meeting',
      next_action: 'Schůzka — U nich v provozovně',
    })
    expect((await loadOutreachQueue()).rows).toHaveLength(0)
    const firmRow = await db.query<{ handled_reason: string }>(`SELECT handled_reason FROM outreach_leads`)
    expect(firmRow.rows[0].handled_reason).toBe('prevzato')
  })

  it('„Zpět" událost smaže a kontakt zůstane bez termínu', async () => {
    const id = await firm()
    const result = await recordArrangedMeeting(arranged(id, { note: '' }))
    if (!result.ok) throw new Error(result.error)
    expect(await cancelMeeting(result.eventId, deps)).toEqual({ ok: true })
    expect(deleteMeet).not.toHaveBeenCalled()
    expect((await db.query(`SELECT 1 FROM calendar_events`)).rows).toHaveLength(0)
    const lead = await db.query<{ next_action_date: string | null }>(`SELECT next_action_date::text FROM client_leads`)
    expect(lead.rows[0].next_action_date).toBeNull()
  })

  it('u převzaté firmy použije stávající kontakt', async () => {
    const id = await firm()
    const first = await recordArrangedMeeting(arranged(id))
    if (!first.ok) throw new Error(first.error)
    const later = new Date(FUTURE.getTime() + 86_400_000).toISOString()
    expect(await recordArrangedMeeting(arranged(id, { startsAt: later }))).toMatchObject({ ok: true, leadId: first.leadId })
    expect((await db.query(`SELECT 1 FROM client_leads`)).rows).toHaveLength(1)
  })

  it('termín v minulosti, moc dlouhý nebo u neexistující firmy odmítne', async () => {
    const id = await firm()
    expect(await recordArrangedMeeting(arranged(id, { startsAt: '2020-01-01T10:00:00Z' }))).toMatchObject({ ok: false })
    expect(await recordArrangedMeeting(arranged(id, { minutes: 600 }))).toMatchObject({ ok: false })
    expect(
      await recordArrangedMeeting(arranged('00000000-0000-4000-8000-000000000000')),
    ).toEqual({ ok: false, error: 'Firma nenalezena.' })
    expect((await db.query(`SELECT 1 FROM calendar_events`)).rows).toHaveLength(0)
  })
})
