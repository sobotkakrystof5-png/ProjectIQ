import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ws/brand'
import { AdsAccountClientSelect, AdsAccountOwnerSelect, ConnectAdsAccountButton, DisconnectAdsAccountButton } from '@/components/admin/ads/account-controls'
import type { AdsSettingsScreen } from '@/lib/admin/ads/accounts'
import { formatDateTime } from '@/lib/utils'

/**
 * Reklamy › Nastavení › Účty (R-205, RK05). Připojené účty se stavem
 * synchronizace a účty, které systémový uživatel Mety vidí a ještě
 * připojené nejsou. U klientského účtu i zakázka, ke které patří (RK07).
 */

const SECTION_LABEL = 'text-xs font-semibold uppercase tracking-wide text-quiet'

type Ready = Extract<AdsSettingsScreen, { available: true }>

function NotConfigured() {
  return (
    <EmptyState
      title="Připojení k Metě čeká na nastavení"
      description="Na serveru chybí přístup k Metě (token systémového uživatele firmy Vizeon a tajný klíč aplikace). Postup je v plánu Reklam, oddíl Ruční kroky RK05. Pak se tu objeví vaše reklamní účty a půjde je připojit."
    />
  )
}

export function AdsSettings({ data, projects = [] }: { data: Ready; projects?: { id: string; label: string }[] }) {
  const connected = new Set(data.accounts.map((a) => a.externalId))
  const available = (data.listing ?? []).filter((a) => !connected.has(a.externalId))
  const active = data.accounts.filter((a) => a.active)
  const inactive = data.accounts.filter((a) => !a.active)

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="ads-ucty" className="flex flex-col gap-3">
        <h2 id="ads-ucty" className={SECTION_LABEL}>
          Připojené účty
        </h2>
        {active.length === 0 ? (
          <p className="text-sm text-quiet">Zatím žádný. Připojte účet ze seznamu níž.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {active.map((a) => (
              <li key={a.id} className="flex flex-col gap-3 rounded-chip border border-navy-100 bg-surface p-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{a.name}</p>
                  <p className="font-num text-xs text-quiet">
                    Účet {a.externalId} · {a.currency}
                  </p>
                  {a.syncError ? (
                    <p role="alert" className="mt-1 text-sm text-danger">
                      Poslední synchronizace se nepovedla: {a.syncError}
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-quiet">{a.lastSyncedAt ? `Aktualizováno ${formatDateTime(a.lastSyncedAt)}` : 'Zatím nesynchronizováno'}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <AdsAccountOwnerSelect id={a.id} owner={a.owner} name={a.name} />
                  {a.owner === 'client' && <AdsAccountClientSelect id={a.id} name={a.name} projectId={a.projectId} projects={projects} />}
                  <DisconnectAdsAccountButton id={a.id} name={a.name} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-quiet">
          Čísla se načítají samy každou hodinu. Útrata vlastních účtů se po skončení měsíce zapíše do Nákladů jako jeden náklad za měsíc.
          {data.lastRun?.at ? ` Poslední běh ${formatDateTime(data.lastRun.at)}${data.lastRun.ok === false ? ', nepovedl se' : ''}.` : ''}
        </p>
      </section>

      <section aria-labelledby="ads-dalsi" className="flex flex-col gap-3">
        <h2 id="ads-dalsi" className={SECTION_LABEL}>
          Účty v Metě
        </h2>
        {!data.configured ? (
          <NotConfigured />
        ) : data.listError ? (
          <p role="alert" className="rounded-chip border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger">
            {data.listError}
          </p>
        ) : available.length === 0 && inactive.length === 0 ? (
          <p className="text-sm text-quiet">Všechny účty, ke kterým má připojení přístup, už jsou připojené.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {available.map((a) => (
              <li key={a.externalId} className="flex flex-col gap-3 rounded-chip border border-navy-100 bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                    {a.name}
                    {a.problem && <Badge variant="danger">{a.problem}</Badge>}
                  </p>
                  <p className="font-num text-xs text-quiet">
                    Účet {a.externalId} · {a.currency}
                    {a.businessName ? ` · ${a.businessName}` : ' · bez firmy'}
                  </p>
                </div>
                <ConnectAdsAccountButton externalId={a.externalId} name={a.name} />
              </li>
            ))}
            {inactive.map((a) => (
              <li key={a.id} className="flex flex-col gap-3 rounded-chip border border-dashed border-navy-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{a.name}</p>
                  <p className="text-sm text-quiet">Odpojený, čísla do odpojení zůstala.</p>
                </div>
                <ConnectAdsAccountButton externalId={a.externalId} name={a.name} again />
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-quiet">Kampaně upravujete v Ads Manageru, tady uvidíte jejich výsledek.</p>
      </section>
    </div>
  )
}
