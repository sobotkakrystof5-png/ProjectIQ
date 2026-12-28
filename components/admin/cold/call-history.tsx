'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { CallNote } from '@/components/admin/cold/call-note'
import { CallOutcomeFix } from '@/components/admin/cold/call-outcome'
import { COLD_OUTCOME_LABELS, formatColdDuration, formatColdWhen } from '@/lib/admin/cold/model'
import type { ColdCallRow } from '@/lib/admin/cold/queue'

/**
 * Minulé hovory s firmou: kdy, výsledek, kdo, poznámka (R-179, CC02). Z Historie
 * přijde `highlightId`: ten hovor je zvýrazněný a panel na něj sjede. S `editable`
 * jde poznámku k hovoru dopsat nebo opravit a opravit výsledek (jen statistika).
 */
export function CallHistory({
  calls,
  nowIso,
  className,
  highlightId,
  editable = false,
}: {
  calls: ColdCallRow[]
  nowIso: string
  className?: string
  highlightId?: string | null
  editable?: boolean
}) {
  const now = new Date(nowIso)
  const highlighted = useRef<HTMLLIElement>(null)
  useEffect(() => {
    highlighted.current?.scrollIntoView({ block: 'center' })
  }, [highlightId])

  if (calls.length === 0) return <p className={cn('text-sm text-quiet', className)}>Zatím žádný hovor.</p>
  return (
    <ol className={cn('flex flex-col gap-3', className)}>
      {calls.map((c) => {
        const active = c.id === highlightId
        return (
          <li
            key={c.id}
            ref={active ? highlighted : undefined}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'rounded-chip border px-3 py-2.5',
              active ? 'border-navy-700 bg-navy-50 dark:bg-navy-800' : 'border-navy-100',
            )}
          >
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-semibold text-ink">{COLD_OUTCOME_LABELS[c.outcome]}</span>
              {/* Warm Calls (R-219) skládají hovory z obou sekcí. Warm call ze studeného hovoru má původ už v názvu. */}
              {c.origin && c.outcome !== 'warm' && <span className="text-xs text-quiet">{c.origin === 'cold' ? 'cold call' : 'warm call'}</span>}
              <span className="font-num text-xs text-quiet">
                {formatColdWhen(c.calledAt, now)}
                {c.durationS !== null && c.durationS > 0 ? ` · ${formatColdDuration(c.durationS)}` : ''}
                {c.callerName ? ` · ${c.callerName}` : ''}
              </span>
              {active && <span className="font-num text-xs font-semibold text-navy-700 dark:text-navy-200">Tento hovor</span>}
            </p>
            <CallNote key={`${c.id}-${c.note ?? ''}`} callId={c.id} note={c.note} editable={editable} />
            {editable && <CallOutcomeFix key={`${c.id}-${c.outcome}`} callId={c.id} outcome={c.outcome} />}
          </li>
        )
      })}
    </ol>
  )
}
