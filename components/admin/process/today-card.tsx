import Link from 'next/link'
import { ArrowRight, Timer } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { loadTodayWork } from '@/lib/admin/work-time'
import { projectPath } from '@/lib/lead-origins'
import { cn } from '@/lib/utils'
import { TimerClock } from './item-time'

/**
 * Rozpracované položky na Dnes (KP20, R-162): běžící stopky, co je
 * rozpracované a kolik položek čeká na přijetí. Bez položek ani migrace 151
 * se neukáže. Načítá se zvlášť, ať nezdrží zbytek Dnes.
 */
export async function WorkTodayCard() {
  const work = await loadTodayWork().catch(() => null)
  if (!work) return null
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <Timer size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Rozpracované položky
      </h2>
      {work.running && (
        <p className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink">
          <span className="h-2 w-2 rounded-full bg-signal" aria-hidden="true" />
          Běží stopky <TimerClock startedAt={work.running.startedAt} />
          <span className="min-w-0 truncate text-quiet">{work.running.projectName}</span>
        </p>
      )}
      <p className="mt-4 flex items-baseline gap-2">
        <span className="font-num text-2xl font-semibold leading-none text-ink">{work.inProgressCount}</span>
        <span className="text-sm text-quiet">rozpracovaných</span>
      </p>
      {work.waitingCount > 0 && (
        <p className="mt-1.5 text-xs text-ink">
          Na přijetí čeká <span className="font-num">{work.waitingCount}</span>
        </p>
      )}
      {work.inProgress.length > 0 && (
        <ul className="mt-3 space-y-1">
          {work.inProgress.map((i) => (
            <li key={i.id}>
              <Link href={`${projectPath(i.projectId)}?zalozka=proces`} className="-mx-2 block min-h-11 rounded-chip px-2 py-1.5 hover:bg-navy-50">
                <span className="block truncate text-sm text-ink">{i.body}</span>
                <span className="block truncate text-xs text-quiet">{i.projectName}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link
        href="/dashboard/proces"
        className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-700 hover:text-navy-900"
      >
        Otevřít Proces
        <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </Card>
  )
}
