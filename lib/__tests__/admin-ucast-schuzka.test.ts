import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Potvrzení účasti na schůzce (Z7, R-174) proti skutečnému Postgresu se SQL
 * z migrací 114, 115, 128 a 157: token a stav drží trigger, přesun vydá nový
 * token, odpověď klienta je idempotentní, zvonek při jiném termínu a 3 h před
 * nepotvrzenou schůzkou. Odkaz v pozvánce a v připomínce den předem.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('@/lib/db', () => ({ sql: async () => [] }))
const limited = vi.fn(async (..._args: unknown[]) => false)
vi.mock('@/lib/api-rate-limit', () => ({
  isApiRateLimited: (...args: unknown[]) => limited(...args),
  recordApiRequest: async () => {},
}))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7' }) }))
const notified = vi.fn(async (_n: { type: string; title: string; body?: string }) => {})
vi.mock('@/lib/notifications', () => ({ createNotification: (n: { type: string; title: string; body?: string }) => notified(n) }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { sendDueInvite, syncMeetingAfterEdit } from '@/lib/admin/meetings'
import { planReminders, processDueReminders } from '@/lib/admin/meeting-reminders'
import { loadPublicMeeting, respondAttendance, warnUnconfirmedAttendance } from '@/lib/admin/attendance'
import { attendanceMarkOf } from '@/lib/admin/attendance-mark'
import { respondAttendanceAction } from '@/app/schuzka/[token]/actions'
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
`

const MIGRATIONS = ['114_hovory_od_asistenta.sql', '115_schuzky_google_meet.sql', '128_schuzky_pripominky.sql', '157_ucast_na_schuzce.sql']
const MEET = 'https://meet.google.com/abc-defg-hij'
const mail = vi.fn(async (_m: { to: string; subject: string; text: string; html: string }) => ({ ok: true as const, id: 'resend-1' }))
const sms = vi.fn(async () => ({ ok: true as const, id: null }))

function inHours(hours: number): Date {
  const d = new Date(Date.now() + hours * 3_600_000)
  d.setUTCSeconds(0, 0)
  return d
}

/**
 * Schůzka s Meetem ve tvaru z doby před migrací 162 (pozvánka a telefon na
 * události). Nové vznikají jen službou `lib/admin/meetings` (SC05); trigger
 * účasti hlídá obě.
 */
async function schedule(start: Date) {
  const lead = await db.query<{ id: string }>(
    `INSERT INTO client_leads (company_name, contact_name, phone, email, next_action_type)
     VALUES ('Schůzka s Novákem', 'Jan Novák', '777 000 111', 'jan@example.cz', 'meeting') RETURNING id::text`,
  )
  const ev = await db.query<{ id: string }>(
    `INSERT INTO calendar_events (title, starts_at, ends_at, lead_id, meet_url, google_event_id, invite_status, invite_to,
                                  invite_subject, invite_body, invite_send_after, meeting_phone, reminders_on)
     VALUES ('Schůzka s Novákem', $1, $2, $3, $4, 'g-1', 'pending', 'jan@example.cz', 'Naše schůzka',
             $5, now() + interval '15 seconds', '+420777000111', true)
     RETURNING id::text`,
    [start.toISOString(), new Date(start.getTime() + 30 * 60_000).toISOString(), lead.rows[0].id, MEET, 'Dobrý den,\n\ntěším se.'],
  )
  await db.query(`UPDATE client_leads SET calendar_event_id = $1 WHERE id = $2`, [ev.rows[0].id, lead.rows[0].id])
  await planReminders(ev.rows[0].id)
  return ev.rows[0].id
}

async function eventRow(id: string) {
  return (
    await db.query<{ attendance: string | null; attendance_token: string | null; attendance_note: string | null; attendance_warned_at: Date | null }>(
      `SELECT attendance, attendance_token::text AS attendance_token, attendance_note, attendance_warned_at FROM calendar_events WHERE id = $1`,
      [id],
    )
  ).rows[0]
}

beforeAll(async () => {
  process.env.NEXT_PUBLIC_APP_URL = 'https://www.zakaziq.cz'
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of MIGRATIONS) {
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
  for (const f of [mail, sms, notified, limited]) f.mockClear()
  limited.mockResolvedValue(false)
  await db.exec('DELETE FROM meeting_reminders; DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM contacts;')
})

describe('token a stav drží trigger', () => {
  it('nová schůzka dostane token a stav „čeká", obyčejná událost ne', async () => {
    const id = await schedule(inHours(72))
    const row = await eventRow(id)
    expect(row.attendance).toBe('pending')
    expect(row.attendance_token).toMatch(/^[0-9a-f-]{36}$/)

    const plain = await db.query<{ id: string }>(
      `INSERT INTO calendar_events (title, starts_at, ends_at) VALUES ('Blok', now() + interval '1 day', now() + interval '25 hours') RETURNING id::text`,
    )
    expect((await eventRow(plain.rows[0].id)).attendance_token).toBeNull()
  })

  it('přesun vydá nový token, starý odkaz vrací 404 a stav je zase „čeká"', async () => {
    const id = await schedule(inHours(72))
    const old = (await eventRow(id)).attendance_token as string
    expect(await respondAttendance(old, 'confirmed', null, notified)).toEqual({ ok: true, changed: true })

    await db.query(`UPDATE calendar_events SET starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' WHERE id = $1`, [id])
    await syncMeetingAfterEdit(id, { timeChanged: true, notifyClient: false }, { moveMeet: vi.fn(async () => {}) })

    const row = await eventRow(id)
    expect(row.attendance).toBe('pending')
    expect(row.attendance_token).not.toBe(old)
    expect(await loadPublicMeeting(old)).toBeNull()
    expect(await loadPublicMeeting(row.attendance_token as string)).not.toBeNull()
  })

  it('změna názvu token nemění, zrušení schůzky ho smaže', async () => {
    const id = await schedule(inHours(72))
    const token = (await eventRow(id)).attendance_token
    await db.query(`UPDATE calendar_events SET title = 'Nový název' WHERE id = $1`, [id])
    expect((await eventRow(id)).attendance_token).toBe(token)

    await db.query(`UPDATE calendar_events SET meet_url = NULL, google_event_id = NULL, invite_status = NULL WHERE id = $1`, [id])
    const row = await eventRow(id)
    expect(row.attendance).toBeNull()
    expect(row.attendance_token).toBeNull()
  })

  it('migrace doplní token nadcházející schůzce, která už existovala', async () => {
    const id = await schedule(inHours(72))
    await db.query(`ALTER TABLE calendar_events DISABLE TRIGGER trg_calendar_events_attendance`)
    await db.query(`UPDATE calendar_events SET attendance = NULL, attendance_token = NULL WHERE id = $1`, [id])
    await db.query(`ALTER TABLE calendar_events ENABLE TRIGGER trg_calendar_events_attendance`)
    await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', '157_ucast_na_schuzce.sql'), 'utf8'))
    expect((await eventRow(id)).attendance).toBe('pending')
  })
})

describe('stránka a odpověď klienta', () => {
  it('cizí nebo nesmyslný token = nic', async () => {
    await schedule(inHours(72))
    expect(await loadPublicMeeting('00000000-0000-4000-8000-000000000000')).toBeNull()
    expect(await respondAttendanceAction('nesmysl', { choice: 'confirmed' })).toEqual({ ok: false, error: 'not_found' })
    expect(await respondAttendanceAction('00000000-0000-4000-8000-000000000000', { choice: 'confirmed' })).toEqual({
      ok: false,
      error: 'not_found',
    })
  })

  it('dvojí potvrzení je idempotentní a nic nepošle', async () => {
    const token = (await eventRow(await schedule(inHours(72)))).attendance_token as string
    expect(await respondAttendanceAction(token, { choice: 'confirmed' })).toEqual({ ok: true, state: 'confirmed' })
    expect(await respondAttendance(token, 'confirmed', null, notified)).toEqual({ ok: true, changed: false })
    expect(notified).not.toHaveBeenCalled()
    expect((await loadPublicMeeting(token))?.attendance).toBe('confirmed')
  })

  it('jiný termín se zprávou: zvonek jednou, zpráva jen jako text a nejvýš 500 znaků', async () => {
    const id = await schedule(inHours(72))
    const token = (await eventRow(id)).attendance_token as string
    const note = '<img src=x onerror=alert(1)> příští týden odpoledne'
    expect(await respondAttendanceAction(token, { choice: 'reschedule', note })).toEqual({ ok: true, state: 'reschedule' })
    expect(await respondAttendanceAction(token, { choice: 'reschedule', note })).toEqual({ ok: true, state: 'reschedule' })
    expect(notified).toHaveBeenCalledTimes(1)
    expect(notified.mock.calls[0][0].type).toBe('meeting_attendance')
    expect((await eventRow(id)).attendance_note).toBe(note)

    expect(await respondAttendanceAction(token, { choice: 'reschedule', note: 'x'.repeat(501) })).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(await respondAttendanceAction(token, { choice: 'zrusit' })).toEqual({ ok: false, error: 'invalid' })
  })

  it('limit na IP nebo token odpověď zastaví dřív, než sáhne do databáze', async () => {
    const token = (await eventRow(await schedule(inHours(72)))).attendance_token as string
    limited.mockResolvedValue(true)
    expect(await respondAttendanceAction(token, { choice: 'confirmed' })).toEqual({ ok: false, error: 'limited' })
    expect((await loadPublicMeeting(token))?.attendance).toBe('pending')
  })

  it('proběhlá schůzka odpověď nepřijme', async () => {
    const id = await schedule(inHours(72))
    const token = (await eventRow(id)).attendance_token as string
    await db.query(`ALTER TABLE calendar_events DISABLE TRIGGER trg_calendar_events_attendance`)
    await db.query(`UPDATE calendar_events SET starts_at = now() - interval '2 hours', ends_at = now() - interval '90 minutes' WHERE id = $1`, [id])
    await db.query(`ALTER TABLE calendar_events ENABLE TRIGGER trg_calendar_events_attendance`)
    expect(await respondAttendance(token, 'confirmed', null, notified)).toEqual({ ok: false, error: 'past' })
    expect((await loadPublicMeeting(token))?.past).toBe(true)
  })
})

describe('odkaz v e-mailech', () => {
  it('pozvánka i připomínka den předem nesou odkaz', async () => {
    const id = await schedule(inHours(30))
    const token = (await eventRow(id)).attendance_token as string
    await db.query(`UPDATE calendar_events SET invite_send_after = now() WHERE id = $1`, [id])
    expect(await sendDueInvite(id, mail)).toBe('sent')
    const invite = mail.mock.calls[0][0]
    expect(invite.text).toContain(`https://www.zakaziq.cz/schuzka/${token}`)
    expect(invite.html).toContain(`href="https://www.zakaziq.cz/schuzka/${token}"`)

    mail.mockClear()
    await db.query(`UPDATE meeting_reminders SET status = 'pending', send_at = now() - interval '1 minute' WHERE event_id = $1 AND kind = 'h24' AND channel = 'email'`, [id])
    await db.query(`DELETE FROM meeting_reminders WHERE event_id = $1 AND NOT (kind = 'h24' AND channel = 'email')`, [id])
    await db.query(`ALTER TABLE calendar_events DISABLE TRIGGER trg_calendar_events_attendance`)
    await db.query(`UPDATE calendar_events SET starts_at = now() + interval '23 hours 59 minutes', ends_at = now() + interval '24 hours 29 minutes' WHERE id = $1`, [id])
    await db.query(`ALTER TABLE calendar_events ENABLE TRIGGER trg_calendar_events_attendance`)
    const tick = await processDueReminders({ mail, sms, notify: notified })
    expect(tick.sent).toBe(1)
    expect(mail.mock.calls[0][0].text).toContain(`/schuzka/${token}`)
  })
})

describe('upozornění 3 h před nepotvrzenou schůzkou', () => {
  it('jednou, jen po odeslané pozvánce a jen když klient nepotvrdil', async () => {
    const a = await schedule(inHours(2))
    const b = await schedule(inHours(2.5))
    const c = await schedule(inHours(10))
    await db.query(`UPDATE calendar_events SET invite_status = 'sent'`)
    await respondAttendance((await eventRow(b)).attendance_token as string, 'confirmed', null, notified)

    expect(await warnUnconfirmedAttendance(notified)).toBe(1)
    expect(notified.mock.calls[0][0].title).toContain('nepotvrdil')
    expect(notified.mock.calls[0][0].body).toContain('+420777000111')
    expect(await warnUnconfirmedAttendance(notified)).toBe(0)
    expect((await eventRow(a)).attendance_warned_at).not.toBeNull()
    expect((await eventRow(c)).attendance_warned_at).toBeNull()
  })
})

describe('značka v kalendáři', () => {
  const now = new Date('2026-12-01T10:00:00Z')
  it('nepotvrdil jen po odeslané pozvánce a před koncem', () => {
    const endsAt = '2026-12-02T10:00:00Z'
    expect(attendanceMarkOf({ attendance: 'pending', inviteStatus: 'sent', endsAt }, now)).toBe('unconfirmed')
    expect(attendanceMarkOf({ attendance: 'pending', inviteStatus: 'pending', endsAt }, now)).toBeNull()
    expect(attendanceMarkOf({ attendance: 'pending', inviteStatus: 'sent', endsAt: '2026-11-30T10:00:00Z' }, now)).toBeNull()
    expect(attendanceMarkOf({ attendance: 'confirmed', inviteStatus: 'sent', endsAt }, now)).toBe('confirmed')
    expect(attendanceMarkOf({ attendance: 'reschedule', inviteStatus: 'sent', endsAt }, now)).toBe('reschedule')
    expect(attendanceMarkOf({ attendance: null, inviteStatus: 'sent', endsAt }, now)).toBeNull()
  })
})
