import { Card, CardHead, SECTION_LABEL } from '@/components/admin/card'
import type { SiteDetail } from '@/lib/admin/sites/queries'
import { cn } from '@/lib/utils'
import { SmsToggle } from './sms-toggle'
import { czDay, downFor, pragueTime } from './site-bits'

/**
 * Hlídání v detailu webu (R-211, SW02): jestli web běží, SSL a doména do,
 * SMS při výpadku a posledních 10 výpadků.
 */

function daysLeft(validTo: string, today: string): number {
  return Math.round((Date.parse(`${validTo}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

function untilText(validTo: string | null, today: string): { text: string; urgent: boolean } {
  if (!validTo) return { text: 'Zatím nezjištěno', urgent: false }
  const days = daysLeft(validTo, today)
  const left = days < 0 ? 'vypršelo' : days === 0 ? 'končí dnes' : `za ${days} ${days === 1 ? 'den' : days <= 4 ? 'dny' : 'dní'}`
  return { text: `${czDay(validTo)} · ${left}`, urgent: days <= 7 }
}

export function MonitorCard({ site, today, nowMs }: { site: SiteDetail; today: string; nowMs: number }) {
  const ssl = untilText(site.sslValidTo, today)
  const domain = untilText(site.domainValidTo, today)
  let status: { text: string; tone: 'ok' | 'down' | 'quiet' }
  if (site.status !== 'active') status = { text: 'Hlídá se jen web ve správě.', tone: 'quiet' }
  else if (site.downSince) status = { text: `Nejde ${downFor(site.downSince, nowMs)} (od ${pragueTime(site.downSince)}). ${site.failCause ?? ''}`.trim(), tone: 'down' }
  else if (!site.lastCheckedAt) status = { text: 'Zatím nekontrolováno. Kontrola běží každých 15 minut.', tone: 'quiet' }
  else if (site.consecutiveFails > 0) status = { text: `Poslední kontrola nevyšla (${site.failCause ?? 'web neodpověděl'}). Ozvu se, když nevyjde ani další.`, tone: 'quiet' }
  else status = { text: `Běží · kontrola v ${pragueTime(site.lastCheckedAt)}`, tone: 'ok' }

  return (
    <Card>
      <CardHead title="Hlídání" hint="Každých 15 minut zkusím, jestli web odpovídá. SSL a doménu jednou denně." />
      <p className={cn('text-sm', status.tone === 'down' ? 'font-semibold text-danger' : status.tone === 'ok' ? 'text-ink' : 'text-quiet')} role={status.tone === 'down' ? 'alert' : undefined}>
        {status.text}
      </p>
      <dl className="mt-4 grid grid-cols-[auto,1fr] gap-x-6 gap-y-3 text-sm">
        <dt className="text-quiet">SSL do</dt>
        <dd className={cn('font-num', ssl.urgent ? 'font-semibold text-ink' : 'text-ink')}>{ssl.text}</dd>
        <dt className="text-quiet">Doména do</dt>
        <dd className={cn('font-num', domain.urgent ? 'font-semibold text-ink' : 'text-ink')}>{domain.text}</dd>
      </dl>
      <div className="mt-4">
        <SmsToggle siteId={site.id} on={site.monitorSms} />
      </div>
      {site.incidents.length > 0 && (
        <div className="mt-5">
          <h3 className={cn(SECTION_LABEL, 'mb-2')}>Výpadky</h3>
          <ul className="divide-y divide-navy-100">
            {site.incidents.map((i) => (
              <li key={i.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="font-num text-ink">
                  {czDay(i.startedAt.slice(0, 10))} {pragueTime(i.startedAt)}
                </span>
                <span className="text-quiet">
                  {i.endedAt ? `trval ${downFor(i.startedAt, Date.parse(i.endedAt))}` : 'trvá'}
                  {i.cause ? ` · ${i.cause}` : ''}
                  {i.smsSent ? ' · SMS' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
