import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, MessageSquare } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Badge } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/admin/card'
import { WeekChart } from '@/components/admin/process/week-chart'
import { TeamActivityFeed } from '@/components/admin/team/activity-feed'
import { MemberEnableButton, MemberNdaField } from '@/components/admin/team/member-actions'
import { TeamTaskForm } from '@/components/admin/team/task-form'
import { AdminReviewList, AdminTaskRows } from '@/components/admin/team/task-rows'
import { WorkReviewList } from '@/components/admin/team/work-review-list'
import { AdminCallList } from '@/components/admin/team/call-list'
import { requireAdminPage } from '@/lib/auth'
import { TEAM_STATUS_LABEL } from '@/lib/admin/team/model'
import { isTeamReady } from '@/lib/admin/team/service'
import { listAdminTasks, taskTargets } from '@/lib/admin/team/tasks'
import { listWorkReviews } from '@/lib/admin/team/work'
import { loadMemberDetail, memberIdFrom } from '@/lib/admin/team/member-detail'
import { loadMemberStats } from '@/lib/admin/team/stats'
import { TeamStatsGrid } from '@/components/team/stats-grid'
import { formatHours } from '@/lib/process/time'
import { pragueToday } from '@/lib/ws/time'
import { plural } from '@/lib/ws/plural'

export const metadata: Metadata = { title: 'Člověk z týmu' }
export const dynamic = 'force-dynamic'

/**
 * Detail člověka z týmu (R-214, TM06): ke kontrole, zadat úkol, zakázky, úkoly,
 * hodiny po týdnech, chaty u jeho zakázek, hovory s klienty (TM07) a všechno,
 * co udělal. Schůzky přibudou v TM08.
 */

const czDate = (isoDay: string) => {
  const [y, m, d] = isoDay.split('-').map(Number)
  return `${d}. ${m}. ${y}`
}
const WHEN = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })
const LAST_AUTHOR = { client: 'Klient', admin: 'Vy', team: 'Tým' } as const

export default async function TeamMemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage()
  const memberId = memberIdFrom((await params).id)
  if (!memberId || !(await isTeamReady())) notFound()

  const [detail, tasks, reviews, targets, stats] = await Promise.all([
    loadMemberDetail(memberId),
    listAdminTasks({ memberId }),
    listWorkReviews({ memberId }),
    taskTargets(),
    loadMemberStats(memberId),
  ])
  if (!detail) notFound()

  const today = pragueToday()
  const toReview = tasks.review.length + reviews.length
  const canAssign = detail.status !== 'disabled' && targets.members.some((m) => m.id === detail.id)
  const ownTargets = { members: targets.members.filter((m) => m.id === detail.id), projects: targets.projects.filter((p) => p.memberId === detail.id) }
  const openProjects = detail.projects.filter((p) => !p.closed)
  const thisWeek = detail.weeks[detail.weeks.length - 1]?.minutes ?? 0

  return (
    <PageShell width="default">
      <Link
        href="/dashboard/tym"
        className="-ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-medium text-navy-700 hover:underline"
      >
        <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        Tým
      </Link>
      <PageHeader title={detail.name} subtitle={detail.email} subtitleFont="sans" />

      <Card>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={detail.status === 'active' ? 'confirmed' : detail.status === 'invited' ? 'neutral' : 'danger'}>
                {TEAM_STATUS_LABEL[detail.status]}
              </Badge>
              {detail.status !== 'disabled' && !detail.ndaOn && <Badge variant="outline">Bez NDA</Badge>}
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-quiet">Zakázky</dt>
                <dd className="font-num text-ink">{openProjects.length}</dd>
              </div>
              <div>
                <dt className="text-quiet">Úkoly v práci</dt>
                <dd className="font-num text-ink">{tasks.open.length}</dd>
              </div>
              <div>
                <dt className="text-quiet">Tento týden</dt>
                <dd className="font-num text-ink">{formatHours(thisWeek)}</dd>
              </div>
              <div>
                <dt className="text-quiet">Celkem</dt>
                <dd className="font-num text-ink">{formatHours(detail.totalMinutes)}</dd>
              </div>
            </dl>
            {detail.ndaOn && <p className="text-xs text-quiet">NDA podepsaná {czDate(detail.ndaOn)}</p>}
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <MemberNdaField memberId={detail.id} ndaOn={detail.ndaOn} />
            <MemberEnableButton memberId={detail.id} name={detail.name} status={detail.status} />
          </div>
        </div>
      </Card>

      <section aria-label="Čísla">
        <TeamStatsGrid stats={stats} />
      </section>

      {toReview > 0 && (
        <Card id="ke-kontrole">
          <CardHead title={`Ke kontrole: ${toReview}`} hint="Klient uvidí hotovou práci, až ji schválíte." />
          {reviews.length > 0 && (
            <div className={tasks.review.length > 0 ? 'mb-6' : undefined}>
              <h3 className="mb-2 text-sm font-semibold text-ink">Hotová práce pro klienta</h3>
              <WorkReviewList reviews={reviews} />
            </div>
          )}
          {tasks.review.length > 0 && (
            <>
              {reviews.length > 0 && <h3 className="mb-2 text-sm font-semibold text-ink">Odevzdané úkoly</h3>}
              <AdminReviewList tasks={tasks.review} />
            </>
          )}
        </Card>
      )}

      {canAssign && (
        <Card id="zadat-ukol">
          <CardHead title="Zadat úkol" hint={`${detail.name} dostane upozornění a e-mail.`} />
          <TeamTaskForm targets={ownTargets} />
        </Card>
      )}

      <Card>
        <CardHead
          title="Zakázky"
          hint={openProjects.length === 0 ? 'Teď nemá žádnou zakázku. Přidělíte ji v detailu zakázky, v kartě Tým.' : undefined}
        />
        {detail.projects.length > 0 && (
          <ul className="-mx-2 divide-y divide-navy-100">
            {detail.projects.map((p) => (
              <li key={p.id}>
                <Link href={`/dashboard/${p.id}`} className="flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-2 hover:bg-navy-50">
                  <span className={`min-w-0 truncate text-sm font-medium ${p.closed ? 'text-quiet' : 'text-ink'}`}>{p.name}</span>
                  <span className="shrink-0 text-sm text-quiet">
                    {p.statusLabel}
                    {p.deadline && !p.closed ? ` · do ${czDate(p.deadline)}` : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {(tasks.open.length > 0 || tasks.recent.length > 0) && (
        <Card id="ukoly">
          <CardHead title="Úkoly" hint={tasks.open.length === 0 ? 'Nic rozpracovaného.' : 'Po termínu nahoře.'} />
          {tasks.open.length > 0 && <AdminTaskRows tasks={tasks.open} today={today} showMember={false} />}
          {tasks.recent.length > 0 && (
            <details className="mt-4">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-navy-700">
                Hotové a zrušené za 14 dní ({tasks.recent.length})
              </summary>
              <div className="mt-2">
                <AdminTaskRows tasks={tasks.recent} today={today} showMember={false} />
              </div>
            </details>
          )}
        </Card>
      )}

      <Card>
        <CardHead title="Výkaz času" hint="Součet zápisů práce a stopek po týdnech." />
        <WeekChart weeks={detail.weeks} />
      </Card>

      {detail.calls.length > 0 && (
        <Card>
          <CardHead
            title="Hovory s klienty"
            hint={(() => {
              const open = detail.calls.filter((c) => c.nextStep && !c.nextDoneAt).length
              return open > 0 ? `Nehotové další kroky: ${open}.` : 'Za posledních 120 dní.'
            })()}
          />
          <AdminCallList calls={detail.calls} today={today} showMember={false} />
        </Card>
      )}

      {detail.chats.length > 0 && (
        <Card>
          <CardHead title="Chaty s klienty" hint="Zprávy u rozpracovaných zakázek. Klientům píše svým jménem." />
          <ul className="-mx-2 divide-y divide-navy-100">
            {detail.chats.map((c) => (
              <li key={c.projectId}>
                <Link
                  href={`/dashboard/zpravy/${c.projectId}`}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-2 hover:bg-navy-50"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <MessageSquare size={16} strokeWidth={1.5} className="shrink-0 text-navy-500" aria-hidden="true" />
                    <span className="truncate text-sm font-medium text-ink">{c.projectName}</span>
                    {c.waiting && <Badge variant="signal">Klient čeká</Badge>}
                  </span>
                  <span className="shrink-0 text-right text-xs text-quiet">
                    {c.lastAt && c.lastAuthor ? `${LAST_AUTHOR[c.lastAuthor]} · ${WHEN.format(new Date(c.lastAt))}` : 'Zatím bez zpráv'}
                    {c.mine > 0 && <span className="block">{plural(c.mine, ['zpráva', 'zprávy', 'zpráv'])} od {detail.name.split(' ')[0]}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHead title="Poslední práce" hint="Zápisy, odevzdané úkoly a zprávy, nejnovější nahoře." />
        <TeamActivityFeed items={detail.activity} showMember={false} emptyText="Zatím tu nic není." />
        {detail.activity.length > 0 && (
          <Link
            href={`/dashboard/tym/deje?clovek=${detail.id}`}
            className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-navy-700 hover:underline"
          >
            Všechno v Co se děje
          </Link>
        )}
      </Card>
    </PageShell>
  )
}
