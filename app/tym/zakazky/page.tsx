import { EmptyState } from '@/components/ws/brand/empty-state'
import { TeamProjectList } from '@/components/team/project-list'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_PROJECTS_PATH } from '@/lib/team/paths'
import { loadTeamProjects } from '@/lib/team/projects'

export const metadata = { title: 'Zakázky' }

function openLabel(n: number): string {
  if (n === 0) return 'Nic rozpracovaného'
  if (n === 1) return '1 rozpracovaná'
  if (n >= 2 && n <= 4) return `${n} rozpracované`
  return `${n} rozpracovaných`
}

export default async function TeamProjectsPage() {
  const ctx = await requireTeam(TEAM_PROJECTS_PATH)
  const projects = await loadTeamProjects(ctx.memberId)
  const open = projects.filter((p) => !p.closed && p.status !== 'done')
  const done = projects.filter((p) => p.closed || p.status === 'done')

  return (
    <TeamShell ctx={ctx} section="zakazky">
      <TeamPageHeader title="Zakázky" eyebrow={openLabel(open.length)} />
      <TeamContent>
        {projects.length === 0 ? (
          <EmptyState
            title="Zatím nemáte žádnou zakázku"
            description="Až vám Kryštof přidělí zakázku, objeví se tady se zadáním, etapami a podklady."
          />
        ) : (
          <div className="space-y-8">
            {open.length > 0 && (
              <section aria-labelledby="otevrene">
                <h2 id="otevrene" className="mb-3 text-lg font-semibold text-ink">
                  Rozpracované
                </h2>
                <TeamProjectList projects={open} />
              </section>
            )}
            {done.length > 0 && (
              <section aria-labelledby="hotove">
                <h2 id="hotove" className="mb-3 text-lg font-semibold text-ink">
                  Hotové
                </h2>
                <TeamProjectList projects={done} />
              </section>
            )}
          </div>
        )}
      </TeamContent>
    </TeamShell>
  )
}
