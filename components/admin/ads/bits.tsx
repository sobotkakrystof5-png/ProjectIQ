import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { formatMoney } from '@/lib/money-currency'
import { adsStatusLabel, adsStatusTone, type AdsStatusTone } from '@/lib/admin/ads/model'
import { changePct, formatChange, formatPct, type AdsDaySeries } from '@/lib/admin/ads/metrics'
import { formatDayShort } from '@/lib/ws/time'

/** Drobnosti sekce Reklamy (R-205): štítek stavu, číslo se změnou, graf po dnech. */

const TONE_BADGE: Record<AdsStatusTone, 'confirmed' | 'neutral' | 'danger' | 'outline'> = {
  running: 'confirmed',
  paused: 'neutral',
  problem: 'danger',
  ended: 'outline',
}

export function AdsStatusBadge({ status, className }: { status: string | null; className?: string }) {
  return (
    <Badge variant={TONE_BADGE[adsStatusTone(status)]} className={cn('whitespace-nowrap', className)}>
      {adsStatusLabel(status)}
    </Badge>
  )
}

export const money = (v: number | null, currency: string): string => (v === null ? '—' : formatMoney(Math.round(v * 100) / 100, currency))

/** Dlaždice s číslem a změnou proti minulému období (bez barvy: změna sama není dobrá ani špatná, R-103). */
export function AdsStat({
  label,
  value,
  current,
  previous,
  note,
}: {
  label: string
  value: string
  current?: number | null
  previous?: number | null
  note?: string
}) {
  const change = current !== undefined && previous !== undefined ? formatChange(changePct(current ?? null, previous ?? null)) : null
  return (
    <div className="rounded-chip border border-navy-100 bg-surface px-4 py-3">
      <p className="text-xs text-quiet">{label}</p>
      <p className="mt-1 font-num text-xl font-semibold text-ink">{value}</p>
      {(change || note) && <p className="font-num text-xs text-quiet">{change ?? note}</p>}
    </div>
  )
}

/**
 * Útrata po dnech jako sloupce, den s leadem nese nad sloupcem dílek.
 * Dnešek je světlejší (neúplný den). Bez knihovny grafů, čtečce věta souhrnu.
 */
export function AdsDailyChart({
  series,
  currency,
  today,
  compact = false,
}: {
  series: AdsDaySeries[]
  currency: string
  today: string
  compact?: boolean
}) {
  const max = Math.max(0, ...series.map((d) => d.spend))
  const total = series.reduce((n, d) => n + d.spend, 0)
  const leads = series.reduce((n, d) => n + d.leads, 0)
  const best = series.reduce<AdsDaySeries | null>((b, d) => (d.spend > (b?.spend ?? 0) ? d : b), null)
  const height = compact ? 'h-20' : 'h-32'
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="sr-only">
        {`Útrata ${money(total, currency)} za ${series.length} dní, ${leads} leadů z Mety.`}
        {best ? ` Nejvíc ${money(best.spend, currency)} dne ${formatDayShort(best.day)}.` : ''}
      </figcaption>
      <div className={cn('flex items-end gap-[2px]', height)} aria-hidden="true">
        {series.map((d) => {
          const h = max > 0 ? Math.max(d.spend > 0 ? 3 : 0, Math.round((d.spend / max) * 100)) : 0
          return (
            <div
              key={d.day}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
              title={`${formatDayShort(d.day)}: ${money(d.spend, currency)}, ${d.leads} ${d.leads === 1 ? 'lead' : d.leads >= 2 && d.leads <= 4 ? 'leady' : 'leadů'}`}
            >
              {d.leads > 0 && <span className="size-1.5 shrink-0 rounded-[2px] bg-navy-700" />}
              <span className={cn('w-full rounded-t-[3px]', d.day === today ? 'bg-navy-200' : 'bg-navy-400')} style={{ height: `${h}%` }} />
            </div>
          )
        })}
      </div>
      <div className="flex justify-between font-num text-xs text-quiet" aria-hidden="true">
        <span>{series[0] ? formatDayShort(series[0].day) : ''}</span>
        <span>{series.at(-1) ? formatDayShort(series.at(-1)!.day) : ''}</span>
      </div>
      {!compact && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-quiet" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[2px] bg-navy-400" /> útrata za den
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 rounded-[2px] bg-navy-700" /> den s leadem
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[2px] bg-navy-200" /> dnešek (ještě neúplný)
          </span>
        </p>
      )}
    </figure>
  )
}

export { formatPct }
