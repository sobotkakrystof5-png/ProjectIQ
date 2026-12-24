import Link from 'next/link'
import { TaskStatusBadge } from '@/components/team/task-list'
import { TaskDeliveryCard, TaskHistory } from '@/components/team/task-parts'
import { TeamTaskActions } from '@/components/team/task-actions'
import { TeamContent, TeamPageHeader } from '@/components/team/team-shell'
import { TEAM_PROJECTS_PATH, TEAM_TASKS_PATH } from '@/lib/team/paths'
import type { TeamTaskBundle } from '@/lib/team/tasks'
import { dueLabel, formatTaskDay, OPEN_TASK_STATUSES } from '@/lib/team/tasks-model'
import { WorkLogButton } from '@/components/team/work-log-dialog'
import { StartTimerButton } from '@/components/team/work-timer'
import { cn } from '@/lib/utils'

// Detail úkolu pro člověka z týmu (R-214, TM04): zadání, co opravit (když je
// vrácený), jedna hlavní akce podle stavu, plán, odevzdání a historie.

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-box border border-navy-100 bg-surface p-4 md:p-5" aria-label={title}>
      <h2 className="mb-3 text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}

export function TeamTaskView({
  bundle,
  today,
  myName,
  timerRunning = false,
}: {
  bundle: TeamTaskBundle
  today: string
  myName: string
  timerRunning?: boolean
}) {
  const { task: t, events, deliveries } = bundle
  const due = dueLabel(t.dueOn, today)
  const closed = ['submitted', 'approved', 'cancelled'].includes(t.status)

  return (
    <>
      <TeamPageHeader title={t.title} eyebrow="Úkol" back={{ href: TEAM_TASKS_PATH, label: 'Úkoly' }}>
        <TaskStatusBadge task={t} />
      </TeamPageHeader>
      <TeamContent>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-5">
            {t.status === 'returned' && t.feedback && (
              <div className="rounded-box border border-danger/30 bg-danger/5 p-4" role="status">
                <p className="text-sm font-semibold text-danger">Kryštof vrátil k opravě</p>
                <p className="mt-1 whitespace-pre-line text-[15px] text-ink">{t.feedback}</p>
              </div>
            )}
            {t.status === 'submitted' && (
              <div className="rounded-box border border-navy-100 bg-navy-50 p-4" role="status">
                <p className="text-[15px] text-ink">Odevzdáno. Čeká, až ho Kryštof zkontroluje.</p>
              </div>
            )}
            {t.status === 'approved' && (
              <div className="rounded-box border border-navy-100 bg-navy-50 p-4" role="status">
                <p className="text-[15px] text-ink">Kryštof úkol schválil. Hotovo.</p>
              </div>
            )}
            {t.status === 'cancelled' && (
              <div className="rounded-box border border-navy-100 bg-navy-50 p-4" role="status">
                <p className="text-[15px] text-ink">Kryštof úkol zrušil, dál na něm pracovat nemusíte.</p>
              </div>
            )}

            <Section title="Zadání">
              {t.brief ? (
                <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{t.brief}</p>
              ) : (
                <p className="text-sm text-quiet">Kryštof k úkolu nic dalšího nenapsal.</p>
              )}
            </Section>

            <TeamTaskActions taskId={t.id} status={t.status} plannedOn={t.plannedOn} today={today} />

            {OPEN_TASK_STATUSES.includes(t.status) && (
              <div className="flex flex-wrap items-center gap-2 rounded-chip border border-navy-100 bg-surface p-3">
                <p className="mr-auto text-sm text-quiet">Průběžně zapisujte, co jste udělali.</p>
                {t.projectId && !timerRunning && <StartTimerButton projectId={t.projectId} taskId={t.id} variant="ghost" />}
                <WorkLogButton today={today} defaults={{ projectId: t.projectId, taskId: t.id }} variant="outline" label="Zapsat práci" />
              </div>
            )}

            {deliveries.length > 0 && (
              <Section title={deliveries.length === 1 ? 'Odevzdání' : 'Odevzdání, nejnovější nahoře'}>
                <div className="flex flex-col gap-3">
                  {deliveries.map((d, i) => (
                    <TaskDeliveryCard
                      key={d.id}
                      delivery={d}
                      fileBase="/api/tym/ukoly/soubory"
                      label={i === 0 ? 'Poslední odevzdání' : 'Dřívější odevzdání'}
                    />
                  ))}
                </div>
              </Section>
            )}
          </div>

          <aside className="flex flex-col gap-5">
            <Section title="Přehled">
              <dl className="flex flex-col gap-3 text-sm">
                <div>
                  <dt className="text-quiet">Zakázka</dt>
                  <dd className="text-ink">
                    {t.projectId && t.projectName ? (
                      <Link
                        href={`${TEAM_PROJECTS_PATH}/${t.projectId}`}
                        className="inline-flex min-h-11 items-center font-medium text-navy-700 underline-offset-4 hover:underline"
                      >
                        {t.projectName}
                      </Link>
                    ) : (
                      'Bez zakázky'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-quiet">Termín</dt>
                  <dd className={cn('text-ink', t.overdue && 'font-medium text-danger')}>{(due?.replace(/^Termín /, '') ?? 'Bez termínu').replace(/^./, (c) => c.toUpperCase())}</dd>
                </div>
                {!closed && (
                  <div>
                    <dt className="text-quiet">Naplánováno</dt>
                    <dd className="text-ink">
                      {t.plannedOn ? (t.plannedOn === today ? 'Na dnes' : `Na ${formatTaskDay(t.plannedOn)}`) : 'Zatím ne'}
                    </dd>
                  </div>
                )}
              </dl>
            </Section>
            <Section title="Historie">
              <TaskHistory events={events} memberName={myName} />
            </Section>
          </aside>
        </div>
      </TeamContent>
    </>
  )
}
