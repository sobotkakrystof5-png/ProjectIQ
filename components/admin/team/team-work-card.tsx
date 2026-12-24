import { ExternalLink, Paperclip } from 'lucide-react'
import { Card, CardHead } from '@/components/admin/card'
import { WorkReviewList } from '@/components/admin/team/work-review-list'
import { listWorkReviews, loadProjectTeamWork } from '@/lib/admin/team/work'
import { formatMinutes } from '@/lib/process/time'
import { loadProjectTeamCalls } from '@/lib/admin/team/calls'
import { AdminCallList } from '@/components/admin/team/call-list'
import { pragueToday } from '@/lib/ws/time'

/**
 * Práce lidí z týmu u zakázky (R-214, TM05, D-T4): hotová práce čekající na
 * schválení a zápisy práce se jménem, časem, místem na webu a obrázky.
 * Čas týmu je tady zvlášť, do Kryštofova výkazu a sazby se nepočítá. TM07:
 * hovory lidí z týmu s klientem a další kroky.
 */

const DAY = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: 'Europe/Prague' })

export async function TeamWorkCard({ projectId }: { projectId: string }) {
  const [work, reviews, calls] = await Promise.all([
    loadProjectTeamWork(projectId).catch(() => ({ logs: [], minutes: 0, running: null })),
    listWorkReviews({ projectId }).catch(() => []),
    loadProjectTeamCalls(projectId).catch(() => []),
  ])
  if (work.logs.length === 0 && reviews.length === 0 && !work.running && calls.length === 0) return null
  const hint = [
    work.minutes > 0 ? `Celkem ${formatMinutes(work.minutes)}.` : null,
    work.running ? `${work.running.memberName} má zapnuté stopky.` : null,
    'Čas týmu se do vašeho výkazu nepočítá.',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <Card>
      <CardHead title="Práce týmu" hint={hint} />
      {reviews.length > 0 && (
        <div className="mb-5">
          <h3 className="mb-2 text-sm font-semibold text-ink">Čeká na vaše schválení</h3>
          <WorkReviewList reviews={reviews} showProject={false} />
        </div>
      )}
      {calls.length > 0 && (
        <div className="mb-5">
          <h3 className="mb-1 text-sm font-semibold text-ink">Hovory s klientem</h3>
          <AdminCallList calls={calls} today={pragueToday()} showProject={false} />
        </div>
      )}
      {work.logs.length > 0 && calls.length > 0 && <h3 className="mb-1 text-sm font-semibold text-ink">Zápisy práce</h3>}
      {work.logs.length > 0 && (
        <ul className="divide-y divide-navy-100">
          {work.logs.map((l) => (
            <li key={l.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="min-w-0 font-medium text-ink">{l.what}</p>
                <span className="shrink-0 whitespace-nowrap font-num text-xs text-quiet">
                  {DAY.format(new Date(`${l.day}T12:00:00Z`))}
                  {l.minutes ? ` · ${formatMinutes(l.minutes)}` : ''}
                </span>
              </div>
              {l.how && <p className="mt-1 whitespace-pre-line text-quiet">{l.how}</p>}
              <p className="mt-1 text-xs text-quiet">
                {[l.memberName, l.taskTitle ? `Úkol: ${l.taskTitle}` : null, l.itemBody ? `Položka: ${l.itemBody}` : null, l.place]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {(l.link || l.files.length > 0) && (
                <div className="mt-1 flex flex-wrap gap-x-3">
                  {l.link && (
                    <a
                      href={l.link}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex min-h-11 items-center gap-1.5 text-navy-700 underline underline-offset-2"
                    >
                      <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                      Otevřít na webu
                    </a>
                  )}
                  {l.files.map((f) => (
                    <a
                      key={f.id}
                      href={`/api/tym-prace/soubory/${f.id}`}
                      className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-navy-700 underline underline-offset-2"
                    >
                      <Paperclip size={14} strokeWidth={1.5} aria-hidden="true" />
                      <span className="truncate">{f.filename}</span>
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
