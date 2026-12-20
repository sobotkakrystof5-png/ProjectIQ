'use client'

import { Fragment, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { AdsStatusBadge, money } from '@/components/admin/ads/bits'
import { cn } from '@/lib/utils'
import { ADS_LEVEL_LABELS, adsObjectiveLabel, adsResultLabel, type AdsLevel } from '@/lib/admin/ads/model'
import { formatCount, formatPct, type AdsTreeCampaign, type AdsTreeNode } from '@/lib/admin/ads/metrics'
import { EMPTY_CRM, type AdsCrmCounts } from '@/lib/admin/ads/creatives'

/**
 * Kampaně (R-205, plán 5.2): kampaň → sada → reklama v jedné tabulce.
 * Šipka rozbalí, název otevře panel (adresa `?polozka=`). Pod 640 px zůstanou
 * jen název, útrata a cena za výsledek, ostatní sloupce přibývají se šířkou.
 */
export function AdsCampaignTree({
  tree,
  currency,
  hrefs,
  selected,
  crm = {},
}: {
  tree: AdsTreeCampaign[]
  currency: string
  /** Leady, schůzky a klienti z CRM po položkách (`level:externalId`). */
  crm?: Record<string, AdsCrmCounts>
  /** Adresa panelu pro každou položku (`level:externalId` → href), připravená na serveru. */
  hrefs: Record<string, string>
  selected: string | null
}) {
  // Rozbalená je kampaň, ve které leží otevřená položka, a jinak ta první.
  const [open, setOpen] = useState<Set<string>>(() => {
    const start = new Set<string>()
    for (const c of tree) {
      const inside = c.adsets.some((s) => `adset:${s.info.externalId}` === selected || s.ads.some((a) => `ad:${a.info.externalId}` === selected))
      if (inside || `campaign:${c.info.externalId}` === selected) start.add(`campaign:${c.info.externalId}`)
      for (const s of c.adsets) if (s.ads.some((a) => `ad:${a.info.externalId}` === selected)) start.add(`adset:${s.info.externalId}`)
    }
    if (start.size === 0 && tree[0]) start.add(`campaign:${tree[0].info.externalId}`)
    return start
  })
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const row = (n: AdsTreeNode, depth: 0 | 1 | 2, expandable: boolean, childCount: number) => {
    const key = `${n.level}:${n.info.externalId}`
    const isOpen = open.has(key)
    const c = crm[key] ?? EMPTY_CRM
    const sub = n.level === 'campaign' ? adsObjectiveLabel((n.info as AdsTreeCampaign['info']).objective) : ADS_LEVEL_LABELS[n.level as AdsLevel]
    return (
      <tr key={key} className={cn('border-t border-navy-100 align-middle', selected === key && 'bg-navy-50')}>
        <td className="py-1.5 pl-1 pr-2">
          <div className={cn('flex min-w-0 items-center gap-1', depth === 1 && 'pl-3 sm:pl-7', depth === 2 && 'pl-6 sm:pl-14')}>
            {expandable ? (
              <button
                type="button"
                onClick={() => toggle(key)}
                aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Sbalit' : 'Rozbalit'}: ${n.info.name} (${childCount})`}
                className="grid size-11 shrink-0 place-items-center rounded-chip text-quiet hover:bg-navy-50 hover:text-ink"
              >
                {isOpen ? <ChevronDown size={16} strokeWidth={1.5} /> : <ChevronRight size={16} strokeWidth={1.5} />}
              </button>
            ) : (
              <span className="size-11 shrink-0" aria-hidden="true" />
            )}
            <Link href={hrefs[key] ?? '#'} scroll={false} className="flex min-h-[44px] min-w-0 flex-col justify-center rounded-chip px-1 hover:underline">
              <span className={cn('line-clamp-2 break-words text-ink', depth === 0 ? 'font-semibold' : 'font-medium')}>{n.info.name}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-quiet">
                <AdsStatusBadge status={n.info.effectiveStatus} className="sm:hidden" />
                {sub}
                <span className="font-num sm:hidden">{money(n.derived.costPerResult, currency)} / {adsResultLabel(n.totals.resultType, false)}</span>
              </span>
            </Link>
          </div>
        </td>
        <td className="hidden px-3 py-1.5 sm:table-cell">
          <AdsStatusBadge status={n.info.effectiveStatus} />
        </td>
        <td className="px-3 py-1.5 text-right font-num text-sm font-semibold text-ink whitespace-nowrap">{money(Math.round(n.totals.spend), currency)}</td>
        <td className="hidden px-3 py-1.5 text-right md:table-cell">
          <span className="font-num text-sm text-ink">{formatCount(n.totals.results)}</span>
          <span className="block text-xs text-quiet">{adsResultLabel(n.totals.resultType)}</span>
        </td>
        <td className="hidden px-3 py-1.5 text-right font-num text-sm text-ink whitespace-nowrap sm:table-cell">{money(n.derived.costPerResult, currency)}</td>
        <td className="hidden px-3 py-1.5 text-right font-num text-sm text-ink lg:table-cell">{formatCount(n.totals.linkClicks)}</td>
        <td className="hidden px-3 py-1.5 text-right font-num text-sm text-ink lg:table-cell">{formatPct(n.derived.ctr, 2)}</td>
        <td className="hidden px-3 py-1.5 text-right font-num text-sm text-ink xl:table-cell">{formatCount(c.leads)}</td>
        <td className="hidden px-3 py-1.5 text-right font-num text-sm text-ink xl:table-cell">{formatCount(c.clients)}</td>
        <td className="hidden py-1.5 pl-3 pr-4 text-right font-num text-sm text-ink whitespace-nowrap 2xl:table-cell">
          {c.clients > 0 ? money(Math.round(n.totals.spend / c.clients), currency) : '—'}
        </td>
      </tr>
    )
  }

  return (
    <div className="overflow-hidden rounded-box border border-navy-100 bg-surface">
      <table className="w-full table-fixed border-collapse text-left">
        <caption className="sr-only">Kampaně, sady reklam a reklamy s čísly za vybrané období</caption>
        <thead>
          <tr className="text-xs text-quiet">
            <th scope="col" className="py-3 pl-4 pr-2 font-medium">Název</th>
            <th scope="col" className="hidden w-28 px-3 py-3 font-medium sm:table-cell">Stav</th>
            <th scope="col" className="w-24 px-3 py-3 text-right font-medium sm:w-28">Útrata</th>
            <th scope="col" className="hidden w-28 px-3 py-3 text-right font-medium md:table-cell">Výsledky</th>
            <th scope="col" className="hidden w-32 px-3 py-3 text-right font-medium sm:table-cell">Cena za výsledek</th>
            <th scope="col" className="hidden w-24 px-3 py-3 text-right font-medium lg:table-cell">Prokliky</th>
            <th scope="col" className="hidden w-20 px-3 py-3 text-right font-medium lg:table-cell">CTR</th>
            <th scope="col" className="hidden w-20 px-3 py-3 text-right font-medium xl:table-cell" title="Leady z reklam v CRM">Leady</th>
            <th scope="col" className="hidden w-20 px-3 py-3 text-right font-medium xl:table-cell">Klienti</th>
            <th scope="col" className="hidden w-32 py-3 pl-3 pr-4 text-right font-medium 2xl:table-cell">Cena za klienta</th>
          </tr>
        </thead>
        <tbody>
          {tree.map((c) => (
            <Fragment key={c.info.externalId}>
              {row(c, 0, c.adsets.length > 0, c.adsets.length)}
              {open.has(`campaign:${c.info.externalId}`) &&
                c.adsets.map((s) => (
                  <Fragment key={s.info.externalId}>
                    {row(s, 1, s.ads.length > 0, s.ads.length)}
                    {open.has(`adset:${s.info.externalId}`) && s.ads.map((a) => row(a, 2, false, 0))}
                  </Fragment>
                ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
