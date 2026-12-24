import Link from 'next/link'
import { ListChecks, MessageSquare, PenLine, Timer } from 'lucide-react'
import { EmptyState } from '@/components/ws/brand/empty-state'
import { MarkTeamNotificationsRead } from '@/components/team/mark-read'
import { TeamContent, TeamPageHeader, TeamShell } from '@/components/team/team-shell'
import { loadTeamNotifications } from '@/lib/team/chat'
import { requireTeam } from '@/lib/team/context'
import { TEAM_NOTIFICATIONS_PATH } from '@/lib/team/paths'
import { cn } from '@/lib/utils'
import { readTeamNotifications } from '../zpravy/actions'

export const metadata = { title: 'Upozornění' }

const WHEN = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' })

// Zvonek prostoru Tým (R-214, TM03, TM04): zprávy od klientů u zakázek, které má
// člověk na starost, a úkoly (nový, vrácený, schválený, termín). Nepřečtené tučně a s tečkou; otevřením stránky přečtené.
export default async function TeamNotificationsPage() {
  const ctx = await requireTeam(TEAM_NOTIFICATIONS_PATH)
  const items = await loadTeamNotifications(ctx.memberId)
  const unread = items.filter((n) => !n.read).length

  return (
    <TeamShell ctx={ctx} section="upozorneni">
      <MarkTeamNotificationsRead action={readTeamNotifications} pending={unread > 0} />
      <TeamPageHeader title="Upozornění" eyebrow={unread > 0 ? `Nové: ${unread}` : undefined} />
      <TeamContent>
        {items.length === 0 ? (
          <EmptyState title="Žádná upozornění" description="Když vám klient napíše nebo dostanete úkol, dáme vám vědět tady a e-mailem." />
        ) : (
          <ul className="divide-y divide-navy-50 overflow-hidden rounded-panel border border-navy-100 bg-surface">
            {items.map((n) => {
              const body = (
                <>
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700">
                    {n.type.startsWith('task_') ? (
                      <ListChecks size={16} strokeWidth={1.5} aria-hidden="true" />
                    ) : n.type.startsWith('work_') ? (
                      <PenLine size={16} strokeWidth={1.5} aria-hidden="true" />
                    ) : n.type === 'timer_running' ? (
                      <Timer size={16} strokeWidth={1.5} aria-hidden="true" />
                    ) : (
                      <MessageSquare size={16} strokeWidth={1.5} aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className={cn('truncate text-sm text-ink', n.read ? 'font-medium' : 'font-semibold')}>{n.title}</span>
                      <span className="shrink-0 font-num text-xs text-quiet">{WHEN.format(new Date(n.createdAt))}</span>
                    </span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-quiet">{n.body}</span>}
                  </span>
                  {!n.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-signal" aria-label="Nové" />}
                </>
              )
              return (
                <li key={n.id}>
                  {n.link ? (
                    <Link href={n.link} className="flex min-h-16 items-start gap-3 px-4 py-3 hover:bg-navy-50/60">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex min-h-16 items-start gap-3 px-4 py-3">{body}</div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </TeamContent>
    </TeamShell>
  )
}
