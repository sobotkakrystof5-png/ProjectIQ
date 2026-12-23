import Link from 'next/link'
import { FolderKanban, LayoutGrid, LogOut, UserRound } from 'lucide-react'
import { signOutTeam } from '@/app/tym/actions'
import { Logo } from '@/components/ws/brand'
import { TEAM_HOME_PATH, TEAM_PROFILE_PATH, TEAM_PROJECTS_PATH } from '@/lib/team/paths'
import type { TeamContext } from '@/lib/team/context'
import { cn } from '@/lib/utils'

/**
 * Kostra prostoru Tým (R-214, TM02) v Dílkách: vlevo tmavý panel s logem
 * a menu (plán oddíl 6), na telefonu spodní lišta. Zatím jen části, které
 * fungují (R-043): Přehled, Zakázky a Profil. Zprávy, Úkoly, Kalendář, Hovory
 * a Novinky přibudou v TM03–TM09.
 */

export type TeamSection = 'prehled' | 'zakazky' | 'profil'

const NAV: { section: TeamSection; href: string; label: string; icon: typeof LayoutGrid }[] = [
  { section: 'prehled', href: TEAM_HOME_PATH, label: 'Přehled', icon: LayoutGrid },
  { section: 'zakazky', href: TEAM_PROJECTS_PATH, label: 'Zakázky', icon: FolderKanban },
  { section: 'profil', href: TEAM_PROFILE_PATH, label: 'Profil', icon: UserRound },
]

export function TeamShell({
  ctx,
  section,
  children,
}: {
  ctx: TeamContext
  section: TeamSection
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-dvh bg-ground">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-navy-950 text-navy-200 md:flex">
        <div className="px-5 pb-4 pt-5">
          <Link href={TEAM_HOME_PATH} className="inline-flex min-h-11 items-center" aria-label="ZakazIQ Tým, přehled">
            <Logo size={28} wordmark onDark />
          </Link>
          <p className="mt-1 font-num text-xs uppercase tracking-[0.12em] text-navy-400">Tým · VIZEON</p>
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
              {n.label}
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

      <main className="flex min-w-0 flex-1 flex-col pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0">{children}</main>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-navy-100 bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        aria-label="Tým"
      >
        {NAV.map((n) => (
          <Link
            key={n.section}
            href={n.href}
            aria-current={section === n.section ? 'page' : undefined}
            className={cn(
              'flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs',
              section === n.section ? 'font-semibold text-navy-700' : 'text-quiet',
            )}
          >
            <n.icon size={20} strokeWidth={1.5} aria-hidden="true" />
            {n.label}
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
        <form action={signOutTeam}>
          <button type="submit" className="inline-flex min-h-11 items-center rounded-chip px-3 text-sm text-quiet hover:bg-navy-50">
            Odhlásit
          </button>
        </form>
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
