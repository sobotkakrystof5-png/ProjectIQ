import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { formatRelativeDay, pragueToday } from '@/lib/ws/time'
import { TEAM_PROJECTS_PATH } from '@/lib/team/paths'
import type { TeamProjectSummary } from '@/lib/team/projects'
import { cn } from '@/lib/utils'

/** Štítek stavu zakázky: pilulka, hotové tiše. */
export function TeamStatusPill({ status, label }: { status: string; label: string }) {
  const done = status === 'done' || status === 'paid'
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium',
        done ? 'bg-navy-50 text-quiet' : status === 'review' ? 'bg-navy-100 text-navy-900' : 'bg-navy-700 text-white',
      )}
    >
      {label}
    </span>
  )
}

function Due({ iso, today }: { iso: string; today: string }) {
  const late = iso < today
  return <span className={cn('font-num', late ? 'text-danger' : 'text-ink')}>{formatRelativeDay(iso, today)}</span>
}

/** Řádky přidělených zakázek: název, druh, rozpracovaná etapa a termín. */
export function TeamProjectList({ projects }: { projects: TeamProjectSummary[] }) {
  const today = pragueToday()
  return (
    <ul className="divide-y divide-navy-100 overflow-hidden rounded-box border border-navy-100 bg-surface">
      {projects.map((p) => {
        const due = p.phaseDue ?? p.deadline
        return (
          <li key={p.id}>
            <Link
              href={`${TEAM_PROJECTS_PATH}/${p.id}`}
              className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-navy-50 md:px-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-ink">{p.title}</span>
                  <TeamStatusPill status={p.status} label={p.statusLabel} />
                </div>
                <p className="mt-0.5 text-sm text-quiet">
                  {[p.serviceType, p.currentPhase ? `Etapa: ${p.currentPhase}` : null].filter(Boolean).join(' · ') || 'Bez etap'}
                </p>
              </div>
              <div className="hidden shrink-0 text-right text-sm sm:block">
                {due ? (
                  <>
                    <p className="text-xs text-quiet">{p.phaseDue ? 'Termín etapy' : 'Termín'}</p>
                    <Due iso={due} today={today} />
                  </>
                ) : (
                  <p className="text-quiet">Bez termínu</p>
                )}
              </div>
              <div className="hidden w-24 shrink-0 md:block" aria-label={`Hotovo ${p.progress} %`}>
                <div className="h-1.5 overflow-hidden rounded-full bg-navy-100">
                  <div className="h-full rounded-full bg-navy-700" style={{ width: `${p.progress}%` }} />
                </div>
                <p className="mt-1 text-right font-num text-xs text-quiet">{p.progress} %</p>
              </div>
              <ChevronRight size={18} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
            </Link>
            {due && (
              <p className="-mt-2 px-4 pb-3 text-sm text-quiet sm:hidden">
                {p.phaseDue ? 'Termín etapy ' : 'Termín '}
                <Due iso={due} today={today} />
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
