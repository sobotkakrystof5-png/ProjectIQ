import Link from 'next/link'
import { Bell, CalendarDays, FolderKanban, LayoutGrid, ListChecks, LogOut, MessagesSquare, Newspaper, PhoneCall, UserRound } from 'lucide-react'
import { signOutTeam } from '@/app/tym/actions'
import { Logo } from '@/components/ws/brand'
import {
  TEAM_CALENDAR_PATH,
  TEAM_CALLS_PATH,
  TEAM_HOME_PATH,
  TEAM_MESSAGES_PATH,
  TEAM_NEWS_PATH,
  TEAM_NOTIFICATIONS_PATH,
  TEAM_PROFILE_PATH,
  TEAM_PROJECTS_PATH,
  TEAM_TASKS_PATH,
} from '@/lib/team/paths'
import type { TeamContext } from '@/lib/team/context'
import { loadTeamBadges, type TeamBadges } from '@/lib/team/chat'
import { loadTeamTimer } from '@/lib/team/work'
import { pragueToday } from '@/lib/ws/time'
import { TeamTimerBar } from './work-timer'
import { WorkLogButton } from './work-log-dialog'
import { cn } from '@/lib/utils'

/**
 * Kostra prostoru Tým (R-214, TM02) v Dílkách: vlevo tmavý panel s logem
 * a menu (plán oddíl 6), na telefonu spodní lišta. Zatím jen části, které
 * fungují (R-043): Přehled, Zakázky, Úkoly, Kalendář, Hovory (TM07), Zprávy,
 * Upozornění (zvonek) a Profil. Novinky přibudou v TM09. U Úkolů (nové
 * a vrácené), Zpráv a Upozornění počet v tónu `signal`. Na telefonu je Profil
 * v záhlaví, spodní lišta má pět položek; Kalendář a Hovory jsou na telefonu
 * z Přehledu a u zakázky. Zapsat práci (TM05) je v menu, na telefonu
 * plovoucí tlačítko nad lištou; běžící stopky ukazuje pruh nahoře.
 */

export type TeamSection = 'prehled' | 'zakazky' | 'ukoly' | 'kalendar' | 'hovory' | 'zpravy' | 'upozorneni' | 'novinky' | 'profil'

type NavItem = {
  section: TeamSection
  href: string
  label: string
  icon: typeof LayoutGrid
  badge?: keyof TeamBadges
  /** Jen v levém menu (na telefonu je v záhlaví). */
  desktopOnly?: boolean
}

const NAV: NavItem[] = [
  { section: 'prehled', href: TEAM_HOME_PATH, label: 'Přehled', icon: LayoutGrid },
  { section: 'zakazky', href: TEAM_PROJECTS_PATH, label: 'Zakázky', icon: FolderKanban },
  { section: 'ukoly', href: TEAM_TASKS_PATH, label: 'Úkoly', icon: ListChecks, badge: 'openTasks' },
  { section: 'kalendar', href: TEAM_CALENDAR_PATH, label: 'Kalendář', icon: CalendarDays, desktopOnly: true },
  { section: 'hovory', href: TEAM_CALLS_PATH, label: 'Hovory', icon: PhoneCall, desktopOnly: true },
  { section: 'zpravy', href: TEAM_MESSAGES_PATH, label: 'Zprávy', icon: MessagesSquare, badge: 'unreadMessages' },
  { section: 'upozorneni', href: TEAM_NOTIFICATIONS_PATH, label: 'Upozornění', icon: Bell, badge: 'unreadNotifications' },
  { section: 'novinky', href: TEAM_NEWS_PATH, label: 'Novinky', icon: Newspaper, desktopOnly: true },
  { section: 'profil', href: TEAM_PROFILE_PATH, label: 'Profil', icon: UserRound, desktopOnly: true },
]

function Count({ n, label }: { n: number; label: string }) {
  if (n <= 0) return null
  return (
    <span
      className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-signal px-1.5 text-xs font-semibold leading-none text-signal-ink"
      aria-label={`${n} ${label}`}
    >
      {n > 99 ? '99+' : n}
    </span>
  )
}

export async function TeamShell({
  ctx,
  section,
  fullScreen = false,
  children,
}: {
  ctx: TeamContext
  section: TeamSection
  /** Chat: obsah přes celou výšku okna, na telefonu bez spodní lišty (zpět je v záhlaví). */
  fullScreen?: boolean
  children: React.ReactNode
}) {
  const [badges, timer] = await Promise.all([
    loadTeamBadges(ctx.memberId).catch((err: unknown) => {
      console.error('[tym] odznaky menu selhaly:', err instanceof Error ? err.name : 'unknown')
      return { unreadMessages: 0, unreadNotifications: 0, openTasks: 0 }
    }),
    loadTeamTimer(ctx.memberId).catch((err: unknown) => {
      console.error('[tym] stopky selhaly:', err instanceof Error ? err.name : 'unknown')
      return null
    }),
  ])
  const today = pragueToday()
  return (
    <div className="flex min-h-dvh bg-ground">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-navy-950 text-navy-200 md:flex">
        <div className="px-5 pb-4 pt-5">
          <Link href={TEAM_HOME_PATH} className="inline-flex min-h-11 items-center" aria-label="ZakazIQ Tým, přehled">
            <Logo size={28} wordmark onDark />
          </Link>
          <p className="mt-1 font-num text-xs uppercase tracking-[0.12em] text-navy-400">Tým · VIZEON</p>
          {!timer && <WorkLogButton today={today} variant="inverse" className="mt-4 w-full" />}
        </div>
        <nav className="flex flex-col gap-1 px-3" aria-label="Tým">
          {NAV.map((n) => (
            <Link
              key={n.section}
              href={n.href}
              aria-current={section === n.section ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center gap-3 rounded-chip px-3 text-sm transition-colors',
                section === n.section ? 'bg-navy-700 font-semibold text-white' : 'text-navy-200 hover:bg-navy-800 hover:text-white',
              )}
            >
              <n.icon size={18} strokeWidth={1.5} aria-hidden="true" />
              <span className="flex-1">{n.label}</span>
              {n.badge && <Count n={badges[n.badge]} label={n.badge === 'openTasks' ? 'čeká na vás' : 'nepřečtených'} />}
            </Link>
          ))}
        </nav>
        <div className="mt-auto border-t border-navy-800 px-3 py-3">
          <p className="truncate px-3 text-sm font-semibold text-white">{ctx.chatName ?? ctx.name}</p>
          <p className="truncate px-3 text-xs text-navy-400">{ctx.email}</p>
          <form action={signOutTeam} className="mt-2">
            <button
              type="submit"
              className="flex min-h-11 w-full items-center gap-3 rounded-chip px-3 text-sm text-navy-200 hover:bg-navy-800 hover:text-white"
            >
              <LogOut size={18} strokeWidth={1.5} aria-hidden="true" />
              Odhlásit
            </button>
          </form>
        </div>
      </aside>

      <main
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          fullScreen ? 'h-dvh overflow-hidden' : 'pb-[calc(136px+env(safe-area-inset-bottom))] md:pb-0',
        )}
      >
        {timer && !fullScreen && <TeamTimerBar timer={timer} today={today} />}
        {children}
      </main>

      {!timer && !fullScreen && (
        <div className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-4 z-30 md:hidden">
          <WorkLogButton today={today} className="shadow-lg shadow-navy-950/20" />
        </div>
      )}

      <nav
        className={cn(
          'fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-navy-100 bg-surface pb-[env(safe-area-inset-bottom)] md:hidden',
          fullScreen && 'hidden',
        )}
        aria-label="Tým"
      >
        {NAV.filter((n) => !n.desktopOnly).map((n) => (
          <Link
            key={n.section}
            href={n.href}
            aria-current={section === n.section ? 'page' : undefined}
            className={cn(
              'relative flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs',
              section === n.section ? 'font-semibold text-navy-700' : 'text-quiet',
            )}
          >
            <n.icon size={20} strokeWidth={1.5} aria-hidden="true" />
            {n.label}
            {n.badge && badges[n.badge] > 0 && (
              <span className="absolute right-[calc(50%-22px)] top-2">
                <Count n={badges[n.badge]} label={n.badge === 'openTasks' ? 'čeká na vás' : 'nepřečtených'} />
              </span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  )
}

/** Hlavička obsahu: nadpis, na telefonu i logo a odhlášení (menu je dole). */
export function TeamPageHeader({
  title,
  eyebrow,
  back,
  children,
}: {
  title: string
  eyebrow?: string
  back?: { href: string; label: string }
  children?: React.ReactNode
}) {
  return (
    <header className="border-b border-navy-100 bg-surface">
      <div className="flex items-center justify-between gap-3 px-4 pt-3 md:hidden">
        <Link href={TEAM_HOME_PATH} className="inline-flex min-h-11 items-center" aria-label="ZakazIQ Tým, přehled">
          <Logo size={24} wordmark />
        </Link>
        <div className="flex items-center">
          <Link
            href={TEAM_PROFILE_PATH}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-chip px-3 text-sm text-quiet hover:bg-navy-50"
          >
            <UserRound size={16} strokeWidth={1.5} aria-hidden="true" />
            Profil
          </Link>
          <form action={signOutTeam}>
            <button type="submit" className="inline-flex min-h-11 items-center rounded-chip px-3 text-sm text-quiet hover:bg-navy-50">
              Odhlásit
            </button>
          </form>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-[1100px] flex-wrap items-end justify-between gap-3 px-4 pb-4 pt-2 md:px-8 md:pt-6">
        <div className="min-w-0">
          {back && (
            <Link href={back.href} className="-ml-1 inline-flex min-h-11 items-center px-1 text-sm text-quiet hover:text-ink">
              ← {back.label}
            </Link>
          )}
          {eyebrow && <p className="font-num text-xs uppercase tracking-[0.1em] text-quiet">{eyebrow}</p>}
          <h1 className="text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[32px]">{title}</h1>
        </div>
        {children}
      </div>
    </header>
  )
}

export function TeamContent({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">{children}</div>
}
