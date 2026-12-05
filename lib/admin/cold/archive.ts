import { q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import {
  COLD_HOURS,
  NO_KEY,
  funnel,
  segmentLabels,
  segmentMark,
  sortSegments,
  totalsFromCounts,
  type ColdCounts,
  type ColdHeatmap,
  type ColdMetrics,
  type ColdSegment,
  type HeatCell,
  type MetricsFilter,
  type MetricsInput,
} from '@/lib/admin/cold/metrics'

/**
 * Souhrn smazaných firem (R-179, migrace 167, plán oddíl 10). Retence a výmaz
 * na žádost firmu smažou i s hovory; její čísla předtím přičtou do
 * `cold_stats_monthly`. Tady se ten souhrn přičte k Přehledu.
 *
 * Retence maže až 12 měsíců po posledním hovoru, takže souhrn patří jen do
 * období „Vše". Výmaz na žádost může smazat i čerstvou firmu; její hovory pak
 * v kratších obdobích chybí (měsíc v souhrnu na den a týden nestačí), za „Vše"
 * sedí. Vývoj po týdnech ukazuje posledních 26 týdnů a souhrn nebere.
 *
 * Firma je v souhrnu jednou, u oboru, vlastníka a seznamu firmy. Hovory u oboru
 * a volajícího z doby hovoru. Proto se u segmentu volajícího firmy smazaných
 * firem počítají podle vlastníka, ne podle toho, kdo jí volal.
 */

export type ColdArchiveRow = {
  kind: 'calls' | 'firms'
  industryKey: string | null
  callerId: string | null
  listId: string | null
  weekday: number | null
  hour: number | null
  calls: number
  reached: number
  firms: number
  reachedFirms: number
  warmFirms: number
  meetings: number
  held: number
  noShow: number
  cancelled: number
}

/** Souhrn sečtený po rozměrech, které Přehled potřebuje (měsíc ne). */
export function archiveQuery(): AdminQuery {
  return q`SELECT kind, industry_key, caller_id, list_id, weekday, hour,
                  sum(calls)::int AS calls, sum(reached)::int AS reached, sum(firms)::int AS firms,
                  sum(reached_firms)::int AS reached_firms, sum(warm_firms)::int AS warm_firms,
                  sum(meetings)::int AS meetings, sum(held)::int AS held, sum(no_show)::int AS no_show,
                  sum(cancelled)::int AS cancelled
             FROM cold_stats_monthly
            GROUP BY kind, industry_key, caller_id, list_id, weekday, hour`
}

const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v) || 0)
const small = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

export function mapArchiveRows(rows: AdminRow[]): ColdArchiveRow[] {
  return rows.flatMap((r) =>
    r.kind === 'calls' || r.kind === 'firms'
      ? [
          {
            kind: r.kind,
            industryKey: str(r.industry_key),
            callerId: str(r.caller_id),
            listId: str(r.list_id),
            weekday: small(r.weekday),
            hour: small(r.hour),
            calls: num(r.calls),
            reached: num(r.reached),
            firms: num(r.firms),
            reachedFirms: num(r.reached_firms),
            warmFirms: num(r.warm_firms),
            meetings: num(r.meetings),
            held: num(r.held),
            noShow: num(r.no_show),
            cancelled: num(r.cancelled),
          },
        ]
      : [],
  )
}

const ZERO: ColdCounts = {
  calls: 0,
  firms: 0,
  reachedCalls: 0,
  reachedFirms: 0,
  warmFirms: 0,
  meetings: 0,
  held: 0,
  noShow: 0,
  cancelled: 0,
  clients: 0,
  clientsValue: 0,
}

/** Počty jednoho řádku souhrnu ve tvaru `ColdCounts` (smazaná firma klient není). */
function countsOf(r: ColdArchiveRow): ColdCounts {
  return {
    ...ZERO,
    calls: r.calls,
    reachedCalls: r.reached,
    firms: r.firms,
    reachedFirms: r.reachedFirms,
    warmFirms: r.warmFirms,
    meetings: r.meetings,
    held: r.held,
    noShow: r.noShow,
    cancelled: r.cancelled,
  }
}

function add(a: ColdCounts, b: ColdCounts): ColdCounts {
  return {
    calls: a.calls + b.calls,
    firms: a.firms + b.firms,
    reachedCalls: a.reachedCalls + b.reachedCalls,
    reachedFirms: a.reachedFirms + b.reachedFirms,
    warmFirms: a.warmFirms + b.warmFirms,
    meetings: a.meetings + b.meetings,
    held: a.held + b.held,
    noShow: a.noShow + b.noShow,
    cancelled: a.cancelled + b.cancelled,
    clients: a.clients + b.clients,
    clientsValue: a.clientsValue + b.clientsValue,
  }
}

const countsFromTotals = (t: ColdCounts): ColdCounts => ({
  calls: t.calls,
  firms: t.firms,
  reachedCalls: t.reachedCalls,
  reachedFirms: t.reachedFirms,
  warmFirms: t.warmFirms,
  meetings: t.meetings,
  held: t.held,
  noShow: t.noShow,
  cancelled: t.cancelled,
  clients: t.clients,
  clientsValue: t.clientsValue,
})

function mergeSegments(
  current: ColdSegment[],
  rows: ColdArchiveRow[],
  keyOf: (r: ColdArchiveRow) => string,
  label: (key: string) => string,
  average: ColdCounts,
): ColdSegment[] {
  const byKey = new Map<string, { label: string; counts: ColdCounts }>()
  for (const s of current) byKey.set(s.key, { label: s.label, counts: countsFromTotals(s.totals) })
  for (const r of rows) {
    const key = keyOf(r)
    const prev = byKey.get(key) ?? { label: label(key), counts: ZERO }
    byKey.set(key, { label: prev.label, counts: add(prev.counts, countsOf(r)) })
  }
  const avg = totalsFromCounts(average).bookRate
  return sortSegments(
    [...byKey.entries()].map(([key, v]) => {
      const totals = totalsFromCounts(v.counts)
      return { key, label: v.label, totals, mark: segmentMark(totals, avg) }
    }),
  )
}

function mergeHeatmap(current: ColdHeatmap, rows: ColdArchiveRow[]): ColdHeatmap {
  const grid = new Map<string, HeatCell>()
  for (const row of current.rows) for (const c of row.cells) grid.set(`${row.weekday}:${c.hour}`, { ...c })
  const weekdays = new Set(current.rows.map((r) => r.weekday))
  let outside = current.outside
  const first = COLD_HOURS[0]
  const last = COLD_HOURS[COLD_HOURS.length - 1]
  for (const r of rows) {
    if (r.kind !== 'calls' || r.calls === 0 || r.weekday === null || r.hour === null) continue
    if (r.hour < first || r.hour > last) {
      outside += r.calls
      continue
    }
    weekdays.add(r.weekday)
    const key = `${r.weekday}:${r.hour}`
    const cell = grid.get(key) ?? { hour: r.hour, calls: 0, reached: 0 }
    grid.set(key, { hour: r.hour, calls: cell.calls + r.calls, reached: cell.reached + r.reached })
  }
  return {
    rows: [...weekdays]
      .sort((a, b) => a - b)
      .map((weekday) => ({ weekday, cells: COLD_HOURS.map((hour) => grid.get(`${weekday}:${hour}`) ?? { hour, calls: 0, reached: 0 }) })),
    outside,
  }
}

/**
 * Přehled se souhrnem smazaných firem. Filtr volajícího a seznamu platí stejně
 * jako u živých dat; obory se sjednotí přes `canon` jako u hovorů.
 */
export function withArchive(
  metrics: ColdMetrics,
  archive: ColdArchiveRow[],
  opts: { filter: MetricsFilter; labels: MetricsInput['labels']; canon?: (key: string | null) => string | null },
): ColdMetrics {
  const canon = opts.canon ?? ((k: string | null) => k)
  const rows = archive
    .filter((r) => (!opts.filter.caller || r.callerId === opts.filter.caller) && (!opts.filter.list || r.listId === opts.filter.list))
    .map((r) => ({ ...r, industryKey: canon(r.industryKey) }))
  if (rows.length === 0) return metrics

  const counts = rows.reduce((acc, r) => add(acc, countsOf(r)), countsFromTotals(metrics.totals))
  const totals = totalsFromCounts(counts)
  const labels = segmentLabels(opts.labels)
  return {
    ...metrics,
    totals,
    funnel: funnel(totals),
    industries: mergeSegments(metrics.industries, rows, (r) => r.industryKey ?? NO_KEY, labels.industry, counts),
    lists: mergeSegments(metrics.lists, rows, (r) => r.listId ?? NO_KEY, labels.list, counts),
    callers: mergeSegments(metrics.callers, rows, (r) => r.callerId ?? NO_KEY, labels.caller, counts),
    heatmap: mergeHeatmap(metrics.heatmap, rows),
  }
}
