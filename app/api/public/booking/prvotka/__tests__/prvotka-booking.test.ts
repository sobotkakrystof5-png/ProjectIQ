import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { addIsoDays, getPragueTodayISO } from '@/lib/prague-time'

/**
 * Rezervace hovoru z prvotka.cz jen ve „Volnu pro klienty" (server-to-server).
 * Volné časy počítají skutečné funkce z migrace 123 (volno, výskyty, volné
 * sloty) nad PGlite, překryvy hlídají migrace 008 a 044. Google je podstrčený.
 */

const mocks = vi.hoisted(() => ({
  convertToMeeting: vi.fn(),
  rateLimited: vi.fn(async (_endpoint: string, _ip: string) => false),
  recorded: [] as { endpoint: string; ip: string }[],
}))

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: () => {},
}))
vi.mock('@/lib/api-rate-limit', () => ({
  isApiRateLimited: (endpoint: string, ip: string) => mocks.rateLimited(endpoint, ip),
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

const KEY = 'prvotka-booking-test-key-0123456789'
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
  process.env.PRVOTKA_API_KEY = KEY
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('TRUNCATE calendar_events, consultation_slots, client_leads, projects, client_availability')
  // Volno 14:00–16:00 po 30 minutách → hovory na hodinu ve 14:00, 14:30 a 15:00.
  await db.query(
    `INSERT INTO client_availability (day, start_time, end_time, slot_minutes) VALUES ($1, '14:00', '16:00', 30)`,
    [DAY],
  )
  mocks.convertToMeeting.mockReset()
  mocks.convertToMeeting.mockImplementation(async (eventId: string) => ({ ok: true, eventId, meetUrl: MEET, guestIds: [], invitesQueued: 0 }))
  mocks.rateLimited.mockReset()
  mocks.rateLimited.mockImplementation(async () => false)
  mocks.recorded.length = 0
})

const headers = (extra: Record<string, string> = {}, key: string | null = KEY) => ({
  'content-type': 'application/json',
  ...(key ? { 'x-api-key': key } : {}),
  ...extra,
})

const slotsRequest = (query = '', key: string | null = KEY) =>
  new NextRequest(`http://localhost/api/public/booking/prvotka/slots${query}`, { headers: headers({}, key) })

const book = (time: string, email = 'jana@example.cz', opts: { key?: string | null; extra?: Record<string, string> } = {}) =>
  POST(
    new NextRequest('http://localhost/api/public/booking/prvotka', {
      method: 'POST',
      headers: headers(opts.extra, opts.key === undefined ? KEY : opts.key),
      body: JSON.stringify({
        clientName: 'Jana Ukázková',
        clientEmail: email,
        date: DAY,
        time,
        projectType: 'Hovor o Prvotce',
        source: 'prvotka_web',
      }),
    }),
  )

const count = async (table: string) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n)

describe('GET /api/public/booking/prvotka/slots', () => {
  it('bez klíče nebo se špatným klíčem 401', async () => {
    expect((await GET(slotsRequest('', null))).status).toBe(401)
    const res = await GET(slotsRequest('', 'spatny-klic'))
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ success: false, code: 'UNAUTHORIZED' })
  })

  it('vrátí 60minutové začátky z 30minutového volna, bez cache', async () => {
    const res = await GET(slotsRequest('?days=28'))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({
      success: true,
      durationMinutes: 60,
      timezone: 'Europe/Prague',
      slots: [{ date: DAY, times: ['14:00', '14:30', '15:00'] }],
    })
  })

  it('obsazená hodina z výpisu zmizí, days mimo rozsah je 400', async () => {
    expect((await book('14:00')).status).toBe(200)
    const body = await (await GET(slotsRequest())).json()
    expect(body.slots).toEqual([{ date: DAY, times: ['15:00'] }])
    expect((await GET(slotsRequest('?days=61'))).status).toBe(400)
    expect((await GET(slotsRequest('?days=abc'))).status).toBe(400)
  })

  it('bez migrace 123 vrátí prázdné sloty, nespadne', async () => {
    await db.exec('ALTER FUNCTION consultation_free_slots(timestamptz, timestamptz, uuid) RENAME TO consultation_free_slots_x')
    try {
      const res = await GET(slotsRequest())
      expect(res.status).toBe(200)
      expect((await res.json()).slots).toEqual([])
      expect((await book('14:00')).status).toBe(409)
    } finally {
      await db.exec('ALTER FUNCTION consultation_free_slots_x(timestamptz, timestamptz, uuid) RENAME TO consultation_free_slots')
    }
  })

  it('limit 429 a IP návštěvníka jen s platným klíčem', async () => {
    await GET(slotsRequest('', KEY))
    const valid = new NextRequest('http://localhost/api/public/booking/prvotka/slots', {
      headers: headers({ 'x-visitor-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }),
    })
    const forged = new NextRequest('http://localhost/api/public/booking/prvotka/slots', {
      headers: headers({ 'x-visitor-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }, 'spatny-klic'),
    })
    const junk = new NextRequest('http://localhost/api/public/booking/prvotka/slots', {
      headers: headers({ 'x-visitor-ip': 'nic<script>', 'x-forwarded-for': '198.51.100.1' }),
    })
    mocks.recorded.length = 0
    await GET(valid)
    await GET(forged)
    await GET(junk)
    expect(mocks.recorded).toEqual([
      { endpoint: 'prvotka_booking_slots', ip: '203.0.113.7' },
      { endpoint: 'prvotka_booking_slots', ip: '198.51.100.1' },
      { endpoint: 'prvotka_booking_slots', ip: '198.51.100.1' },
    ])
    mocks.rateLimited.mockImplementation(async () => true)
    const limited = await GET(slotsRequest())
    expect(limited.status).toBe(429)
    expect((await limited.json()).code).toBe('RATE_LIMITED')
  })
})

describe('POST /api/public/booking/prvotka', () => {
  it('rezervace ve volnu: zakázka, hodinová událost a Meet přes službu schůzek', async () => {
    const res = await book('14:30')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ success: true, bookingId: expect.any(String), eventId: expect.any(String), meetUrl: MEET })
    const ev = (
      await db.query<{ project_id: string; minutes: number; lead_origin: string; title: string }>(
        `SELECT project_id::text, extract(epoch FROM ends_at - starts_at)::int / 60 AS minutes, lead_origin, title FROM calendar_events`,
      )
    ).rows[0]
    expect(ev).toMatchObject({ project_id: body.bookingId, minutes: 60, lead_origin: 'prvotka', title: 'Prvotka: hovor s Jana Ukázková' })
    const project = (await db.query<{ lead_origin: string; source: string }>('SELECT lead_origin, source FROM projects')).rows[0]
    expect(project).toEqual({ lead_origin: 'prvotka', source: 'prvotka_web' })
    expect(mocks.convertToMeeting).toHaveBeenCalledWith(body.eventId, expect.objectContaining({ guests: [], sendInvites: false, reminders: false, source: 'web' }))
    expect(mocks.recorded).toEqual([{ endpoint: 'prvotka_booking', ip: 'unknown' }])
  })

  it('čas mimo volno nebo bez celé hodiny volna → 409 SLOT_TAKEN, nic se nezaloží', async () => {
    for (const time of ['13:00', '15:30', '14:15', '17:00']) {
      const res = await book(time)
      expect(res.status).toBe(409)
      expect((await res.json()).code).toBe('SLOT_TAKEN')
    }
    expect(await count('projects')).toBe(0)
    expect(await count('calendar_events')).toBe(0)
    expect(mocks.convertToMeeting).not.toHaveBeenCalled()
  })

  it('překryv s jinou rezervací → 409 SLOT_TAKEN', async () => {
    expect((await book('14:00')).status).toBe(200)
    const res = await book('14:30', 'petr@example.cz')
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('SLOT_TAKEN')
    expect(await count('projects')).toBe(1)
  })

  it('čas obsazený mezi čtením a zápisem odhalí kontrola pod zámkem', async () => {
    // Plánovaný hovor z Hovorů nemá trigger proti překryvu; zachytí ho jen
    // `consultation_free_slots` volaná znovu uvnitř transakce se zámkem.
    const inner = pgliteAdminDriver(db, { transactional: true })
    setAdminDbForTests({
      async transaction(queries) {
        if (queries[0]?.text.includes('pg_advisory_xact_lock')) {
          await db.query(
            `INSERT INTO client_leads (lead_status, next_action_date, next_action_time) VALUES ('hot', $1, '14:30')`,
            [DAY],
          )
        }
        return inner.transaction(queries)
      },
    })
    try {
      const res = await book('14:00')
      expect(res.status).toBe(409)
      expect((await res.json()).code).toBe('SLOT_TAKEN')
      expect(await count('projects')).toBe(0)
      expect(await count('calendar_events')).toBe(0)
    } finally {
      setAdminDbForTests(inner)
    }
  })

  it('stejný e-mail s budoucí rezervací → 409 ALREADY_BOOKED (bez ohledu na velikost písmen)', async () => {
    expect((await book('14:00')).status).toBe(200)
    const res = await book('15:00', 'JANA@Example.cz')
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('ALREADY_BOOKED')
    expect(await count('projects')).toBe(1)
    // Jiný e-mail na volnou hodinu projde.
    expect((await book('15:00', 'petr@example.cz')).status).toBe(200)
  })

  it('chybějící nebo špatný klíč → 401', async () => {
    expect((await book('14:00', 'jana@example.cz', { key: null })).status).toBe(401)
    const res = await book('14:00', 'jana@example.cz', { key: 'spatny' })
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('UNAUTHORIZED')
    expect(await count('projects')).toBe(0)
  })

  it('Meet se nepovede → rezervace platí, meetUrl null', async () => {
    mocks.convertToMeeting.mockImplementation(async () => ({ ok: false, error: 'Google Kalendář 500' }))
    const res = await book('14:00')
    expect(res.status).toBe(200)
    expect((await res.json()).meetUrl).toBeNull()
    expect(await count('calendar_events')).toBe(1)
  })

  it('neplatné datum a tělo → 400', async () => {
    const res = await POST(
      new NextRequest('http://localhost/api/public/booking/prvotka', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ clientName: 'J', clientEmail: 'x', date: DAY, time: '14:00', projectType: 'x', source: 'prvotka_web' }),
      }),
    )
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('VALIDATION_ERROR')
  })

  it('IP návštěvníka do limitu s platným klíčem', async () => {
    await book('14:00', 'jana@example.cz', { extra: { 'x-visitor-ip': '2001:db8::1' } })
    expect(mocks.recorded).toEqual([{ endpoint: 'prvotka_booking', ip: '2001:db8::1' }])
  })
})
