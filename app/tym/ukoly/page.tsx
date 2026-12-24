import { EmptyState } from '@/components/ws/brand/empty-state'
import { TeamTaskList } from '@/components/team/task-list'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_TASKS_PATH } from '@/lib/team/paths'
import { loadTeamTasks } from '@/lib/team/tasks'
import { groupTeamTasks, TASK_GROUP_LABEL } from '@/lib/team/tasks-model'
import { pragueToday } from '@/lib/ws/time'

export const metadata = { title: 'Úkoly' }

// Úkoly od Kryštofa (R-214, TM04): vrácené k opravě nahoře, pak nové, na dnes,
// naplánované, bez plánu, čekající na Kryštofa a hotové za poslední měsíc.
export default async function TeamTasksPage() {
  const ctx = await requireTeam(TEAM_TASKS_PATH)
  const tasks = await loadTeamTasks(ctx.memberId)
  const today = pragueToday()
  const groups = groupTeamTasks(tasks, today)
  const waiting = tasks.filter((t) => t.status === 'assigned' || t.status === 'returned').length

  return (
    <TeamShell ctx={ctx} section="ukoly">
      <TeamPageHeader title="Úkoly" eyebrow={waiting > 0 ? `Čeká na vás: ${waiting}` : undefined} />
      <TeamContent>
        {groups.length === 0 ? (
          <EmptyState
            title="Žádné úkoly"
            description="Až vám Kryštof zadá úkol, uvidíte ho tady a přijde vám e-mail."
          />
        ) : (
          <div className="flex flex-col gap-8">
            {groups.map((g) => (
              <section key={g.key} aria-labelledby={`skupina-${g.key}`}>
                <h2 id={`skupina-${g.key}`} className="mb-3 text-lg font-semibold text-ink">
                  {TASK_GROUP_LABEL[g.key]} <span className="font-num text-base font-normal text-quiet">{g.items.length}</span>
                </h2>
                <TeamTaskList tasks={g.items} today={today} />
              </section>
            ))}
          </div>
        )}
      </TeamContent>
    </TeamShell>
  )
}
