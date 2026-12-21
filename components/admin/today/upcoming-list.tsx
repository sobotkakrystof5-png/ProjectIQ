import Link from 'next/link'
import { MessageCircle, Video } from 'lucide-react'
import type { TodayEvent } from '@/lib/admin-today'
import { cn, formatDateTime } from '@/lib/utils'

const rowClass = 'flex min-h-[44px] items-center justify-between gap-3 rounded-chip px-3 py-2 text-sm hover:bg-navy-50'

/**
 * Nejbližší schůzky a hovory na Dnes (SC05). Schůzka s Meetem má vedle
 * řádku „Připojit se" (nová karta); na telefonu jen ikona s popiskem pro
 * čtečku, plocha 44 px.
 */
export function UpcomingList({ events }: { events: TodayEvent[] }) {
  return (
    <ul>
      {events.slice(0, 5).map((e) => (
        <li key={e.id} className="flex items-center gap-1">
          <Link href={e.href} className={cn(rowClass, 'min-w-0 flex-1')}>
            <span className="min-w-0">
              <span className="block truncate font-medium text-ink">{e.label}</span>
              {e.detail && <span className="block truncate text-xs text-quiet">{e.detail}</span>}
            </span>
            <span className="shrink-0 font-num text-xs text-quiet">{formatDateTime(e.at)}</span>
          </Link>
          {e.whatsappHref && (
            <a
              href={e.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Připomenout přes WhatsApp: ${e.label}`}
              title="Připomenout přes WhatsApp"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold text-navy-700 transition-colors hover:bg-navy-50"
            >
              <MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">Připomenout</span>
            </a>
          )}
          {e.joinUrl && (
            <a
              href={e.joinUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Připojit se: ${e.label}`}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold text-navy-700 transition-colors hover:bg-navy-50"
            >
              <Video size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">Připojit se</span>
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}
