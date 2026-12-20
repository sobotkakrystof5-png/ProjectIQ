import Link from 'next/link'
import { AssignLeadForm, RemoveAttributionButton } from '@/components/admin/ads/lead-controls'
import { LEAD_SOURCE_LABELS } from '@/lib/admin/ads/crm'
import type { ContactAdData } from '@/lib/admin/ads/contact-ad'
import { formatDate } from '@/lib/utils'

/**
 * Karta kontaktu › Reklama (R-205, RK06). Z které reklamy člověk přišel
 * (formulář Mety, web se značkami, ručně), a když z žádné, ruční přiřazení
 * ke kampani („viděl vás na Instagramu"). Ruční přiřazení jde zrušit se Zpět.
 */
export function ContactAdCard({ contactId, name, data }: { contactId: string; name: string; data: ContactAdData }) {
  // Bez účtu a bez přiřazení nemá karta co říct.
  if (data.attributions.length === 0 && (!data.account || data.account.campaigns.length === 0)) return null
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold text-ink">Reklama</h2>
        <p className="text-sm text-quiet">Z které reklamy tenhle člověk přišel. Počítá se do ceny za lead a za klienta v Reklamách.</p>
      </div>
      {data.attributions.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {data.attributions.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 rounded-box border border-navy-100 bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{a.campaignName ?? 'Kampaň zatím neznámá'}</p>
                <p className="text-xs text-quiet">
                  {LEAD_SOURCE_LABELS[a.source]} · {formatDate(a.capturedAt)}
                  {a.adName ? ` · ${a.adName}` : ''}
                </p>
              </div>
              {a.source === 'manual' && <RemoveAttributionButton attributionId={a.id} label={name} />}
            </li>
          ))}
        </ul>
      ) : (
        data.account && (
          <div className="flex flex-col gap-2 rounded-box border border-dashed border-navy-200 px-4 py-3">
            <p className="text-sm text-ink">Přišel z reklamy? Vyberte kampaň.</p>
            <AssignLeadForm accountId={data.account.id} kind="contact" targetId={contactId} label={name} campaigns={data.account.campaigns} />
          </div>
        )
      )}
      <Link href="/dashboard/reklamy?pohled=leady" className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-navy-700 hover:text-ink">
        Leady z reklam
      </Link>
    </section>
  )
}
