import Link from 'next/link'
import { EmptyState } from '@/components/ws/brand/empty-state'
import { TeamProjectList } from '@/components/team/project-list'
import { TeamTaskList } from '@/components/team/task-list'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_HOME_PATH, TEAM_PROJECTS_PATH, TEAM_TASKS_PATH } from '@/lib/team/paths'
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
  const [projects, tasks, hours, logs] = await Promise.all([
    loadTeamProjects(ctx.memberId),
    loadTeamTasks(ctx.memberId),
    loadTeamHours(ctx.memberId),
    loadTeamWorkLog(ctx.memberId, null),
  ])
  const today = pragueToday()
  // Úkoly, které chtějí pozornost teď: vrácené, nové a na dnes (i po termínu).
  const urgent = tasks.filter((t) => ['returned', 'new', 'today'].includes(taskGroup(t, today)))
  const open = projects.filter((p) => !p.closed && p.status !== 'done')
  const firstName = (ctx.chatName ?? ctx.name).split(' ')[0]

  return (
    <TeamShell ctx={ctx} section="prehled">
      <TeamPageHeader title={`Dobrý den, ${firstName}`} eyebrow="Přehled" />
      <TeamContent>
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
