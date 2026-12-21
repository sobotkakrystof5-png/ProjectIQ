'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { SECTION_LABEL } from '@/components/admin/card'
import { AdsDailyChart, AdsStat, AdsStatusBadge, money } from '@/components/admin/ads/bits'
import { AdsEntityChanges, AdsEntityCrm } from '@/components/admin/ads/entity-extras'
import { urlTagsState } from '@/lib/admin/ads/tracking'
import {
  ADS_LEVEL_LABELS,
  adsBidLabel,
  adsCtaLabel,
  adsManagerHref,
  adsObjectiveLabel,
  adsOptimizationLabel,
  adsResultLabel,
  adsPreviewSrc,
  safeHttpsUrl,
} from '@/lib/admin/ads/model'
import { formatCount, formatPct } from '@/lib/admin/ads/metrics'
import type { AdsEntityDetail } from '@/lib/admin/ads/load'
import { formatDate } from '@/lib/utils'

const FORMAT_LABELS: Record<string, string> = { image: 'Obrázek', video: 'Video', carousel: 'Karusel' }

/**
 * Panel kampaně, sady nebo reklamy (R-206, plán 5.2). Otevřený, dokud je
 * v adrese `?polozka=`; zavření parametr odebere. Jen čtení: změny se dělají
 * v Ads Manageru (D-R4), proto je tu odkaz přímo na položku.
 */
export function AdsEntityPanel({
  detail,
  today,
  closeHref,
  itemHref,
  journalHref,
}: {
  detail: AdsEntityDetail
  today: string
  closeHref: string
  /** Adresa Deníku (RK03). */
  journalHref: string
  /** Adresa panelu jiné položky (nadřazené nebo podřízené). */
  itemHref: Record<string, string>
}) {
  const router = useRouter()
  const [open, setOpen] = useState(true)
  const currency = detail.account.currency
  const { totals: t, previousTotals: p, derived: d, previousDerived: pd } = detail
  const image = adsPreviewSrc(detail.adId, detail.creative)
  const link = safeHttpsUrl(detail.creative?.linkUrl)
  const budget =
    detail.dailyBudget !== null
      ? `${money(detail.dailyBudget, currency)} denně`
      : detail.lifetimeBudget !== null
        ? `${money(detail.lifetimeBudget, currency)} celkem`
        : null

  const settings: [string, string | null][] = [
    ['Cíl kampaně', detail.objective ? adsObjectiveLabel(detail.objective) : null],
    ['Optimalizace na', detail.level !== 'campaign' && detail.optimizationGoal ? adsOptimizationLabel(detail.optimizationGoal) : null],
    ['Rozpočet', budget ?? (detail.level === 'adset' ? 'Rozpočet je na kampani' : null)],
    ['Strategie nabídek', detail.level === 'campaign' ? adsBidLabel(detail.bidStrategy) : null],
    ['Publikum', detail.targetingSummary],
    ['Běží od', detail.startAt ? formatDate(detail.startAt) : null],
    ['Konec', detail.stopAt ? formatDate(detail.stopAt) : null],
  ]

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) return
        setOpen(false)
        router.push(closeHref, { scroll: false })
      }}
    >
      <SheetContent side="right" className="overflow-y-auto sm:max-w-[520px]">
        <SheetHeader>
          <p className={SECTION_LABEL}>{ADS_LEVEL_LABELS[detail.level]}</p>
          <SheetTitle className="break-words">{detail.name}</SheetTitle>
          <SheetDescription asChild>
            <div className="flex flex-wrap items-center gap-2">
              <AdsStatusBadge status={detail.effectiveStatus} />
              {detail.removed && <span>Smazáno v Metě</span>}
              <span>
                Období {formatDate(detail.current.from)} – {formatDate(detail.current.to)}
              </span>
            </div>
          </SheetDescription>
        </SheetHeader>

        {(detail.campaign || detail.adset) && (
          <nav aria-label="Kam položka patří" className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-quiet">
            {detail.campaign && (
              <Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" href={itemHref[`campaign:${detail.campaign.externalId}`] ?? '#'} scroll={false}>
                {detail.campaign.name}
              </Link>
            )}
            {detail.adset && (
              <>
                <span aria-hidden="true">›</span>
                <Link className="inline-flex min-h-11 items-center underline-offset-2 hover:underline" href={itemHref[`adset:${detail.adset.externalId}`] ?? '#'} scroll={false}>
                  {detail.adset.name}
                </Link>
              </>
            )}
          </nav>
        )}

        <p className="mt-5 text-xs text-quiet">Změny pod čísly jsou proti stejně dlouhému období předtím.</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <AdsStat label="Útrata" value={money(Math.round(t.spend), currency)} current={t.spend} previous={p.spend} />
          <AdsStat
            label={`Výsledky (${adsResultLabel(t.resultType)})`}
            value={formatCount(t.results)}
            current={t.results}
            previous={p.results}
          />
          <AdsStat label="Cena za výsledek" value={money(d.costPerResult, currency)} current={d.costPerResult} previous={pd.costPerResult} />
          <AdsStat label="Míra prokliku (CTR)" value={formatPct(d.ctr, 2)} current={d.ctr} previous={pd.ctr} />
          <AdsStat label="Prokliky na odkaz" value={formatCount(t.linkClicks)} current={t.linkClicks} previous={p.linkClicks} />
          <AdsStat label="Leady z Mety" value={formatCount(t.leads)} note={t.leads > 0 ? `${money(d.cpl, currency)} za lead` : undefined} />
        </div>

        <AdsEntityCrm detail={detail} />

        <section className="mt-6">
          <h3 className={SECTION_LABEL}>Útrata po dnech</h3>
          <div className="mt-3">
            <AdsDailyChart series={detail.series} currency={currency} today={today} compact />
          </div>
        </section>

        {detail.creative && (
          <section className="mt-6">
            <h3 className={SECTION_LABEL}>Reklama</h3>
            <div className="mt-3 flex flex-col gap-3 rounded-chip border border-navy-100 p-4">
              {image && (
                // Náhled z Mety přes náš server, rozměry ohraničené (RK05).
                // eslint-disable-next-line @next/next/no-img-element
                <img src={image} alt="" className="max-h-64 w-full rounded-tiny object-cover" loading="lazy" />
              )}
              <p className="text-xs text-quiet">{FORMAT_LABELS[detail.creative.format ?? ''] ?? 'Reklama'}</p>
              {detail.creative.title && <p className="font-semibold text-ink">{detail.creative.title}</p>}
              {detail.creative.body && <p className="whitespace-pre-line text-sm text-ink">{detail.creative.body}</p>}
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                {adsCtaLabel(detail.creative.callToAction) && (
                  <>
                    <dt className="text-quiet">Tlačítko</dt>
                    <dd className="text-ink">{adsCtaLabel(detail.creative.callToAction)}</dd>
                  </>
                )}
                {link && (
                  <>
                    <dt className="text-quiet">Odkaz</dt>
                    <dd className="truncate text-ink">{link}</dd>
                  </>
                )}
                {link && (
                  <>
                    <dt className="text-quiet">Značky</dt>
                    {urlTagsState(detail.creative.urlTags) === 'ok' ? (
                      <dd className="text-ink">Ano, poptávka z webu se k reklamě přiřadí</dd>
                    ) : (
                      <dd className="text-danger">Chybí, poptávka z webu se k reklamě nepřiřadí. Značky najdete v Nastavení.</dd>
                    )}
                  </>
                )}
              </dl>
            </div>
          </section>
        )}

        <section className="mt-6">
          <h3 className={SECTION_LABEL}>Nastavení</h3>
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            {settings
              .filter((s): s is [string, string] => Boolean(s[1]))
              .map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-quiet">{k}</dt>
                  <dd className="text-ink">{v}</dd>
                </div>
              ))}
          </dl>
        </section>

        <AdsEntityChanges detail={detail} journalHref={journalHref} />

        {detail.children.length > 0 && (
          <section className="mt-6">
            <h3 className={SECTION_LABEL}>{detail.level === 'campaign' ? 'Sady reklam' : 'Reklamy'}</h3>
            <ul className="mt-2 flex flex-col">
              {detail.children.map((c) => (
                <li key={c.externalId}>
                  <Link
                    href={itemHref[`${c.level}:${c.externalId}`] ?? '#'}
                    scroll={false}
                    className="flex min-h-[44px] items-center gap-3 rounded-chip px-2 py-2 hover:bg-navy-50"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium text-ink">{c.name}</span>
                      <span className="text-xs text-quiet">
                        {formatCount(c.totals.results)} {adsResultLabel(c.totals.resultType)} · {money(c.derived.costPerResult, currency)} za každý
                      </span>
                    </span>
                    <span className="font-num text-sm text-ink">{money(c.totals.spend, currency)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-6 border-t border-navy-100 pt-4">
          {detail.account.isDemo ? (
            <p className="text-sm text-quiet">Ukázková data nemají odkaz do Ads Manageru. Změny se dělají v Ads Manageru, aplikace je jen čte.</p>
          ) : (
            <>
              <Button asChild variant="outline">
                <a href={adsManagerHref(detail.account.externalId, detail.level, detail.externalId)} target="_blank" rel="noopener noreferrer">
                  Otevřít v Ads Manageru <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                </a>
              </Button>
              <p className="mt-2 text-xs text-quiet">Změny se dělají v Ads Manageru, aplikace je jen čte.</p>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
