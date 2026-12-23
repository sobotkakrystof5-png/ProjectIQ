import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, FolderKanban } from 'lucide-react'
import { z } from 'zod'
import { ChatLive } from '@/components/chat/chat-live'
import { ChatThread } from '@/components/chat/chat-thread'
import { ThreadList } from '@/components/chat/thread-list'
import { TeamShell } from '@/components/team/team-shell'
import { listTeamThreads, loadTeamThread } from '@/lib/team/chat'
import { requireTeam } from '@/lib/team/context'
import { TEAM_MESSAGES_PATH, TEAM_PROJECTS_PATH } from '@/lib/team/paths'
import { isTranscriptionConfigured } from '@/lib/transcribe'
import { touchTeamThread } from '../actions'

export const metadata = { title: 'Zprávy' }

// Chat s klientem u přidělené zakázky (R-214, TM03). Člověk píše svým jménem,
// klient vidí jméno, fotku a „VIZEON", Kryštof vše vidí ve svých Zprávách.
// Cizí zakázka (i po přeřazení) = 404. Na počítači vlevo seznam chatů,
// na telefonu jen chat se šipkou zpět.
export default async function TeamThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) notFound()
  const ctx = await requireTeam(`${TEAM_MESSAGES_PATH}/${id}`)
  const [thread, threads] = await Promise.all([loadTeamThread(ctx.memberId, id), listTeamThreads(ctx.memberId)])
  if (!thread) notFound()
  const unread = threads.reduce((sum, t) => sum + t.unread, 0)

  return (
    <TeamShell ctx={ctx} section="zpravy" fullScreen>
      <ChatLive stateUrl="/api/tym/zpravy/stav" projectId={id} touch={touchTeamThread} unread={unread} />
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-80 shrink-0 flex-col border-r border-navy-100 bg-surface md:flex" aria-label="Chaty">
          <h2 className="border-b border-navy-100 px-4 py-3 text-lg font-semibold text-ink">Zprávy</h2>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ThreadList threads={threads} activeId={id} hrefBase={TEAM_MESSAGES_PATH} viewer="team" empty="" />
          </div>
        </aside>
        <section className="flex min-w-0 flex-1 flex-col bg-ground" aria-label={`Zprávy k zakázce ${thread.projectName}`}>
          <header className="flex items-center gap-2 border-b border-navy-100 bg-surface px-2 py-2 sm:px-4">
            <Link
              href={TEAM_MESSAGES_PATH}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-quiet hover:bg-navy-50 md:hidden"
              aria-label="Zpět na zprávy"
            >
              <ArrowLeft size={20} strokeWidth={1.5} />
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-semibold text-ink">{thread.clientName}</h1>
              <p className="truncate text-xs text-quiet">{thread.projectName}</p>
            </div>
            <Link
              href={`${TEAM_PROJECTS_PATH}/${id}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink hover:bg-navy-50"
            >
              <FolderKanban size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">Zakázka</span>
              <span className="sr-only sm:hidden">Otevřít zakázku</span>
            </Link>
          </header>
          <ChatThread
            viewer="team"
            selfTeamMemberId={ctx.memberId}
            projectId={id}
            messages={thread.messages}
            reads={thread.reads}
            sendUrl="/api/tym/zpravy"
            attachmentBase="/api/tym/prilohy"
            transcribeUrl={isTranscriptionConfigured() ? '/api/tym/transcribe' : null}
            otherName={thread.clientName}
          />
        </section>
      </div>
    </TeamShell>
  )
}
