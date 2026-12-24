import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card, CardHead } from '@/components/admin/card'
import { ADMIN_TASK_FILES } from '@/components/admin/team/task-rows'
import { TeamTaskReview } from '@/components/admin/team/task-review'
import { TaskStatusBadge } from '@/components/team/task-list'
import { TaskDeliveryCard, TaskHistory, formatWhen } from '@/components/team/task-parts'
import { requireAdminPage } from '@/lib/auth'
import { loadAdminTask } from '@/lib/admin/team/tasks'
import { dueLabel, formatTaskDay } from '@/lib/team/tasks-model'
import { pragueToday } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Úkol týmu' }
export const dynamic = 'force-dynamic'

/** Detail úkolu týmu (R-214, TM04): zadání, odevzdání, historie, Schválit / Vrátit / Zrušit. */
export default async function AdminTeamTaskPage(props: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const { id } = await props.params
  const detail = await loadAdminTask(id)
  if (!detail) notFound()
  const { task: t, events, deliveries } = detail
  const today = pragueToday()
  const closed = ['submitted', 'approved', 'cancelled'].includes(t.status)

  return (
    <PageShell width="default">
      <Link href="/dashboard/tym" className="-ml-1 inline-flex min-h-11 items-center px-1 text-sm text-quiet hover:text-ink">
        ← Tým
      </Link>
      <PageHeader title={t.title} subtitle={`${t.memberName} · ${t.projectName ?? 'Bez zakázky'}`} subtitleFont="sans" />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHead title="Stav" />
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <TaskStatusBadge task={t} />
                {t.status === 'returned' && t.feedback && <span className="text-sm text-quiet">Vráceno: „{t.feedback}“</span>}
              </div>
              <TeamTaskReview taskId={t.id} status={t.status} memberName={t.memberName} />
            </div>
          </Card>

          <Card>
            <CardHead title="Zadání" />
            {t.brief ? (
              <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{t.brief}</p>
            ) : (
              <p className="text-sm text-quiet">Bez dalšího popisu.</p>
            )}
          </Card>

          <Card>
            <CardHead title="Odevzdání" hint={deliveries.length === 0 ? 'Zatím nic neodevzdal(a).' : undefined} />
            {deliveries.length > 0 && (
              <div className="flex flex-col gap-3">
                {deliveries.map((d, i) => (
                  <TaskDeliveryCard
                    key={d.id}
                    delivery={d}
                    fileBase={ADMIN_TASK_FILES}
                    label={i === 0 ? 'Poslední odevzdání' : 'Dřívější odevzdání'}
                  />
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHead title="Přehled" />
            <dl className="flex flex-col gap-3 text-sm">
              <div>
                <dt className="text-quiet">Kdo</dt>
                <dd className="text-ink">{t.memberName}</dd>
              </div>
              <div>
                <dt className="text-quiet">Zakázka</dt>
                <dd className="text-ink">
                  {t.projectId ? (
                    <Link href={`/dashboard/${t.projectId}`} className="inline-flex min-h-11 items-center font-medium text-navy-700 underline-offset-4 hover:underline">
                      {t.projectName ?? 'Zakázka'}
                    </Link>
                  ) : (
                    'Bez zakázky'
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-quiet">Termín</dt>
                <dd className={cn('text-ink', t.overdue && 'font-medium text-danger')}>{(dueLabel(t.dueOn, today)?.replace(/^Termín /, '') ?? 'Bez termínu').replace(/^./, (c) => c.toUpperCase())}</dd>
              </div>
              {!closed && (
                <div>
                  <dt className="text-quiet">Naplánováno</dt>
                  <dd className="text-ink">{t.plannedOn ? formatTaskDay(t.plannedOn) : 'Zatím ne'}</dd>
                </div>
              )}
              <div>
                <dt className="text-quiet">Zadáno</dt>
                <dd className="text-ink">{formatWhen(t.createdAt)}</dd>
              </div>
            </dl>
          </Card>
          <Card>
            <CardHead title="Historie" />
            <TaskHistory events={events} memberName={t.memberName} />
          </Card>
        </div>
      </div>
    </PageShell>
  )
}
