import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Připomínky konzultací a akcí v Hovorech přes minutový spouštěč (R-171, E5):
 * užší okna (den předem 20–24 h, 2 h předem 30 min – 2 h), nic dvakrát
 * a e-mail, který neodešel, zkusí další běh znovu.
 */

let db: PGlite
const sendBranded = vi.fn(async (_m: { to: string; subject: string }) => true)
const notify = vi.fn(async (_n: unknown) => {})

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings[0] + values.map((_, i) => `$${i + 1}${strings[i + 1]}`).join('')
    return (await db.query(text, values as unknown[])).rows
  },
}))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: (m: { to: string; subject: string }) => sendBranded(m) }))
vi.mock('@/lib/notifications', () => ({ createNotification: (n: unknown) => notify(n) }))
vi.mock('@/lib/lead-origins', () => ({ adminEmail: () => 'admin@example.cz' }))

import { processUpcomingReminders } from '@/lib/admin/upcoming-reminders'

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL);
    CREATE TABLE consultation_slots (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid REFERENCES projects(id), client_email text, scheduled_at timestamptz NOT NULL,
      channel text NOT NULL DEFAULT 'meet', meeting_link text,
      reminder_day_before_sent boolean NOT NULL DEFAULT false, reminder_2h_before_sent boolean NOT NULL DEFAULT false
    );
    CREATE TABLE client_leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text,
      next_action text, next_action_type text, next_action_date date, next_action_time time,
      reminder_day_before_sent boolean NOT NULL DEFAULT false, reminder_2h_before_sent boolean NOT NULL DEFAULT false
    );
  `)
})

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  sendBranded.mockClear().mockResolvedValue(true)
  notify.mockClear()
  await db.exec('DELETE FROM consultation_slots; DELETE FROM client_leads; DELETE FROM projects;')
})

async function slotIn(interval: string, email: string | null = 'klient@example.cz') {
  const [p] = (await db.query<{ id: string }>(`INSERT INTO projects (client_name) VALUES ('Novák') RETURNING id`)).rows
  await db.query(
    `INSERT INTO consultation_slots (project_id, client_email, scheduled_at) VALUES ($1, $2, now() + $3::interval)`,
    [p.id, email, interval],
  )
}

async function leadIn(interval: string) {
  await db.query(
    `INSERT INTO client_leads (company_name, next_action_type, next_action_date, next_action_time)
     SELECT 'Firma', 'call', (t AT TIME ZONE 'Europe/Prague')::date, (t AT TIME ZONE 'Europe/Prague')::time
       FROM (SELECT now() + $1::interval AS t) x`,
    [interval],
  )
}

describe('připomínky konzultací a hovorů (E5)', () => {
  it('den předem jen v okně 20–24 h, 2 h předem jen v okně 30 min – 2 h', async () => {
    await slotIn('23 hours')
    await slotIn('26 hours')
    await slotIn('90 minutes')
    await slotIn('10 minutes')
    const r = await processUpcomingReminders()
    expect(r.day_before).toBe(1)
    expect(r.two_hours).toBe(1)
    // Klient i Kryštof u obou.
    expect(sendBranded).toHaveBeenCalledTimes(4)
  })

  it('dva běhy za sebou nic nezdvojí', async () => {
    await slotIn('23 hours')
    await leadIn('90 minutes')
    await processUpcomingReminders()
    const calls = sendBranded.mock.calls.length
    const second = await processUpcomingReminders()
    expect(second).toEqual({ day_before: 0, two_hours: 0, lead_day_before: 0, lead_two_hours: 0, errors: 0 })
    expect(sendBranded.mock.calls.length).toBe(calls)
  })

  it('e-mail klientovi, který neodešel, zkusí další běh znovu', async () => {
    await slotIn('23 hours')
    sendBranded.mockImplementation(async (m) => m.to !== 'klient@example.cz')
    const first = await processUpcomingReminders()
    expect(first.day_before).toBe(0)
    expect(first.errors).toBe(1)
    expect(notify).not.toHaveBeenCalled()

    sendBranded.mockResolvedValue(true)
    const second = await processUpcomingReminders()
    expect(second.day_before).toBe(1)
    expect(notify).toHaveBeenCalledOnce()
  })

  it('akce v Hovorech: připomínka Kryštofovi v pražském čase', async () => {
    await leadIn('22 hours')
    await leadIn('1 hour')
    const r = await processUpcomingReminders()
    expect(r.lead_day_before).toBe(1)
    expect(r.lead_two_hours).toBe(1)
    expect(sendBranded.mock.calls.every(([m]) => m.to === 'admin@example.cz')).toBe(true)
  })
})
