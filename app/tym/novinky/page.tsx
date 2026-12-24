import { EmptyState } from '@/components/ws/brand/empty-state'
import { TeamNewsList } from '@/components/team/news-list'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { requireTeam } from '@/lib/team/context'
import { TEAM_NEWS_PATH } from '@/lib/team/paths'
import { loadTeamNews } from '@/lib/team/stats'

export const metadata = { title: 'Novinky' }

// Novinky pro tým (R-214, TM09): co je v prostoru nového a oznámení od Kryštofa.
export default async function TeamNewsPage() {
  const ctx = await requireTeam(TEAM_NEWS_PATH)
  const news = await loadTeamNews(ctx.memberId, 30)
  return (
    <TeamShell ctx={ctx} section="novinky">
      <TeamPageHeader title="Novinky" />
      <TeamContent>
        {news.length === 0 ? (
          <EmptyState title="Zatím žádné novinky" description="Když Kryštof něco oznámí nebo v prostoru přibude nová věc, najdete to tady." />
        ) : (
          <div className="max-w-3xl rounded-box border border-navy-100 bg-surface p-4 md:p-5">
            <TeamNewsList news={news} />
          </div>
        )}
      </TeamContent>
    </TeamShell>
  )
}
