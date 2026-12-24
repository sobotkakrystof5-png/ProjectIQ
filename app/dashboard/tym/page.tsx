import type { Metadata } from 'next'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead } from '@/components/admin/card'
import { TeamInviteForm } from '@/components/admin/team/invite-form'
import { TeamMembersList } from '@/components/admin/team/members-list'
import { TeamTaskForm } from '@/components/admin/team/task-form'
import { AdminReviewList, AdminTaskRows } from '@/components/admin/team/task-rows'
import { requireAdminPage } from '@/lib/auth'
import { isTeamReady, listTeamMembers } from '@/lib/admin/team/service'
import { isTasksReady, listAdminTasks, taskTargets } from '@/lib/admin/team/tasks'
import { listWorkReviews } from '@/lib/admin/team/work'
import { WorkReviewList } from '@/components/admin/team/work-review-list'
import { TeamActivityFeed } from '@/components/admin/team/activity-feed'
import { loadTeamActivity } from '@/lib/admin/team/activity'
import { loadTeamStatsAll } from '@/lib/admin/team/stats'
import { TeamStatsTable } from '@/components/admin/team/team-stats'
import Link from 'next/link'
import { pragueToday } from '@/lib/ws/time'

export const metadata: Metadata = { title: 'Tým' }
export const dynamic = 'force-dynamic'

/**
 * Tým (R-214, TM01, TM04–TM06, TM09): lidé, kteří dělají weby pro VIZEON. Ke kontrole
 * (hotová práce pro klienta a odevzdané úkoly), Co se děje (posledních 8, celé
 * a živě na /dashboard/tym/deje), zadat úkol, otevřené úkoly, pak lidé: pozvat,
 * vypnout, zapsat NDA, detail člověka, čísla po lidech (TM09). Zakázku člověku
 * přidělíte v jejím detailu.
 */

export default async function TeamPage() {
  await requireAdminPage()
  const ready = await isTeamReady()
  const [members, statsRows] = ready ? await Promise.all([listTeamMembers(), loadTeamStatsAll()]) : [[], []]
  const withoutNda = members.filter((m) => m.status !== 'disabled' && !m.ndaOn).length
  const tasksReady = ready && (await isTasksReady())
  const [tasks, targets, work, activity] = tasksReady
    ? await Promise.all([listAdminTasks(), taskTargets(), listWorkReviews(), loadTeamActivity({ memberId: null, projectId: null, kind: null }, 8)])
    : [{ review: [], open: [], recent: [] }, { members: [], projects: [] }, [], []]
  const toReview = tasks.review.length + work.length
  const today = pragueToday()

  return (
    <PageShell width="default">
      <PageHeader
        title="Tým"
        subtitle="Lidé, kteří pro vás dělají weby. Vidí jen zakázky, které jim přidělíte, a nikdy ne peníze."
        subtitleFont="sans"
      />

      {!ready ? (
        <EmptyState
          size="large"
          title="Tým čeká na nastavení"
          description="V databázi chybí tabulky týmu (migrace 195). Po jejím spuštění tu pozvete první lidi."
        />
      ) : (
        <>
          {toReview > 0 && (
            <Card id="ke-kontrole">
              <CardHead
                title={`Ke kontrole: ${toReview}`}
                hint="Hotová práce pro klienta a odevzdané úkoly. Klient uvidí práci, až ji schválíte."
              />
              {work.length > 0 && (
                <div className={tasks.review.length > 0 ? 'mb-6' : undefined}>
                  <h3 className="mb-2 text-sm font-semibold text-ink">Hotová práce pro klienta</h3>
                  <WorkReviewList reviews={work} />
                </div>
              )}
              {tasks.review.length > 0 && (
                <>
                  {work.length > 0 && <h3 className="mb-2 text-sm font-semibold text-ink">Odevzdané úkoly</h3>}
                  <AdminReviewList tasks={tasks.review} />
                </>
              )}
            </Card>
          )}

          {tasksReady && members.length > 0 && (
            <Card id="deje">
              <CardHead title="Co se děje" hint="Poslední zápisy práce, odevzdané úkoly a zprávy klientům." />
              <TeamActivityFeed items={activity} />
              <Link
                href="/dashboard/tym/deje"
                className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-navy-700 hover:underline"
              >
                Všechno, s filtrem a živě
              </Link>
            </Card>
          )}

          {tasksReady && targets.members.length > 0 && (
            <Card id="zadat-ukol">
              <CardHead
                title="Zadat úkol"
                hint="Úkol může patřit k zakázce, kterou člověk má, nebo být bez ní. Člověku přijde upozornění a e-mail."
              />
              <TeamTaskForm targets={targets} />
            </Card>
          )}

          {tasksReady && (tasks.open.length > 0 || tasks.recent.length > 0) && (
            <Card id="ukoly">
              <CardHead
                title="Úkoly v práci"
                hint={tasks.open.length === 0 ? 'Teď nikdo nic rozpracovaného nemá.' : 'Po termínu nahoře.'}
              />
              {tasks.open.length > 0 && <AdminTaskRows tasks={tasks.open} today={today} />}
              {tasks.recent.length > 0 && (
                <details className="mt-4">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-navy-700">
                    Hotové a zrušené za 14 dní ({tasks.recent.length})
                  </summary>
                  <div className="mt-2">
                    <AdminTaskRows tasks={tasks.recent} today={today} />
                  </div>
                </details>
              )}
            </Card>
          )}

          {statsRows.length > 0 && (
            <Card id="cisla">
              <CardHead title="Čísla týmu" hint="Stejná čísla, jaká vidí každý ve svém Přehledu. Zakázka se počítá tomu, kdo ji měl při uzavření." />
              <TeamStatsTable rows={statsRows} />
            </Card>
          )}

          <Card>
            <CardHead
              title="Pozvat člověka"
              hint="Přijde mu e-mail s odkazem. Heslo si nastaví sám a přidá si ověřovací aplikaci do telefonu."
            />
            <TeamInviteForm />
          </Card>

          <Card>
            <CardHead
              title="Lidé v týmu"
              hint={
                withoutNda > 0
                  ? `NDA chybí u ${withoutNda === 1 ? 'jednoho člověka' : `${withoutNda} lidí`}. Připravte ji ve Smlouvách a datum podpisu zapište sem.`
                  : 'Zakázku člověku přidělíte v detailu zakázky, v kartě Tým.'
              }
            />
            <TeamMembersList members={members} />
          </Card>
        </>
      )}
    </PageShell>
  )
}
