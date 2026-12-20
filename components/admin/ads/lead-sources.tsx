import { Badge } from '@/components/ui/badge'
import { CopyTextRow } from '@/components/admin/ads/copy-text'
import type { AdsLeadSources, AdsLeadSourceStat } from '@/lib/admin/ads/lead-sources'
import { ADS_URL_TAGS } from '@/lib/admin/ads/tracking'
import { formatDateTime } from '@/lib/utils'

/**
 * Reklamy › Nastavení › Odkud se berou leady (R-205, RK06). Tři cesty, jak se
 * člověk z reklamy spojí s CRM: formulář v reklamě, poptávka z webu se značkami
 * z odkazu a ruční přiřazení. Co nastavit, je vidět na místě.
 */

const SECTION_LABEL = 'text-xs font-semibold uppercase tracking-wide text-quiet'
const CARD = 'flex flex-col gap-3 rounded-chip border border-navy-100 bg-surface p-4'

function statLine(s: AdsLeadSourceStat): string {
  if (s.count === 0 && !s.last) return 'Zatím žádný lead.'
  return `Za posledních 30 dní ${s.count}${s.last ? `, naposledy ${formatDateTime(s.last)}` : ''}.`
}

export function AdsLeadSourcesPanel({ data }: { data: AdsLeadSources }) {
  const missing = data.adsWithoutTags
  return (
    <section aria-labelledby="ads-zdroje" className="flex flex-col gap-3">
      <h2 id="ads-zdroje" className={SECTION_LABEL}>
        Odkud se berou leady
      </h2>
      <p className="max-w-prose text-sm text-quiet">
        Aby šlo spočítat, kolik stojí skutečný klient, musí se každý člověk z reklamy dostat do Kontaktů s informací, ze které reklamy přišel.
      </p>

      <div className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-ink">Formuláře v reklamách</h3>
          {data.webhookReady ? <Badge variant="confirmed">Připojeno</Badge> : <Badge variant="outline">Čeká na nastavení</Badge>}
        </div>
        <p className="text-sm text-ink">
          Kdo vyplní formulář přímo v reklamě na Facebooku nebo Instagramu, objeví se do minuty v Hovorech a v Kontaktech. Ve zvonku
          dostanete upozornění, ať mu zavoláte, dokud o vás ví.
        </p>
        <p className="text-sm text-quiet">{statLine(data.stats.lead_form)}</p>
        {!data.webhookReady && (
          <p className="text-sm text-quiet">
            V aplikaci Mety u webhooku stránky vložte tuhle adresu a ověřovací token ze serveru. Postup je v plánu Reklam, oddíl Ruční kroky RK06.
            Do té doby se leady z formulářů načtou při každé hodinové synchronizaci.
          </p>
        )}
        <CopyTextRow text={data.webhookUrl} label="Zkopírovat adresu" done="Adresa webhooku je ve schránce." />
      </div>

      <div className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-ink">Poptávky z webu</h3>
          {data.runningAds > 0 &&
            (missing.length === 0 ? (
              <Badge variant="confirmed">Všechny reklamy mají značky</Badge>
            ) : (
              <Badge variant="danger">Bez značek {missing.length} z {data.runningAds}</Badge>
            ))}
        </div>
        <p className="text-sm text-ink">
          Poptávka z vašeho webu se k reklamě přiřadí sama, když odkaz reklamy nese značky. Vložte je u každé reklamy v Ads Manageru do pole
          Parametry adresy URL:
        </p>
        <CopyTextRow text={ADS_URL_TAGS} label="Zkopírovat značky" done="Značky jsou ve schránce. Vložte je u reklamy do pole Parametry adresy URL." />
        {missing.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-sm text-ink">Běží bez značek nebo s neúplnými:</p>
            <ul className="list-disc pl-5 text-sm text-quiet">
              {missing.slice(0, 5).map((a) => (
                <li key={a.externalId}>
                  {a.name}
                  {a.state === 'partial' ? ' (chybí ID reklamy)' : ''}
                </li>
              ))}
              {missing.length > 5 && <li>a další ({missing.length - 5})</li>}
            </ul>
          </div>
        )}
        <p className="text-sm text-quiet">
          Formulář na webu musí značky z adresy poslat s poptávkou (pole utm_source, utm_campaign, utm_content a fbclid). {statLine(data.stats.utm)}
        </p>
      </div>

      <div className={CARD}>
        <h3 className="font-semibold text-ink">Ručně</h3>
        <p className="text-sm text-ink">
          Kdo zavolal sám a řekl, že vás viděl na Instagramu, přiřadíte ke kampani v Leadech nebo na kartě kontaktu.
        </p>
        <p className="text-sm text-quiet">{statLine(data.stats.manual)}</p>
      </div>
    </section>
  )
}
