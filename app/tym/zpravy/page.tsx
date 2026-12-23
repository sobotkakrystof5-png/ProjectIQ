import { ChatLive } from '@/components/chat/chat-live'
import { ThreadList } from '@/components/chat/thread-list'
import { EmptyState } from '@/components/ws/brand/empty-state'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { listTeamThreads } from '@/lib/team/chat'
import { requireTeam } from '@/lib/team/context'
import { TEAM_MESSAGES_PATH } from '@/lib/team/paths'

export const metadata = { title: 'Zprávy' }

// Zprávy (R-214, TM03): chaty s klienty zakázek, které má člověk na starost.
// Zakázka bez klientského prostoru chat nemá.
export default async function TeamMessagesPage() {
  const ctx = await requireTeam(TEAM_MESSAGES_PATH)
  const threads = await listTeamThreads(ctx.memberId)
  const unread = threads.reduce((sum, t) => sum + t.unread, 0)

  return (
    <TeamShell ctx={ctx} section="zpravy">
      <ChatLive stateUrl="/api/tym/zpravy/stav" unread={unread} />
      <TeamPageHeader title="Zprávy" eyebrow={unread > 0 ? `Nepřečtené: ${unread}` : undefined} />
      <TeamContent>
        {threads.length === 0 ? (
          <EmptyState
            title="Zatím tu žádný chat není"
            description="Chat se objeví u zakázky, kterou máte na starost a kterou klient vidí ve svém prostoru."
          />
        ) : (
          <div className="overflow-hidden rounded-panel border border-navy-100 bg-surface">
            <ThreadList threads={threads} activeId={null} hrefBase={TEAM_MESSAGES_PATH} viewer="team" empty="" />
          </div>
        )}
      </TeamContent>
    </TeamShell>
  )
}
