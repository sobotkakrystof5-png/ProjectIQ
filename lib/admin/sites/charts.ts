import type { PageSpeedScore } from './checks'

/**
 * Čísla pro grafy v detailu webu (R-212, SW03). Čisté funkce bez databáze:
 * dostupnost po pražských dnech z kontrol a PageSpeed po týdnech.
 */

export type UptimeDayRow = { day: string; total: number; ok: number }
export type UptimeDay = UptimeDayRow & { pct: number | null }
export type UptimeSeries = { days: UptimeDay[]; pct: number | null; total: number; failed: number }

/** Dostupnost v % na dvě desetinná místa; bez kontrol `null`. */
export function uptimePct(total: number, ok: number): number | null {
  if (!(total > 0)) return null
  const clamped = Math.min(Math.max(ok, 0), total)
  return Math.floor((clamped / total) * 10_000) / 100
}

function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

/** Posledních `days` dní končících dneškem, den bez kontrol má `pct: null`. */
export function uptimeSeries(rows: UptimeDayRow[], today: string, days: number): UptimeSeries {
  const byDay = new Map(rows.map((r) => [r.day, r]))
  const out: UptimeDay[] = []
  let total = 0
  let ok = 0
  for (let i = days - 1; i >= 0; i--) {
    const day = shiftDay(today, -i)
    const r = byDay.get(day)
    const t = Math.max(0, Number(r?.total ?? 0))
    const o = Math.min(t, Math.max(0, Number(r?.ok ?? 0)))
    total += t
    ok += o
    out.push({ day, total: t, ok: o, pct: uptimePct(t, o) })
  }
  return { days: out, pct: uptimePct(total, ok), total, failed: total - ok }
}

/** „99,85 %", „100 %". */
export function formatPct(pct: number | null): string {
  if (pct === null) return '—'
  return `${pct.toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} %`
}

export type PageSpeedPoint = { at: string; mobile: number | null; desktop: number | null }

/** Řádky kontrol PageSpeed → body grafu (nejstarší první, jen s aspoň jedním skóre). */
export function pagespeedPoints(rows: { at: string; detail: unknown }[]): PageSpeedPoint[] {
  const score = (v: unknown): number | null => {
    const s = (v as PageSpeedScore | null | undefined)?.score
    return typeof s === 'number' && s >= 0 && s <= 100 ? s : null
  }
  return rows
    .map((r) => {
      const d = (r.detail ?? {}) as { mobile?: unknown; desktop?: unknown }
      return { at: r.at, mobile: score(d.mobile), desktop: score(d.desktop) }
    })
    .filter((p) => p.mobile !== null || p.desktop !== null)
    .sort((a, b) => a.at.localeCompare(b.at))
}

/** Hodnocení skóre jako v PageSpeed: 90+ dobré, 50–89 průměrné, jinak slabé. */
export function scoreLevel(score: number | null): 'good' | 'mid' | 'poor' | null {
  if (score === null) return null
  return score >= 90 ? 'good' : score >= 50 ? 'mid' : 'poor'
}
