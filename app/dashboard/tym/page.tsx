import type { Metadata } from 'next'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead } from '@/components/admin/card'
import { TeamInviteForm } from '@/components/admin/team/invite-form'
import { TeamMembersList } from '@/components/admin/team/members-list'
import { requireAdminPage } from '@/lib/auth'
import { isTeamReady, listTeamMembers } from '@/lib/admin/team/service'

export const metadata: Metadata = { title: 'Tým' }
export const dynamic = 'force-dynamic'

/**
 * Tým (R-214, TM01): lidé, kteří dělají weby pro VIZEON. Pozvat, vypnout,
 * zapsat NDA. Zakázku člověku přidělíte v jejím detailu. Co dělají, přibude v TM06.
 */

export default async function TeamPage() {
  await requireAdminPage()
  const ready = await isTeamReady()
  const members = ready ? await listTeamMembers() : []
  const withoutNda = members.filter((m) => m.status !== 'disabled' && !m.ndaOn).length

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
