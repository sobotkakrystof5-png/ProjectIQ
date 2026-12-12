import { addDays, pragueParts, pragueToUtc, pragueToday, weekStartOf, weekdayOf } from '@/lib/ws/time'
import { czechHolidays } from '@/lib/tax-deadlines'
import { plural } from '@/lib/ws/plural'
import { COLD_OUTCOMES, type ColdOutcome } from '@/lib/admin/cold/model'
import { isReached, ratio, type MetricsFilter, type Ratio } from '@/lib/admin/cold/metrics'
import { adjustmentInstant, adjustmentPasses, type ColdAdjustment } from '@/lib/admin/cold/adjustments-model'

/**
 * Výkon v cold callingu (R-184, plán oddíl 15): dnešek a denní cíl, Ano / Ne /
 * Nedovoláno, série dní, rekordy, milníky, měsíce a srovnání s minulým úsekem.
 * Čisté funkce bez databáze, smí je číst server i prohlížeč (volací režim
 * počítá oslavy). Čas vždy Europe/Prague (`lib/ws/time.ts`).
 *
 * Úspěch („Ano") je domluvená schůzka, nic jiného. Schůzky po dnech se počítají
 * podle `cold_leads.meeting_booked_at` (stejně jako Přehled z CC04), takže se
 * započte i schůzka domluvená později z Hovorů u warm firmy.
 */

// ── Konstanty ────────────────────────────────────────────────────────────────

export const COLD_DEFAULT_GOAL = 30
export const COLD_GOAL_MIN = 1
export const COLD_GOAL_MAX = 500

export const PROGRESS = {
  /** Nejlepší úspěšnost dne se počítá jen ze dne s aspoň tolika dovolanými. */
  bestDayMinReached: 15,
  /** Srovnání úspěšnosti v rozboru chce v obou týdnech aspoň tolik dovolaných. */
  insightMinReached: 10,
  /** Hodina nebo den v týdnu se do rozboru dostane s aspoň tolika hovory. */
  insightSlotCalls: 10,
  /** Rozdíl dovolatelnosti nejlepší a nejhorší hodiny, aby stál za zmínku. */
  insightSlotGap: 0.1,
  /** Odhad „schůzka zhruba za N hovorů" až od tolika schůzek za okno. */
  estimateMinMeetings: 3,
  estimateWindowDays: 30,
  /** Podíl nedovolaných za 7 dní, nad kterým rozbor poradí jiný čas. */
  unreachedWarn: 0.6,
  unreachedMinCalls: 20,
  /** Kolik pracovních dní zpět se počítají dny se splněným cílem. */
  goalLookbackWorkdays: 10,
  calendarWeeks: 16,
  chartDays: 30,
  monthsShown: 12,
  /** Hodinové řádky z databáze: dost na minulý měsíc ve stejný čas a okno odhadu. */
  hourWindowDays: 70,
} as const

// ── Skupiny výsledků ─────────────────────────────────────────────────────────

export const COLD_BUCKETS = ['yes', 'open', 'no', 'unreached'] as const
export type ColdBucket = (typeof COLD_BUCKETS)[number]

export const COLD_BUCKET_LABELS: Record<ColdBucket, string> = {
  yes: 'Ano',
  open: 'Rozjednané',
  no: 'Ne',
  unreached: 'Nedovoláno',
}

export const COLD_BUCKET_HINTS: Record<ColdBucket, string> = {
  yes: 'domluvená schůzka',
  open: 'Warm, Zavolat jindy',
  no: 'Nezájem, Nemá cenu volat, Nevolat',
  unreached: 'Nezvedl, Špatné číslo',
}

export function bucketOf(o: ColdOutcome): ColdBucket {
  switch (o) {
    case 'meeting':
      return 'yes'
    case 'warm':
    case 'callback':
      return 'open'
    case 'not_interested':
    case 'no_point':
    case 'do_not_call':
      return 'no'
    case 'later':
    case 'no_answer':
    case 'bad_number':
      return 'unreached'
  }
}

const zeroBuckets = (): Record<ColdBucket, number> => ({ yes: 0, open: 0, no: 0, unreached: 0 })
const zeroOutcomes = (): Record<ColdOutcome, number> =>
  Object.fromEntries(COLD_OUTCOMES.map((o) => [o, 0])) as Record<ColdOutcome, number>

// ── Vstup ────────────────────────────────────────────────────────────────────

/** Hovory sečtené po pražském dni (celá historie). */
export type DayCallRow = { day: string; outcome: ColdOutcome; callerId: string | null; listId: string | null; n: number }
/** Hovory sečtené po hodině (UTC, ISO), jen posledních `hourWindowDays`. */
export type HourCallRow = { hour: string; outcome: ColdOutcome; callerId: string | null; listId: string | null; n: number }
/** Firmy po pražském dni: domluvené schůzky (a z nich klienti) podle `meeting_booked_at`, proběhlé podle `meeting_at`. */
export type DayLeadRow = { day: string; callerId: string | null; listId: string | null; booked: number; won: number; held: number }
/** Domluvené schůzky po hodině (UTC, ISO), jen posledních `hourWindowDays`. */
export type HourLeadRow = { hour: string; callerId: string | null; listId: string | null; n: number }

export type ProgressInput = {
  callDays: DayCallRow[]
  callHours: HourCallRow[]
  leadDays: DayLeadRow[]
  leadHours: HourLeadRow[]
  /** Denní cíl hovorů pro tenhle výběr (součet volajících, nebo jednoho). */
  goal: number
  now: Date
  filter: MetricsFilter
  /** Začátek období Přehledu pro rozpad výsledků; `null` = vše. */
  from: Date | null
  /** Ruční úpravy schůzek a warm callů (migrace 173); bez tabulky prázdné. */
  adjustments?: ColdAdjustment[]
}

const passes = (r: { callerId: string | null; listId: string | null }, f: MetricsFilter) =>
  (!f.caller || r.callerId === f.caller) && (!f.list || r.listId === f.list)

// ── Dny ──────────────────────────────────────────────────────────────────────

export type ProgressDay = {
  date: string
  /** Všechna vytočení, i nezvednutá (jen pro dovolatelnost). */
  dials: number
  /** Hovory, které někdo zvedl. Z nich je denní cíl, rekordy a milníky (R-192). */
  calls: number
  /** Domluvené schůzky toho dne (Ano). */
  meetings: number
  held: number
  won: number
  /** Hovory podle skupin; `yes` = hovory s výsledkem Schůzka. */
  buckets: Record<ColdBucket, number>
  outcomes: Record<ColdOutcome, number>
}

const emptyDay = (date: string): ProgressDay => ({
  date,
  dials: 0,
  calls: 0,
  meetings: 0,
  held: 0,
  won: 0,
  buckets: zeroBuckets(),
  outcomes: zeroOutcomes(),
})

export function aggregateDays(
  callDays: DayCallRow[],
  leadDays: DayLeadRow[],
  filter: MetricsFilter,
  adjustments: ColdAdjustment[] = [],
): Map<string, ProgressDay> {
  const out = new Map<string, ProgressDay>()
  const get = (date: string) => {
    let d = out.get(date)
    if (!d) out.set(date, (d = emptyDay(date)))
    return d
  }
  for (const r of callDays) {
    if (!passes(r, filter) || r.n <= 0) continue
    const d = get(r.day)
    d.dials += r.n
    if (isReached(r.outcome)) d.calls += r.n
    d.buckets[bucketOf(r.outcome)] += r.n
    d.outcomes[r.outcome] += r.n
  }
  for (const r of leadDays) {
    if (!passes(r, filter)) continue
    if (r.booked + r.won + r.held <= 0) continue
    const d = get(r.day)
    d.meetings += r.booked
    d.won += r.won
    d.held += r.held
  }
  // Ruční úpravy: schůzky do „Ano", warm cally do Rozjednaných (počet hovorů se nemění).
  for (const a of adjustments) {
    if (!adjustmentPasses(a, filter)) continue
    const d = get(a.day)
    if (a.kind === 'meeting') d.meetings = Math.max(0, d.meetings + a.delta)
    else {
      d.buckets.open = Math.max(0, d.buckets.open + a.delta)
      d.outcomes.warm = Math.max(0, d.outcomes.warm + a.delta)
    }
  }
  return out
}

export const goalMet = (d: ProgressDay | undefined, goal: number): boolean => Boolean(d && d.calls >= goal)

/** Dny od `first` do `last` včetně, chybějící s nulami. */
export function fillDays(days: Map<string, ProgressDay>, first: string, last: string): ProgressDay[] {
  const out: ProgressDay[] = []
  for (let d = first; d <= last; d = addDays(d, 1)) out.push(days.get(d) ?? emptyDay(d))
  return out
}

const holidayCache = new Map<number, Set<string>>()
/** Pracovní den: pondělí až pátek a ne státní svátek. */
export function isWorkday(iso: string): boolean {
  if (weekdayOf(iso) > 5) return false
  const year = Number(iso.slice(0, 4))
  let set = holidayCache.get(year)
  if (!set) holidayCache.set(year, (set = czechHolidays(year)))
  return !set.has(iso)
}

// ── Série ────────────────────────────────────────────────────────────────────

/**
 * Pracovní dny v řadě se splněným cílem, končící dneškem. Dnešek se započte,
 * když je cíl splněný, a sérii nepřeruší, dokud neskončí. Víkend a svátek bez
 * splněného cíle se přeskočí; splněný se započte (volat v sobotu se vyplatí).
 */
export function currentStreak(days: Map<string, ProgressDay>, today: string, goal: number): number {
  const dates = [...days.keys()].sort()
  if (dates.length === 0) return 0
  const first = dates[0]
  let n = goalMet(days.get(today), goal) ? 1 : 0
  for (let d = addDays(today, -1); d >= first; d = addDays(d, -1)) {
    if (goalMet(days.get(d), goal)) n++
    else if (isWorkday(d)) break
  }
  return n
}

/** Nejdelší série v historii (stejná pravidla jako `currentStreak`). */
export function longestStreak(days: Map<string, ProgressDay>, today: string, goal: number): number {
  const dates = [...days.keys()].sort()
  if (dates.length === 0) return 0
  let best = 0
  let run = 0
  for (let d = dates[0]; d <= today; d = addDays(d, 1)) {
    if (goalMet(days.get(d), goal)) best = Math.max(best, ++run)
    else if (isWorkday(d) && d !== today) run = 0
  }
  return best
}

// ── Skóre období a srovnání ──────────────────────────────────────────────────

export type ColdScore = {
  /** Všechna vytočení. */
  dials: number
  /** Zvednuté hovory. */
  calls: number
  meetings: number
  buckets: Record<ColdBucket, number>
  /** Úspěšnost = domluvené schůzky / zvednuté hovory. */
  success: Ratio
}

export type ColdScoreKey = 'day' | 'week' | 'month'
export const COLD_SCORE_LABELS: Record<ColdScoreKey, { title: string; previous: string }> = {
  day: { title: 'Dnes', previous: 'včera do stejné doby' },
  week: { title: 'Tento týden', previous: 'minulý týden do stejné doby' },
  month: { title: 'Tento měsíc', previous: 'minulý měsíc do stejné doby' },
}

export type ColdScoreCard = {
  key: ColdScoreKey
  current: ColdScore
  previous: ColdScore
  /** Dny se splněným cílem z pracovních dní úseku (u dneška `null`). */
  goalDays: Ratio | null
}

/** Skóre z hodinových řádků v polootevřeném intervalu [from, to). */
export function scoreBetween(
  calls: HourCallRow[],
  leads: HourLeadRow[],
  from: Date,
  to: Date,
  adjustments: ColdAdjustment[] = [],
): ColdScore {
  const a = from.getTime()
  const b = to.getTime()
  const inside = (hour: string) => {
    const t = new Date(hour).getTime()
    return t >= a && t < b
  }
  const buckets = zeroBuckets()
  let total = 0
  let reached = 0
  for (const r of calls) {
    if (!inside(r.hour)) continue
    total += r.n
    if (isReached(r.outcome)) reached += r.n
    buckets[bucketOf(r.outcome)] += r.n
  }
  let meetings = 0
  for (const r of leads) if (inside(r.hour)) meetings += r.n
  for (const a of adjustments) {
    const t = adjustmentInstant(a).getTime()
    if (t < from.getTime() || t >= to.getTime()) continue
    if (a.kind === 'meeting') meetings += a.delta
    else buckets.open += a.delta
  }
  meetings = Math.max(0, meetings)
  buckets.open = Math.max(0, buckets.open)
  return { dials: total, calls: reached, meetings, buckets, success: ratio(meetings, reached) }
}

function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`
}

function prevMonthStart(iso: string): string {
  const y = Number(iso.slice(0, 4))
  const m = Number(iso.slice(5, 7))
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`
}

/**
 * Dnes, tento týden, tento měsíc a stejně dlouhý úsek předtím (do stejné
 * hodiny), ať ráno nesrovnává rozjetý den s celým včerejškem.
 */
export function scoreCards(input: {
  calls: HourCallRow[]
  leads: HourLeadRow[]
  days: Map<string, ProgressDay>
  goal: number
  now: Date
  adjustments?: ColdAdjustment[]
}): ColdScoreCard[] {
  const { calls, leads, days, goal, now } = input
  const adj = input.adjustments ?? []
  const today = pragueToday(now)
  const elapsed = (start: Date) => now.getTime() - start.getTime()
  const card = (key: ColdScoreKey, startIso: string, prevIso: string): ColdScoreCard => {
    const start = pragueToUtc(startIso, 0)
    const prev = pragueToUtc(prevIso, 0)
    const prevEnd = new Date(Math.min(prev.getTime() + elapsed(start), start.getTime()))
    let goalDays: Ratio | null = null
    if (key !== 'day') {
      let n = 0
      let of = 0
      for (let d = startIso; d <= today; d = addDays(d, 1)) {
        const met = goalMet(days.get(d), goal)
        if (met) n++
        // Dnešek do jmenovatele, až když je splněný; víkend jen se splněným cílem.
        if (met || (isWorkday(d) && d !== today)) of++
      }
      goalDays = ratio(n, of)
    }
    return {
      key,
      current: scoreBetween(calls, leads, start, now, adj),
      previous: scoreBetween(calls, leads, prev, prevEnd, adj),
      goalDays,
    }
  }
  const week = weekStartOf(today)
  const month = monthStart(today)
  return [card('day', today, addDays(today, -1)), card('week', week, addDays(week, -7)), card('month', month, prevMonthStart(today))]
}

/** Změna proti minulému úseku: kladná = lepší. */
export const scoreDelta = (cur: number, prev: number): number => cur - prev

// ── Rekordy ──────────────────────────────────────────────────────────────────

export type DayRecord = { date: string; value: number }
export type ColdRecords = {
  bestDayCalls: DayRecord | null
  bestDayMeetings: DayRecord | null
  bestWeekMeetings: { week: string; value: number } | null
  longestStreak: number
  /** Nejlepší úspěšnost dne s aspoň `bestDayMinReached` dovolanými. */
  bestSuccessDay: { date: string; success: Ratio } | null
}

/** Rekordy ze dnů (bez prázdných). `longest` dodá volající (série potřebuje i dnešek). */
export function records(days: ProgressDay[], longest: number): ColdRecords {
  let bestDayCalls: DayRecord | null = null
  let bestDayMeetings: DayRecord | null = null
  let bestSuccessDay: ColdRecords['bestSuccessDay'] = null
  const weeks = new Map<string, number>()
  for (const d of days) {
    if (d.calls > 0 && (!bestDayCalls || d.calls > bestDayCalls.value)) bestDayCalls = { date: d.date, value: d.calls }
    if (d.meetings > 0 && (!bestDayMeetings || d.meetings > bestDayMeetings.value)) bestDayMeetings = { date: d.date, value: d.meetings }
    if (d.meetings > 0) {
      const w = weekStartOf(d.date)
      weeks.set(w, (weeks.get(w) ?? 0) + d.meetings)
    }
    if (d.calls >= PROGRESS.bestDayMinReached) {
      const s = ratio(d.meetings, d.calls)
      // a/b > c/d  ⇔  a·d > c·b (celá čísla, bez zaokrouhlení)
      if (!bestSuccessDay || s.n * bestSuccessDay.success.of > bestSuccessDay.success.n * s.of) bestSuccessDay = { date: d.date, success: s }
    }
  }
  let bestWeekMeetings: ColdRecords['bestWeekMeetings'] = null
  for (const [week, value] of [...weeks].sort(([a], [b]) => a.localeCompare(b))) {
    if (!bestWeekMeetings || value > bestWeekMeetings.value) bestWeekMeetings = { week, value }
  }
  return { bestDayCalls, bestDayMeetings, bestWeekMeetings, longestStreak: longest, bestSuccessDay }
}

// ── Milníky ──────────────────────────────────────────────────────────────────

export type MilestoneKind = 'calls' | 'meetings' | 'clients' | 'streak' | 'dayCalls'

export const COLD_MILESTONES: readonly { key: string; kind: MilestoneKind; target: number; label: string }[] = [
  { key: 'meetings-1', kind: 'meetings', target: 1, label: 'První schůzka' },
  { key: 'calls-100', kind: 'calls', target: 100, label: '100 hovorů' },
  { key: 'streak-5', kind: 'streak', target: 5, label: '5 dní v řadě' },
  { key: 'meetings-10', kind: 'meetings', target: 10, label: '10 schůzek' },
  { key: 'day-50', kind: 'dayCalls', target: 50, label: '50 hovorů za den' },
  { key: 'clients-1', kind: 'clients', target: 1, label: 'První klient' },
  { key: 'calls-500', kind: 'calls', target: 500, label: '500 hovorů' },
  { key: 'streak-10', kind: 'streak', target: 10, label: '10 dní v řadě' },
  { key: 'meetings-25', kind: 'meetings', target: 25, label: '25 schůzek' },
  { key: 'calls-1000', kind: 'calls', target: 1000, label: '1 000 hovorů' },
  { key: 'day-100', kind: 'dayCalls', target: 100, label: '100 hovorů za den' },
  { key: 'streak-20', kind: 'streak', target: 20, label: '20 dní v řadě' },
  { key: 'meetings-50', kind: 'meetings', target: 50, label: '50 schůzek' },
  { key: 'clients-10', kind: 'clients', target: 10, label: '10 klientů' },
  { key: 'meetings-100', kind: 'meetings', target: 100, label: '100 schůzek' },
  { key: 'calls-5000', kind: 'calls', target: 5000, label: '5 000 hovorů' },
]

export type ColdMilestone = { key: string; kind: MilestoneKind; label: string; achievedAt: string | null; progress: Ratio }

/** Milníky odvozené z historie: kdy padly a kolik chybí do dalších. */
export function milestones(days: Map<string, ProgressDay>, today: string, goal: number): ColdMilestone[] {
  const dates = [...days.keys()].sort()
  const value: Record<MilestoneKind, number> = { calls: 0, meetings: 0, clients: 0, streak: 0, dayCalls: 0 }
  const achieved = new Map<string, string>()
  let run = 0
  const first = dates[0]
  if (first) {
    for (let d = first; d <= today; d = addDays(d, 1)) {
      const day = days.get(d)
      if (day) {
        value.calls += day.calls
        value.meetings += day.meetings
        value.clients += day.won
        value.dayCalls = Math.max(value.dayCalls, day.calls)
      }
      if (goalMet(day, goal)) run++
      else if (isWorkday(d) && d !== today) run = 0
      value.streak = Math.max(value.streak, run)
      for (const m of COLD_MILESTONES) if (!achieved.has(m.key) && value[m.kind] >= m.target) achieved.set(m.key, d)
    }
  }
  return COLD_MILESTONES.map((m) => ({
    key: m.key,
    kind: m.kind,
    label: m.label,
    achievedAt: achieved.get(m.key) ?? null,
    progress: ratio(Math.min(value[m.kind], m.target), m.target),
  }))
}

/** Nejbližší nesplněný milník: největší podíl, při shodě menší cíl. */
export function nextMilestone(list: ColdMilestone[]): ColdMilestone | null {
  let best: ColdMilestone | null = null
  for (const m of list) {
    if (m.achievedAt) continue
    if (!best) {
      best = m
      continue
    }
    const a = m.progress.n * best.progress.of
    const b = best.progress.n * m.progress.of
    if (a > b || (a === b && m.progress.of < best.progress.of)) best = m
  }
  return best
}

// ── Měsíce, kalendář, graf ───────────────────────────────────────────────────

export type ColdMonth = {
  month: string
  activeDays: number
  /** Zvednuté hovory. */
  calls: number
  dials: number
  /** Průměr zvednutých hovorů na den volání. */
  perDay: number | null
  goalDays: number
  meetings: number
  held: number
  won: number
  buckets: Record<ColdBucket, number>
  success: Ratio
}

export function monthTable(days: ProgressDay[], goal: number, limit: number = PROGRESS.monthsShown): ColdMonth[] {
  const byMonth = new Map<string, ColdMonth>()
  for (const d of days) {
    const key = d.date.slice(0, 7)
    let m = byMonth.get(key)
    if (!m) {
      m = { month: key, activeDays: 0, calls: 0, dials: 0, perDay: null, goalDays: 0, meetings: 0, held: 0, won: 0, buckets: zeroBuckets(), success: ratio(0, 0) }
      byMonth.set(key, m)
    }
    if (d.dials > 0) m.activeDays++
    if (goalMet(d, goal)) m.goalDays++
    m.calls += d.calls
    m.dials += d.dials
    m.meetings += d.meetings
    m.held += d.held
    m.won += d.won
    for (const b of COLD_BUCKETS) m.buckets[b] += d.buckets[b]
  }
  return [...byMonth.values()]
    .map((m) => ({ ...m, perDay: m.activeDays ? m.calls / m.activeDays : null, success: ratio(m.meetings, m.calls) }))
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, limit)
}

export type CalendarCell = { date: string; calls: number; meetings: number; goalMet: boolean; future: boolean }
export type CalendarWeek = { week: string; cells: CalendarCell[] }

/** Posledních `weeks` týdnů od pondělí, dny po dnešku označené `future`. */
export function calendarWeeks(days: Map<string, ProgressDay>, today: string, goal: number, weeks: number = PROGRESS.calendarWeeks): CalendarWeek[] {
  const lastWeek = weekStartOf(today)
  const out: CalendarWeek[] = []
  for (let i = weeks - 1; i >= 0; i--) {
    const week = addDays(lastWeek, -7 * i)
    const cells: CalendarCell[] = []
    for (let j = 0; j < 7; j++) {
      const date = addDays(week, j)
      const d = days.get(date)
      cells.push({ date, calls: d?.calls ?? 0, meetings: d?.meetings ?? 0, goalMet: goalMet(d, goal), future: date > today })
    }
    out.push({ week, cells })
  }
  return out
}

// ── Odhad do další schůzky ───────────────────────────────────────────────────

export type MeetingEstimate = { perMeeting: number; remaining: number; meetings: number }

/**
 * „Podle průměru přijde schůzka zhruba za N hovorů": hovory na schůzku za
 * posledních 30 dní minus hovory od poslední schůzky. Z méně než tří schůzek
 * se neodhaduje. Hodinová přesnost stačí, je to odhad.
 */
export function nextMeetingEstimate(calls: HourCallRow[], leads: HourLeadRow[], now: Date): MeetingEstimate | null {
  const from = now.getTime() - PROGRESS.estimateWindowDays * 86_400_000
  let windowCalls = 0
  let meetings = 0
  let lastBooked = -Infinity
  for (const r of leads) {
    const t = new Date(r.hour).getTime()
    if (r.n > 0) lastBooked = Math.max(lastBooked, t)
    if (t >= from && t <= now.getTime()) meetings += r.n
  }
  for (const r of calls) {
    if (!isReached(r.outcome)) continue
    const t = new Date(r.hour).getTime()
    if (t >= from && t <= now.getTime()) windowCalls += r.n
  }
  if (meetings < PROGRESS.estimateMinMeetings) return null
  let since = 0
  for (const r of calls) if (isReached(r.outcome) && new Date(r.hour).getTime() > lastBooked) since += r.n
  const perMeeting = windowCalls / meetings
  return { perMeeting, remaining: Math.max(1, Math.round(perMeeting - since)), meetings }
}

// ── Souhrn pro volací režim, Dnes a oslavy ───────────────────────────────────

export type ColdProgressSnapshot = {
  today: string
  goal: number
  /** Dnešní zvednuté hovory (z nich je cíl). */
  calls: number
  /** Dnešní vytočení včetně nezvednutých. */
  dials: number
  meetings: number
  buckets: Record<ColdBucket, number>
  /** Série včetně dneška, pokud je cíl dnes splněný. */
  streak: number
  /** Nejvíc zvednutých hovorů za den před dneškem (0 = žádný předchozí den). */
  dayRecord: number
  totalCalls: number
  totalMeetings: number
  estimate: MeetingEstimate | null
}

export function snapshotOf(days: Map<string, ProgressDay>, estimate: MeetingEstimate | null, goal: number, now: Date): ColdProgressSnapshot {
  const today = pragueToday(now)
  const d = days.get(today) ?? emptyDay(today)
  let dayRecord = 0
  let totalCalls = 0
  let totalMeetings = 0
  for (const x of days.values()) {
    totalCalls += x.calls
    totalMeetings += x.meetings
    if (x.date < today) dayRecord = Math.max(dayRecord, x.calls)
  }
  return {
    today,
    goal,
    calls: d.calls,
    dials: d.dials,
    meetings: d.meetings,
    buckets: { ...d.buckets },
    streak: currentStreak(days, today, goal),
    dayRecord,
    totalCalls,
    totalMeetings,
    estimate,
  }
}

/** Souhrn každého aktivního volajícího (volací režim si vybere svého) a všech dohromady. */
export type ColdSnapshots = { all: ColdProgressSnapshot; byCaller: Record<string, ColdProgressSnapshot> }

export type ColdCelebration = { kind: 'meeting' | 'milestone' | 'record' | 'goal'; title: string; description?: string }

const crossed = (before: number, after: number, target: number) => before < target && after >= target

/**
 * Co oslavit po změně souhrnu (nejvýš jedna věc). Jen když čísla rostou
 * a jde o týž den; „Zpět" ani nový den nic neslaví.
 */
export function celebrationFor(before: ColdProgressSnapshot, after: ColdProgressSnapshot): ColdCelebration | null {
  if (before.today !== after.today) return null
  if (after.meetings > before.meetings) {
    return {
      kind: 'meeting',
      title: after.meetings === 1 ? 'Schůzka domluvená. První dnes.' : `Schůzka domluvená. Dnes už ${after.meetings}.`,
      description: 'Přesně kvůli tomu se volá.',
    }
  }
  if (after.calls <= before.calls) return null
  for (const m of COLD_MILESTONES) {
    if (m.kind === 'calls' && crossed(before.totalCalls, after.totalCalls, m.target)) {
      return { kind: 'milestone', title: `Milník: ${m.label} celkem.` }
    }
  }
  if (before.dayRecord > 0 && crossed(before.calls, after.calls, before.dayRecord + 1)) {
    return { kind: 'record', title: `Nový rekord: ${after.calls} hovorů za den.` }
  }
  const g = after.goal
  if (crossed(before.calls, after.calls, g)) {
    return {
      kind: 'goal',
      title: `Dnešní cíl je splněný: ${g} hovorů.`,
      description: after.streak > 1 ? `${plural(after.streak, ['den', 'dny', 'dní'])} v řadě. Každý další hovor je navíc.` : 'Každý další hovor je navíc.',
    }
  }
  if (crossed(before.calls, after.calls, g * 2)) return { kind: 'goal', title: `Dvojnásobek cíle: ${after.calls} hovorů.` }
  if (crossed(before.calls, after.calls, Math.ceil(g * 1.5))) return { kind: 'goal', title: `O polovinu víc než cíl: ${after.calls} hovorů.` }
  return null
}

// ── Celý výkon pro Přehled ───────────────────────────────────────────────────

export type ColdProgress = {
  goal: number
  today: string
  snapshot: ColdProgressSnapshot
  scores: ColdScoreCard[]
  records: ColdRecords
  milestones: ColdMilestone[]
  next: ColdMilestone | null
  months: ColdMonth[]
  calendar: CalendarWeek[]
  /** Posledních 30 dní včetně dneška. */
  chart: ProgressDay[]
  /** Rozpad výsledků za období Přehledu. */
  outcomes: Record<ColdOutcome, number>
  outcomeCalls: number
  /** Pracovní dny se splněným cílem za posledních 10 pracovních dní (bez dneška). */
  recentGoalDays: Ratio
  /** Vytočení a nedovolané za posledních 7 dní. */
  lastWeek: { dials: number; unreached: number }
}

export function coldProgress(input: ProgressInput): ColdProgress {
  const { goal, now, filter } = input
  const today = pragueToday(now)
  const adjustments = (input.adjustments ?? []).filter((a) => adjustmentPasses(a, filter))
  const days = aggregateDays(input.callDays, input.leadDays, filter, adjustments)
  const calls = input.callHours.filter((r) => passes(r, filter))
  const leads = input.leadHours.filter((r) => passes(r, filter))
  const estimate = nextMeetingEstimate(calls, leads, now)
  const sorted = [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
  const longest = longestStreak(days, today, goal)
  const list = milestones(days, today, goal)

  const fromDate = input.from ? pragueParts(input.from).date : null
  const outcomes = zeroOutcomes()
  let outcomeCalls = 0
  for (const d of sorted) {
    if (fromDate && d.date < fromDate) continue
    for (const o of COLD_OUTCOMES) outcomes[o] += d.outcomes[o]
    outcomeCalls += d.dials
  }

  let n = 0
  let of = 0
  for (let d = addDays(today, -1); of < PROGRESS.goalLookbackWorkdays && sorted.length && d >= sorted[0].date; d = addDays(d, -1)) {
    if (!isWorkday(d)) continue
    of++
    if (goalMet(days.get(d), goal)) n++
  }

  const lastWeek = { dials: 0, unreached: 0 }
  const weekFrom = addDays(today, -6)
  for (const d of sorted) {
    if (d.date < weekFrom || d.date > today) continue
    lastWeek.dials += d.dials
    lastWeek.unreached += d.buckets.unreached
  }

  return {
    goal,
    today,
    snapshot: snapshotOf(days, estimate, goal, now),
    scores: scoreCards({ calls, leads, days, goal, now, adjustments }),
    records: records(sorted, longest),
    milestones: list,
    next: nextMilestone(list),
    months: monthTable(sorted, goal),
    calendar: calendarWeeks(days, today, goal),
    chart: fillDays(days, addDays(today, -(PROGRESS.chartDays - 1)), today),
    outcomes,
    outcomeCalls,
    recentGoalDays: ratio(n, of),
    lastWeek,
  }
}

/** Jen souhrn pro volací režim a Dnes (bez tabulek Přehledu). */
export function coldSnapshot(input: Omit<ProgressInput, 'from'>): ColdProgressSnapshot {
  const days = aggregateDays(input.callDays, input.leadDays, input.filter, input.adjustments ?? [])
  const calls = input.callHours.filter((r) => passes(r, input.filter))
  const leads = input.leadHours.filter((r) => passes(r, input.filter))
  return snapshotOf(days, nextMeetingEstimate(calls, leads, input.now), input.goal, input.now)
}
