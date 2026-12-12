import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Cold calling › Historie (složky po dnech → seznamy → hovory) proti skutečnému
 * Postgresu se SQL z migrace 165: hranice pražského dne, složka nahraného a ještě
 * nevolaného seznamu, firmy bez seznamu, stránkování dnů, předchozí a další den,
 * firma podle hovoru a poznámka k minulému hovoru.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setAdminSessionForTests } from '@/lib/auth'
import { updateColdCallNote } from '@/lib/admin/cold/calls'
import { loadColdLeadByCall } from '@/lib/admin/cold/firms'
import { buildHistoryDays, COLD_HISTORY_DAYS, COLD_MANUAL_FOLDER, loadColdDay, loadColdHistory } from '@/lib/admin/cold/history'
import { updateColdCallNoteAction } from '@/app/cold-calling-actions'
import { dayTitle, formatTalk } from '@/components/admin/cold/history-views'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const BASE = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
`
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/165_cold_calling.sql'), 'utf8')

async function list(name: string, createdAt: string, fileName: string | null = null): Promise<string> {
  const res = await db.query<{ id: string }>('INSERT INTO cold_lists (name, file_name, created_at) VALUES ($1, $2, $3) RETURNING id', [name, fileName, createdAt])
  return res.rows[0].id
}

let phone = 600000000
async function lead(company: string, listId: string | null): Promise<string> {
  phone++
  const res = await db.query<{ id: string }>('INSERT INTO cold_leads (company, phone, list_id) VALUES ($1, $2, $3) RETURNING id', [company, `+420${phone}`, listId])
  return res.rows[0].id
}

async function call(leadId: string, at: string, outcome: string, extra: { note?: string; duration?: number } = {}): Promise<string> {
  const res = await db.query<{ id: string }>(
    'INSERT INTO cold_calls (lead_id, called_at, outcome, note, duration_s) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [leadId, at, outcome, extra.note ?? null, extra.duration ?? null],
  )
  return res.rows[0].id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  setAdminSessionForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM cold_lists;')
})

describe('buildHistoryDays', () => {
  it('složí den ze seznamů, nevolaný nahraný seznam dá nakonec, firmy bez seznamu do vlastní složky', () => {
    const days = buildHistoryDays([
      { kind: 'call', day: '2026-12-08', list_id: 'b', list_name: 'Barber Brno', file_name: 'barber.csv', outcome: 'no_answer', n: 3, talk: 0, first_at: '2026-12-08T10:00:00Z' },
      { kind: 'call', day: '2026-12-08', list_id: 'b', list_name: 'Barber Brno', file_name: 'barber.csv', outcome: 'meeting', n: 1, talk: 300, first_at: '2026-12-08T10:30:00Z' },
      { kind: 'call', day: '2026-12-08', list_id: 'a', list_name: 'Kadeřnictví', file_name: null, outcome: 'warm', n: 2, talk: 120, first_at: '2026-12-08T08:00:00Z' },
      { kind: 'call', day: '2026-12-08', list_id: null, list_name: null, file_name: null, outcome: 'callback', n: 1, talk: 60, first_at: '2026-12-08T12:00:00Z' },
      { kind: 'upload', day: '2026-12-08', list_id: 'c', list_name: 'Nehty', file_name: 'nehty.csv' },
      { kind: 'upload', day: '2026-12-07', list_id: 'b', list_name: 'Barber Brno', file_name: 'barber.csv' },
    ])
    expect(days.map((d) => d.day)).toEqual(['2026-12-08', '2026-12-07'])
    const [today, yesterday] = days
    expect(today.folders.map((f) => f.key)).toEqual(['a', 'b', COLD_MANUAL_FOLDER, 'c'])
    expect(today).toMatchObject({ calls: 7, reached: 4, meetings: 1, warm: 2, talkS: 480 })
    expect(today.folders[1]).toMatchObject({ name: 'Barber Brno', calls: 4, reached: 1, meetings: 1, uploaded: false })
    expect(today.folders[2]).toMatchObject({ name: 'Přidané ručně', listId: null, calls: 1 })
    expect(today.folders[3]).toMatchObject({ name: 'Nehty', calls: 0, uploaded: true })
    expect(yesterday.folders).toHaveLength(1)
    expect(yesterday.folders[0]).toMatchObject({ key: 'b', calls: 0, uploaded: true })
  })
})

describe('Historie nad databází', () => {
  it('den se počítá v Praze: 0:30 v noci patří k novému dni', async () => {
    const l = await list('Kadeřnictví Praha', '2026-12-06T09:00:00Z', 'kadernictvi.csv')
    const firm = await lead('Salon Iva', l)
    await call(firm, '2026-12-07T22:59:00Z', 'no_answer') // 7. 12. 23:59 v Praze
    await call(firm, '2026-12-07T23:30:00Z', 'warm', { duration: 90 }) // 8. 12. 0:30 v Praze

    const data = await loadColdHistory()
    if (!data.available) throw new Error('nedostupné')
    expect(data.days.map((d) => [d.day, d.calls])).toEqual([
      ['2026-12-08', 1],
      ['2026-12-07', 1],
      ['2026-12-06', 0],
    ])
    expect(data.days[2].folders[0]).toMatchObject({ name: 'Kadeřnictví Praha', fileName: 'kadernictvi.csv', uploaded: true })
    expect(data.olderBefore).toBeNull()
  })

  it('stránkuje po dnech a „starší" vrací jen dny před daným dnem', async () => {
    const l = await list('Velký seznam', '2026-01-01T09:00:00Z')
    const firm = await lead('Firma', l)
    for (let i = 0; i < COLD_HISTORY_DAYS + 5; i++) {
      const d = new Date(Date.UTC(2026, 10, 1 + i, 9))
      await call(firm, d.toISOString(), 'no_answer')
    }
    const first = await loadColdHistory()
    if (!first.available) throw new Error('nedostupné')
    expect(first.days).toHaveLength(COLD_HISTORY_DAYS)
    expect(first.olderBefore).toBe(first.days[COLD_HISTORY_DAYS - 1].day)

    const older = await loadColdHistory(first.olderBefore)
    if (!older.available) throw new Error('nedostupné')
    // 5 zbylých dnů volání + den nahrání seznamu.
    expect(older.days).toHaveLength(6)
    expect(older.days.every((d) => d.day < first.olderBefore!)).toBe(true)
    expect(older.olderBefore).toBeNull()
  })

  it('den: složky v pořadí volání, hovory po čase, předchozí a další den', async () => {
    const a = await list('Kadeřnictví', '2026-12-01T09:00:00Z')
    const b = await list('Barber Brno', '2026-12-08T07:00:00Z', 'barber.csv')
    const unused = await list('Nehty Ostrava', '2026-12-08T07:05:00Z')
    const iva = await lead('Salon Iva', a)
    const barber = await lead('Barber 21', b)
    const manual = await lead('Ručně přidaná', null)
    await call(iva, '2026-12-05T09:00:00Z', 'no_answer')
    const c1 = await call(barber, '2026-12-08T08:15:00Z', 'meeting', { duration: 240, note: 'Ve čtvrtek v 10' })
    const c2 = await call(iva, '2026-12-08T09:00:00Z', 'callback')
    const c3 = await call(barber, '2026-12-08T08:00:00Z', 'no_answer')
    await call(manual, '2026-12-08T10:00:00Z', 'warm', { duration: 60 })
    await call(iva, '2026-12-10T09:00:00Z', 'not_interested')

    const day = await loadColdDay('2026-12-08')
    if (!day.available) throw new Error('nedostupné')
    expect(day.folders.map((f) => f.name)).toEqual(['Barber Brno', 'Kadeřnictví', 'Přidané ručně', 'Nehty Ostrava'])
    expect(day.folders[0].items.map((c) => c.id)).toEqual([c3, c1])
    expect(day.folders[0]).toMatchObject({ calls: 2, meetings: 1, uploaded: true, talkS: 240 })
    expect(day.folders[0].items[1]).toMatchObject({ company: 'Barber 21', note: 'Ve čtvrtek v 10', durationS: 240 })
    expect(day.folders[1].items.map((c) => c.id)).toEqual([c2])
    expect(day.folders[3]).toMatchObject({ listId: unused, calls: 0, items: [] })
    expect(day.totals).toMatchObject({ calls: 4, reached: 3, meetings: 1, warm: 1, talkS: 300 })
    expect(day.prevDay).toBe('2026-12-05')
    expect(day.nextDay).toBe('2026-12-10')

    const empty = await loadColdDay('2026-12-09')
    if (!empty.available) throw new Error('nedostupné')
    expect(empty.folders).toEqual([])
    expect(empty.prevDay).toBe('2026-12-08')
    expect(empty.nextDay).toBe('2026-12-10')
  })

  it('proklik na hovor najde firmu a celou její historii', async () => {
    const firm = await lead('Salon Iva', null)
    await call(firm, '2026-12-07T09:00:00Z', 'no_answer')
    const c = await call(firm, '2026-12-08T09:00:00Z', 'callback')
    const detail = await loadColdLeadByCall(c)
    expect(detail?.id).toBe(firm)
    expect(detail?.calls.map((x) => x.id)[0]).toBe(c)
    expect(detail?.calls).toHaveLength(2)
    expect(await loadColdLeadByCall('00000000-0000-4000-8000-000000000000')).toBeNull()
  })

  it('poznámku k minulému hovoru jde dopsat, opravit i smazat; stav firmy se nemění', async () => {
    const firm = await lead('Salon Iva', null)
    await db.query("UPDATE cold_leads SET status = 'callback' WHERE id = $1", [firm])
    const c = await call(firm, '2026-12-08T09:00:00Z', 'callback')
    expect(await updateColdCallNote(c, '  Volat po 14:00  ')).toEqual({ ok: true, note: 'Volat po 14:00' })
    expect((await db.query<{ note: string }>('SELECT note FROM cold_calls WHERE id = $1', [c])).rows[0].note).toBe('Volat po 14:00')
    expect(await updateColdCallNote(c, '   ')).toEqual({ ok: true, note: null })
    expect((await db.query<{ status: string }>('SELECT status FROM cold_leads WHERE id = $1', [firm])).rows[0].status).toBe('callback')
    const gone = await updateColdCallNote('00000000-0000-4000-8000-000000000000', 'x')
    expect(gone.ok).toBe(false)
  })

  it('akce s poznámkou chce přihlášení a hlídá délku', async () => {
    const firm = await lead('Salon Iva', null)
    const c = await call(firm, '2026-12-08T09:00:00Z', 'warm')
    setAdminSessionForTests(async () => null)
    await expect(updateColdCallNoteAction({ callId: c, note: 'x' })).rejects.toThrow()
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    expect((await updateColdCallNoteAction({ callId: c, note: 'x'.repeat(2001) })).ok).toBe(false)
    expect((await updateColdCallNoteAction({ callId: 'nesmysl', note: 'x' })).ok).toBe(false)
    expect(await updateColdCallNoteAction({ callId: c, note: 'Poslat nabídku' })).toEqual({ ok: true, note: 'Poslat nabídku' })
  })
})

describe('popisky', () => {
  it('čas na telefonu a název dne', () => {
    expect(formatTalk(40)).toBe('40 s')
    expect(formatTalk(720)).toBe('12 min')
    expect(formatTalk(4500)).toBe('1 h 15 min')
    expect(formatTalk(7200)).toBe('2 h')
    const now = new Date('2026-12-08T10:00:00Z')
    expect(dayTitle('2026-12-08', now)).toBe('dnes · úterý 8. prosince')
    expect(dayTitle('2026-12-07', now)).toBe('včera · pondělí 7. prosince')
    expect(dayTitle('2026-12-04', now)).toBe('pátek 4. prosince')
    expect(dayTitle('2025-12-04', now)).toBe('čtvrtek 4. prosince 2025')
  })
})
