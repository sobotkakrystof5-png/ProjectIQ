import Link from 'next/link'
import { Globe } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { loadSitesToday, type SitesToday } from '@/lib/admin/sites/queries'
import { cn } from '@/lib/utils'
import { czDay, downFor } from './site-bits'

/**
 * Správa webů na Dnes (R-211): jen když je problém — web nejde, nebo SSL
 * či doména končí do 7 dní. Jinak se karta nekreslí. Vlastní dotaz v Suspense.
 */
export async function SitesTodayCard({ nowIso, today }: { nowIso: string; today: string }) {
  const data = await loadSitesToday(today).catch(() => null)
  if (!data) return null
  return <SitesTodayView data={data} nowMs={Date.parse(nowIso)} />
}

export function SitesTodayView({ data, nowMs }: { data: SitesToday; nowMs: number }) {
  const rowClass = '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-1.5 hover:bg-navy-50'
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <Globe size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Weby ve správě
      </h2>
      <ul className="mt-3 space-y-1">
        {data.down.map((d) => (
          <li key={`down-${d.id}`}>
            <Link href={`/dashboard/sprava/${d.id}`} className={rowClass}>
              <span className="min-w-0 text-sm font-medium text-danger">Web {d.domain} nejde</span>
              <span className="shrink-0 font-num text-sm text-quiet">{downFor(d.since, nowMs)}</span>
            </Link>
          </li>
        ))}
        {data.expiring.map((e) => (
          <li key={`${e.kind}-${e.id}`}>
            <Link href={`/dashboard/sprava/${e.id}`} className={rowClass}>
              <span className="min-w-0 text-sm text-ink">
                {e.kind === 'ssl' ? 'SSL' : 'Doména'} u {e.domain} končí
              </span>
              <span className="shrink-0 font-num text-sm text-quiet">{czDay(e.validTo)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}
