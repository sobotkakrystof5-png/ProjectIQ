'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Card, CardHead } from '@/components/admin/card'
import { WebLeadsChart } from '@/components/client-web/web-leads-chart'
import type { SiteDetail } from '@/lib/admin/sites/queries'
import { formatPct, scoreLevel, uptimeSeries, type PageSpeedPoint, type UptimeDayRow } from '@/lib/admin/sites/charts'
import type { PageSpeedScore } from '@/lib/admin/sites/checks'
import { cn } from '@/lib/utils'

/**
 * Grafy v detailu webu (R-212, SW03): dostupnost za 30 a 90 dní, PageSpeed za
 * 12 týdnů a poptávky z webu. Jen SVG a Dílky, bez knihovny grafů. Barva jen
 * tam, kde něco znamená (R-103): den s neúspěšnou kontrolou červeně.
 */

const czShort = (day: string) => `${Number(day.slice(8, 10))}. ${Number(day.slice(5, 7))}.`

function RangeToggle({ value, onChange }: { value: 30 | 90; onChange: (v: 30 | 90) => void }) {
  return (
    <div className="inline-flex rounded-full border border-navy-100 p-0.5" role="group" aria-label="Období">
      {([30, 90] as const).map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={value === d}
          onClick={() => onChange(d)}
          className={cn(
            'min-h-11 rounded-full px-4 text-sm font-medium',
            value === d ? 'bg-navy-700 text-white' : 'text-quiet hover:text-ink',
          )}
        >
          {d} dní
        </button>
      ))}
    </div>
  )
}

export function UptimeCard({ rows, today, active }: { rows: UptimeDayRow[]; today: string; active: boolean }) {
  const [range, setRange] = useState<30 | 90>(30)
  const series = uptimeSeries(rows, today, range)
  const barW = 6
  const gap = range === 30 ? 3 : 1
  const width = range * (barW + gap) - gap
  return (
    <Card>
      <CardHead title="Dostupnost" hint="Podíl kontrol, kdy web odpověděl. Každý sloupec je jeden den." />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-num text-2xl font-semibold text-ink">{formatPct(series.pct)}</p>
          <p className="text-xs text-quiet">
            {series.total === 0
              ? active
                ? 'Zatím žádná kontrola.'
                : 'Hlídá se jen web ve správě.'
              : `${series.total.toLocaleString('cs-CZ')} kontrol, ${series.failed === 0 ? 'všechny vyšly' : `nevyšlo ${series.failed.toLocaleString('cs-CZ')}`}`}
          </p>
        </div>
        <RangeToggle value={range} onChange={setRange} />
      </div>
      <svg
        viewBox={`0 0 ${width} 40`}
        preserveAspectRatio="none"
        className="mt-4 h-10 w-full"
        role="img"
        aria-label={`Dostupnost za ${range} dní: ${formatPct(series.pct)}`}
      >
        {series.days.map((d, i) => (
          <rect
            key={d.day}
            x={i * (barW + gap)}
            y={0}
            width={barW}
            height={40}
            rx={1.5}
            className={cn(d.pct === null ? 'fill-navy-100' : d.pct < 100 ? 'fill-danger' : 'fill-navy-300')}
          >
            <title>
              {`${czShort(d.day)}: ${d.pct === null ? 'bez kontroly' : `${formatPct(d.pct)}${d.total - d.ok > 0 ? ` (nevyšlo ${d.total - d.ok} z ${d.total})` : ''}`}`}
            </title>
          </rect>
        ))}
      </svg>
      <div className="mt-1 flex justify-between font-num text-xs text-quiet">
        <span>{czShort(series.days[0].day)}</span>
        <span>dnes</span>
      </div>
    </Card>
  )
}

function ScoreTile({ label, score }: { label: string; score: PageSpeedScore | null }) {
  const level = scoreLevel(score?.score ?? null)
  return (
    <div className="rounded-chip border border-navy-100 px-4 py-3">
      <p className="text-xs text-quiet">{label}</p>
      <p className={cn('mt-1 font-num text-2xl font-semibold', level === 'poor' ? 'text-danger' : 'text-ink')}>
        {score?.score ?? '—'}
        <span className="ml-1 text-sm font-normal text-quiet">ze 100</span>
      </p>
      <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-quiet">Načtení (LCP)</dt>
        <dd className="font-num text-ink">{score?.lcpMs != null ? `${(score.lcpMs / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} s` : '—'}</dd>
        <dt className="text-quiet">Posun (CLS)</dt>
        <dd className="font-num text-ink">{score?.cls != null ? score.cls.toLocaleString('cs-CZ', { maximumFractionDigits: 3 }) : '—'}</dd>
        <dt className="text-quiet">Odezva (INP)</dt>
        <dd className="font-num text-ink">{score?.inpMs != null ? `${score.inpMs} ms` : 'málo návštěv'}</dd>
      </dl>
    </div>
  )
}

function PageSpeedChart({ points }: { points: PageSpeedPoint[] }) {
  const W = 300
  const H = 100
  const n = points.length
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W)
  const y = (v: number) => H - (v / 100) * H
  const line = (key: 'mobile' | 'desktop') =>
    points
      .map((p, i) => (p[key] === null ? null : `${x(i).toFixed(1)},${y(p[key] as number).toFixed(1)}`))
      .filter(Boolean)
      .join(' ')
  const last = points[n - 1]
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-28 w-full overflow-visible" role="img"
        aria-label={`PageSpeed za 12 týdnů, poslední telefon ${last?.mobile ?? '—'}, počítač ${last?.desktop ?? '—'}`}>
        {[50, 90].map((g) => (
          <line key={g} x1={0} x2={W} y1={y(g)} y2={y(g)} className="stroke-navy-100" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        <polyline points={line('desktop')} fill="none" className="stroke-navy-300" strokeWidth={2} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        <polyline points={line('mobile')} fill="none" className="stroke-navy-700" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {points.map((p, i) =>
          p.mobile === null ? null : <circle key={p.at} cx={x(i)} cy={y(p.mobile)} r={2.5} className="fill-navy-700" vectorEffect="non-scaling-stroke" />,
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-quiet">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-navy-700" aria-hidden="true" /> Telefon
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-navy-300" aria-hidden="true" /> Počítač
        </span>
        <span className="font-num">čáry: 50 a 90</span>
      </div>
    </div>
  )
}

export function PageSpeedCard({ site, configured }: { site: SiteDetail; configured: boolean }) {
  const ps = site.pagespeed
  const measured = Boolean(ps?.at)
  return (
    <Card>
      <CardHead
        title="Rychlost (PageSpeed)"
        hint={measured && ps?.at ? `Změřeno ${czShort(ps.at.slice(0, 10))} · měří se jednou týdně.` : 'Měří se jednou týdně, telefon i počítač.'}
      />
      {!configured && !measured ? (
        <p className="text-sm text-quiet">Měření je vypnuté, chybí klíč PAGESPEED_API_KEY.</p>
      ) : !measured ? (
        <p className="text-sm text-quiet">
          {ps?.failedAt ? 'Poslední měření se nepovedlo, zkusí se znovu zítra.' : 'Zatím neměřeno. První výsledek bude do týdne.'}
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <ScoreTile label="Telefon" score={ps?.mobile ?? null} />
            <ScoreTile label="Počítač" score={ps?.desktop ?? null} />
          </div>
          {ps?.failedAt && ps.at && ps.failedAt > ps.at && (
            <p className="mt-3 text-xs text-quiet">Poslední měření se nepovedlo, ukazuji předchozí. Zkusí se znovu zítra.</p>
          )}
          {site.pagespeedHistory.length >= 2 && (
            <div className="mt-5">
              <PageSpeedChart points={site.pagespeedHistory} />
            </div>
          )}
        </>
      )}
    </Card>
  )
}

export function WebLeadsCard({ site }: { site: SiteDetail }) {
  const leads = site.webLeads
  const connected = leads && (leads.hasKey || leads.stats.total > 0)
  return (
    <Card>
      <CardHead title="Poptávky z webu" hint="Kolik lidí napsalo nebo objednalo přes web. Počítá se u zakázky webu." />
      {!leads ? (
        <p className="text-sm text-quiet">Web nemá zakázku. Poptávky se počítají u zakázky s klíčem webu (Upravit › Zakázka).</p>
      ) : connected ? (
        <WebLeadsChart stats={leads.stats} emptyText="Z webu zatím nepřišla žádná poptávka." />
      ) : (
        <p className="text-sm text-quiet">
          Web zatím poptávky neposílá.{' '}
          <Link href={`/dashboard/${site.projectId}#poptavky-z-webu`} className="inline-flex min-h-11 items-center font-medium text-navy-700 underline-offset-4 hover:underline">
            Vytvořit klíč webu u zakázky
          </Link>
        </p>
      )}
    </Card>
  )
}
