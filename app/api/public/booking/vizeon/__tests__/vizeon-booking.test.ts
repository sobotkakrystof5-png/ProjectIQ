import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { addIsoDays, getPragueTodayISO } from '@/lib/prague-time'

/**
 * Rezervace 30minutového hovoru z vizeon.cz jen ve „Volnu pro klienty" (R-194).
 * Stejná cesta jako Prvotka (R-183), jen délka hovoru podle zdroje: VIZEON 30,
 * Prvotka dál 60 minut. Volné časy počítají skutečné funkce z migrace 123 nad
 * PGlite, překryvy hlídají migrace 008 a 044. Google je podstrčený.
 */

const mocks = vi.hoisted(() => ({
  convertToMeeting: vi.fn(),
  recorded: [] as { endpoint: string; ip: string }[],
}))

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: () => {},
}))
vi.mock('@/lib/api-rate-limit', () => ({
  isApiRateLimited: async () => false,
  recordApiRequest: async (endpoint: string, ip: string) => {
    mocks.recorded.push({ endpoint, ip })
  },
}))
vi.mock('@/lib/admin/meetings', () => ({
  convertToMeeting: mocks.convertToMeeting,
  guestsAvailable: async () => true,
}))
vi.mock('@/lib/admin/google/oauth', () => ({ googleConfigured: () => true }))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: async () => {} }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))

import { POST } from '../route'
import { GET } from '../slots/route'
import { POST as prvotkaPOST } from '../../prvotka/route'
import { GET as prvotkaGET } from '../../prvotka/slots/route'

const KEY = 'vizeon-booking-test-key-0123456789'
const PRVOTKA_KEY = 'prvotka-booking-test-key-0123456789'
const MEET = 'https://meet.google.com/abc-defg-hij'
const DAY = addIsoDays(getPragueTodayISO(), 10)
const root = path.resolve(__dirname, '../../../../../..')
const read = (file: string) => fs.readFileSync(path.join(root, 'migrations', file), 'utf8')

/** Z migrace 123 jen volno (1) a funkce volných časů (4, 5) — zbytek patří klientskému prostoru. */
function migration123Slots(): string {
  const sql = read('123_konzultace_z_volna.sql')
  const cut = (from: string, to: string) => sql.slice(sql.indexOf(from), sql.indexOf(to))
  return cut('-- ─── 1.', '-- ─── 2.') + cut('-- ─── 4.', '-- ─── 6.')
}

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      client_phone text, service_type text, description text, status text NOT NULL DEFAULT 'new',
      source text, lead_origin text NOT NULL DEFAULT 'vizeon', created_at timestamptz DEFAULT now()
    );
    CREATE TABLE calendar_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, description text,
      starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, event_type text NOT NULL DEFAULT 'manual',
      project_id uuid REFERENCES projects(id) ON DELETE SET NULL, lead_origin text NOT NULL DEFAULT 'vizeon',
      consultation_slot_id uuid, created_at timestamptz DEFAULT now()
    );
    CREATE TABLE consultation_slots (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id),
      scheduled_at timestamptz NOT NULL UNIQUE, duration_minutes integer
    );
    CREATE TABLE client_leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), calendar_event_id uuid, lead_status text DEFAULT 'cold',
      next_action_date date, next_action_time time
    );
  `)
  await db.exec(read('008_calendar_overlap_guard.sql'))
  await db.exec(read('044_cross_table_overlap_guard.sql'))
  await db.exec(migration123Slots())
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
  process.env.VIZEON_API_KEY = KEY
  process.env.PRVOTKA_API_KEY = PRVOTKA_KEY
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('TRUNCATE calendar_events, consultation_slots, client_leads, projects, client_availability')
  mocks.convertToMeeting.mockReset()
  mocks.convertToMeeting.mockImplementation(async (eventId: string) => ({ ok: true, eventId, meetUrl: MEET, guestIds: [], invitesQueued: 0 }))
  mocks.recorded.length = 0
})

const availability = (from: string, to: string, slotMinutes: number) =>
  db.query(`INSERT INTO client_availability (day, start_time, end_time, slot_minutes) VALUES ($1, $2, $3, $4)`, [
    DAY,
    from,
    to,
    slotMinutes,
  ])

const headers = (extra: Record<string, string> = {}, key: string | null = KEY) => ({
  'content-type': 'application/json',
  ...(key ? { 'x-api-key': key } : {}),
  ...extra,
})

const slotsRequest = (key: string | null = KEY, extra: Record<string, string> = {}) =>
  new NextRequest('http://localhost/api/public/booking/vizeon/slots', { headers: headers(extra, key) })

const bookingRequest = (time: string, email: string, key: string, extra: Record<string, string>, source: string) =>
  new NextRequest('http://localhost/api/public/booking/vizeon', {
    method: 'POST',
    headers: headers(extra, key),
    body: JSON.stringify({ clientName: 'Jana Ukázková', clientEmail: email, date: DAY, time, projectType: 'Nový web', source }),
  })

const book = (time: string, email = 'jana@example.cz', extra: Record<string, string> = {}) =>
  POST(bookingRequest(time, email, KEY, extra, 'vizeon_web'))

const bookPrvotka = (time: string, email = 'jana@example.cz') =>
  prvotkaPOST(bookingRequest(time, email, PRVOTKA_KEY, {}, 'prvotka_web'))

const count = async (table: string) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n)

describe('GET /api/public/booking/vizeon/slots', () => {
  it('30minutové volno: začátek pro VIZEON (30 min) ano, pro Prvotku (60 min) ne', async () => {
    await availability('14:00', '14:30', 30)
    const res = await GET(slotsRequest())
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({
      success: true,
      durationMinutes: 30,
      timezone: 'Europe/Prague',
      slots: [{ date: DAY, times: ['14:00'] }],
    })
    const prvotka = await prvotkaGET(
      new NextRequest('http://localhost/api/public/booking/prvotka/slots', { headers: headers({}, PRVOTKA_KEY) }),
    )
    expect(await prvotka.json()).toMatchObject({ success: true, durationMinutes: 60, slots: [] })
  })

  it('15minutové volno: začátek každých 15 minut, kde navazuje půl hodiny', async () => {
    await availability('14:00', '15:00', 15)
    expect((await (await GET(slotsRequest())).json()).slots).toEqual([{ date: DAY, times: ['14:00', '14:15', '14:30'] }])
  })

  it('klíč Prvotky neprojde, IP návštěvníka jen s platným klíčem', async () => {
    const forged = await GET(slotsRequest(PRVOTKA_KEY, { 'x-visitor-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }))
    expect(forged.status).toBe(401)
    expect((await forged.json()).code).toBe('UNAUTHORIZED')
    await GET(slotsRequest(KEY, { 'x-visitor-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }))
    expect(mocks.recorded).toEqual([
      { endpoint: 'vizeon_booking_slots', ip: '198.51.100.1' },
      { endpoint: 'vizeon_booking_slots', ip: '203.0.113.7' },
    ])
  })
})

describe('POST /api/public/booking/vizeon', () => {
  it('rezervace: zakázka z vizeon.cz, 30minutová událost a Meet; další půlhodina zůstane volná', async () => {
    await availability('14:00', '15:00', 30)
    const res = await book('14:00', 'jana@example.cz', { 'x-visitor-ip': '203.0.113.7' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ success: true, bookingId: expect.any(String), eventId: expect.any(String), meetUrl: MEET })
    const ev = (
      await db.query<{ project_id: string; minutes: number; lead_origin: string; title: string }>(
        `SELECT project_id::text, extract(epoch FROM ends_at - starts_at)::int / 60 AS minutes, lead_origin, title FROM calendar_events`,
      )
    ).rows[0]
    expect(ev).toEqual({ project_id: body.bookingId, minutes: 30, lead_origin: 'vizeon', title: 'Vizeon: hovor s Jana Ukázková' })
    const project = (await db.query<{ lead_origin: string; source: string }>('SELECT lead_origin, source FROM projects')).rows[0]
    expect(project).toEqual({ lead_origin: 'vizeon', source: 'vizeon_web' })
    expect(mocks.convertToMeeting).toHaveBeenCalledWith(body.eventId, expect.objectContaining({ guests: [], sendInvites: false, reminders: false, source: 'web' }))
    expect(mocks.recorded).toEqual([{ endpoint: 'vizeon_booking', ip: '203.0.113.7' }])

    expect((await (await GET(slotsRequest())).json()).slots).toEqual([{ date: DAY, times: ['14:30'] }])
    expect((await book('14:30', 'petr@example.cz')).status).toBe(200)
    expect(await count('calendar_events')).toBe(2)
  })

  it('30minutové volno: VIZEON zarezervuje, Prvotka dostane SLOT_TAKEN', async () => {
    await availability('14:00', '14:30', 30)
    const prvotka = await bookPrvotka('14:00')
    expect(prvotka.status).toBe(409)
    expect((await prvotka.json()).code).toBe('SLOT_TAKEN')
    expect(await count('projects')).toBe(0)
    expect((await book('14:00')).status).toBe(200)
  })

  it('čas mimo začátky volna → 409 SLOT_TAKEN, nic se nezaloží', async () => {
    await availability('14:00', '15:00', 30)
    for (const time of ['13:30', '14:15', '15:00']) {
      const res = await book(time)
      expect(res.status).toBe(409)
      expect((await res.json()).code).toBe('SLOT_TAKEN')
    }
    expect(await count('projects')).toBe(0)
    expect(mocks.convertToMeeting).not.toHaveBeenCalled()
  })

  it('stejný e-mail s budoucí rezervací → 409 ALREADY_BOOKED', async () => {
    await availability('14:00', '15:00', 30)
    expect((await book('14:00')).status).toBe(200)
    const res = await book('14:30', 'JANA@example.cz')
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('ALREADY_BOOKED')
  })
})
