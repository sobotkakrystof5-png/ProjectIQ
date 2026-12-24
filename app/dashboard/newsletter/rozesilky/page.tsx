import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { czDay, PersonLink, Stat } from '@/components/admin/newsletter/bits'
import { SyncButton } from '@/components/admin/newsletter/ecomail-controls'
import { GrowthChart } from '@/components/admin/newsletter/growth-chart'
import { SubscriberActions } from '@/components/admin/newsletter/subscriber-actions'
import { NewsletterTabs } from '@/components/admin/newsletter/tabs'
import { formatRate, plainLink, rate, totals } from '@/lib/admin/newsletter/analytics'
import { loadSends, type Interested, type Send } from '@/lib/admin/newsletter/sends'
import { isNewsletterReady } from '@/lib/admin/newsletter/store'
import { loadSettings } from '@/lib/admin/newsletter/sync'

// Rozesílky z Ecomailu (R-217): jak si newsletter vede a kdo má zájem. Jen čtení,
// píše a odesílá se v Ecomailu.

const PATH = '/dashboard/newsletter/rozesilky'

export default async function SendsPage() {
  await requireAdminPage()
  if (!(await isNewsletterReady())) {
    return (
      <PageShell>
        <PageHeader title="Rozesílky" />
        <Card><p className="text-sm text-quiet">Rozesílky se ukážou, až databáze dostane migraci 209.</p></Card>
      </PageShell>
    )
  }
  const [{ campaigns, automations, interested, growth }, settings] = await Promise.all([loadSends(), loadSettings()])
  const all = totals(campaigns)

  return (
    <PageShell>
      <PageHeader
        title="Rozesílky"
        subtitle="Co odešlo z Ecomailu, kdo to otevřel a na co klikl."
        subtitleFont="sans"
        action={settings ? <SyncButton /> : undefined}
      />
      <NewsletterTabs active="rozesilky" />

      <div className="grid gap-5 md:grid-cols-2">
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Odesláno newsletterů" value={campaigns.length} hint={all.delivered > 0 ? `doručeno ${all.delivered.toLocaleString('cs-CZ')} e-mailů` : undefined} />
          <Stat label="Kliklo" value={formatRate(all.click)} hint="z doručených, nejspolehlivější číslo" />
          <Stat label="Otevřelo" value={formatRate(all.open)} hint="část otevírá sám poštovní program" />
          <Stat label="Odhlásilo se" value={formatRate(all.unsub)} />
        </div>
        <Card>
          <CardHead title="Noví odběratelé" className="mb-4" />
          <GrowthChart months={growth} />
        </Card>
      </div>

      <Card>
        <CardHead title="Kdo má největší zájem" hint="Kdo za poslední 3 měsíce nejčastěji klikal. S nimi se vyplatí domluvit hovor nejdřív." />
        {interested.length === 0 ? (
          <p className="text-sm text-quiet">Zatím nikdo na nic neklikl.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-navy-100">
            {interested.map((p) => <InterestedRow key={p.id} person={p} />)}
          </ul>
        )}
      </Card>

      <DataTable
        rows={campaigns}
        columns={CAMPAIGN_COLUMNS}
        rowKey={(row) => row.slug}
        href={(row) => `${PATH}/${row.slug}`}
        empty={
          settings
            ? { title: 'Zatím nic neodešlo', description: 'Newsletter napíšete a odešlete v Ecomailu. Do hodiny ho uvidíte tady i s čísly.' }
            : { title: 'Ecomail není připojený', description: 'Připojte ho na záložce Ecomail. Potom se tady ukážou všechny rozesílky.' }
        }
      />

      {automations.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-ink">Automatické e-maily</h2>
          <DataTable rows={automations} columns={AUTOMATION_COLUMNS} rowKey={(row) => row.slug} href={(row) => `${PATH}/${row.slug}`} empty={{ title: 'Nic', description: '' }} />
        </section>
      )}
    </PageShell>
  )
}

function InterestedRow({ person: p }: { person: Interested }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <PersonLink id={p.id} email={p.email} website={p.website} className="flex-1 basis-48" />
      <span className="min-w-0 flex-1 basis-48 text-sm">
        <span className="block text-ink">klikl v {p.sends === 1 ? '1 e-mailu' : `${p.sends} e-mailech`}</span>
        <span className="block text-xs break-all text-quiet">naposled {czDay(p.lastAt)}{p.lastUrl ? `, ${plainLink(p.lastUrl)}` : ''}</span>
      </span>
      {/* Hovor jde domluvit s kýmkoli, kdo ho ještě nemá, ne jen se slíbeným. */}
      <SubscriberActions
        subscriber={{ id: p.id, email: p.email, website: p.website, contactId: p.contactId, call: p.call === 'none' ? 'waiting' : p.call, subscribed: true }}
        promised={false}
      />
    </li>
  )
}

const NUMBERS: AdminColumn<Send>[] = [
  { key: 'doruceno', header: 'Doručeno', align: 'right', cell: (row) => <span className="font-num">{row.delivered.toLocaleString('cs-CZ')}</span> },
  { key: 'otevrelo', header: 'Otevřelo', align: 'right', cell: (row) => <Share part={row.opened} whole={row.delivered} /> },
  { key: 'kliklo', header: 'Kliklo', align: 'right', cell: (row) => <Share part={row.clicked} whole={row.delivered} strong /> },
  { key: 'odhlasilo', header: 'Odhlásilo se', align: 'right', cell: (row) => <span className="font-num">{row.unsubscribed}</span> },
  {
    key: 'nedoslo',
    header: 'Nedošlo',
    align: 'right',
    cell: (row) => <span className="font-num">{row.bounced}{row.spam > 0 && <span className="block text-xs text-danger">spam {row.spam}</span>}</span>,
  },
]

const CAMPAIGN_COLUMNS: AdminColumn<Send>[] = [
  {
    key: 'predmet',
    header: 'Newsletter',
    mobile: 'title',
    cell: (row) => (
      <span className="block min-w-0">
        <span className="block font-medium">{row.subject ?? row.title}</span>
        <span className="block font-num text-xs font-normal text-quiet">{row.sentAt ? czDay(row.sentAt) : ''}</span>
      </span>
    ),
  },
  ...NUMBERS,
]

const AUTOMATION_COLUMNS: AdminColumn<Send>[] = [
  { key: 'nazev', header: 'Název', mobile: 'title', cell: (row) => <span className="font-medium">{row.title}</span> },
  ...NUMBERS,
]

function Share({ part, whole, strong }: { part: number; whole: number; strong?: boolean }) {
  return (
    <span className="block font-num">
      <span className={strong ? 'block font-semibold' : 'block'}>{formatRate(rate(part, whole))}</span>
      <span className="block text-xs text-quiet">{part}</span>
    </span>
  )
}
