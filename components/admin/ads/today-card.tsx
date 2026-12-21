import Link from 'next/link'
import { ArrowRight, Megaphone } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { money } from '@/components/admin/ads/bits'
import { describeAlert } from '@/lib/admin/ads/alerts'
import { loadAdsToday } from '@/lib/admin/ads/journal-load'
import { plural } from '@/lib/ws/plural'
import { cn } from '@/lib/utils'

/**
 * Reklamy na Dnes (R-205, plán 5.8): upozornění, změny bez „proč",
 * vyhodnocení po 7 dnech a doporučení k rozhodnutí. Bez nich se karta
 * nekreslí. Načítá se zvlášť, ať nezdrží zbytek Dnes.
 */
export async function AdsTodayCard({ nowIso }: { nowIso: string }) {
  const data = await loadAdsToday(new Date(nowIso))
  if (!data) return null
  const rowClass = '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-1.5 hover:bg-navy-50'
  const lines: { href: string; label: string; count: number }[] = [
    { href: '/dashboard/reklamy?pohled=denik', label: 'Vyhodnotit změny po týdnu', count: data.reviewsDue },
    { href: '/dashboard/reklamy?pohled=denik', label: 'Doplnit, proč se reklamy měnily', count: data.withoutWhy },
  ].filter((l) => l.count > 0)
  const reportsLabel = plural(data.clientReports, ['klient čeká', 'klienti čekají', 'klientů čeká'])
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <Megaphone size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Reklamy
      </h2>

      {data.alertCount > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-ink">
            Upozornění <span className="font-normal text-quiet">· {data.alertCount}</span>
          </p>
          <ul className="mt-1 space-y-1">
            {data.alerts.map((a) => (
              <li key={a.id}>
                <Link href="/dashboard/reklamy" className={rowClass}>
                  <span className="min-w-0 text-sm text-ink">{describeAlert(a, (v) => money(v, a.currency))}</span>
                </Link>
              </li>
            ))}
          </ul>
          {data.alertCount > data.alerts.length && <p className="mt-1 text-xs text-quiet">a další {data.alertCount - data.alerts.length}</p>}
        </div>
      )}

      {lines.length > 0 && (
        <ul className="mt-4 space-y-1">
          {lines.map((l) => (
            <li key={l.label}>
              <Link href={l.href} className={rowClass}>
                <span className="text-sm text-ink">{l.label}</span>
                <span className="shrink-0 font-num text-sm text-quiet">{plural(l.count, ['změna', 'změny', 'změn'])}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {data.clientReports > 0 && (
        <Link href="/dashboard/reklamy?pohled=klienti" className={cn(rowClass, 'mt-4')}>
          <span className="text-sm text-ink">Poslat klientům zprávu o reklamách za minulý měsíc</span>
          <span className="shrink-0 font-num text-sm text-quiet">{reportsLabel}</span>
        </Link>
      )}

      {data.recommendations > 0 && (
        <p className="mt-4 text-sm text-ink">
          Doporučení čeká na rozhodnutí <span className="text-quiet">· {data.recommendations}</span>
        </p>
      )}

      <Link href="/dashboard/reklamy" className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-700 hover:text-navy-900">
        Otevřít reklamy
        <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </Card>
  )
}
