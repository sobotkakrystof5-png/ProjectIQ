import Link from 'next/link'
import { ArrowLeftRight, CalendarDays, Globe, LayoutGrid, ListChecks, MessagesSquare, Phone, Receipt } from 'lucide-react'
import { signOutClient } from '@/app/klient/actions'
import { touchThread } from '@/app/klient/zpravy/actions'
import { Logo } from '@/components/ws/brand'
import { ChatLive } from '@/components/chat/chat-live'
import { ThreadList } from '@/components/chat/thread-list'
import { listClientThreads, totalUnread } from '@/lib/portal/chat'
import { getPortalContext, type PortalContext } from '@/lib/portal/context'
import { loadStudio } from '@/lib/portal/studio'
import { loadClientWorkItems } from '@/lib/portal/process'
import { loadClientSites } from '@/lib/portal/managed-sites'
import { countClientTurn } from '@/lib/process/model'
import { StudioAvatar } from '@/components/portal/studio-avatar'
import { telHref } from '@/lib/contacts/href'
import { PORTAL_SPACES_PATH } from '@/lib/portal/paths'
import type { ChatThreadSummary } from '@/lib/chat/types'
import { cn } from '@/lib/utils'

/**
 * Klientský prostor rozvržený jako Slack, jen jednodušší (KP15, R-123).
 * Vlevo firma klienta, Přehled, zakázky jako kanály (nepřečtené tučně
 * s počtem), Kalendář, Proces (KP19) a Faktury, dole kontakt na Kryštofa (KP18).
 * Uprostřed obsah stránky. Na telefonu jako WhatsApp: dole lišta Přehled ·
 * Zprávy · Kalendář · Proces · Faktury, nahoře telefon na jedno klepnutí a chat přes celou
 * obrazovku. Sekce `konzultace` je od KP18 v menu „Kalendář" (adresa zůstala).
 */

export type ClientSection = 'zpravy' | 'prehled' | 'faktury' | 'konzultace' | 'proces' | 'sprava'

const NAV: { section: ClientSection; href: string; label: string; icon: typeof LayoutGrid }[] = [
  { section: 'prehled', href: '/klient', label: 'Přehled', icon: LayoutGrid },
  { section: 'zpravy', href: '/klient/zpravy', label: 'Zprávy', icon: MessagesSquare },
  { section: 'konzultace', href: '/klient/konzultace', label: 'Kalendář', icon: CalendarDays },
  { section: 'proces', href: '/klient/proces', label: 'Proces', icon: ListChecks },
  { section: 'faktury', href: '/klient/faktury', label: 'Faktury', icon: Receipt },
]

// Web ve správě (R-213): položka jen pro klienta, který web ve správě má.
const SITE_NAV = { section: 'sprava' as const, href: '/klient/sprava', label: 'Web', icon: Globe }

export async function ClientShell({
  ctx,
  section,
  activeProjectId = null,
  fullScreenOnPhone = false,
  threads: given,
  children,
}: {
  ctx: PortalContext
  section: ClientSection
  activeProjectId?: string | null
  /** Chat na telefonu přes celou obrazovku, bez spodní lišty. */
  fullScreenOnPhone?: boolean
  /** Vlákna, když je stránka už načetla (přehled je potřebuje taky). */
  threads?: ChatThreadSummary[]
  children: React.ReactNode
}) {
  const [threads, studio, workItems, sites] = await Promise.all([
    given ?? listClientThreads(ctx.clientId).catch(() => []),
    loadStudio(ctx.clientId).catch(() => null),
    loadClientWorkItems(ctx.clientId).catch(() => []),
    loadClientSites(ctx.clientId, ctx.memberId).catch(() => []),
  ])
  const nav = sites.length > 0 || section === 'sprava' ? [...NAV.slice(0, 4), SITE_NAV, ...NAV.slice(4)] : NAV
  const unread = totalUnread(threads)
  const onTurn = countClientTurn(workItems)
  const badge = (n: ClientSection) => (n === 'zpravy' ? unread : n === 'proces' ? onTurn : 0)
  const tel = telHref(studio?.phone)

  return (
    <div className="flex h-dvh overflow-hidden bg-ground">
      <ChatLive
        stateUrl="/api/klient/zpravy/stav"
        projectId={activeProjectId ?? undefined}
        touch={activeProjectId ? touchThread : undefined}
        unread={unread}
      />

      <aside className="hidden w-72 shrink-0 flex-col border-r border-navy-100 bg-surface md:flex">
        <div className="border-b border-navy-100 px-4 py-3">
          <Link href="/klient" className="inline-flex min-h-11 items-center" aria-label="ZakazIQ, přehled">
            <Logo size={26} wordmark />
          </Link>
          <p className="truncate text-sm font-semibold text-ink">{ctx.clientName}</p>
          {ctx.spaceCount > 1 && (
            <Link href={PORTAL_SPACES_PATH} prefetch={false} className="-mx-1 inline-flex min-h-11 items-center gap-1.5 rounded-chip px-1 text-xs text-quiet hover:text-ink">
              <ArrowLeftRight size={14} strokeWidth={1.5} aria-hidden="true" />
              Přepnout firmu
            </Link>
          )}
        </div>
        <nav className="px-2 py-2" aria-label="Klientský prostor">
          {nav.filter((n) => n.section !== 'zpravy').map((n) => (
            <Link
              key={n.section}
              href={n.href}
              aria-current={section === n.section ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center gap-2.5 rounded-chip px-3 text-sm',
                section === n.section ? 'bg-navy-50 font-semibold text-ink' : 'text-quiet hover:bg-navy-50 hover:text-ink',
              )}
            >
              <n.icon size={17} strokeWidth={1.5} aria-hidden="true" />
              {n.label}
              {badge(n.section) > 0 && (
                <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-signal px-1 text-[11px] font-semibold text-signal-ink">
                  <span className="sr-only">Čeká na vás: </span>
                  {badge(n.section) > 99 ? '99+' : badge(n.section)}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <p className="px-5 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-quiet">Zakázky</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ThreadList threads={threads} activeId={activeProjectId} hrefBase="/klient/zpravy" viewer="client" empty="Zatím tu žádná zakázka není." />
        </div>
        {studio && (
          <div className="flex items-center gap-2 border-t border-navy-100 px-4 py-3">
            <StudioAvatar contact={studio} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-quiet">Váš kontakt</p>
              <p className="truncate text-sm font-semibold text-ink">{studio.name ?? 'Napište mi'}</p>
            </div>
            {tel && (
              <a href={tel} aria-label={`Zavolat${studio.name ? `: ${studio.name}` : ''}`} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-chip text-navy-700 hover:bg-navy-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Phone size={18} strokeWidth={1.5} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
        <div className="border-t border-navy-100 px-2 pt-2">
          <Link href="/klient/soukromi" className="flex min-h-11 w-full items-center rounded-chip px-3 text-sm text-quiet hover:bg-navy-50 hover:text-ink">
            Vaše údaje
          </Link>
        </div>
        <form action={signOutClient} className="p-2 pt-0">
          <button type="submit" className="flex min-h-11 w-full items-center rounded-chip px-3 text-sm text-quiet hover:bg-navy-50 hover:text-ink">
            Odhlásit
          </button>
        </form>
      </aside>

      <main className={cn('flex min-w-0 flex-1 flex-col', !fullScreenOnPhone && 'pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0')}>
        {children}
      </main>

      {!fullScreenOnPhone && (
        <nav
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-navy-100 bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
          aria-label="Klientský prostor"
        >
          {nav.map((n) => (
            <Link
              key={n.section}
              href={n.href}
              aria-current={section === n.section ? 'page' : undefined}
              className={cn('relative flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs', section === n.section ? 'font-semibold text-navy-700' : 'text-quiet')}
            >
              <n.icon size={20} strokeWidth={1.5} aria-hidden="true" />
              {n.label}
              {badge(n.section) > 0 && (
                <span className="absolute right-[18%] top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-signal px-1 text-[11px] font-semibold text-signal-ink">
                  {badge(n.section) > 99 ? '99+' : badge(n.section)}
                </span>
              )}
            </Link>
          ))}
        </nav>
      )}
    </div>
  )
}

/**
 * Hlavička obsahu: na telefonu jméno firmy, telefon na Kryštofa na jedno
 * klepnutí (KP18) a odhlášení, na počítači jen nadpis. Kontext i kontakt jsou
 * v cache požadavku, další dotaz do databáze to nestojí.
 */
export async function ClientPageHeader({ title, clientName }: { title: string; clientName: string }) {
  const ctx = await getPortalContext()
  const studio = ctx ? await loadStudio(ctx.clientId).catch(() => null) : null
  const tel = telHref(studio?.phone)
  return (
    <header className="flex items-center justify-between gap-3 border-b border-navy-100 bg-surface px-4 py-3 md:px-6">
      <div className="min-w-0">
        {ctx && ctx.spaceCount > 1 ? (
          <Link href={PORTAL_SPACES_PATH} prefetch={false} className="relative z-10 -my-3.5 inline-flex min-h-11 max-w-full items-center gap-1 text-xs text-quiet underline-offset-2 hover:underline md:hidden">
            <span className="min-w-0 truncate">{clientName}</span>
            <span className="sr-only">, přepnout firmu</span>
            <ArrowLeftRight size={12} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
          </Link>
        ) : (
          <p className="truncate text-xs text-quiet md:hidden">{clientName}</p>
        )}
        <h1 className="truncate text-lg font-semibold text-ink md:text-xl">{title}</h1>
      </div>
      <div className="flex shrink-0 items-center gap-1 md:hidden">
        {tel && (
          <a href={tel} aria-label="Zavolat" className="inline-flex h-11 w-11 items-center justify-center rounded-chip text-navy-700 hover:bg-navy-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Phone size={20} strokeWidth={1.5} aria-hidden="true" />
          </a>
        )}
        <form action={signOutClient}>
          <button type="submit" className="inline-flex min-h-11 items-center rounded-chip px-3 text-sm text-quiet hover:bg-navy-50">
            Odhlásit
          </button>
        </form>
      </div>
    </header>
  )
}
