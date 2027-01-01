import Link from 'next/link'
import { Suspense } from 'react'
import { Bell } from 'lucide-react'
import { LogoutButton } from '@/app/dashboard/LogoutButton'
import { EMPTY_COUNTS, formatBadge, type AdminCounts } from '@/lib/admin-nav'
import { cn } from '@/lib/utils'
import { AdminMobileTabs, AdminNavList } from './admin-nav'
import { AdminRoot } from './admin-root'
import { AdminSearch } from './admin-search'
import { AssistantLauncher } from './assistant-launcher'

function Logo() {
  return (
    <Link href="/dashboard" className="flex min-h-11 items-center gap-2.5" aria-label="ZakazIQ, přejít na Dnes">
      <span className="flex h-8 w-8 items-center justify-center rounded-tiny bg-navy-700">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="2" width="5" height="5" rx="1" fill="white" fillOpacity="0.9" />
          <rect x="9" y="2" width="5" height="5" rx="1" fill="white" fillOpacity="0.5" />
          <rect x="2" y="9" width="5" height="5" rx="1" fill="white" fillOpacity="0.5" />
          <rect x="9" y="9" width="5" height="5" rx="1" fill="white" fillOpacity="0.9" />
        </svg>
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-ink">ZakazIQ</span>
    </Link>
  )
}

function BellLink({ count }: { count: number }) {
  return (
    <Link
      href="/dashboard/notifications"
      title="Oznámení"
      aria-label={count > 0 ? `Oznámení, nepřečtených ${count}` : 'Oznámení'}
      className="relative flex h-11 w-11 items-center justify-center rounded-chip text-quiet hover:bg-navy-50 hover:text-ink"
    >
      <Bell size={18} strokeWidth={1.5} aria-hidden="true" />
      {count > 0 && (
        <span className="absolute right-1 top-1 min-w-[16px] rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white">
          {formatBadge(count)}
        </span>
      )}
    </Link>
  )
}

/**
 * Kostra se nečeká na čísla u odznaků (AD06). `counts` je příslib, ne hodnota:
 * menu, hledání i obsah se vykreslí hned a odznaky doskočí, až databáze
 * odpoví. Dokud neodpoví, kreslí se menu s nulami — ne kostlivec, protože
 * položky menu jsou známé a blikat by neměly.
 */
async function Badges({
  counts,
  render,
}: {
  counts: Promise<AdminCounts>
  render: (counts: AdminCounts) => React.ReactNode
}) {
  return render(await counts)
}

/**
 * Společná kostra administrace (KP01, R-071) pro /dashboard: postranní
 * menu na počítači, horní lišta a spodní lišta na telefonu, hledání ⌘K. Chrome
 * i obsah používá Dílky (`data-app="admin"`, app/admin-tokens.css); písma nese
 * <html> v kořenovém layoutu (R-081).
 */
export function AdminShell({
  email,
  counts,
  children,
}: {
  email: string
  counts: Promise<AdminCounts>
  children: React.ReactNode
}) {
  const initials = email.slice(0, 2).toUpperCase()
  const withCounts = (render: (c: AdminCounts) => React.ReactNode, fallback: React.ReactNode) => (
    <Suspense fallback={fallback}>
      <Badges counts={counts} render={render} />
    </Suspense>
  )
  return (
    <AdminRoot>
      <a
        href="#obsah"
        className="sr-only z-50 rounded-chip bg-surface px-3 py-2 text-sm font-medium text-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Přeskočit na obsah
      </a>

      {/* Počítač: pevné postranní menu */}
      <aside className="hidden font-ws print:!hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-64 lg:flex-col border-r border-navy-100 bg-surface">
        <div className="flex items-center justify-between gap-2 px-4 py-4">
          <Logo />
          {withCounts((c) => <BellLink count={c.notifications} />, <BellLink count={0} />)}
        </div>
        <div className="px-3 pb-3">
          <AdminSearch className="w-full" />
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {withCounts((c) => <AdminNavList counts={c} />, <AdminNavList counts={EMPTY_COUNTS} />)}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-navy-100 px-4 py-3">
          <Link href="/dashboard/profil" className="flex min-w-0 items-center gap-2" title="Profil a statistiky">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-700 text-[11px] font-bold text-white">
              {initials}
            </span>
            <span className="truncate text-xs text-quiet">{email.split('@')[0]}</span>
          </Link>
          <LogoutButton />
        </div>
      </aside>

      <div className="lg:pl-64 print:!pl-0">
        {/* Telefon: horní lišta */}
        <header className="sticky top-0 z-20 flex print:hidden items-center justify-between gap-2 border-b border-navy-100 bg-surface px-4 py-2 font-ws lg:hidden">
          <Logo />
          <div className="flex items-center gap-1">
            <AdminSearch />
            {withCounts((c) => <BellLink count={c.notifications} />, <BellLink count={0} />)}
          </div>
        </header>

        {/* Šířku a okraje si volí stránka přes <PageShell> (AD05); kostra drží
            jen místo pro spodní lištu telefonu. */}
        <main id="obsah" className="pb-24 lg:pb-6 print:pb-0">
          {children}
        </main>
      </div>

      <div className="font-ws print:hidden">
        {withCounts((c) => <AdminMobileTabs counts={c} />, <AdminMobileTabs counts={EMPTY_COUNTS} />)}
      </div>

      {/* Asistent je dostupný z každé obrazovky; otevírá ho ⌘K (AD14). */}
      <AssistantLauncher />
    </AdminRoot>
  )
}
