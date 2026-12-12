import { addDays, pragueParts, pragueToUtc, pragueToday, weekStartOf, weekdayOf } from '@/lib/ws/time'
import type { ColdOutcome, ColdStatus } from '@/lib/admin/cold/model'

/**
 * Čísla Přehledu cold callingu (R-179, plán oddíl 6). Čistá funkce nad řádky
 * hovorů a firem, bez databáze: loader (`overview.ts`) jen načte řádky období,
 * tady se počítá. Čas vždy Europe/Prague (`lib/ws/time.ts`).
 */

// ── Prahy na jednom místě ────────────────────────────────────────────────────

export const COLD_THRESHOLDS = {
  /** Obor, seznam nebo volající s méně hovory dostane „Málo dat", ne značku. */
  segmentCalls: 20,
  /** „Funguje": book rate aspoň tolikrát průměr. */
  worksRatio: 1.25,
  /** „Nefunguje": book rate nanejvýš tolikrát průměr. */
  failsRatio: 0.5,
  /** Buňka mřížky „kdy volat" s méně hovory je šedá. */
  cellCalls: 5,
  /** Procento z menšího základu se ukáže s poznámkou „málo dat". */
  rateBase: 10,
} as const

/** Mřížka „kdy volat": hodiny 8–18 (začátek hodiny). */
export const COLD_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const

/** Kolik týdnů nejvýš ukázat ve vývoji (u „vše"). */
export const COLD_MAX_WEEKS = 26

// ── Období ───────────────────────────────────────────────────────────────────

export const COLD_PERIODS = ['7', '30', '90', 'vse'] as const
export type ColdPeriod = (typeof COLD_PERIODS)[number]
export const COLD_PERIOD_LABELS: Record<ColdPeriod, string> = { '7': '7 dní', '30': '30 dní', '90': '90 dní', vse: 'Vše' }
export const COLD_DEFAULT_PERIOD: ColdPeriod = '30'

export const parseColdPeriod = (v: string | undefined | null): ColdPeriod =>
  (COLD_PERIODS as readonly string[]).includes(v ?? '') ? (v as ColdPeriod) : COLD_DEFAULT_PERIOD

/** Začátek období: půlnoc v Praze před (n − 1) dny; `null` = vše. */
export function coldPeriodStart(period: ColdPeriod, now: Date): Date | null {
  if (period === 'vse') return null
  return pragueToUtc(addDays(pragueToday(now), -(Number(period) - 1)), 0)
}

// ── Vstup ────────────────────────────────────────────────────────────────────

export type ColdMeetingOutcome = 'held' | 'no_show' | 'cancelled'

export type MetricsCall = {
  leadId: string
  calledAt: string
  outcome: ColdOutcome
  callerId: string | null
  /** Obor v době hovoru; chybí-li, platí obor firmy. */
  industryKey: string | null
}

export type MetricsLead = {
  id: string
  listId: string | null
  industryKey: string | null
  /** Kdo firmu volal první (firma se přisuzuje jemu). */
  ownerCallerId: string | null
  status: ColdStatus
  meetingBookedAt: string | null
  meetingAt: string | null
  meetingOutcome: ColdMeetingOutcome | null
  /** Cena zakázky `won_project_id` v Kč, když je firma klient. */
  wonValue: number | null
}

export type MetricsFilter = { caller: string | null; list: string | null }

export type MetricsInput = {
  calls: MetricsCall[]
  leads: MetricsLead[]
  /** Začátek období (včetně); `null` = vše. */
  from: Date | null
  now: Date
  filter: MetricsFilter
  labels: { industries: Record<string, string>; lists: Record<string, string>; callers: Record<string, string> }
}

// ── Výstup ───────────────────────────────────────────────────────────────────

/** Podíl s počty: u každého procenta se ukáže i „3 z 25". */
export type Ratio = { n: number; of: number }

export type ColdTotals = {
  calls: number
  firms: number
  reachedCalls: number
  reachedFirms: number
  warmFirms: number
  meetings: number
  held: number
  noShow: number
  cancelled: number
  clients: number
  clientsValue: number
  /** Dovoláno / hovory. */
  reachRate: Ratio
  /** Dovolané firmy / obvolané firmy. */
  firmReachRate: Ratio
  /** Domluvené schůzky / dovolané firmy (hlavní). */
  bookRate: Ratio
  /** Domluvené schůzky / obvolané firmy. */
  bookRateDialed: Ratio
  /** Hovory na jednu schůzku; `null` bez schůzky. */
  callsPerMeeting: number | null
  /** Proběhlé / (proběhlé + nepřišel + zrušena). */
  showRate: Ratio
}

export type SegmentMark = 'works' | 'fails' | 'average' | 'little'
export const SEGMENT_MARK_LABELS: Record<SegmentMark, string> = {
  works: 'Funguje',
  fails: 'Nefunguje',
  average: 'Průměr',
  little: 'Málo dat',
}

export type ColdSegment = { key: string; label: string; totals: ColdTotals; mark: SegmentMark }

export type FunnelStep = { key: string; label: string; count: number; /** z předchozího kroku */ ofPrevious: Ratio | null }

export type HeatCell = { hour: number; calls: number; reached: number }
export type HeatRow = { weekday: number; cells: HeatCell[] }
export type ColdHeatmap = { rows: HeatRow[]; /** hovory mimo 8–18 */ outside: number }

export type ColdWeek = { week: string; calls: number; reached: number; meetings: number }

export type ColdMetrics = {
  totals: ColdTotals
  funnel: FunnelStep[]
  industries: ColdSegment[]
  lists: ColdSegment[]
  callers: ColdSegment[]
  heatmap: ColdHeatmap
  weeks: ColdWeek[]
}

// ── Pomocné ──────────────────────────────────────────────────────────────────

/** Dovoláno = mluvil jsem s člověkem (vše kromě Nezvedl a Špatné číslo). */
/** Zavolat jindy (R-187) nahradilo Nezvedl, počítá se proto jako nedovoláno. */
export const isReached = (o: ColdOutcome): boolean => o !== 'no_answer' && o !== 'bad_number' && o !== 'later'

export const ratio = (n: number, of: number): Ratio => ({ n, of })

/** „12 %"; bez základu „–". */
export function ratioPct(r: Ratio): string {
  if (!r.of) return '–'
  return `${Math.round((r.n / r.of) * 100)} %`
}

/** „3 z 25". */
export const ratioCount = (r: Ratio): string => `${r.n} z ${r.of}`

/** Základ menší než práh: procento se ukáže, ale s poznámkou „málo dat". */
export const ratioIsThin = (r: Ratio): boolean => r.of < COLD_THRESHOLDS.rateBase

const inRange = (iso: string | null, from: Date | null, now: Date): boolean => {
  if (!iso) return false
  const t = new Date(iso).getTime()
  return (from === null || t >= from.getTime()) && t <= now.getTime()
}

/** Klíč segmentu „bez oboru, seznamu, volajícího“. */
export const NO_KEY = ''

/**
 * Součty nad hovory a firmami, které už prošly filtrem. Firma se do schůzek,
 * proběhlých a klientů počítá podle vlastních dat, ne podle hovorů:
 * schůzka podle `meeting_booked_at`, proběhlá podle termínu `meeting_at`.
 */
export function summarize(calls: MetricsCall[], leads: MetricsLead[], from: Date | null, now: Date): ColdTotals {
  const firms = new Set<string>()
  const reachedFirmSet = new Set<string>()
  const warm = new Set<string>()
  let reachedCalls = 0
  for (const c of calls) {
    firms.add(c.leadId)
    if (isReached(c.outcome)) {
      reachedCalls++
      reachedFirmSet.add(c.leadId)
    }
    if (c.outcome === 'warm' || c.outcome === 'meeting') warm.add(c.leadId)
  }

  let meetings = 0
  let held = 0
  let noShow = 0
  let cancelled = 0
  let clients = 0
  let clientsValue = 0
  for (const l of leads) {
    const booked = inRange(l.meetingBookedAt, from, now)
    if (booked) meetings++
    if (inRange(l.meetingAt, from, now)) {
      if (l.meetingOutcome === 'held') held++
      else if (l.meetingOutcome === 'no_show') noShow++
      else if (l.meetingOutcome === 'cancelled') cancelled++
    }
    // Klient v období: firma, které se v období volalo nebo domluvila schůzka.
    if (l.status === 'won' && (firms.has(l.id) || booked)) {
      clients++
      clientsValue += l.wonValue ?? 0
    }
  }

  return totalsFromCounts({
    calls: calls.length,
    firms: firms.size,
    reachedCalls,
    reachedFirms: reachedFirmSet.size,
    warmFirms: warm.size,
    meetings,
    held,
    noShow,
    cancelled,
    clients,
    clientsValue,
  })
}

export type ColdCounts = Pick<
  ColdTotals,
  'calls' | 'firms' | 'reachedCalls' | 'reachedFirms' | 'warmFirms' | 'meetings' | 'held' | 'noShow' | 'cancelled' | 'clients' | 'clientsValue'
>

/** Podíly z počtů; sdílí ho souhrn smazaných firem (`archive.ts`). */
export function totalsFromCounts(c: ColdCounts): ColdTotals {
  return {
    ...c,
    reachRate: ratio(c.reachedCalls, c.calls),
    firmReachRate: ratio(c.reachedFirms, c.firms),
    bookRate: ratio(c.meetings, c.reachedFirms),
    bookRateDialed: ratio(c.meetings, c.firms),
    callsPerMeeting: c.meetings > 0 ? c.reachedCalls / c.meetings : null,
    showRate: ratio(c.held, c.held + c.noShow + c.cancelled),
  }
}

/**
 * Značka segmentu proti průměru. Porovnává se v celých číslech (křížovým
 * násobením), aby hrana 1,25× i 0,5× nezávisela na zaokrouhlení.
 */
export function segmentMark(seg: ColdTotals, average: Ratio): SegmentMark {
  if (seg.calls < COLD_THRESHOLDS.segmentCalls) return 'little'
  if (!average.of || !average.n) return 'average'
  const a = seg.bookRate.n
  const b = seg.bookRate.of
  if (!b) return 'fails'
  // a/b ≥ 1,25·c/d  ⇔  4·a·d ≥ 5·c·b ;  a/b ≤ 0,5·c/d  ⇔  2·a·d ≤ c·b
  const ad = a * average.of
  const cb = average.n * b
  if (ad * 4 >= cb * 5) return 'works'
  if (ad * 2 <= cb) return 'fails'
  return 'average'
}

function segments(
  calls: MetricsCall[],
  leads: MetricsLead[],
  callKey: (c: MetricsCall) => string,
  leadKey: (l: MetricsLead) => string,
  label: (key: string) => string,
  from: Date | null,
  now: Date,
  average: Ratio,
): ColdSegment[] {
  const callGroups = new Map<string, MetricsCall[]>()
  const leadGroups = new Map<string, MetricsLead[]>()
  for (const c of calls) {
    const k = callKey(c)
    callGroups.set(k, [...(callGroups.get(k) ?? []), c])
  }
  for (const l of leads) {
    const k = leadKey(l)
    leadGroups.set(k, [...(leadGroups.get(k) ?? []), l])
  }
  const keys = new Set([...callGroups.keys(), ...leadGroups.keys()])
  const out: ColdSegment[] = []
  for (const key of keys) {
    const totals = summarize(callGroups.get(key) ?? [], leadGroups.get(key) ?? [], from, now)
    if (totals.calls === 0 && totals.meetings === 0 && totals.clients === 0 && totals.held + totals.noShow + totals.cancelled === 0) continue
    out.push({ key, label: label(key), totals, mark: segmentMark(totals, average) })
  }
  return sortSegments(out)
}

/** Nejvíc hovorů nahoře, segment bez klíče na konec. */
export const sortSegments = (out: ColdSegment[]): ColdSegment[] =>
  out.sort((x, y) => (x.key === NO_KEY ? 1 : 0) - (y.key === NO_KEY ? 1 : 0) || y.totals.calls - x.totals.calls || x.label.localeCompare(y.label, 'cs'))

/** Popisky segmentů z číselníků Přehledu. */
export function segmentLabels(labels: MetricsInput['labels']) {
  return {
    industry: (k: string) => (k === NO_KEY ? 'Bez oboru' : labels.industries[k] ?? k),
    list: (k: string) => (k === NO_KEY ? 'Bez seznamu' : labels.lists[k] ?? 'Smazaný seznam'),
    caller: (k: string) => (k === NO_KEY ? 'Neuvedeno' : labels.callers[k] ?? 'Neuvedeno'),
  }
}

/** Mřížka den v týdnu × hodina (Europe/Prague); víkend jen, když se v něm volalo. */
export function heatmap(calls: MetricsCall[]): ColdHeatmap {
  const grid = new Map<string, HeatCell>()
  let outside = 0
  const weekdays = new Set([1, 2, 3, 4, 5])
  for (const c of calls) {
    const { date, minutes } = pragueParts(c.calledAt)
    const hour = Math.floor(minutes / 60)
    if (hour < COLD_HOURS[0] || hour > COLD_HOURS[COLD_HOURS.length - 1]) {
      outside++
      continue
    }
    const wd = weekdayOf(date)
    weekdays.add(wd)
    const key = `${wd}:${hour}`
    const cell = grid.get(key) ?? { hour, calls: 0, reached: 0 }
    cell.calls++
    if (isReached(c.outcome)) cell.reached++
    grid.set(key, cell)
  }
  const rows = [...weekdays]
    .sort((a, b) => a - b)
    .map((weekday) => ({ weekday, cells: COLD_HOURS.map((hour) => grid.get(`${weekday}:${hour}`) ?? { hour, calls: 0, reached: 0 }) }))
  return { rows, outside }
}

/** Vývoj po týdnech (pondělí), bez děr; nejvýš posledních 26 týdnů. */
export function weekly(calls: MetricsCall[], leads: MetricsLead[], from: Date | null, now: Date): ColdWeek[] {
  const byWeek = new Map<string, ColdWeek>()
  const get = (week: string) => {
    const w = byWeek.get(week) ?? { week, calls: 0, reached: 0, meetings: 0 }
    byWeek.set(week, w)
    return w
  }
  for (const c of calls) {
    const w = get(weekStartOf(pragueParts(c.calledAt).date))
    w.calls++
    if (isReached(c.outcome)) w.reached++
  }
  for (const l of leads) {
    if (inRange(l.meetingBookedAt, from, now)) get(weekStartOf(pragueParts(l.meetingBookedAt as string).date)).meetings++
  }
  if (byWeek.size === 0) return []
  const last = weekStartOf(pragueToday(now))
  const first = from ? weekStartOf(pragueParts(from).date) : [...byWeek.keys()].sort()[0]
  const out: ColdWeek[] = []
  for (let w = first; w <= last; w = addDays(w, 7)) out.push(byWeek.get(w) ?? { week: w, calls: 0, reached: 0, meetings: 0 })
  return out.slice(-COLD_MAX_WEEKS)
}

export function funnel(t: ColdTotals): FunnelStep[] {
  const steps = [
    { key: 'dialed', label: 'Obvolané firmy', count: t.firms },
    { key: 'reached', label: 'Dovolali jste se', count: t.reachedFirms },
    { key: 'warm', label: 'Warm nebo schůzka', count: t.warmFirms },
    { key: 'meeting', label: 'Domluvená schůzka', count: t.meetings },
    { key: 'held', label: 'Schůzka proběhla', count: t.held },
    { key: 'won', label: 'Klient', count: t.clients },
  ]
  return steps.map((s, i) => ({ ...s, ofPrevious: i === 0 ? null : ratio(s.count, steps[i - 1].count) }))
}

// ── Hlavní funkce ────────────────────────────────────────────────────────────

export function coldMetrics(input: MetricsInput): ColdMetrics {
  const { from, now, filter, labels } = input
  const leadById = new Map(input.leads.map((l) => [l.id, l]))

  const leads = input.leads.filter(
    (l) => (!filter.caller || l.ownerCallerId === filter.caller) && (!filter.list || l.listId === filter.list),
  )
  const calls = input.calls.filter((c) => {
    if (!inRange(c.calledAt, from, now)) return false
    if (filter.caller && c.callerId !== filter.caller) return false
    if (filter.list && leadById.get(c.leadId)?.listId !== filter.list) return false
    return true
  })

  const totals = summarize(calls, leads, from, now)
  const avg = totals.bookRate
  const leadOf = (c: MetricsCall) => leadById.get(c.leadId)

  const { industry: industryLabel, list: listLabel, caller: callerLabel } = segmentLabels(labels)

  return {
    totals,
    funnel: funnel(totals),
    industries: segments(
      calls,
      leads,
      (c) => c.industryKey ?? leadOf(c)?.industryKey ?? NO_KEY,
      (l) => l.industryKey ?? NO_KEY,
      industryLabel,
      from,
      now,
      avg,
    ),
    lists: segments(calls, leads, (c) => leadOf(c)?.listId ?? NO_KEY, (l) => l.listId ?? NO_KEY, listLabel, from, now, avg),
    callers: segments(calls, leads, (c) => c.callerId ?? NO_KEY, (l) => l.ownerCallerId ?? NO_KEY, callerLabel, from, now, avg),
    heatmap: heatmap(calls),
    weeks: weekly(calls, leads, from, now),
  }
}
