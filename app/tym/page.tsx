import Link from 'next/link'
import { EmptyState } from '@/components/ws/brand/empty-state'
import { TeamProjectList } from '@/components/team/project-list'
import { TeamTaskList } from '@/components/team/task-list'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_CALENDAR_PATH, TEAM_CALLS_PATH, TEAM_HOME_PATH, TEAM_NEWS_PATH, TEAM_PROJECTS_PATH, TEAM_TASKS_PATH } from '@/lib/team/paths'
import { loadTeamNews, loadTeamStats } from '@/lib/team/stats'
import { TeamStatsGrid } from '@/components/team/stats-grid'
import { TeamNewsList } from '@/components/team/news-list'
import { loadTeamCalls } from '@/lib/team/calls'
import { TeamCallList } from '@/components/team/call-list'
import { CalendarDays, Newspaper, PhoneCall } from 'lucide-react'
import { loadTeamProjects } from '@/lib/team/projects'
import { loadTeamTasks } from '@/lib/team/tasks'
import { taskGroup } from '@/lib/team/tasks-model'
import { loadTeamHours, loadTeamWorkLog } from '@/lib/team/work'
import { TeamWorkLogList } from '@/components/team/work-log-list'
import { formatMinutes } from '@/lib/process/time'
import { pragueToday } from '@/lib/ws/time'

export const metadata = { title: 'Přehled' }

export default async function TeamHomePage() {
  const ctx = await requireTeam(TEAM_HOME_PATH)
  const [projects, tasks, hours, logs, calls, stats, news] = await Promise.all([
    loadTeamProjects(ctx.memberId),
    loadTeamTasks(ctx.memberId),
    loadTeamHours(ctx.memberId),
    loadTeamWorkLog(ctx.memberId, null),
    loadTeamCalls(ctx.memberId, null),
    loadTeamStats(ctx.memberId),
    loadTeamNews(ctx.memberId, 3),
  ])
  // Novinka z posledních 14 dní se ukáže na Přehledu, starší jen v Novinkách.
  const freshNews = news.filter((n) => Date.now() - new Date(n.publishedAt).getTime() < 14 * 86_400_000)
  const today = pragueToday()
  // Úkoly, které chtějí pozornost teď: vrácené, nové a na dnes (i po termínu).
  const urgent = tasks.filter((t) => ['returned', 'new', 'today'].includes(taskGroup(t, today)))
  const open = projects.filter((p) => !p.closed && p.status !== 'done')
  const firstName = (ctx.chatName ?? ctx.name).split(' ')[0]
  // Další kroky z hovorů na dnes a po termínu (TM07).
  const steps = calls
    .filter((c) => c.nextStep && !c.nextDoneAt && c.nextOn !== null && c.nextOn <= today)
    .sort((a, b) => (a.nextOn ?? '').localeCompare(b.nextOn ?? ''))
  const quick = 'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-chip border border-navy-100 bg-surface px-3 text-sm font-medium text-ink hover:bg-navy-50'

  return (
    <TeamShell ctx={ctx} section="prehled">
      <TeamPageHeader title={`Dobrý den, ${firstName}`} eyebrow="Přehled" />
      <TeamContent>
        <nav className="mb-6 flex gap-2 md:hidden" aria-label="Rychle">
          <Link href={TEAM_CALENDAR_PATH} className={quick}>
            <CalendarDays size={16} strokeWidth={1.5} aria-hidden="true" />
            Kalendář
          </Link>
          <Link href={TEAM_CALLS_PATH} className={quick}>
            <PhoneCall size={16} strokeWidth={1.5} aria-hidden="true" />
            Hovory
          </Link>
          <Link href={TEAM_NEWS_PATH} className={quick}>
            <Newspaper size={16} strokeWidth={1.5} aria-hidden="true" />
            Novinky
          </Link>
        </nav>
        {freshNews.length > 0 && (
          <section aria-labelledby="novinky" className="mb-8">
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 id="novinky" className="text-lg font-semibold text-ink">
                Co je nového
              </h2>
              <Link href={TEAM_NEWS_PATH} className="inline-flex min-h-11 items-center text-sm text-navy-500 hover:text-navy-700">
                Všechny novinky
              </Link>
            </div>
            <div className="rounded-box border border-navy-100 bg-surface p-4 md:p-5">
              <TeamNewsList news={freshNews} />
            </div>
          </section>
        )}
        {steps.length > 0 && (
          <section aria-labelledby="kroky-dnes" className="mb-8">
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 id="kroky-dnes" className="text-lg font-semibold text-ink">
                Po hovorech: co je na řadě
              </h2>
              <Link href={TEAM_CALLS_PATH} className="inline-flex min-h-11 items-center text-sm text-navy-500 hover:text-navy-700">
                Všechny hovory
              </Link>
            </div>
            <div className="rounded-box border border-navy-100 bg-surface px-4 md:px-5">
              <TeamCallList calls={steps.slice(0, 5)} today={today} />
            </div>
          </section>
        )}
        {urgent.length > 0 && (
          <section aria-labelledby="ukoly-dnes" className="mb-8">
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 id="ukoly-dnes" className="text-lg font-semibold text-ink">
                Úkoly na dnes
              </h2>
              <Link href={TEAM_TASKS_PATH} className="inline-flex min-h-11 items-center text-sm text-navy-500 hover:text-navy-700">
                Všechny úkoly
              </Link>
            </div>
            <TeamTaskList tasks={urgent.slice(0, 6)} today={today} />
          </section>
        )}
        <section aria-labelledby="rozpracovane">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 id="rozpracovane" className="text-lg font-semibold text-ink">
              Vaše rozpracované zakázky
            </h2>
            {projects.length > open.length && (
              <Link href={TEAM_PROJECTS_PATH} className="inline-flex min-h-11 items-center text-sm text-navy-500 hover:text-navy-700">
                Všechny zakázky
              </Link>
            )}
          </div>
          {open.length > 0 ? (
            <TeamProjectList projects={open} />
          ) : (
            <EmptyState
              title={projects.length > 0 ? 'Teď nemáte nic rozpracovaného' : 'Zatím tu nic není'}
              description={
                projects.length > 0
                  ? 'Hotové zakázky najdete v části Zakázky.'
                  : 'Až vám Kryštof přidělí zakázku, uvidíte ji tady i v části Zakázky.'
              }
            />
          )}
        </section>

        <section aria-labelledby="cisla" className="mt-8">
          <h2 id="cisla" className="mb-3 text-lg font-semibold text-ink">
            Vaše čísla
          </h2>
          <TeamStatsGrid stats={stats} />
        </section>

        <section aria-labelledby="moje-prace" className="mt-8">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <h2 id="moje-prace" className="text-lg font-semibold text-ink">
              Vaše práce
            </h2>
            <p className="text-sm text-quiet">
              Tento týden <span className="font-num font-medium text-ink">{hours.week ? formatMinutes(hours.week) : '0 min'}</span>
              {' · '}tento měsíc <span className="font-num font-medium text-ink">{hours.month ? formatMinutes(hours.month) : '0 min'}</span>
            </p>
          </div>
          <div className="rounded-box border border-navy-100 bg-surface px-4 md:px-5">
            <TeamWorkLogList logs={logs.slice(0, 5)} showProject />
          </div>
        </section>
      </TeamContent>
    </TeamShell>
  )
}
