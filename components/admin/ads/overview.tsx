import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { Card, CardHead } from '@/components/admin/card'
import { AdsDailyChart, AdsStat, AdsStatusBadge, money } from '@/components/admin/ads/bits'
import { adsObjectiveLabel, adsResultLabel } from '@/lib/admin/ads/model'
import { formatCount, formatPct } from '@/lib/admin/ads/metrics'
import type { AdsOverviewScreen } from '@/lib/admin/ads/load'

type Data = Extract<AdsOverviewScreen, { available: true }>

/** Návratnost jako násobek („2,5×"). */
const formatRatio = (v: number): string => `${v.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}×`

/** Den a měsíc („21. 11.") z YYYY-MM-DD. */
const dayMonth = (iso: string): string => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}.`

/**
 * Přehled Reklam (R-206, plán 5.1): čísla za období se změnou, trychtýř,
 * útrata po dnech a kampaně s útratou. Klik na kampaň otevře její panel.
 */
export function AdsOverview({ data, itemHref, leadsHref }: { data: Data; itemHref: (externalId: string) => string; leadsHref: string }) {
  const currency = data.account?.currency ?? 'CZK'
  const { totals: t, previousTotals: p, crm, previousCrm: pc } = data

  return (
    <div className="flex flex-col gap-5">
      <p className="-mb-2 text-sm text-quiet">
        Změny pod čísly jsou proti předchozím {data.previous.days} dnům ({dayMonth(data.previous.from)} – {dayMonth(data.previous.to)}).
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <AdsStat label="Útrata" value={money(Math.round(t.spend), currency)} current={t.spend} previous={p.spend} />
        <AdsStat label="Prokliky na odkaz" value={formatCount(t.linkClicks)} current={t.linkClicks} previous={p.linkClicks} />
        <AdsStat
          label="Leady z reklam"
          value={formatCount(crm.leads)}
          current={crm.leads}
          previous={pc.leads}
          note={`Meta hlásí ${formatCount(t.leads)}`}
        />
        <AdsStat label="Schůzky" value={formatCount(crm.meetings)} current={crm.meetings} previous={pc.meetings} />
        <AdsStat
          label="Klienti"
          value={formatCount(crm.clients)}
          current={crm.clients}
          previous={pc.clients}
          note={crm.clients > 0 ? `${money(t.spend / crm.clients, currency)} za klienta` : undefined}
        />
        <AdsStat
          label="Tržby"
          value={money(Math.round(crm.revenue), 'CZK')}
          current={crm.revenue}
          previous={pc.revenue}
          note={data.returnOnSpend !== null && crm.revenue > 0 ? `návratnost ${formatRatio(data.returnOnSpend)}` : 'zaplacené faktury'}
        />
      </div>
      {crm.leads === 0 && (
        <p className="-mt-2 text-sm text-quiet">
          Leady, schůzky a klienti se počítají z kontaktů přiřazených k reklamě. Přiřadit je jde v pohledu{' '}
          <Link href={leadsHref} className="font-semibold text-ink underline underline-offset-2">
            Leady
          </Link>
          .
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHead title="Útrata po dnech" hint={`Za ${data.current.days} dní utraceno ${money(Math.round(t.spend), currency)}, v průměru ${money(t.activeDays ? Math.round(t.spend / t.activeDays) : null, currency)} za den s reklamou.`} />
          <AdsDailyChart series={data.series} currency={currency} today={data.today} />
        </Card>

        <Card>
          <CardHead title="Od zobrazení ke klientovi" hint="Kolik lidí prošlo každým krokem a kolik vás krok stál." />
          <ol className="flex flex-col">
            {data.funnel.map((step, i) => (
              <li key={step.key} className="flex flex-col">
                {i > 0 && (
                  <p className="flex items-center gap-2 py-2 pl-3 font-num text-xs text-quiet">
                    <span className="h-4 w-px bg-navy-200" aria-hidden="true" />
                    {step.rate !== null ? `${formatPct(step.rate, step.key === 'linkClicks' ? 2 : 1)} pokračuje dál` : 'zatím nic dál'}
                  </p>
                )}
                <div
                  className={
                    i === data.funnel.length - 1
                      ? 'flex items-baseline justify-between gap-3 rounded-chip bg-navy-700 px-4 py-3 text-white'
                      : 'flex items-baseline justify-between gap-3 rounded-chip bg-navy-50 px-4 py-3'
                  }
                >
                  <span className="flex flex-col">
                    <span className={i === data.funnel.length - 1 ? 'text-sm font-semibold' : 'text-sm font-semibold text-ink'}>{step.label}</span>
                    {step.cost !== null && (
                      <span className={i === data.funnel.length - 1 ? 'font-num text-xs text-navy-100' : 'font-num text-xs text-quiet'}>
                        {step.key === 'impressions' ? `${money(step.cost, currency)} za 1 000 zobrazení` : `${money(step.cost, currency)} za každý`}
                      </span>
                    )}
                  </span>
                  <span className={i === data.funnel.length - 1 ? 'font-num text-xl font-semibold' : 'font-num text-xl font-semibold text-ink'}>
                    {formatCount(step.value)}
                  </span>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-navy-100 pt-3 text-sm">
            <span className="text-quiet">Tržby ze zaplacených faktur</span>
            <span className="font-num font-semibold text-ink">
              {money(Math.round(crm.revenue), 'CZK')}
              {data.returnOnSpend !== null && crm.revenue > 0 && <span className="font-normal text-quiet"> · {formatRatio(data.returnOnSpend)} útraty</span>}
            </span>
          </p>
        </Card>
      </div>

      <Card>
        <CardHead title="Kampaně v období" hint="Běžící kampaně a ty, které v období něco utratily. Klikněte pro detail." />
        {data.campaigns.length === 0 ? (
          <p className="text-sm text-quiet">V tomhle období žádná kampaň neběžela.</p>
        ) : (
          <ul className="-mx-2 flex flex-col">
            {data.campaigns.map((c) => (
              <li key={c.info.externalId}>
                <Link
                  href={itemHref(c.info.externalId)}
                  scroll={false}
                  className="flex min-h-[44px] items-center gap-3 rounded-chip px-2 py-2.5 hover:bg-navy-50 focus-visible:bg-navy-50"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="line-clamp-2 break-words font-semibold text-ink">{c.info.name}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-quiet">
                      <AdsStatusBadge status={c.info.effectiveStatus} />
                      {adsObjectiveLabel(c.info.objective)}
                    </span>
                  </span>
                  <span className="hidden flex-col items-end sm:flex">
                    <span className="font-num text-sm text-ink">{formatCount(c.totals.results)}</span>
                    <span className="text-xs text-quiet">{adsResultLabel(c.totals.resultType)}</span>
                  </span>
                  <span className="flex w-28 shrink-0 flex-col items-end text-right sm:w-36">
                    <span className="font-num text-sm font-semibold text-ink">{money(Math.round(c.totals.spend), currency)}</span>
                    <span className="whitespace-nowrap font-num text-xs text-quiet">{money(c.derived.costPerResult, currency)} / {adsResultLabel(c.totals.resultType, false)}</span>
                  </span>
                  <ChevronRight size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
