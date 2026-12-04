import { cn } from '@/lib/utils'
import { COLD_OUTCOME_LABELS, formatColdDuration, formatColdWhen } from '@/lib/admin/cold/model'
import type { ColdCallRow } from '@/lib/admin/cold/queue'

/** Minulé hovory s firmou: kdy, výsledek, kdo, poznámka (R-179, CC02). */
export function CallHistory({ calls, nowIso, className }: { calls: ColdCallRow[]; nowIso: string; className?: string }) {
  const now = new Date(nowIso)
  if (calls.length === 0) return <p className={cn('text-sm text-quiet', className)}>Zatím žádný hovor.</p>
  return (
    <ol className={cn('flex flex-col gap-3', className)}>
      {calls.map((c) => (
        <li key={c.id} className="rounded-chip border border-navy-100 px-3 py-2.5">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold text-ink">{COLD_OUTCOME_LABELS[c.outcome]}</span>
            <span className="font-num text-xs text-quiet">
              {formatColdWhen(c.calledAt, now)}
              {c.durationS !== null && c.durationS > 0 ? ` · ${formatColdDuration(c.durationS)}` : ''}
              {c.callerName ? ` · ${c.callerName}` : ''}
            </span>
          </p>
          {c.note && <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{c.note}</p>}
        </li>
      ))}
    </ol>
  )
}
