import Link from 'next/link'
import { Card, CardHead } from '@/components/admin/card'
import { projectTeam } from '@/lib/admin/team/service'
import { AssignMemberSelect } from './assign-member'

/**
 * Kdo z týmu má zakázku na starost (R-214, D-T8). Vlastní dotaz v Suspense,
 * ať nebrzdí zbytek stránky; bez migrace 195 se nekreslí.
 */
export async function ProjectTeamCard({ projectId }: { projectId: string }) {
  const team = await projectTeam(projectId).catch(() => null)
  if (!team) return null
  const hasPeople = team.options.length > 0 || team.current !== null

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
    </Card>
  )
}
