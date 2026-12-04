import { cn } from '@/lib/utils'

/**
 * Dlaždice s jedním číslem a Pruh poměru (převzaté z AI asistenta › Přehled,
 * R-120; sdílí je cold calling, R-179). Bez knihovny grafů, jen Dílky:
 * číslo monospace, barva jen u silného kroku (R-103).
 */

export function Stat({ label, value, hint }: { label: string; value: string | number; hint?: React.ReactNode }) {
  return (
    <div className="rounded-chip border border-navy-100 bg-surface px-4 py-3">
      <p className="text-xs text-quiet">{label}</p>
      <p className="mt-1 font-num text-xl font-semibold text-ink">{value}</p>
      {hint && <p className="text-xs text-quiet">{hint}</p>}
    </div>
  )
}

export function Bar({ value, max, strong }: { value: number; max: number; strong?: boolean }) {
  const w = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100)) : 0
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-navy-50" aria-hidden="true">
      <div className={cn('h-full rounded-full', strong ? 'bg-navy-700' : 'bg-navy-300')} style={{ width: `${w}%` }} />
    </div>
  )
}
