import fs from 'fs'
import path from 'path'
import { randomBytes } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Přesun a zrušení schůzky z detailu v kalendáři (2026-12-01) proti
 * skutečnému Postgresu se SQL z migrací 114, 115, 128, 158 a 159.
 *
 * Hlídá: přesun o kus zachová délku a posune i Hovory a Google, zpráva
 * klientovi čeká na „Zpět", „Zpět" ji zastaví (a když už odešla, pošle
 * původní čas), zrušení pošle e-mail se souborem do kalendáře a SMS jen
 * tehdy, když ho „Zpět" neobnovilo, a údaje klienta ve frontě nejsou čitelně.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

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
// `after()` se jen zaznamená — doručení ověřujeme přes frontu (spouštěč).
vi.mock('next/server', () => ({ after: (cb: () => unknown) => void afterCallbacks.push(cb) }))
vi.mock('@/lib/admin/contacts', () => ({ ensureContact: async () => null }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: vi.fn(async () => true) }))
vi.mock('@/lib/invoices', () => ({ parseInvoiceForm: vi.fn(), insertInvoice: vi.fn() }))
vi.mock('@/lib/notifications', () => ({ createNotification: (n: unknown) => notifyMock(n) }))
vi.mock('@/lib/admin/vizeon-mail', () => ({ sendVizeonMail: (m: unknown) => mail(m) }))
vi.mock('@/lib/admin/sms', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/sms')>()),
  sendSms: (i: { to: string; text: string }) => sms(i),
}))
vi.mock('@/lib/admin/google/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/google/calendar')>()),
  moveGoogleEvent: (id: string, t: { startsAt: string; endsAt: string }) => moveMeet(id, t),
  deleteGoogleEvent: (id: string) => deleteMeet(id),
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  deleteCalendarEvent,
  moveCalendarEvent,
  restoreCalendarEvent,
  undoMoveCalendarEvent,
} from '@/app/calendar-actions'
import { processDueDeferredJobs } from '@/lib/admin/deferred-jobs'
import { sendMeetingCancellation } from '@/lib/admin/meeting-reminders'
import { cancelSms, cancelSubject } from '@/lib/admin/meeting-email'
import { buildMeetingIcs } from '@/lib/admin/meeting-ics'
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
`

const MIGRATIONS = [
  '114_hovory_od_asistenta.sql',
  '115_schuzky_google_meet.sql',
  '128_schuzky_pripominky.sql',
  '158_fronta_odkladu.sql',
  '159_zruseni_schuzky.sql',
]

const MEET = 'https://meet.google.com/abc-defg-hij'
const EMAIL = 'jan@example.cz'
const PHONE = '+420777000111'

function inDays(days: number, hourUtc = 13): Date {
  const d = new Date(Date.now() + days * 86_400_000)
  d.setUTCHours(hourUtc, 0, 0, 0)
  return d
}

/** Schůzka s odeslanou pozvánkou a kontaktem v Hovorech. */
async function meeting(start: Date, inviteStatus = 'sent'): Promise<string> {
  const end = new Date(start.getTime() + 45 * 60_000)
  const res = await db.query<{ id: string }>(
    `WITH lead AS (
       INSERT INTO client_leads (company_name, contact_name, email, phone, next_action_date, next_action_time)
       VALUES ('Novák s.r.o.', 'Jan Novák', $4, $5, '2026-01-01', '10:00') RETURNING id
     )
     INSERT INTO calendar_events (title, starts_at, ends_at, event_type, lead_id, meet_url, google_event_id,
                                  invite_status, invite_to, meeting_phone, reminders_on)
     SELECT 'Schůzka s Novákem', $1, $2, 'manual', lead.id, $3, 'g-1', $6, $4, $5, true FROM lead
     RETURNING id::text AS id`,
    [start.toISOString(), end.toISOString(), MEET, EMAIL, PHONE, inviteStatus],
  )
  const id = res.rows[0].id
  await db.query(
    `UPDATE client_leads SET calendar_event_id = e.id FROM calendar_events e WHERE e.id = $1 AND client_leads.id = e.lead_id`,
    [id],
  )
  return id
}

async function changedNotices(eventId: string) {
  return (
    await db.query<{ channel: string; status: string; delay_s: number }>(
      `SELECT channel, status, EXTRACT(EPOCH FROM (send_at - now()))::float AS delay_s
         FROM meeting_reminders WHERE event_id = $1 AND kind = 'changed' ORDER BY channel`,
      [eventId],
    )
  ).rows
}

async function makeDeferredDue() {
  await db.exec(`UPDATE admin_deferred SET send_after = now() - interval '1 minute' WHERE status = 'pending'`)
}

beforeAll(async () => {
  vi.stubEnv('GOOGLE_TOKEN_KEY', randomBytes(32).toString('base64'))
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of MIGRATIONS) {
    const sql = fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8')
    await db.exec(sql)
    await db.exec(sql) // idempotence
  }
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  vi.unstubAllEnvs()
  await db.close()
})

beforeEach(async () => {
  for (const f of [moveMeet, deleteMeet, mail, sms, notifyMock]) f.mockClear()
  afterCallbacks.length = 0
  await db.exec(
    'DELETE FROM admin_deferred; DELETE FROM meeting_reminders; DELETE FROM calendar_events; DELETE FROM client_leads;',
  )
})

// ─── Čisté funkce ─────────────────────────────────────────────────────────────

describe('texty a soubor do kalendáře při zrušení', () => {
  const now = new Date('2026-11-20T09:00:00Z')
  const start = '2026-11-21T14:00:00.000Z'

  it('soubor má METHOD:CANCEL, STATUS:CANCELLED a stejné UID jako pozvánka', () => {
    const ics = buildMeetingIcs({
      eventId: 'ev-1', startsAt: start, endsAt: '2026-11-21T15:00:00.000Z',
      title: 'Schůzka', meetUrl: MEET, description: 'x', sequence: 5, now, cancelled: true,
    })
    expect(ics).toContain('METHOD:CANCEL')
    expect(ics).toContain('STATUS:CANCELLED')
    expect(ics).toContain('UID:schuzka-ev-1@vizeon.cz')
    expect(ics).not.toContain('VALARM')
  })

  it('předmět a SMS řeknou, kdy schůzka byla, a SMS se vejde do jedné zprávy', () => {
    expect(cancelSubject(start, now)).toBe('Schůzku zítra v 15:00 rušíme')
    const text = cancelSms(start, now)
    expect(text).toMatch(/rušíme/)
    expect(text.normalize('NFD').replace(/[̀-ͯ]/g, '').length).toBeLessThanOrEqual(160)
  })
})

describe('odeslání zrušení', () => {
  const notice = (startsAt: Date) => ({
    eventId: 'ev-1', startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString(),
    meetUrl: MEET, inviteTo: EMAIL, phone: PHONE,
  })

  it('pošle e-mail se souborem, který schůzku odebere, a SMS', async () => {
    const res = await sendMeetingCancellation(notice(inDays(2)), { mail, sms })
    expect(res).toEqual({ email: 'sent', sms: 'sent', error: null })
    const sent = mail.mock.calls[0][0] as { to: string; subject: string; attachments: { contentType: string; content: Buffer }[] }
    expect(sent.to).toBe(EMAIL)
    expect(sent.subject).toMatch(/rušíme$/)
    expect(sent.attachments[0].contentType).toContain('method=CANCEL')
    expect(sent.attachments[0].content.toString('utf8')).toContain('STATUS:CANCELLED')
    expect(sms.mock.calls[0][0].to).toBe(PHONE)
  })

  it('když e-mail selže, SMS čeká na poslední pokus (nepošle se dvakrát)', async () => {
    mail.mockResolvedValueOnce({ ok: false, error: 'Resend 500' } as never)
    const res = await sendMeetingCancellation(notice(inDays(2)), { mail, sms })
    expect(res.email).toBe('failed')
    expect(sms).not.toHaveBeenCalled()
  })

  it('po začátku schůzky už nic neposílá', async () => {
    const res = await sendMeetingCancellation(notice(new Date(Date.now() - 60_000)), { mail, sms })
    expect(res).toEqual({ email: 'none', sms: 'none', error: null })
    expect(mail).not.toHaveBeenCalled()
  })
})

// ─── Přesun ───────────────────────────────────────────────────────────────────

describe('rychlý přesun', () => {
  it('o 30 minut: délka zůstane, posune se Hovory i Google, zpráva čeká na Zpět', async () => {
    const start = inDays(3)
    const id = await meeting(start)
    const next = new Date(start.getTime() + 30 * 60_000)

    const res = await moveCalendarEvent(id, next.toISOString(), { notifyClient: true })
    expect(res.startsAt).toBe(next.toISOString())
    expect(new Date(res.endsAt).getTime() - next.getTime()).toBe(45 * 60_000)
    expect(res.previousStartsAt).toBe(start.toISOString())
    expect(res.noticeQueued).toBe(true)
    expect(moveMeet).toHaveBeenCalledWith('g-1', { startsAt: res.startsAt, endsAt: res.endsAt })

    const lead = (await db.query<{ t: string }>(`SELECT next_action_time::text AS t FROM client_leads`)).rows[0]
    expect(lead.t).toBe(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit' }).format(next) + ':00')

    const notices = await changedNotices(id)
    expect(notices.map((n) => n.channel)).toEqual(['email', 'sms'])
    for (const n of notices) {
      expect(n.status).toBe('pending')
      expect(n.delay_s).toBeGreaterThan(10)
    }
  })

  it('bez zaškrtnutí zprávy se klientovi nic nezařadí', async () => {
    const start = inDays(3)
    const id = await meeting(start)
    const res = await moveCalendarEvent(id, new Date(start.getTime() + 15 * 60_000).toISOString(), { notifyClient: false })
    expect(res.noticeQueued).toBe(false)
    expect(await changedNotices(id)).toEqual([])
  })

  it('Zpět před odesláním zprávu zruší a vrátí čas', async () => {
    const start = inDays(3)
    const id = await meeting(start)
    const res = await moveCalendarEvent(id, new Date(start.getTime() + 60 * 60_000).toISOString(), { notifyClient: true })

    const back = await undoMoveCalendarEvent(id, res.previousStartsAt, res.movedAt)
    expect(back.startsAt).toBe(start.toISOString())
    expect(back.noticeQueued).toBe(false)
    expect((await changedNotices(id)).every((n) => n.status === 'cancelled')).toBe(true)
  })

  it('Zpět po odeslané zprávě pošle klientovi původní čas', async () => {
    const start = inDays(3)
    const id = await meeting(start)
    const res = await moveCalendarEvent(id, new Date(start.getTime() + 30 * 60_000).toISOString(), { notifyClient: true })
    await db.query(`UPDATE meeting_reminders SET status = 'sent', sent_at = now(), updated_at = now() WHERE kind = 'changed'`)

    const back = await undoMoveCalendarEvent(id, res.previousStartsAt, res.movedAt)
    expect(back.noticeQueued).toBe(true)
    const notices = await changedNotices(id)
    expect(notices.every((n) => n.status === 'pending' && n.delay_s < 5)).toBe(true)
  })

  it('kolize s jinou událostí vrátí srozumitelnou chybu a nic nezmění', async () => {
    const start = inDays(3)
    const id = await meeting(start)
    // Guard proti překryvu (migrace 008/044) tu není; ověřujeme převod chyby 23P01.
    await db.exec(`
      CREATE OR REPLACE FUNCTION fake_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'overlap' USING ERRCODE = '23P01'; END $$;
      CREATE TRIGGER fake_overlap BEFORE UPDATE OF starts_at ON calendar_events FOR EACH ROW EXECUTE FUNCTION fake_overlap();
    `)
    try {
      await expect(
        moveCalendarEvent(id, new Date(start.getTime() + 30 * 60_000).toISOString(), { notifyClient: true }),
      ).rejects.toThrow(/něco jiného/)
    } finally {
      await db.exec('DROP TRIGGER fake_overlap ON calendar_events; DROP FUNCTION fake_overlap();')
    }
    expect(await changedNotices(id)).toEqual([])
  })
})

// ─── Zrušení ──────────────────────────────────────────────────────────────────

describe('zrušení schůzky se zprávou klientovi', () => {
  it('po vypršení Zpět odejde e-mail i SMS a schůzka zmizí z Googlu', async () => {
    const id = await meeting(inDays(2))
    const snapshot = await deleteCalendarEvent(id, { notifyClient: true })
    expect(snapshot?.clientNotice).toBe(true)

    const queued = (
      await db.query<{ kind: string; payload: string }>(`SELECT kind, payload::text AS payload FROM admin_deferred ORDER BY kind`)
    ).rows
    expect(queued.map((q) => q.kind)).toEqual(['google_event_delete', 'meeting_cancel_notice'])
    // Údaje klienta jsou ve frontě jen zašifrované.
    expect(queued[1].payload).toContain('sealed')
    expect(queued[1].payload).not.toContain(EMAIL)
    expect(queued[1].payload).not.toContain(PHONE)

    await makeDeferredDue()
    await processDueDeferredJobs()
    expect(deleteMeet).toHaveBeenCalledWith('g-1')
    expect((mail.mock.calls[0][0] as { subject: string }).subject).toMatch(/rušíme$/)
    expect(sms).toHaveBeenCalledTimes(1)
    const after = (await db.query<{ status: string; payload: string }>(
      `SELECT status, payload::text AS payload FROM admin_deferred WHERE kind = 'meeting_cancel_notice'`,
    )).rows[0]
    expect(after.status).toBe('sent')
    expect(after.payload).not.toContain('sealed')
  })

  it('Zpět (obnova) zprávu zastaví', async () => {
    const id = await meeting(inDays(2))
    const snapshot = await deleteCalendarEvent(id, { notifyClient: true })
    if (!snapshot) throw new Error('chybí snímek')
    await restoreCalendarEvent(snapshot)

    await makeDeferredDue()
    await processDueDeferredJobs()
    expect(mail).not.toHaveBeenCalled()
    expect(sms).not.toHaveBeenCalled()
    expect(deleteMeet).not.toHaveBeenCalled()
  })

  it('bez zaškrtnutí, bez odeslané pozvánky nebo u proběhlé schůzky se klientovi nic nepošle', async () => {
    const a = await meeting(inDays(2))
    expect((await deleteCalendarEvent(a, { notifyClient: false }))?.clientNotice).toBe(false)
    const b = await meeting(inDays(2, 15), 'pending')
    expect((await deleteCalendarEvent(b, { notifyClient: true }))?.clientNotice).toBe(false)
    const c = await meeting(new Date(Date.now() - 3 * 3_600_000))
    expect((await deleteCalendarEvent(c, { notifyClient: true }))?.clientNotice).toBe(false)
    const kinds = (await db.query<{ kind: string }>(`SELECT kind FROM admin_deferred`)).rows.map((r) => r.kind)
    expect(kinds).not.toContain('meeting_cancel_notice')
  })

  it('migrace 159 povolí nový druh a neznámý dál odmítne', async () => {
    await expect(
      db.query(`INSERT INTO admin_deferred (kind, ref_id, dedupe_key, send_after) VALUES ('neco', gen_random_uuid(), 'x', now())`),
    ).rejects.toThrow()
  })
})
