import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  COLD_THRESHOLDS,
  coldMetrics,
  coldPeriodStart,
  heatmap,
  parseColdPeriod,
  ratioCount,
  ratioPct,
  segmentMark,
  summarize,
  weekly,
  type ColdTotals,
  type MetricsCall,
  type MetricsInput,
  type MetricsLead,
} from '@/lib/admin/cold/metrics'
import { setAdminDbForTests } from '@/lib/admin/db'
import { loadColdOverview } from '@/lib/admin/cold/overview'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Přehled cold callingu (R-179, CC04, plán oddíl 6): známá data → známá čísla
 * pro každý řádek tabulky, značky oborů na hranách prahů, hodina v Praze
 * přes přechod letního času, prázdné období a dotazy loaderu nad PGlite.
 */

/** Pátek 4. 12. 2026 v 10:00 v Praze. */
const NOW = new Date('2026-12-04T09:00:00Z')
const FROM = coldPeriodStart('30', NOW)

const lead = (id: string, extra: Partial<MetricsLead> = {}): MetricsLead => ({
  id,
  listId: 'L1',
  industryKey: 'kadernictvi',
  ownerCallerId: 'C1',
  status: 'no_answer',
  meetingBookedAt: null,
  meetingAt: null,
  meetingOutcome: null,
  wonValue: null,
  ...extra,
})

const call = (leadId: string, calledAt: string, outcome: MetricsCall['outcome'], extra: Partial<MetricsCall> = {}): MetricsCall => ({
  leadId,
  calledAt,
  outcome,
  callerId: 'C1',
  industryKey: 'kadernictvi',
  ...extra,
})

/**
 * Pět firem v období a jedna stará:
 * A — Nezvedl, Warm, schůzka proběhla, klient za 20 000 Kč
 * B — Nezvedl, Schůzka, nepřišel
 * C, D — autoservis, druhý volající, druhý seznam: Nezájem, Špatné číslo
 * E — Zavolat znovu, Nezvedl
 * F — Warm mimo období (říjen)
 */
const LEADS: MetricsLead[] = [
  lead('A', { status: 'won', meetingBookedAt: '2026-11-24T10:00:00Z', meetingAt: '2026-11-26T10:00:00Z', meetingOutcome: 'held', wonValue: 20000 }),
  lead('B', { status: 'meeting', meetingBookedAt: '2026-11-25T10:00:00Z', meetingAt: '2026-11-27T10:00:00Z', meetingOutcome: 'no_show' }),
  lead('C', { listId: 'L2', industryKey: 'autoservis', ownerCallerId: 'C2', status: 'not_interested' }),
  lead('D', { listId: 'L2', industryKey: 'autoservis', ownerCallerId: 'C2', status: 'bad_number' }),
  lead('E', { status: 'no_answer' }),
  lead('F', { status: 'warm' }),
]

const auto = { industryKey: 'autoservis', callerId: 'C2' }
const CALLS: MetricsCall[] = [
  call('A', '2026-11-20T08:30:00Z', 'no_answer'),
  call('A', '2026-11-23T09:00:00Z', 'warm'),
  call('B', '2026-11-20T09:00:00Z', 'no_answer'),
  call('B', '2026-11-25T10:00:00Z', 'meeting'),
  call('C', '2026-11-26T13:00:00Z', 'not_interested', auto),
  call('D', '2026-11-26T13:10:00Z', 'bad_number', auto),
  call('E', '2026-12-01T14:00:00Z', 'callback'),
  call('E', '2026-12-03T14:00:00Z', 'no_answer'),
  call('F', '2026-10-01T09:00:00Z', 'warm'),
]

const input = (extra: Partial<MetricsInput> = {}): MetricsInput => ({
  calls: CALLS,
  leads: LEADS,
  from: FROM,
  now: NOW,
  filter: { caller: null, list: null },
  labels: { industries: { kadernictvi: 'Kadeřnictví', autoservis: 'Autoservis' }, lists: { L1: 'Praha', L2: 'Brno' }, callers: { C1: 'Kryštof', C2: 'Pavel' } },
  ...extra,
})

describe('období', () => {
  it('30 dní začíná o půlnoci v Praze před 29 dny, vše nemá začátek', () => {
    expect(FROM?.toISOString()).toBe('2026-11-04T23:00:00.000Z')
    expect(coldPeriodStart('7', NOW)?.toISOString()).toBe('2026-11-27T23:00:00.000Z')
    expect(coldPeriodStart('vse', NOW)).toBeNull()
    expect(parseColdPeriod('90')).toBe('90')
    expect(parseColdPeriod('nesmysl')).toBe('30')
    expect(parseColdPeriod(undefined)).toBe('30')
  })
})

describe('čísla z tabulky v plánu (oddíl 6)', () => {
  const m = coldMetrics(input())
  const t = m.totals

  it('hovory, obvolané firmy a dovoláno', () => {
    expect(t.calls).toBe(8)
    expect(t.firms).toBe(5)
    expect(t.reachedCalls).toBe(4)
    expect(t.reachRate).toEqual({ n: 4, of: 8 })
    expect(t.firmReachRate).toEqual({ n: 4, of: 5 })
  })

  it('warm, schůzky a book rate', () => {
    expect(t.warmFirms).toBe(2)
    expect(t.meetings).toBe(2)
    expect(t.bookRate).toEqual({ n: 2, of: 4 })
    expect(t.bookRateDialed).toEqual({ n: 2, of: 5 })
    // Na schůzku se počítají zvednuté hovory (R-192): 4 / 2.
    expect(t.callsPerMeeting).toBe(2)
  })

  it('proběhlé, show rate a klienti s hodnotou', () => {
    expect(t.held).toBe(1)
    expect(t.noShow).toBe(1)
    expect(t.showRate).toEqual({ n: 1, of: 2 })
    expect(t.clients).toBe(1)
    expect(t.clientsValue).toBe(20000)
  })

  it('trychtýř s procentem z předchozího kroku', () => {
    expect(m.funnel.map((s) => s.count)).toEqual([5, 4, 2, 2, 1, 1])
    expect(m.funnel.map((s) => (s.ofPrevious ? ratioPct(s.ofPrevious) : null))).toEqual([null, '80 %', '50 %', '100 %', '50 %', '100 %'])
  })

  it('obory, seznamy a volající', () => {
    expect(m.industries.map((s) => [s.label, s.totals.calls, s.totals.meetings])).toEqual([
      ['Kadeřnictví', 6, 2],
      ['Autoservis', 2, 0],
    ])
    expect(m.lists.map((s) => [s.label, s.totals.calls])).toEqual([
      ['Praha', 6],
      ['Brno', 2],
    ])
    expect(m.callers.map((s) => [s.label, s.totals.firms])).toEqual([
      ['Kryštof', 3],
      ['Pavel', 2],
    ])
    // Pod 20 hovory žádná značka
    expect(m.industries.every((s) => s.mark === 'little')).toBe(true)
  })

  it('filtr volající a seznam', () => {
    const pavel = coldMetrics(input({ filter: { caller: 'C2', list: null } })).totals
    expect([pavel.calls, pavel.firms, pavel.reachedCalls, pavel.meetings, pavel.clients]).toEqual([2, 2, 1, 0, 0])
    const praha = coldMetrics(input({ filter: { caller: null, list: 'L1' } })).totals
    expect([praha.calls, praha.firms, praha.meetings, praha.clients]).toEqual([6, 3, 2, 1])
  })

  it('období vše započítá i starou firmu', () => {
    const all = coldMetrics(input({ from: null })).totals
    expect([all.calls, all.firms, all.warmFirms]).toEqual([9, 6, 3])
  })

  it('popisky procent ukazují i počet', () => {
    expect(ratioPct(t.reachRate)).toBe('50 %')
    expect(ratioCount(t.reachRate)).toBe('4 z 8')
    expect(ratioPct({ n: 0, of: 0 })).toBe('–')
  })
})

describe('značka oboru na hranách prahů', () => {
  const base = summarize([], [], null, NOW)
  const seg = (calls: number, n: number, of: number): ColdTotals => ({ ...base, calls, bookRate: { n, of } })
  /** Průměr 1 z 5 = 20 %. */
  const avg = { n: 1, of: 5 }

  it('přesně 1,25× průměr funguje, těsně pod je průměr', () => {
    expect(segmentMark(seg(20, 1, 4), avg)).toBe('works') // 25 %
    expect(segmentMark(seg(20, 6, 25), avg)).toBe('average') // 24 %
  })

  it('přesně 0,5× průměr nefunguje, těsně nad je průměr', () => {
    expect(segmentMark(seg(20, 1, 10), avg)).toBe('fails') // 10 %
    expect(segmentMark(seg(20, 11, 100), avg)).toBe('average') // 11 %
  })

  it('pod 20 hovory málo dat, bez schůzek v průměru jen průměr', () => {
    expect(COLD_THRESHOLDS.segmentCalls).toBe(20)
    expect(segmentMark(seg(19, 5, 5), avg)).toBe('little')
    expect(segmentMark(seg(20, 0, 5), { n: 0, of: 10 })).toBe('average')
    expect(segmentMark(seg(20, 0, 0), avg)).toBe('fails')
  })
})

describe('kdy volat (Europe/Prague)', () => {
  it('10:30 v Praze je hodina 10 před i po přechodu na letní čas', () => {
    const h = heatmap([
      call('A', '2026-03-27T09:30:00Z', 'warm'), // pátek, zimní čas (UTC+1)
      call('B', '2026-03-30T08:30:00Z', 'no_answer'), // pondělí, letní čas (UTC+2)
    ])
    const cell = (wd: number, hour: number) => h.rows.find((r) => r.weekday === wd)?.cells.find((c) => c.hour === hour)
    expect(cell(5, 10)).toEqual({ hour: 10, calls: 1, reached: 1 })
    expect(cell(1, 10)).toEqual({ hour: 10, calls: 1, reached: 0 })
    expect(cell(1, 9)?.calls).toBe(0)
  })

  it('přes konec letního času taky, víkend jen když se v něm volalo, noc mimo mřížku', () => {
    const h = heatmap([
      call('A', '2026-10-23T12:15:00Z', 'warm'), // pátek 14:15 letního času
      call('A', '2026-10-26T13:15:00Z', 'warm'), // pondělí 14:15 zimního času
      call('A', '2026-10-24T08:00:00Z', 'warm'), // sobota 10:00
      call('A', '2026-10-26T20:00:00Z', 'warm'), // pondělí 21:00
    ])
    expect(h.rows.map((r) => r.weekday)).toEqual([1, 2, 3, 4, 5, 6])
    expect(h.rows[0].cells.find((c) => c.hour === 14)?.calls).toBe(1)
    expect(h.rows[4].cells.find((c) => c.hour === 14)?.calls).toBe(1)
    expect(h.outside).toBe(1)
  })
})

describe('vývoj po týdnech', () => {
  it('týdny od pondělí bez děr, schůzky podle dne domluvení', () => {
    const w = weekly(CALLS.slice(0, 8), LEADS, coldPeriodStart('30', NOW), NOW)
    expect(w[0].week).toBe('2026-11-02')
    expect(w.at(-1)?.week).toBe('2026-11-30')
    expect(w.map((x) => [x.week, x.calls, x.reached, x.meetings])).toEqual([
      ['2026-11-02', 0, 0, 0],
      ['2026-11-09', 0, 0, 0],
      ['2026-11-16', 2, 0, 0],
      ['2026-11-23', 4, 3, 2],
      ['2026-11-30', 2, 1, 0],
    ])
  })
})

describe('prázdné období', () => {
  it('nic nepadá a všechno je nula', () => {
    const m = coldMetrics(input({ calls: [], leads: [] }))
    expect(m.totals.calls).toBe(0)
    expect(m.totals.callsPerMeeting).toBeNull()
    expect(ratioPct(m.totals.bookRate)).toBe('–')
    expect(m.industries).toEqual([])
    expect(m.weeks).toEqual([])
    expect(m.heatmap.rows.every((r) => r.cells.every((c) => c.calls === 0))).toBe(true)
  })
})

// ── Loader nad skutečným SQL z migrace 165 ──────────────────────────────────

const ROOT = path.resolve(__dirname, '../..')
const BASE = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, phone text, email text, merged_into uuid);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, phone text, updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), price numeric(12,2));
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text);
`

describe('loader Přehledu', () => {
  let db: PGlite

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(BASE)
    await db.exec(fs.readFileSync(path.join(ROOT, 'migrations/165_cold_calling.sql'), 'utf8'))
    setAdminDbForTests(pgliteAdminDriver(db))
    const caller = (await db.query<{ id: string }>(`SELECT id FROM cold_callers LIMIT 1`)).rows[0].id
    const project = (await db.query<{ id: string }>(`INSERT INTO projects (price) VALUES (15000) RETURNING id`)).rows[0].id
    const list = (await db.query<{ id: string }>(`INSERT INTO cold_lists (name) VALUES ('Praha') RETURNING id`)).rows[0].id
    const ins = async (phone: string, extra: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO cold_leads (company, phone, list_id, industry, industry_key, owner_caller_id ${extra ? ', ' + extra.split('|')[0] : ''})
           VALUES ('Firma', $1, $2, 'Kadeřnictví', 'kadernictvi', $3 ${extra ? ', ' + extra.split('|')[1] : ''}) RETURNING id`,
          [phone, list, caller],
        )
      ).rows[0].id
    const won = await ins('+420777000001', `status, meeting_booked_at, meeting_at, meeting_outcome, won_project_id|'won', '2026-11-24T10:00Z', '2026-11-26T10:00Z', 'held', '${project}'`)
    const old = await ins('+420777000002', '')
    await db.query(
      `INSERT INTO cold_calls (lead_id, caller_id, called_at, outcome, industry_key) VALUES
       ($1, $3, '2026-11-23T09:00Z', 'meeting', 'kadernictvi'),
       ($1, $3, '2026-11-20T09:00Z', 'no_answer', 'kadernictvi'),
       ($2, $3, '2026-09-01T09:00Z', 'warm', 'kadernictvi')`,
      [won, old, caller],
    )
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  it('načte období jednou dávkou a sečte hodnotu zakázky', async () => {
    const res = await loadColdOverview('30', { caller: null, list: null }, NOW)
    if (!res.available) throw new Error('nedostupné')
    expect(res.totalLeads).toBe(2)
    expect(res.truncated).toBe(false)
    expect([res.metrics.totals.calls, res.metrics.totals.meetings, res.metrics.totals.held, res.metrics.totals.clients]).toEqual([2, 1, 1, 1])
    expect(res.metrics.totals.clientsValue).toBe(15000)
    expect(res.metrics.industries[0].label).toBe('Kadeřnictví')
    expect(res.callers.map((c) => c.label)).toEqual(['Kryštof'])
  })

  it('vše vezme i staré hovory', async () => {
    const res = await loadColdOverview('vse', { caller: null, list: null }, NOW)
    if (!res.available) throw new Error('nedostupné')
    expect([res.metrics.totals.calls, res.metrics.totals.firms]).toEqual([3, 2])
  })

  // Nová PGlite uvnitř testu startuje pod zátěží celé sady přes 5 s.
  it('bez tabulek hlásí nedostupné', async () => {
    const empty = new PGlite()
    setAdminDbForTests(pgliteAdminDriver(empty))
    expect(await loadColdOverview('30', { caller: null, list: null }, NOW)).toEqual({ available: false })
    setAdminDbForTests(pgliteAdminDriver(db))
    await empty.close()
  }, 30_000)
})
