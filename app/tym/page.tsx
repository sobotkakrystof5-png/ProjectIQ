import Link from 'next/link'
import { EmptyState } from '@/components/ws/brand/empty-state'
import { TeamProjectList } from '@/components/team/project-list'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_HOME_PATH, TEAM_PROJECTS_PATH } from '@/lib/team/paths'
import { loadTeamProjects } from '@/lib/team/projects'

export const metadata = { title: 'Přehled' }

export default async function TeamHomePage() {
  const ctx = await requireTeam(TEAM_HOME_PATH)
  const projects = await loadTeamProjects(ctx.memberId)
  const open = projects.filter((p) => !p.closed && p.status !== 'done')
  const firstName = (ctx.chatName ?? ctx.name).split(' ')[0]

  return (
    <TeamShell ctx={ctx} section="prehled">
      <TeamPageHeader title={`Dobrý den, ${firstName}`} eyebrow="Přehled" />
      <TeamContent>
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
      </TeamContent>
    </TeamShell>
  )
}
