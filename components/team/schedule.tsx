import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { SCHEDULE_WEEKS, type ScheduleOverlap, type ScheduleRow } from '@/lib/team/calls-model'
import { addDays, daysBetween } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Harmonogram (R-214, TM07): zakázky a etapy na ose deseti týdnů, termíny
 * úkolů, další kroky a schůzky jako značky, nahoře co se kryje. Na telefonu
 * se osa posouvá do strany, název zakázky zůstává vlevo.
 */

const DAY = (iso: string) => {
  const [, m, d] = iso.split('-').map(Number)
  return `${d}. ${m}.`
}

export function TeamSchedule({ from, rows, overlaps, today }: { from: string; rows: ScheduleRow[]; overlaps: ScheduleOverlap[]; today: string }) {
  const days = SCHEDULE_WEEKS * 7
  const pos = (iso: string) => (Math.min(Math.max(daysBetween(from, iso), 0), days - 1) / days) * 100
  const width = (a: string, b: string) => ((daysBetween(a, b) + 1) / days) * 100
  const todayIn = today >= from && today <= addDays(from, days - 1)

  return (
    <div className="flex flex-col gap-4">
      {overlaps.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Co se kryje">
          {overlaps.map((o) => (
            <li key={o.weekStart} className="flex items-start gap-2 rounded-chip border border-signal-line bg-signal-bg px-3 py-2 text-sm text-signal-ink">
              <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Týden od {DAY(o.weekStart)}: termíny se kryjí u {o.projects.join(', ')}.
              </span>
            </li>
          ))}
        </ul>
      )}

      {rows.length === 0 ? (
        <p className="text-sm text-quiet">Na příštích {SCHEDULE_WEEKS} týdnů nemáte žádné termíny ani etapy.</p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-navy-100 bg-surface">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-[180px_1fr] border-b border-navy-100 bg-navy-50 text-xs text-quiet">
              <div className="px-3 py-2 font-medium">Zakázka</div>
              <div className="relative h-8">
                {Array.from({ length: SCHEDULE_WEEKS }, (_, i) => (
                  <span key={i} className="absolute top-2 font-num" style={{ left: `calc(${(i / SCHEDULE_WEEKS) * 100}% + 4px)` }}>
                    {DAY(addDays(from, i * 7))}
                  </span>
                ))}
              </div>
            </div>
            {rows.map((r) => (
              <div key={r.projectId || 'bez'} className="grid grid-cols-[180px_1fr] border-b border-navy-100 last:border-b-0">
                <div className="sticky left-0 z-10 flex min-h-14 flex-col justify-center bg-surface px-3 py-2">
                  {r.projectId ? (
                    <Link href={`/tym/zakazky/${r.projectId}`} className="-my-2 flex min-h-11 items-center truncate text-sm font-medium text-ink hover:underline">
                      {r.projectName}
                    </Link>
                  ) : (
                    <span className="truncate text-sm font-medium text-quiet">{r.projectName}</span>
                  )}
                  {r.deadline && <span className="text-xs text-quiet">termín {DAY(r.deadline)}</span>}
                </div>
                <div className="relative min-h-14">
                  {Array.from({ length: SCHEDULE_WEEKS }, (_, i) => (
                    <span key={i} className="absolute inset-y-0 border-l border-navy-100" style={{ left: `${(i / SCHEDULE_WEEKS) * 100}%` }} aria-hidden="true" />
                  ))}
                  {todayIn && <span className="absolute inset-y-0 w-0.5 bg-navy-700" style={{ left: `${pos(today)}%` }} aria-hidden="true" />}
                  {r.phases.map((ph) => (
                    <span
                      key={ph.id}
                      title={`${ph.name}: ${DAY(ph.from)} – ${DAY(ph.to)}`}
                      className={cn(
                        'absolute top-2 flex h-6 items-center truncate rounded-[6px] px-2 text-xs',
                        ph.status === 'done' ? 'bg-navy-100 text-quiet' : ph.status === 'running' ? 'bg-navy-700 text-white' : 'bg-navy-200 text-ink',
                      )}
                      style={{ left: `${pos(ph.from)}%`, width: `${Math.max(width(ph.from, ph.to), 2)}%` }}
                    >
                      {ph.name}
                    </span>
                  ))}
                  {r.marks.map((m) => (
                    <span
                      key={`${m.kind}-${m.id}`}
                      title={`${m.kind === 'task_due' ? 'Úkol' : m.kind === 'meeting' ? 'Schůzka' : 'Další krok'}: ${m.title} (${DAY(m.day)})`}
                      className={cn(
                        'absolute bottom-1.5 size-3 -translate-x-1/2 rotate-45 rounded-[2px]',
                        m.kind === 'task_due' ? 'bg-navy-900' : m.kind === 'meeting' ? 'bg-navy-500' : 'border-2 border-navy-700 bg-surface',
                      )}
                      style={{ left: `${pos(m.day) + 100 / days / 2}%` }}
                    />
                  ))}
                  {r.deadline && r.deadline >= from && r.deadline <= addDays(from, days - 1) && (
                    <span className="absolute inset-y-1 w-1 rounded-full bg-navy-900" style={{ left: `${pos(r.deadline) + 100 / days}%` }} title={`Termín zakázky ${DAY(r.deadline)}`} />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-quiet">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-5 rounded-[3px] bg-navy-700" aria-hidden="true" /> Etapa v práci
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rotate-45 rounded-[2px] bg-navy-900" aria-hidden="true" /> Termín úkolu
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rotate-45 rounded-[2px] border-2 border-navy-700" aria-hidden="true" /> Další krok
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rotate-45 rounded-[2px] bg-navy-500" aria-hidden="true" /> Schůzka
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-1 rounded-full bg-navy-900" aria-hidden="true" /> Termín zakázky
        </span>
      </p>
    </div>
  )
}
