import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { aggregateDays, scoreBetween } from '@/lib/admin/cold/progress'
import { coldMetrics, type MetricsCall, type MetricsLead } from '@/lib/admin/cold/metrics'
import { adjustmentSums, withAdjustments, type ColdAdjustment } from '@/lib/admin/cold/adjustments-model'
import { addColdAdjustment, deleteColdAdjustment, restoreColdAdjustment } from '@/lib/admin/cold/adjustments'
import { changeColdCallOutcome } from '@/lib/admin/cold/calls'
import { loadColdSnapshots } from '@/lib/admin/cold/progress-load'
import { loadColdOverview } from '@/lib/admin/cold/overview'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Ruční úpravy čísel (migrace 173) a oprava výsledku minulého hovoru:
 * Přehled i Výkon je přičtou, filtry platí, hovory se nemění a bez tabulky
 * se nic nerozbije.
 */

/** Úterý 8. 12. 2026 v 11:00 v Praze. */
const NOW = new Date('2026-12-08T10:00:00Z')
const NO_FILTER = { caller: null, list: null }
const LABELS = { industries: {}, lists: {}, callers: { C1: 'Kryštof', C2: 'Petr' } }

const adj = (day: string, kind: ColdAdjustment['kind'], delta: number, callerId: string | null = 'C1'): ColdAdjustment => ({
  id: `${day}-${kind}-${delta}`,
  day,
  kind,
  delta,
  callerId,
  note: null,
  createdAt: '2026-12-08T09:00:00Z',
})

describe('ruční úpravy v Přehledu', () => {
  const calls: MetricsCall[] = [{ leadId: 'F1', calledAt: '2026-12-07T09:00:00Z', outcome: 'not_interested', callerId: 'C1', industryKey: null }]
  const leads: MetricsLead[] = [
    { id: 'F1', listId: 'L1', industryKey: null, ownerCallerId: 'C1', status: 'not_interested', meetingBookedAt: null, meetingAt: null, meetingOutcome: null, wonValue: null },
  ]
  const from = new Date('2026-11-09T23:00:00Z')
  const base = coldMetrics({ calls, leads, from, now: NOW, filter: NO_FILTER, labels: LABELS })

  it('přičte schůzky a warm cally do souhrnu, trychtýře, volajícího a týdne', () => {
    const m = withAdjustments(base, [adj('2026-12-05', 'meeting', 2), adj('2026-12-07', 'warm', 3)], { from, now: NOW, filter: NO_FILTER, labels: LABELS })
    expect(m.totals.meetings).toBe(2)
    expect(m.totals.warmFirms).toBe(3)
    expect(m.totals.calls).toBe(1)
    expect(m.funnel.find((s) => s.key === 'meeting')?.count).toBe(2)
    expect(m.callers.find((s) => s.key === 'C1')?.totals.meetings).toBe(2)
    expect(m.weeks.find((w) => w.week === '2026-11-30')?.meetings).toBe(2)
  })

  it('úprava mimo období, v budoucnu a s filtrem seznamu se nepočítá; odečet nejde pod nulu', () => {
    const list = [adj('2026-10-01', 'meeting', 5), adj('2026-12-09', 'meeting', 5), adj('2026-12-08', 'meeting', -4)]
    expect(adjustmentSums(list, { from, now: NOW, filter: NO_FILTER }).meetings).toBe(-4)
    expect(withAdjustments(base, list, { from, now: NOW, filter: NO_FILTER, labels: LABELS }).totals.meetings).toBe(0)
    expect(adjustmentSums([adj('2026-12-05', 'meeting', 2)], { from, now: NOW, filter: { caller: null, list: 'L1' } }).rows).toHaveLength(0)
    expect(adjustmentSums([adj('2026-12-05', 'meeting', 2)], { from, now: NOW, filter: { caller: 'C2', list: null } }).rows).toHaveLength(0)
  })

  it('volající bez hovorů dostane vlastní řádek', () => {
    const m = withAdjustments(base, [adj('2026-12-05', 'meeting', 1, 'C2')], { from, now: NOW, filter: NO_FILTER, labels: LABELS })
    expect(m.callers.find((s) => s.key === 'C2')).toMatchObject({ label: 'Petr' })
  })
})

describe('ruční úpravy ve Výkonu', () => {
  it('schůzka do Ano, warm do Rozjednaných, počet hovorů beze změny', () => {
    const days = aggregateDays(
      [{ day: '2026-12-08', outcome: 'no_answer', callerId: 'C1', listId: 'L1', n: 4 }],
      [],
      NO_FILTER,
      [adj('2026-12-08', 'meeting', 2), adj('2026-12-08', 'warm', 1), adj('2026-12-08', 'warm', -5)],
    )
    const d = days.get('2026-12-08')
    // Nezvedl: 4 vytočení, ale žádný zvednutý hovor (R-192).
    expect(d?.dials).toBe(4)
    expect(d?.calls).toBe(0)
    expect(d?.meetings).toBe(2)
    expect(d?.buckets.open).toBe(0)
  })

  it('skóre dneška počítá úpravu od půlnoci', () => {
    const s = scoreBetween([], [], new Date('2026-12-07T23:00:00Z'), NOW, [adj('2026-12-08', 'meeting', 1), adj('2026-12-07', 'meeting', 1)])
    expect(s.meetings).toBe(1)
  })
})

const ROOT = path.resolve(__dirname, '../..')
const BASE = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, phone text, email text, merged_into uuid);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, phone text, updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), price numeric(12,2));
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text);
`
const M165 = fs.readFileSync(path.join(ROOT, 'migrations/165_cold_calling.sql'), 'utf8')
const M173 = fs.readFileSync(path.join(ROOT, 'migrations/173_cold_rucni_upravy.sql'), 'utf8')

describe('ruční úpravy a oprava výsledku nad PGlite', () => {
  let db: PGlite
  let caller: string
  let lead: string

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(BASE)
    await db.exec(M165)
    setAdminDbForTests(pgliteAdminDriver(db))
    caller = (await db.query<{ id: string }>(`SELECT id FROM cold_callers LIMIT 1`)).rows[0].id
    lead = (
      await db.query<{ id: string }>(
        `INSERT INTO cold_leads (company, phone, owner_caller_id, status) VALUES ('Firma', '+420777000001', $1, 'not_interested') RETURNING id`,
        [caller],
      )
    ).rows[0].id
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  it('bez migrace 173 Přehled i volací režim fungují a zápis řekne proč nejde', async () => {
    const res = await loadColdOverview('30', NO_FILTER, NOW)
    expect(res.available).toBe(true)
    if (res.available) expect(res.adjustments).toEqual([])
    expect(await loadColdSnapshots(NOW)).not.toBeNull()
    const add = await addColdAdjustment({ day: '2026-12-08', kind: 'meeting', delta: 1, callerId: caller, note: null })
    expect(add.ok).toBe(false)
  })

  it('migrace 173 jde pustit dvakrát a nulu odmítne', async () => {
    await db.exec(M173)
    await db.exec(M173)
    await expect(db.query(`INSERT INTO cold_adjustments (day, kind, delta) VALUES ('2026-12-08', 'meeting', 0)`)).rejects.toThrow()
  })

  it('přidat, smazat a vrátit úpravu; Přehled a souhrn ji přičtou', async () => {
    const add = await addColdAdjustment({ day: '2026-12-08', kind: 'meeting', delta: 2, callerId: caller, note: 'z mobilu' })
    if (!add.ok) throw new Error(add.error)
    expect(add.adjustment).toMatchObject({ day: '2026-12-08', kind: 'meeting', delta: 2, callerId: caller, note: 'z mobilu' })

    const snaps = await loadColdSnapshots(NOW)
    expect(snaps?.all.meetings).toBe(2)
    expect(snaps?.byCaller[caller].meetings).toBe(2)
    const overview = await loadColdOverview('30', NO_FILTER, NOW)
    if (!overview.available) throw new Error('nedostupné')
    expect(overview.metrics.totals.meetings).toBe(2)
    expect(overview.progress.snapshot.meetings).toBe(2)

    const del = await deleteColdAdjustment(add.adjustment.id)
    if (!del.ok) throw new Error(del.error)
    expect((await loadColdSnapshots(NOW))?.all.meetings).toBe(0)
    expect(await restoreColdAdjustment(del.adjustment)).toEqual({ ok: true })
    expect((await loadColdSnapshots(NOW))?.all.meetings).toBe(2)

    // Neznámý volající se nezapíše jako cizí klíč, úprava zůstane bez něj.
    const unknown = await addColdAdjustment({ day: '2026-12-07', kind: 'warm', delta: -1, callerId: '00000000-0000-0000-0000-000000000000', note: null })
    expect(unknown.ok && unknown.adjustment.callerId).toBeNull()
  })

  it('oprava na Warm mění jen hovor, ne firmu; hovor se schůzkou opravit nejde', async () => {
    const call = (await db.query<{ id: string }>(`INSERT INTO cold_calls (lead_id, caller_id, called_at, outcome) VALUES ($1, $2, '2026-12-08T08:00Z', 'not_interested') RETURNING id`, [lead, caller])).rows[0].id
    expect(await changeColdCallOutcome(call, 'warm')).toEqual({ ok: true, previous: 'not_interested', leadBefore: null, status: null })
    expect((await db.query<{ outcome: string }>(`SELECT outcome FROM cold_calls WHERE id = $1`, [call])).rows[0].outcome).toBe('warm')
    expect((await db.query<{ status: string }>(`SELECT status FROM cold_leads WHERE id = $1`, [lead])).rows[0].status).toBe('not_interested')

    const meeting = (await db.query<{ id: string }>(`INSERT INTO cold_calls (lead_id, caller_id, outcome) VALUES ($1, $2, 'meeting') RETURNING id`, [lead, caller])).rows[0].id
    const res = await changeColdCallOutcome(meeting, 'warm')
    expect(res.ok).toBe(false)
  })

  it('oprava posledního hovoru změní i stav firmy a Zpět ho vrátí (R-192)', async () => {
    const firm = (
      await db.query<{ id: string }>(
        `INSERT INTO cold_leads (company, phone, owner_caller_id, status, next_call_at) VALUES ('Oprava', '+420777000002', $1, 'no_answer', '2026-12-10T08:00Z') RETURNING id`,
        [caller],
      )
    ).rows[0].id
    await db.query(`INSERT INTO cold_calls (lead_id, caller_id, called_at, outcome) VALUES ($1, $2, '2026-12-07T08:00Z', 'no_answer')`, [firm, caller])
    const last = (await db.query<{ id: string }>(`INSERT INTO cold_calls (lead_id, caller_id, called_at, outcome) VALUES ($1, $2, '2026-12-08T08:00Z', 'no_answer') RETURNING id`, [firm, caller])).rows[0].id
    const statusOf = async () => (await db.query<{ status: string; next_call_at: Date | null }>(`SELECT status, next_call_at FROM cold_leads WHERE id = $1`, [firm])).rows[0]

    const res = await changeColdCallOutcome(last, 'not_interested')
    if (!res.ok) throw new Error(res.error)
    expect(res.status).toBe('not_interested')
    expect(res.leadBefore).toEqual({ status: 'no_answer', nextCallAt: '2026-12-10T08:00:00.000Z' })
    expect(await statusOf()).toMatchObject({ status: 'not_interested', next_call_at: null })

    const back = await changeColdCallOutcome(last, 'no_answer', res.leadBefore)
    if (!back.ok) throw new Error(back.error)
    const s = await statusOf()
    expect(s.status).toBe('no_answer')
    expect(s.next_call_at?.toISOString()).toBe('2026-12-10T08:00:00.000Z')
  })
})
