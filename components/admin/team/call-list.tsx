import Link from 'next/link'
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import type { AdminCall } from '@/lib/admin/team/calls'
import { formatRelativeDay } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Hovory lidí z týmu pro Kryštofa (R-214, TM07): kdo, kdy, kdo volal, co se
 * domluvilo a další krok s termínem (po termínu červeně). Jen ke čtení.
 */

const WHEN = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })

export function AdminCallList({
  calls,
  today,
  showMember = true,
  showProject = true,
}: {
  calls: AdminCall[]
  today: string
  showMember?: boolean
  showProject?: boolean
}) {
  if (calls.length === 0) return null
  return (
    <ul className="divide-y divide-navy-100">
      {calls.map((c) => {
        const overdue = c.nextOn !== null && !c.nextDoneAt && c.nextOn < today
        return (
          <li key={c.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1 text-quiet">
                {c.direction === 'out' ? (
                  <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <ArrowDownLeft size={14} strokeWidth={1.5} aria-hidden="true" />
                )}
                {c.direction === 'out' ? 'Volal(a) klientovi' : 'Volal klient'}
              </span>
              <time dateTime={c.calledAt} className="font-num text-xs text-quiet">
                {WHEN.format(new Date(c.calledAt))}
              </time>
              {c.minutes != null && c.minutes > 0 && <span className="text-xs text-quiet">{c.minutes} min</span>}
              {showMember && (
                <Link href={`/dashboard/tym/clovek/${c.memberId}`} className="font-semibold text-ink underline-offset-2 hover:underline">
                  {c.memberName}
                </Link>
              )}
              {showProject && (
                <Link href={`/dashboard/${c.projectId}`} className="min-w-0 truncate text-navy-700 underline-offset-2 hover:underline">
                  {c.projectName}
                </Link>
              )}
            </div>
            <p className="mt-1 whitespace-pre-line break-words text-ink">{c.summary}</p>
            {c.nextStep && (
              <p className={cn('mt-1', c.nextDoneAt ? 'text-quiet line-through' : overdue ? 'text-danger' : 'text-ink')}>
                <span className="font-medium">Další krok {c.nextOn ? formatRelativeDay(c.nextOn, today) : ''}:</span> {c.nextStep}
                {c.nextDoneAt && <span className="sr-only"> (hotovo)</span>}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
