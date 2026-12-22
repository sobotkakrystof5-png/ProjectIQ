import type { Metadata } from 'next'
import { requireClient } from '@/lib/portal/context'
import { listClientThreads } from '@/lib/portal/chat'
import { loadClientSites } from '@/lib/portal/managed-sites'
import { SiteStatus } from '@/components/portal/site-status'
import { ClientPageHeader, ClientShell } from '@/components/portal/client-shell'
import { SiteReportView } from '@/components/sites/site-report-view'
import { periodName } from '@/lib/admin/sites/report-model'

export const metadata: Metadata = { title: 'Web' }

// Web ve správě v klientském prostoru (R-213, SW04): jestli web běží,
// dostupnost za tento měsíc a měsíční zprávy, které Kryštof poslal. Jen
// weby zakázek, které klient v prostoru má (portal.managed_sites_for).

export default async function KlientSpravaPage() {
  const ctx = await requireClient()
  const threads = await listClientThreads(ctx.clientId).catch(() => [])
  const sites = await loadClientSites(ctx.clientId, ctx.memberId)

  return (
    <ClientShell ctx={ctx} section="sprava" threads={threads}>
      <ClientPageHeader title="Web" clientName={ctx.clientName} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-8 pt-6">
          {sites.length === 0 ? (
            <p className="rounded-box border border-navy-100 bg-surface p-5 text-sm text-quiet">
              Zatím tu žádný web ve správě není. Jakmile se o váš web začnu starat, uvidíte tu, jestli běží, a každý měsíc krátkou zprávu.
            </p>
          ) : (
            sites.map((site) => {
              const [latest, ...older] = site.reports
              return (
                <div key={site.id} className="flex flex-col gap-4">
                  <SiteStatus site={site} />
                  {latest ? (
                    <div className="rounded-box border border-navy-100 bg-surface p-5 sm:p-6">
                      <SiteReportView data={latest.data} intro={latest.intro} />
                    </div>
                  ) : (
                    <p className="text-sm text-quiet">První měsíční zprávu tu najdete na začátku příštího měsíce.</p>
                  )}
                  {older.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h2 className="text-sm font-semibold text-ink">Starší zprávy</h2>
                      {older.map((r) => (
                        <details key={r.id} className="rounded-box border border-navy-100 bg-surface">
                          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-ink">{periodName(r.period)}</summary>
                          <div className="border-t border-navy-100 p-5">
                            <SiteReportView data={r.data} intro={r.intro} />
                          </div>
                        </details>
                      ))}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </ClientShell>
  )
}
