import { notFound } from 'next/navigation'
import { TeamTaskView } from '@/components/team/task-detail'
import { TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_TASKS_PATH } from '@/lib/team/paths'
import { loadTeamTask } from '@/lib/team/tasks'
import { loadTeamTimer } from '@/lib/team/work'
import { pragueToday } from '@/lib/ws/time'

export const metadata = { title: 'Úkol' }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function TeamTaskPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  if (!UUID_RE.test(id)) notFound()
  const ctx = await requireTeam(`${TEAM_TASKS_PATH}/${id}`)
  const [bundle, timer] = await Promise.all([loadTeamTask(ctx.memberId, id), loadTeamTimer(ctx.memberId)])
  if (!bundle) notFound()
  return (
    <TeamShell ctx={ctx} section="ukoly">
      <TeamTaskView bundle={bundle} today={pragueToday()} myName={ctx.chatName ?? ctx.name} timerRunning={timer !== null} />
    </TeamShell>
  )
}
