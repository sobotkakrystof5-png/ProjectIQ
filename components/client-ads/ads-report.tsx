import { reportMonthLabel, reportMoney, type ClientReportData } from '@/lib/admin/ads/client-report-model'
import { cn } from '@/lib/utils'

/**
 * Měsíční zpráva o reklamách pro klienta (R-205, RK07). Sdílí ji admin
 * (náhled v Reklamy › Klienti) i klientský prostor (detail projektu), takže
 * klient vidí přesně to, co Kryštof zveřejnil. Jen čísla a věty, žádná jména.
 * Bez JavaScriptu.
 */

const int = (n: number) => Math.round(n).toLocaleString('cs-CZ')

function Stat({ label, value, compact }: { label: string; value: string; compact: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-quiet">{label}</dt>
      <dd className={cn('font-num font-semibold text-ink', compact ? 'text-lg' : 'text-2xl')}>{value}</dd>
    </div>
  )
}

export function AdsReport({
  data,
  note,
  noteLabel = 'Poznámka',
  compact = false,
  headingLevel = 'h3',
  hideHeading = false,
}: {
  data: ClientReportData
  note?: string | null
  noteLabel?: string
  compact?: boolean
  headingLevel?: 'h2' | 'h3'
  /** Měsíc už stojí nad zprávou (rozbalená starší zpráva). */
  hideHeading?: boolean
}) {
  const Heading = headingLevel
  const cpc = data.linkClicks > 0 ? data.spend / data.linkClicks : null
  const webTotal = data.web ? data.web.requests + data.web.orders : null
  return (
    <div className="min-w-0">
      {!hideHeading && <Heading className="text-base font-semibold text-ink first-letter:uppercase">{reportMonthLabel(data.month)}</Heading>}
      <dl className={cn(!hideHeading && 'mt-3', 'grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4')}>
        <Stat label="Do reklam šlo" value={reportMoney(data.spend, data.currency)} compact={compact} />
        <Stat label="Reklama se ukázala" value={`${int(data.impressions)}×`} compact={compact} />
        <Stat label="Kliknutí na odkaz" value={int(data.linkClicks)} compact={compact} />
        <Stat label="Jedno kliknutí" value={cpc === null ? '—' : reportMoney(cpc, data.currency)} compact={compact} />
        {data.metaLeads > 0 && <Stat label="Formuláře z reklamy" value={int(data.metaLeads)} compact={compact} />}
        {webTotal !== null && <Stat label="Poptávky z webu" value={int(webTotal)} compact={compact} />}
      </dl>

      {data.sentences.length > 0 && (
        <div className="mt-4 space-y-1.5 text-sm text-ink">
          {data.sentences.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </div>
      )}

      {note && note.trim() && (
        <div className="mt-4 rounded-chip border-l-2 border-navy-300 bg-navy-50 px-4 py-3">
          <p className="text-xs font-semibold text-quiet">{noteLabel}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{note}</p>
        </div>
      )}

      {data.campaigns.length > 1 && (
        <div className="mt-4">
          <table className="w-full table-fixed text-sm">
            <caption className="sr-only">Kampaně za {reportMonthLabel(data.month)}</caption>
            <thead>
              <tr className="border-b border-navy-100 text-left text-xs text-quiet">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Kampaň
                </th>
                <th scope="col" className="w-24 py-2 pr-3 text-right font-medium sm:w-32">
                  Útrata
                </th>
                <th scope="col" className="w-16 py-2 text-right font-medium sm:w-24">
                  Kliknutí
                </th>
              </tr>
            </thead>
            <tbody>
              {data.campaigns.map((c, i) => (
                <tr key={i} className="border-b border-navy-50 last:border-0">
                  <td className="truncate py-2 pr-3 text-ink" title={c.name}>
                    {c.name}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-right font-num text-ink">{reportMoney(c.spend, data.currency)}</td>
                  <td className="py-2 text-right font-num text-ink">{int(c.linkClicks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
