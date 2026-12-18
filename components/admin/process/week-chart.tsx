import { cn } from '@/lib/utils'
import { weekLabel, weekRange, type WeekTotal } from '@/lib/process/board'
import { formatHours } from '@/lib/process/time'

/**
 * Hodiny po týdnech (Práce › Proces, KP20). Jedna řada, jedna barva;
 * tmavší je jen tento týden (R-103). Hodnota při najetí, celý průběh
 * v popisku pro čtečky. Bez knihovny grafů.
 */
export function WeekChart({ weeks }: { weeks: WeekTotal[] }) {
  const max = Math.max(...weeks.map((w) => w.minutes), 60)
  const peak = Math.max(...weeks.map((w) => w.minutes))
  const lastIndex = weeks.length - 1
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-xs text-quiet">
        <span>Posledních {weeks.length} týdnů</span>
        {peak > 0 && <span className="font-num">nejvíc {formatHours(peak)}</span>}
      </div>
      <div className="relative h-36 border-b border-navy-100">
        <div className="flex h-full items-end gap-1.5" aria-hidden="true">
          {weeks.map((w, i) => {
            const current = i === lastIndex
            return (
              <div key={w.week} title={`${weekRange(w.week)}: ${formatHours(w.minutes)}`} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end">
                {current && w.minutes > 0 && (
                  <span className="mb-1 text-center font-num text-xs font-semibold text-ink">{formatHours(w.minutes)}</span>
                )}
                {w.minutes === 0 ? (
                  <span className="h-0.5 rounded-full bg-navy-100 dark:bg-navy-800" />
                ) : (
                  <span
                    className={cn(
                      'w-full origin-bottom rounded-t-[4px] motion-safe:animate-zq-grow',
                      current ? 'bg-navy-700 dark:bg-navy-300' : 'bg-navy-300 group-hover:bg-navy-500 dark:bg-navy-600 dark:group-hover:bg-navy-500',
                    )}
                    style={{ height: `${Math.max(2, (w.minutes / max) * 100)}%` }}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex gap-1.5" aria-hidden="true">
        {weeks.map((w, i) => (
          <span key={w.week} className="min-w-0 flex-1 truncate text-center font-num text-xs text-quiet">
            {i === lastIndex ? 'teď' : i % 3 === 2 ? weekLabel(w.week) : ''}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">
        Odpracované hodiny po týdnech: {weeks.map((w) => `${weekRange(w.week)} ${formatHours(w.minutes)}`).join('; ')}.
      </figcaption>
    </figure>
  )
}
