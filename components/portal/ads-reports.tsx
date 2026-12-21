import { AdsReport } from '@/components/client-ads/ads-report'
import { reportMonthLabel } from '@/lib/admin/ads/client-report-model'
import type { ClientAdsReport } from '@/lib/portal/ads-reports'

/**
 * Reklamy v detailu projektu klienta (R-205, RK07): nejnovější měsíční zpráva
 * celá, starší pod rozbalením. Bez JavaScriptu (`details`).
 */
export function ProjectAdsReports({ reports }: { reports: ClientAdsReport[] }) {
  if (reports.length === 0) return null
  const [latest, ...older] = reports
  return (
    <section className="mt-5 rounded-box border border-navy-100 bg-surface p-5" aria-labelledby="reklamy">
      <h2 id="reklamy" className="mb-3 text-base font-semibold text-ink">
        Reklamy
      </h2>
      <AdsReport data={latest.data} note={latest.note} noteLabel="Od Kryštofa" compact />
      {older.length > 0 && (
        <div className="mt-5 space-y-2 border-t border-navy-100 pt-4">
          <p className="text-sm font-medium text-ink">Starší zprávy</p>
          {older.map((r) => (
            <details key={r.month} className="group rounded-chip border border-navy-100">
              <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm text-ink hover:bg-navy-50">
                <span className="first-letter:uppercase">{reportMonthLabel(r.month)}</span>
              </summary>
              <div className="px-4 pb-4 pt-2">
                <AdsReport data={r.data} note={r.note} noteLabel="Od Kryštofa" compact hideHeading />
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  )
}
