import { pragueParts, pragueToUtc, pragueToday, weekStartOf } from '@/lib/ws/time'
import { funnel, NO_KEY, segmentLabels, segmentMark, sortSegments, totalsFromCounts, type ColdMetrics, type ColdSegment, type MetricsFilter, type MetricsInput } from '@/lib/admin/cold/metrics'

/**
 * Ruční úpravy čísel v cold callingu (migrace 173): přičíst nebo odečíst
 * domluvené schůzky a warm cally za den. Čisté funkce, smí je číst server
 * i prohlížeč. Úprava nemá seznam ani obor: s filtrem seznamu se nepočítá,
 * do oborů a seznamů se nepřičítá, do volajících ano.
 */

export const COLD_ADJUSTMENT_KINDS = ['meeting', 'warm'] as const
export type ColdAdjustmentKind = (typeof COLD_ADJUSTMENT_KINDS)[number]

export const COLD_ADJUSTMENT_LABELS: Record<ColdAdjustmentKind, { one: string; many: string }> = {
  meeting: { one: 'Domluvená schůzka', many: 'Domluvené schůzky' },
  warm: { one: 'Warm call', many: 'Warm cally' },
}

export const COLD_ADJUSTMENT_MAX = 100

export type ColdAdjustment = {
  id: string
  /** Pražský den YYYY-MM-DD. */
  day: string
  kind: ColdAdjustmentKind
  /** Kladný přičte, záporný odečte; nikdy 0. */
  delta: number
  callerId: string | null
  note: string | null
  createdAt: string
}

export const isColdAdjustmentKind = (v: unknown): v is ColdAdjustmentKind =>
  typeof v === 'string' && (COLD_ADJUSTMENT_KINDS as readonly string[]).includes(v)

/** Úprava projde filtrem Přehledu: volající sedí, seznam vybraný není. */
export const adjustmentPasses = (a: ColdAdjustment, f: MetricsFilter): boolean => !f.list && (!f.caller || a.callerId === f.caller)

/** Okamžik, ke kterému se úprava počítá: začátek jejího dne v Praze. */
export const adjustmentInstant = (a: ColdAdjustment): Date => pragueToUtc(a.day, 0)

/** Součty úprav ve výběru a v období (dny od `from` do dneška včetně). */
export function adjustmentSums(
  list: ColdAdjustment[],
  opts: { from: Date | null; now: Date; filter: MetricsFilter },
): { meetings: number; warm: number; rows: ColdAdjustment[] } {
  const fromDay = opts.from ? pragueParts(opts.from).date : null
  const today = pragueToday(opts.now)
  const rows = list.filter((a) => adjustmentPasses(a, opts.filter) && (!fromDay || a.day >= fromDay) && a.day <= today)
  let meetings = 0
  let warm = 0
  for (const a of rows) {
    if (a.kind === 'meeting') meetings += a.delta
    else warm += a.delta
  }
  return { meetings, warm, rows }
}

const nonNeg = (n: number) => Math.max(0, n)

/** Přehled s ručními úpravami: souhrn, trychtýř, volající a týdny. */
export function withAdjustments(
  metrics: ColdMetrics,
  list: ColdAdjustment[],
  opts: { from: Date | null; now: Date; filter: MetricsFilter; labels: MetricsInput['labels'] },
): ColdMetrics {
  const { meetings, warm, rows } = adjustmentSums(list, opts)
  if (rows.length === 0) return metrics

  const totals = totalsFromCounts({
    ...metrics.totals,
    meetings: nonNeg(metrics.totals.meetings + meetings),
    warmFirms: nonNeg(metrics.totals.warmFirms + warm),
  })
  const avg = totals.bookRate

  // Volající: přičíst k jeho řádku (bez volajícího k „bez volajícího").
  const byCaller = new Map<string, { meetings: number; warm: number }>()
  for (const a of rows) {
    const key = a.callerId ?? NO_KEY
    const s = byCaller.get(key) ?? { meetings: 0, warm: 0 }
    if (a.kind === 'meeting') s.meetings += a.delta
    else s.warm += a.delta
    byCaller.set(key, s)
  }
  const callerLabel = segmentLabels(opts.labels).caller
  const callers: ColdSegment[] = metrics.callers.map((s) => {
    const add = byCaller.get(s.key)
    if (!add) return s
    byCaller.delete(s.key)
    const t = totalsFromCounts({ ...s.totals, meetings: nonNeg(s.totals.meetings + add.meetings), warmFirms: nonNeg(s.totals.warmFirms + add.warm) })
    return { ...s, totals: t, mark: segmentMark(t, avg) }
  })
  for (const [key, add] of byCaller) {
    const t = totalsFromCounts({
      calls: 0,
      firms: 0,
      reachedCalls: 0,
      reachedFirms: 0,
      warmFirms: nonNeg(add.warm),
      meetings: nonNeg(add.meetings),
      held: 0,
      noShow: 0,
      cancelled: 0,
      clients: 0,
      clientsValue: 0,
    })
    if (t.meetings === 0 && t.warmFirms === 0) continue
    callers.push({ key, label: callerLabel(key), totals: t, mark: segmentMark(t, avg) })
  }

  // Týdny: schůzky do týdne svého dne (jen týdny, které graf ukazuje).
  const weekAdd = new Map<string, number>()
  for (const a of rows) if (a.kind === 'meeting') weekAdd.set(weekStartOf(a.day), (weekAdd.get(weekStartOf(a.day)) ?? 0) + a.delta)
  const weeks = metrics.weeks.map((w) => (weekAdd.has(w.week) ? { ...w, meetings: nonNeg(w.meetings + (weekAdd.get(w.week) ?? 0)) } : w))

  return { ...metrics, totals, funnel: funnel(totals), callers: sortSegments(callers), weeks }
}
