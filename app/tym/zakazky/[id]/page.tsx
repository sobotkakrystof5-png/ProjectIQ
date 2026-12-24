import { notFound } from 'next/navigation'
import { TeamProjectView } from '@/components/team/project-detail'
import { TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_PROJECTS_PATH } from '@/lib/team/paths'
import { loadTeamProject } from '@/lib/team/projects'
import { loadTeamTasks } from '@/lib/team/tasks'
import { loadTeamTimer, loadTeamWorkLog } from '@/lib/team/work'
import { loadTeamCalls } from '@/lib/team/calls'
import { teamGoogleStatus } from '@/lib/team/google'
import { pragueToday } from '@/lib/ws/time'

export const metadata = { title: 'Zakázka' }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function TeamProjectPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  if (!UUID_RE.test(id)) notFound()
  const ctx = await requireTeam(`${TEAM_PROJECTS_PATH}/${id}`)
  const [bundle, tasks, logs, timer, calls] = await Promise.all([
    loadTeamProject(ctx.memberId, id),
    loadTeamTasks(ctx.memberId),
    loadTeamWorkLog(ctx.memberId, id),
    loadTeamTimer(ctx.memberId),
    loadTeamCalls(ctx.memberId, id),
  ])
  const google = await teamGoogleStatus(ctx.memberId).catch(() => ({ configured: false as const }))
  if (!bundle) notFound()
  return (
    <TeamShell ctx={ctx} section="zakazky">
      <TeamProjectView
        bundle={bundle}
        today={pragueToday()}
        tasks={tasks.filter((t) => t.projectId === id)}
        logs={logs}
        calls={calls}
        googleConnected={google.configured && google.connected}
        timerRunning={timer !== null}
      />
    </TeamShell>
  )
}
