import Link from 'next/link'
import { ArrowRight, Flame } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { formatColdWhen } from '@/lib/admin/cold/model'
import { WARM_PATH, warmPersonHref } from '@/lib/admin/warm/links'
import { loadWarmToday } from '@/lib/admin/warm/people'
import { cn } from '@/lib/utils'

/** Warm Calls na Dnes (R-219): komu dnes zavolat, i zmeškaní. Bez nich se neukáže. */
export async function WarmTodayCard({ nowIso }: { nowIso: string }) {
  const now = new Date(nowIso)
  const data = await loadWarmToday(now)
  if (!data) return null
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <Flame size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Warm Calls · {data.due}
      </h2>
      <ul className="mt-3 space-y-1">
        {data.next.map((p) => (
          <li key={p.id}>
            <Link href={warmPersonHref(p.id)} className="-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-1.5 hover:bg-navy-50">
              <span className="truncate text-sm text-ink">{p.company}</span>
              <span className="shrink-0 text-xs text-quiet">{formatColdWhen(p.dueAt, now)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {data.due > data.next.length && <p className="mt-1 text-xs text-quiet">a další {data.due - data.next.length}</p>}
      <Link href={`${WARM_PATH}?pohled=volat`} className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-700 hover:text-navy-900">
        Začít volat
        <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </Card>
  )
}
