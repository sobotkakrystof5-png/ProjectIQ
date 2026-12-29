import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card, CardHead } from '@/components/admin/card'
import { ConnectButton, DisconnectButton, SyncButton } from '@/components/admin/newsletter/ecomail-controls'
import { NewsletterTabs } from '@/components/admin/newsletter/tabs'
import { ecomailClient } from '@/lib/admin/newsletter/ecomail'
import { isNewsletterReady } from '@/lib/admin/newsletter/store'
import { loadSettings, loadSyncStatus } from '@/lib/admin/newsletter/sync'
import { formatPragueShortDateTime } from '@/lib/prague-time'

// Spojení s Ecomailem (R-217). Klíč patří do Vercelu, tady se jen připojí seznam.

export const maxDuration = 60

export default async function EcomailPage() {
  await requireAdminPage()
  const ready = await isNewsletterReady()
  const hasKey = ecomailClient() !== null
  const [settings, status] = ready ? await Promise.all([loadSettings(), loadSyncStatus()]) : [null, null]

  return (
    <PageShell>
      <PageHeader title="Ecomail" subtitle="Tam newsletter píšete a odesíláte. Lidé a čísla se předávají sami." subtitleFont="sans" />
      <NewsletterTabs active="ecomail" />

      {!ready ? (
        <Card><p className="text-sm text-quiet">Připojení půjde, až databáze dostane migraci 209.</p></Card>
      ) : settings && status ? (
        <Card>
          <CardHead title="Připojeno" action={<><SyncButton /><DisconnectButton /></>} />
          <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
            <Item label="Seznam v Ecomailu">{settings.listName}</Item>
            <Item label="Naposled načteno">
              {status.at ? formatPragueShortDateTime(status.at) : 'ještě ne'}
              {!status.ok && <span className="mt-1 block text-danger" role="alert">{status.error ?? 'Poslední načtení se nepovedlo.'}</span>}
            </Item>
            <Item label="Jak rychle uvidíte změny">
              {settings.webhook ? 'Do pár minut. Ecomail dá vědět, když se něco stane, a pro jistotu se data načítají i každou hodinu.' : 'Do hodiny. Okamžité hlášení se v Ecomailu nepodařilo zapnout.'}
            </Item>
            {settings.strangers > 0 && (
              <Item label="Lidé navíc">
                <span className="text-danger">
                  {strangers(settings.strangers)} tady nemáme souhlas. Než v Ecomailu něco odešlete, ověřte, odkud jsou.
                </span>
              </Item>
            )}
          </dl>
        </Card>
      ) : (
        <Card>
          <CardHead title="Připojit" hint="V Ecomailu vznikne seznam Newsletter VIZEON a všichni odběratelé se do něj předají. Nikomu se nic neodešle." />
          {!hasKey && (
            <ol className="mb-5 flex list-decimal flex-col gap-2 pl-5 text-sm text-ink">
              <li>Založte účet na ecomail.cz. Do 200 kontaktů a 200 e-mailů měsíčně je zdarma.</li>
              <li>V Ecomailu klikněte vpravo nahoře na svůj e-mail, pak Domény a Nová odesílací doména. Zadejte vizeon.cz a zvolte doménu 2. řádu.</li>
              <li>U WEDOS přidejte do DNS TXT záznam ecomail._domainkey s hodnotou, kterou Ecomail ukáže. Záznam _dmarc už tam je, druhý nepřidávejte.</li>
              <li>Ve správě účtu otevřete Pro vývojáře a zkopírujte klíč.</li>
              <li>Vložte ho do Vercelu projektu ZakazIQ jako ECOMAIL_API_KEY a nasaďte znovu.</li>
            </ol>
          )}
          <ConnectButton disabled={!hasKey} />
        </Card>
      )}

      <Card>
        <CardHead title="Jak to funguje" />
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-ink">
          <li>Kdo newsletter odebírá, se rozhoduje tady. Do Ecomailu nikoho nepřidávejte ručně, neměli bychom doložený souhlas.</li>
          <li>Kdo se odhlásí v e-mailu nebo ho označí jako spam, odhlásí se i tady.</li>
          <li>Záznamy o tom, co kdo otevřel a na co klikl, mažeme po 2 letech, u odhlášených po 30 dnech.</li>
        </ul>
      </Card>
    </PageShell>
  )
}

const strangers = (n: number): string =>
  n === 1 ? 'V Ecomailu je navíc 1 člověk, u kterého' : n < 5 ? `V Ecomailu jsou navíc ${n} lidé, u kterých` : `V Ecomailu je navíc ${n} lidí, u kterých`

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-quiet">{label}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  )
}
