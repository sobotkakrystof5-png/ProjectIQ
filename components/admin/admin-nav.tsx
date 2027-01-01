'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Menu } from 'lucide-react'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  ADMIN_MOBILE_TABS,
  ADMIN_NAV,
  ADMIN_UTILITY_NAV,
  activeHref,
  allNavItems,
  formatBadge,
  type AdminCounts,
  type NavItem,
} from '@/lib/admin-nav'
import { NavGlyph } from './admin-icons'
import { cn } from '@/lib/utils'

function Badge({ n, className }: { n: number; className?: string }) {
  if (n <= 0) return null
  return (
    <span
      className={cn(
        'ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full bg-signal px-1.5 text-[11px] font-semibold leading-5 text-signal-ink',
        className,
      )}
    >
      {formatBadge(n)}
    </span>
  )
}

/**
 * Odkaz menu se přednačte, až na něj najede myš, dotkne se ho prst nebo ho
 * zaostří klávesnice. Výchozí chování přednačítalo všech ~28 obrazovek při
 * každém načtení stránky: 28 požadavků na server, než člověk na něco klikl (R-224).
 */
function IntentLink(props: React.ComponentProps<typeof Link>) {
  const [intent, setIntent] = useState(false)
  const show = () => setIntent(true)
  return <Link {...props} prefetch={intent ? null : false} onMouseEnter={show} onTouchStart={show} onFocus={show} />
}

function NavLink({ item, active, counts, onNavigate }: { item: NavItem; active: boolean; counts: AdminCounts; onNavigate?: () => void }) {
  return (
    <IntentLink
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex min-h-[44px] items-center gap-3 rounded-chip px-3 text-sm font-medium transition-colors',
        active ? 'bg-navy-50 text-navy-700' : 'text-quiet hover:bg-navy-50/60 hover:text-ink',
      )}
    >
      <NavGlyph name={item.icon} />
      <span className="truncate">{item.label}</span>
      {item.count && <Badge n={counts[item.count]} />}
    </IntentLink>
  )
}

/** Skupiny položek menu; společné pro postranní panel i šuplík na telefonu. */
export function AdminNavList({ counts, onNavigate }: { counts: AdminCounts; onNavigate?: () => void }) {
  const pathname = usePathname()
  const current = activeHref(pathname)
  return (
    <nav aria-label="Hlavní nabídka" className="space-y-5">
      {ADMIN_NAV.map((group) => (
        <div key={group.label}>
          {group.items.length > 1 || group.label !== group.items[0].label ? (
            <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-quiet">{group.label}</p>
          ) : null}
          <ul className="space-y-0.5">
            {group.items.map((item) => (
              <li key={item.href}>
                <NavLink item={item} active={current === item.href} counts={counts} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      <ul className="space-y-0.5 border-t border-navy-100 pt-3 lg:hidden">
        {ADMIN_UTILITY_NAV.map((item) => (
          <li key={item.href}>
            <NavLink item={item} active={current === item.href} counts={counts} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Spodní lišta na telefonu: čtyři hlavní místa a „Více“ s celým menu. */
export function AdminMobileTabs({ counts }: { counts: AdminCounts }) {
  const pathname = usePathname()
  const current = activeHref(pathname)
  const [open, setOpen] = useState(false)
  const items = ADMIN_MOBILE_TABS.map((href) => allNavItems().find((i) => i.href === href)).filter(
    (i): i is NavItem => Boolean(i),
  )
  const moreActive = current !== null && !ADMIN_MOBILE_TABS.includes(current)

  return (
    <>
      <nav
        aria-label="Rychlá nabídka"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-navy-100 bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {items.map((item) => {
            const active = current === item.href
            const badge = item.count ? counts[item.count] : 0
            return (
              <li key={item.href}>
                <IntentLink
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                    active ? 'text-navy-700' : 'text-quiet',
                  )}
                >
                  <NavGlyph name={item.icon} />
                  {item.label.split(' ')[0]}
                  {badge > 0 && (
                    <span className="absolute right-[22%] top-1.5 min-w-[16px] rounded-full bg-signal px-1 text-center text-[10px] font-semibold leading-4 text-signal-ink">
                      {formatBadge(badge)}
                    </span>
                  )}
                </IntentLink>
              </li>
            )
          })}
          <li>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              className={cn(
                'flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                moreActive ? 'text-navy-700' : 'text-quiet',
              )}
            >
              <Menu size={18} strokeWidth={1.5} aria-hidden="true" />
              Více
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:hidden">
          <SheetHeader>
            <SheetTitle className="text-sm">Nabídka</SheetTitle>
            <SheetDescription className="sr-only">Všechny obrazovky administrace</SheetDescription>
          </SheetHeader>
          <AdminNavList counts={counts} onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  )
}
