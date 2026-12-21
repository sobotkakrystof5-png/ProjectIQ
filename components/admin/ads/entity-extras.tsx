import { SECTION_LABEL } from '@/components/admin/card'
import { AdsStat, money } from '@/components/admin/ads/bits'
import { CHANGE_KIND_LABELS, describeChange } from '@/lib/admin/ads/journal'
import { formatCount } from '@/lib/admin/ads/metrics'
import { OUTCOME_LABELS } from '@/lib/admin/ads/review'
import type { AdsEntityDetail } from '@/lib/admin/ads/load'
import { formatDate } from '@/lib/utils'

/** Části panelu položky z RK03: čísla z CRM a změny z deníku (R-206, plán 5.2). */

export function AdsEntityCrm({ detail }: { detail: AdsEntityDetail }) {
  const currency = detail.account.currency
  const c = detail.crm
  return (
    <section className="mt-6">
      <h3 className={SECTION_LABEL}>Z CRM</h3>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <AdsStat label="Leady" value={formatCount(c.leads)} note={c.leads > 0 ? `${money(Math.round(detail.totals.spend / c.leads), currency)} za lead` : undefined} />
        <AdsStat label="Schůzky" value={formatCount(c.meetings)} />
        <AdsStat label="Klienti" value={formatCount(c.clients)} note={c.clients > 0 ? `${money(Math.round(detail.totals.spend / c.clients), currency)} za klienta` : undefined} />
        <AdsStat label="Tržby" value={currency === 'CZK' ? money(c.revenue, 'CZK') : '—'} />
      </div>
    </section>
  )
}

export function AdsEntityChanges({ detail, journalHref }: { detail: AdsEntityDetail; journalHref: string }) {
  if (detail.changes.length === 0) return null
  const fmt = (v: number) => money(v, detail.account.currency)
  return (
    <section className="mt-6">
      <h3 className={SECTION_LABEL}>Změny z deníku</h3>
      <ul className="mt-2 divide-y divide-navy-100">
        {detail.changes.map((e) => (
          <li key={e.id} className="py-2 text-sm">
            <p className="text-ink">
              <span className="font-medium">{CHANGE_KIND_LABELS[e.kind]}</span>
              <span className="text-quiet"> · {formatDate(e.detectedAt)}</span>
              {e.outcome && <span className="text-quiet"> · {OUTCOME_LABELS[e.outcome]}</span>}
            </p>
            <p className="text-quiet">{describeChange(e, fmt).join(' · ')}</p>
            {e.why && <p className="text-quiet">Proč: {e.why}</p>}
          </li>
        ))}
      </ul>
      <a href={journalHref} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-navy-700 hover:text-navy-900">
        Otevřít deník
      </a>
    </section>
  )
}
