import Link from 'next/link'
import { BellRing } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { money } from '@/components/admin/ads/bits'
import { DismissAlertButton } from '@/components/admin/ads/journal-controls'
import { describeAlert } from '@/lib/admin/ads/alerts'
import type { AdsAlertView } from '@/lib/admin/ads/journal-load'
import { cn } from '@/lib/utils'

/**
 * Upozornění na Přehledu Reklam (R-206, plán oddíl 7). Bez upozornění se
 * karta nekreslí. Co přestane platit, zmizí samo po další synchronizaci;
 * „Skrýt" ho schová na 7 dní (se Zpět).
 */
export function AdsAlertsCard({
  alerts,
  currency,
  hrefFor,
}: {
  alerts: AdsAlertView[]
  currency: string
  /** Kam vede upozornění (panel položky, Leady, Nastavení), nebo `null`. */
  hrefFor: (a: AdsAlertView) => string | null
}) {
  if (alerts.length === 0) return null
  const fmt = (v: number) => money(v, currency)
  return (
    <Card className="p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <BellRing size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Upozornění · {alerts.length}
      </h2>
      <ul className="mt-3 divide-y divide-navy-100">
        {alerts.map((a) => {
          const href = hrefFor(a)
          const text = describeAlert(a, fmt)
          return (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
              {href ? (
                <Link href={href} scroll={false} className="flex min-h-11 min-w-0 flex-1 items-center text-sm text-ink hover:underline">
                  {text}
                </Link>
              ) : (
                <p className="flex min-h-11 min-w-0 flex-1 items-center text-sm text-ink">{text}</p>
              )}
              {!a.virtual && <DismissAlertButton id={a.id} label={text} />}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
