import Link from 'next/link'
import { Card, CardHead } from '@/components/admin/card'
import { Badge } from '@/components/ui/badge'
import { AdsStat, money } from '@/components/admin/ads/bits'
import { AssignLeadForm, RemoveAttributionButton } from '@/components/admin/ads/lead-controls'
import { formatCount } from '@/lib/admin/ads/metrics'
import { LEAD_SOURCE_LABELS, LEAD_STATE_LABELS, type AdsLeadState } from '@/lib/admin/ads/crm'
import type { AdsLeadsScreen, AdsLeadView } from '@/lib/admin/ads/load'
import { formatDate } from '@/lib/utils'

type Data = Extract<AdsLeadsScreen, { available: true }>

/**
 * Leady z reklam (R-206, plán 5.4): kdo přišel z které reklamy a kam došel
 * v CRM, nepřiřazené poptávky z webů s ručním přiřazením ke kampani.
 */

const STATE_VARIANT: Record<AdsLeadState, 'strong' | 'confirmed' | 'neutral' | 'outline' | 'signal'> = {
  paid: 'strong',
  client: 'confirmed',
  meeting: 'neutral',
  calls: 'neutral',
  lost: 'outline',
  // Nový lead za peníze nesmí vychladnout, proto tón naléhavosti (R-091).
  new: 'signal',
}

const ORIGIN_LABELS: Record<string, string> = { vizeon: 'vizeon.cz', alteno: 'alteno.cz', prvotka: 'prvotka.cz', jiny: 'jiný web' }

const leadPath = (l: AdsLeadView): string =>
  [l.campaignName ?? (l.campaignExt ? 'Smazaná kampaň' : null), l.adsetName, l.adName].filter(Boolean).join(' › ') || 'Bez kampaně'

const contactHref = (id: string) => `/dashboard/kontakty/${id}`

export function AdsLeads({ data }: { data: Data }) {
  const currency = data.account?.currency ?? 'CZK'
  const { crm } = data
  const cpl = crm.leads > 0 ? data.spend / crm.leads : null
  const cpc = crm.clients > 0 ? data.spend / crm.clients : null
  const accountId = data.account?.id ?? ''

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <AdsStat label="Leady z reklam" value={formatCount(crm.leads)} note={`Meta hlásí ${formatCount(data.metaLeads)}`} />
        <AdsStat label="Cena za lead" value={money(cpl, currency)} note={crm.leads > 0 && crm.leads < 5 ? 'málo dat' : undefined} />
        <AdsStat label="Schůzky" value={formatCount(crm.meetings)} />
        <AdsStat label="Klienti" value={formatCount(crm.clients)} note={cpc !== null ? `${money(cpc, currency)} za klienta` : undefined} />
        <AdsStat label="Tržby" value={money(Math.round(crm.revenue), 'CZK')} note="zaplacené faktury" />
      </div>

      <Card>
        <CardHead
          title="Leady z reklam"
          hint="Každý člověk jednou, podle poslední reklamy, ze které přišel. Stav je z Hovorů, schůzek, zakázek a faktur."
        />
        {data.leads.length === 0 ? (
          <p className="text-sm text-quiet">
            V tomhle období žádný lead z reklamy. Poptávku, o které víte, že přišla z reklamy, přiřaďte níž. Formuláře Mety a odkazy z reklam se
            budou přiřazovat samy.
          </p>
        ) : (
          <ul className="-mx-2 flex flex-col divide-y divide-navy-100">
            {data.leads.map((l) => {
              const who = l.name ?? 'Smazaný kontakt'
              return (
                <li key={l.attributionId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2 py-3">
                  <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
                    {l.contactId ? (
                      <Link href={contactHref(l.contactId)} className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-2 hover:underline">
                        <span className="line-clamp-1">{who}</span>
                      </Link>
                    ) : (
                      <span className="font-semibold text-quiet">{who}</span>
                    )}
                    <span className="line-clamp-2 text-xs text-quiet">{leadPath(l)}</span>
                    <span className="text-xs text-quiet">
                      {LEAD_SOURCE_LABELS[l.source]} · {formatDate(l.capturedAt)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {l.revenue > 0 && <span className="font-num text-sm font-semibold text-ink">{money(Math.round(l.revenue), 'CZK')}</span>}
                    <Badge variant={STATE_VARIANT[l.state]} className="whitespace-nowrap">
                      {LEAD_STATE_LABELS[l.state]}
                    </Badge>
                    {l.source === 'manual' && <RemoveAttributionButton attributionId={l.attributionId} label={who} />}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHead
          title="Nepřiřazené poptávky z webů"
          hint="Poptávky a kontakty z webů v tomhle období bez reklamy. Když víte, že člověk přišel z reklamy, vyberte kampaň."
        />
        {data.campaigns.length === 0 ? (
          <p className="text-sm text-quiet">V účtu zatím není žádná kampaň, ke které by šlo poptávku přiřadit.</p>
        ) : data.unassigned.length === 0 ? (
          <p className="text-sm text-quiet">Všechny poptávky z webů v tomhle období mají reklamu přiřazenou, nebo žádné nepřišly.</p>
        ) : (
          <ul className="-mx-2 flex flex-col divide-y divide-navy-100">
            {data.unassigned.map((u) => {
              const who = u.name ?? 'Bez jména'
              return (
                <li key={`${u.kind}:${u.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-2 py-3">
                  <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                    {u.contactId ? (
                      <Link href={contactHref(u.contactId)} className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-2 hover:underline">
                        <span className="line-clamp-1">{who}</span>
                      </Link>
                    ) : (
                      <span className="font-semibold text-ink">{who}</span>
                    )}
                    <span className="text-xs text-quiet">
                      {u.kind === 'project' ? `Poptávka z ${ORIGIN_LABELS[u.origin ?? ''] ?? 'webu'}` : 'Kontakt z webu'} · {formatDate(u.createdAt)}
                    </span>
                  </div>
                  <AssignLeadForm accountId={accountId} kind={u.kind} targetId={u.id} label={who} campaigns={data.campaigns} />
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}

