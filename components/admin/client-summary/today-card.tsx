import Link from 'next/link'
import { ArrowRight, MailCheck } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { loadSummaryTodos } from '@/lib/admin/client-summary/store'
import { projectPath } from '@/lib/lead-origins'
import { formatDateTime } from '@/lib/utils'
import { cn } from '@/lib/utils'

/**
 * Karta „Shrnutí klientům" na Dnes (KP21): rozepsané nebo odesílané shrnutí
 * a schůzky či konzultace z posledních dnů, po kterých klient shrnutí ještě
 * nedostal. Bez migrace 152 nebo bez čehokoli k vyřízení se neukáže. Načítá
 * se zvlášť, ať nezdrží zbytek Dnes.
 */
export async function SummaryTodayCard() {
  const todos = await loadSummaryTodos().catch(() => [])
  if (todos.length === 0) return null
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <MailCheck size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Shrnutí klientům
      </h2>
      <ul className="mt-3 space-y-1">
        {todos.map((t) => {
          const href =
            t.kind === 'meeting'
              ? `/dashboard/schuzky?schuzka=${t.id}`
              : t.kind === 'draft' && t.voiceMeetingId
                ? `/dashboard/schuzky?schuzka=${t.voiceMeetingId}`
                : `${projectPath(t.projectId)}?zalozka=proces`
          const note =
            t.kind === 'draft' ? (t.sending ? 'odesílá se' : 'rozepsané') : `${t.kind === 'meeting' ? 'schůzka' : 'konzultace'} ${formatDateTime(t.at)}`
          return (
            <li key={`${t.kind}-${t.id}`}>
              <Link href={href} className="-mx-2 block min-h-11 rounded-chip px-2 py-1.5 hover:bg-navy-50">
                <span className="block truncate text-sm text-ink">{t.label}</span>
                <span className="block truncate text-xs text-quiet">{note}</span>
              </Link>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 flex items-center gap-1 text-xs text-quiet">
        Klient shrnutí dostane až po vašem klepnutí
        <ArrowRight size={12} strokeWidth={1.5} aria-hidden="true" />
      </p>
    </Card>
  )
}
