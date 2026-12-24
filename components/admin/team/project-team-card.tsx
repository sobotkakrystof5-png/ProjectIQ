import Link from 'next/link'
import { Card, CardHead } from '@/components/admin/card'
import { projectTeam } from '@/lib/admin/team/service'
import { isTasksReady, listAdminTasks } from '@/lib/admin/team/tasks'
import { pragueToday } from '@/lib/ws/time'
import { AssignMemberSelect } from './assign-member'
import { TeamTaskForm } from './task-form'
import { AdminTaskRows } from './task-rows'

/**
 * Kdo z týmu má zakázku na starost (R-214, D-T8) a jeho úkoly k zakázce
 * (TM04, zadat úkol přímo odsud). Vlastní dotaz v Suspense, ať nebrzdí zbytek
 * stránky; bez migrace 195 se nekreslí, bez 198 bez úkolů.
 */
export async function ProjectTeamCard({ projectId, projectName }: { projectId: string; projectName: string }) {
  const team = await projectTeam(projectId).catch(() => null)
  if (!team) return null
  const hasPeople = team.options.length > 0 || team.current !== null
  const tasksReady = team.current !== null && (await isTasksReady().catch(() => false))
  const tasks = tasksReady ? await listAdminTasks({ projectId }).catch(() => null) : null
  const shown = tasks ? [...tasks.review, ...tasks.open] : []

  return (
    <Card id="tym">
      <CardHead
        title="Tým"
        hint={
          team.current
            ? `Na zakázce pracuje ${team.current.name}. Vidí zadání, etapy a kontakt klienta, ne peníze.`
            : hasPeople
              ? 'Zakázku zatím děláte sami. Můžete ji přidělit jednomu člověku z týmu.'
              : undefined
        }
      />
      {hasPeople ? (
        <AssignMemberSelect projectId={projectId} currentId={team.current?.id ?? null} options={team.options} />
      ) : (
        <p className="text-sm text-quiet">
          V týmu zatím nikdo není.{' '}
          <Link href="/dashboard/tym" className="font-medium text-navy-700 underline-offset-4 hover:underline">
            Pozvat člověka
          </Link>
        </p>
      )}
      {team.current && tasks && (
        <div className="mt-5 flex flex-col gap-3 border-t border-navy-100 pt-4">
          <h3 className="text-sm font-semibold text-ink">Úkoly k zakázce</h3>
          {shown.length > 0 ? (
            <AdminTaskRows tasks={shown} today={pragueToday()} showMember={false} />
          ) : (
            <p className="text-sm text-quiet">Žádný rozpracovaný úkol.</p>
          )}
          {team.current.status !== 'disabled' && (
            <details>
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-navy-700">
                Zadat úkol pro {team.current.name}
              </summary>
              <div className="mt-2">
                <TeamTaskForm
                  targets={{
                    members: [{ id: team.current.id, name: team.current.name, invited: team.current.status === 'invited' }],
                    projects: [{ id: projectId, name: projectName, memberId: team.current.id }],
                  }}
                  fixed={{ memberId: team.current.id, projectId }}
                />
              </div>
            </details>
          )}
        </div>
      )}
    </Card>
  )
}
