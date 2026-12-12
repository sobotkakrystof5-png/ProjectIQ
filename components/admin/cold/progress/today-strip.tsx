import { Flame } from 'lucide-react'
import { GoalTiles } from '@/components/admin/cold/progress/goal-tiles'
import { COLD_BUCKET_LABELS, type ColdCelebration, type ColdProgressSnapshot } from '@/lib/admin/cold/progress'
import { plural } from '@/lib/ws/plural'
import { cn } from '@/lib/utils'

/**
 * Dnešní skóre (R-184): „18 z 30 hovorů" s dílky, Ano · Ne · Nedovoláno,
 * hovor = někdo to zvedl, nezvednutá vytočení jsou jen v řádku pod tím (R-192),
 * série a odhad do další schůzky. Sdílí ho volací režim a karta na Dnes.
 * Oslava (splněný cíl, schůzka, rekord) je věta pod tím, ne další toast:
 * toast po hovoru patří tlačítku Zpět.
 */

export const dniVRade = (n: number) => `${plural(n, ['den', 'dny', 'dní'])} v řadě`

export function TodayStrip({
  snapshot: s,
  celebration,
  compact = false,
}: {
  snapshot: ColdProgressSnapshot
  celebration?: ColdCelebration | null
  compact?: boolean
}) {
  const met = s.calls >= s.goal
  const left = Math.max(0, s.goal - s.calls)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-ink">
          <span className="font-semibold">Dnes</span>{' '}
          <span className="font-num text-lg font-semibold">{s.calls}</span>
          <span className="text-quiet">
            {' '}
            z {s.goal} {s.goal === 1 ? 'hovoru' : 'hovorů'}
          </span>
          <span className="text-quiet">{met ? ' · cíl splněný' : ` · zbývá ${left}`}</span>
        </p>
        {s.streak > 0 && (
          <p className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 dark:text-navy-200">
            <Flame size={16} strokeWidth={1.5} aria-hidden="true" />
            {dniVRade(s.streak)}
          </p>
        )}
      </div>
      <GoalTiles calls={s.calls} goal={s.goal} meetings={s.meetings} size={compact ? 'sm' : 'md'} />
      <p className="text-xs text-quiet">
        <span className="font-semibold text-ink">
          {COLD_BUCKET_LABELS.yes} {s.meetings}
        </span>
        {' · '}
        {COLD_BUCKET_LABELS.no} {s.buckets.no}
        {' · '}
        {COLD_BUCKET_LABELS.unreached} {s.buckets.unreached}
        {' · '}
        {COLD_BUCKET_LABELS.open} {s.buckets.open}
        {s.dials > s.calls && <> · vytočeno {s.dials}</>}
        {!compact && s.estimate && <> · schůzka zhruba za {plural(s.estimate.remaining, ['hovor', 'hovory', 'hovorů'])} (odhad)</>}
      </p>
      <p aria-live="polite" className="min-h-0 text-sm">
        {celebration && (
          <span
            key={celebration.title}
            className={cn(
              'inline-flex flex-wrap items-baseline gap-x-2 rounded-chip px-3 py-1.5 motion-safe:animate-zq-pop-in',
              celebration.kind === 'meeting' ? 'bg-navy-700 text-white' : 'bg-navy-50 text-ink dark:bg-navy-800 dark:text-white',
            )}
          >
            <span className="font-semibold">{celebration.title}</span>
            {celebration.description && <span className={celebration.kind === 'meeting' ? 'text-white/80' : 'text-quiet'}>{celebration.description}</span>}
          </span>
        )}
      </p>
    </div>
  )
}
