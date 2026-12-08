import { Bar } from '@/components/admin/stats/stat'
import { cn } from '@/lib/utils'

/**
 * Denní cíl jako řada dílků (R-184): jeden dílek = jeden hovor, motiv 2×2
 * dílků z loga. Plní se zleva, schůzky jsou tmavší. Nad cílem se řada už
 * neprodlužuje, přibude „+N navíc". Cíl nad 60 hovorů by byl nečitelný,
 * tam je obyčejný pruh. Čtečka dostane jednu větu, dílky jsou jen pro oko.
 */

const MAX_TILES = 60

export function GoalTiles({ calls, goal, meetings, size = 'md' }: { calls: number; goal: number; meetings: number; size?: 'sm' | 'md' }) {
  const label = `${calls} z ${goal} hovorů${meetings ? `, z toho ${meetings} se schůzkou` : ''}`
  if (goal > MAX_TILES) {
    return (
      <div className="flex items-center gap-3" role="img" aria-label={label}>
        <Bar value={Math.min(calls, goal)} max={goal} strong={calls >= goal} />
      </div>
    )
  }
  const extra = Math.max(0, calls - goal)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5" role="img" aria-label={label}>
      <div className={cn('flex flex-wrap', size === 'sm' ? 'gap-[3px]' : 'gap-1')}>
        {Array.from({ length: goal }, (_, i) => {
          const filled = i < calls
          const meeting = i < meetings
          return (
            <span
              key={i}
              aria-hidden="true"
              className={cn(
                'rounded-[3px]',
                size === 'sm' ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5',
                meeting ? 'bg-navy-900 dark:bg-navy-50' : filled ? 'bg-navy-500' : 'bg-navy-100 dark:bg-navy-800',
                // Poslední přibylý dílek naskočí (vypne ho prefers-reduced-motion).
                filled && i === Math.min(calls, goal) - 1 && 'motion-safe:animate-zq-pop-in',
              )}
            />
          )
        })}
      </div>
      {extra > 0 && <span className="font-num text-xs font-semibold text-navy-700 dark:text-navy-200">+{extra} navíc</span>}
    </div>
  )
}
