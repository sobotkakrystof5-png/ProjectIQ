import Link from 'next/link'
import { Card } from '@/components/admin/card'
import type { SiteSummary } from '@/lib/admin/sites/queries'
import { MonitorBadge, SiteStatusBadge, UsageLine, displayUrl, lastInvoiceText, priceLine } from './site-bits'

/** Výpis webů ve správě (R-210): web, klient, tarif, poslední faktura, práce v měsíci a stav. */
export function SitesList({ items, today, nowMs }: { items: SiteSummary[]; today: string; nowMs: number }) {
  return (
    <Card className="p-0 sm:p-0">
      <ul className="divide-y divide-navy-100">
        {items.map((s) => {
          const invoice = lastInvoiceText(s)
          return (
            <li key={s.id}>
              <Link
                href={`/dashboard/sprava/${s.id}`}
                className="flex min-h-11 flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-navy-50 sm:flex-row sm:items-center sm:gap-4 sm:px-6"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink">{s.name}</p>
                  <p className="truncate text-sm text-quiet">
                    {displayUrl(s.url)} · {s.contactName}
                  </p>
                  <p className="mt-1 truncate text-xs text-quiet">
                    <span className="font-num">{priceLine(s)}</span>
                    {invoice ? ` · ${invoice}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-3">
                  {s.status === 'active' && <UsageLine site={s} />}
                  <MonitorBadge site={s} today={today} nowMs={nowMs} />
                  <SiteStatusBadge status={s.status} />
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
