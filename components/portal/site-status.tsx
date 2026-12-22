import { formatPct } from '@/lib/admin/sites/charts'
import type { ClientSite } from '@/lib/portal/managed-sites'
import { cn } from '@/lib/utils'

/** Karta „Web běží" v klientském prostoru (R-213, SW04, D-SW11). */

const PRAGUE = 'Europe/Prague'
const time = (iso: string) => new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
const dayTime = (iso: string) =>
  new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

export function SiteStatus({ site }: { site: ClientSite }) {
  const state = site.paused ? 'paused' : site.downSince ? 'down' : site.lastCheckedAt ? 'up' : 'new'
  const safeUrl = /^https:\/\//.test(site.url) ? site.url : null
  return (
    <section className="rounded-box border border-navy-100 bg-surface p-5" aria-label={`Web ${site.domain}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        {safeUrl ? (
          <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center break-all text-lg font-semibold text-ink underline-offset-4 hover:underline">
            {site.domain || site.name}
          </a>
        ) : (
          <p className="text-lg font-semibold text-ink">{site.domain || site.name}</p>
        )}
        <span
          className={cn(
            'inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium',
            state === 'down' ? 'bg-danger/10 text-danger' : state === 'up' ? 'bg-navy-100 text-navy-900' : 'bg-navy-50 text-quiet',
          )}
        >
          <span aria-hidden className={cn('h-2 w-2 rounded-full', state === 'down' ? 'bg-danger' : state === 'up' ? 'bg-navy-700' : 'bg-navy-300')} />
          {state === 'down' ? 'Web teď nejde' : state === 'up' ? 'Web běží' : state === 'paused' ? 'Správa je pozastavená' : 'Hlídání se spouští'}
        </span>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-3 sm:block">
          <dt className="text-quiet">Dostupnost tento měsíc</dt>
          <dd className="font-num text-ink">{formatPct(site.monthPct)}</dd>
        </div>
        <div className="flex justify-between gap-3 sm:block">
          <dt className="text-quiet">{state === 'down' ? 'Nejde od' : 'Naposledy zkontrolováno'}</dt>
          <dd className="font-num text-ink">
            {state === 'down' && site.downSince ? dayTime(site.downSince) : site.lastCheckedAt ? time(site.lastCheckedAt) : '—'}
          </dd>
        </div>
      </dl>
      {state === 'down' && <p className="mt-3 text-sm text-ink">O výpadku vím a řeším ho. Ozvu se, jakmile web zase poběží.</p>}
    </section>
  )
}

