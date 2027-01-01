import Link from 'next/link'
import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav, Toolbar } from '@/components/ws/app/toolbar'
import { Badge } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { TableSearch } from '@/components/admin/table-search'
import { czDay, PersonLink, Stat } from '@/components/admin/newsletter/bits'
import { AddFromMail, ExportButton } from '@/components/admin/newsletter/header-actions'
import { SubscriberActions } from '@/components/admin/newsletter/subscriber-actions'
import { NewsletterTabs } from '@/components/admin/newsletter/tabs'
import { WaitingTable } from '@/components/admin/newsletter/waiting-table'
import { loadWaiting } from '@/lib/admin/newsletter/contacts'
import { parseTableParams, tableHref, tableLinks } from '@/lib/admin-table'
import { ECOMAIL_FROM, NEWSLETTER_VIEWS, VIA_LABEL, VIEW_LABEL, parseView, sourceLabel, type NewsletterView } from '@/lib/admin/newsletter/model'
import { isNewsletterReady, loadNewsletter, NEWSLETTER_SORT, type NewsletterScreen, type Subscriber } from '@/lib/admin/newsletter/store'
import { loadSettings } from '@/lib/admin/newsletter/sync'
import { formatPragueShortDateTime } from '@/lib/prague-time'

// Newsletter z vizeon.cz (R-215): kdo odebírá, komu jsme slíbili hovor a odkud
// lidi přišli. Píše a rozesílá se v Ecomailu; kdo co otevřel a na co klikl, se vrací sem (R-217).

const PATH = '/dashboard/newsletter'

const EMPTY: Record<NewsletterView, { title: string; description: string }> = {
  odebiraji: { title: 'Zatím nikdo neodebírá', description: 'Jakmile někdo na vizeon.cz potvrdí odběr odkazem v e-mailu, objeví se tady.' },
  hovor: { title: 'Nikdo na hovor nečeká', description: 'Tady uvidíte odběratele, kterým jsme slíbili hovor a ještě nemají termín.' },
  odhlaseni: { title: 'Nikdo se neodhlásil', description: 'Odhlášení zůstanou tady ještě 3 roky kvůli dokladu o souhlasu. Pak se smažou sami.' },
}

export default async function NewsletterPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  const searchParams = await props.searchParams
  const one = (key: string): string | undefined => {
    const value = searchParams[key]
    return Array.isArray(value) ? value[0] : value
  }

  if (!(await isNewsletterReady())) {
    return (
      <PageShell>
        <PageHeader title="Newsletter" />
        <Card>
          <p className="text-sm text-quiet">Newsletter se ukáže, až databáze dostane migraci 209. Do té doby chodí odběratelé z webu na info@vizeon.cz.</p>
        </Card>
      </PageShell>
    )
  }

  const view = parseView(one('pohled'))
  const query = one('q') ?? ''
  const params = parseTableParams(searchParams, { allowed: NEWSLETTER_SORT, defaultSort: 'potvrzeno', pageSize: 50, tiebreak: 'x.id' })
  const [screen, ecomail, waiting] = await Promise.all([loadNewsletter(view, params, query), loadSettings(), loadWaiting()])
  const links = tableLinks(PATH, searchParams)
  // Převedené kontakty bez souhlasu (R-222) nejsou odběratelé, mají vlastní pohled.
  const showWaiting = waiting !== null && one('pohled') === 'souhlas'
  const views = [
    ...NEWSLETTER_VIEWS.map((key) => ({ key: key as string, label: VIEW_LABEL[key], count: screen.counts[key], active: !showWaiting && view === key })),
    ...(waiting ? [{ key: 'souhlas', label: 'Čekají na souhlas', count: waiting.length, active: showWaiting }] : []),
  ]
  const pills = (
    <PillNav
      label="Pohled"
      variant="segmented"
      items={views.map((v) => ({ ...v, href: tableHref(PATH, searchParams, { pohled: v.key === 'odebiraji' ? null : v.key, page: null }) }))}
    />
  )

  return (
    <PageShell>
      <PageHeader
        title="Newsletter"
        subtitle="Lidé, kteří se přihlásili na vizeon.cz, a kontakty, které jste sem převedli."
        subtitleFont="sans"
        action={
          <>
            <AddFromMail />
            <ExportButton count={screen.counts.odebiraji} />
          </>
        }
      />

      <NewsletterTabs active="odberatele" />

      {!ecomail && (
        <p className="rounded-box border border-dashed border-input px-4 py-3 text-sm text-ink">
          Ecomail není připojený, odběratelé zatím zůstávají jen tady.{' '}
          <Link href={`${PATH}/ecomail`} className="font-medium text-navy-700 underline underline-offset-2 dark:text-navy-200">Připojit</Link>
        </p>
      )}

      <Numbers screen={screen} />

      {showWaiting ? (
        <>
          <p className="text-sm text-quiet">
            Tyhle kontakty jste převedli, ale newsletter jim zatím nechodí. Zapište, kdy a jak souhlasili, a začnou odebírat samy.
          </p>
          <WaitingTable rows={waiting} toolbar={<Toolbar>{pills}</Toolbar>} />
        </>
      ) : (
      <DataTable
        rows={screen.rows}
        columns={columns(ecomail !== null)}
        rowKey={(row) => row.id}
        sort={{ params, links }}
        page={{ params, total: screen.matched, links }}
        empty={query ? { title: 'Nic jsme nenašli', description: 'Zkuste jiný e-mail nebo adresu webu.' } : EMPTY[view]}
        toolbar={
          <Toolbar>
            {pills}
            <TableSearch action={PATH} searchParams={searchParams} placeholder="E-mail nebo web" label="Hledat odběratele" />
          </Toolbar>
        }
      />
      )}
    </PageShell>
  )
}

function Numbers({ screen }: { screen: NewsletterScreen }) {
  const left = ECOMAIL_FROM - screen.counts.odebiraji
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <div className="grid grid-cols-2 gap-3">
        <Stat
          label="Odebírá"
          value={screen.counts.odebiraji}
          hint={left > 0 ? `do ${ECOMAIL_FROM} zbývá ${left}` : 'můžete začít rozesílat'}
        />
        <Stat label="Čeká na hovor" value={screen.counts.hovor} hint={screen.counts.hovor > 0 ? 'domluvte termín' : undefined} />
        <Stat label="Domluvené hovory" value={screen.planned} />
        <Stat label="Proběhlé hovory" value={screen.done} />
      </div>
      <Card>
        <CardHead title="Odkud přišli" className="mb-2" />
        {screen.sources.length === 0 ? (
          <p className="text-sm text-quiet">Až přijde první odběratel, uvidíte, které místo na webu funguje.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-navy-100 text-sm">
            {screen.sources.map((s) => (
              <li key={s.source} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-ink">{sourceLabel(s.source)}</span>
                <span className="font-num text-ink">{s.count}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function Call({ row }: { row: Subscriber }) {
  if (row.call === 'none') return <span className="text-quiet">neslíbený</span>
  if (row.call === 'waiting') return <Badge variant="signal">Čeká na termín</Badge>
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge variant={row.call === 'planned' ? 'confirmed' : 'neutral'}>{row.call === 'planned' ? 'Domluvený' : 'Proběhl'}</Badge>
      {row.callAt && <span className="whitespace-nowrap font-num text-xs text-quiet">{formatPragueShortDateTime(row.callAt)}</span>}
    </span>
  )
}

/** Co je s předáním do Ecomailu špatně. V pořádku = nic, ať seznam neruší. */
function problem(row: Subscriber, connected: boolean): string | null {
  if (row.undeliverable) return 'e-mail na tuhle adresu nedochází'
  if (row.ecomail === 'error') return row.ecomailError ?? 'Ecomail ho nepřijal'
  if (connected && row.ecomail === 'pending') return 'čeká na předání do Ecomailu'
  return null
}

function Interest({ row }: { row: Subscriber }) {
  if (row.received === 0) return <span className="text-quiet">zatím nic nedostal</span>
  return (
    <span className="block">
      <span className={row.clicked > 0 ? 'block font-medium' : 'block text-quiet'}>{row.clicked > 0 ? `klikl v ${row.clicked} z ${row.received}` : 'neklikl'}</span>
      <span className="block text-xs text-quiet">otevřel {row.opened} z {row.received}</span>
    </span>
  )
}

const columns = (connected: boolean): AdminColumn<Subscriber>[] => [
  {
    key: 'email',
    header: 'E-mail',
    sortable: true,
    defaultDir: 'asc',
    mobile: 'title',
    cell: (row) => {
      const note = problem(row, connected)
      return (
        <>
          <PersonLink id={row.id} email={row.email} website={row.website} />
          {note && <span className="block text-xs font-normal text-danger">{note}</span>}
        </>
      )
    },
  },
  { key: 'odkud', header: 'Odkud', sortable: true, defaultDir: 'asc', cell: (row) => sourceLabel(row.source) },
  {
    key: 'potvrzeno',
    header: 'Potvrzeno',
    sortable: true,
    cell: (row) => (
      <span className="block">
        <span className="block font-num text-sm whitespace-nowrap">{czDay(row.confirmedAt)}</span>
        {row.unsubscribedAt && (
          <span className="block text-xs text-quiet">
            {row.unsubscribedVia ? VIA_LABEL[row.unsubscribedVia] : 'odhlášen'} {czDay(row.unsubscribedAt)}
          </span>
        )}
      </span>
    ),
  },
  { key: 'zajem', header: 'Zájem', cell: (row) => <Interest row={row} /> },
  { key: 'hovor', header: 'Hovor', cell: (row) => <Call row={row} /> },
  {
    key: 'akce',
    header: 'Akce',
    align: 'right',
    cell: (row) => (
      <SubscriberActions
        subscriber={{ id: row.id, email: row.email, website: row.website, contactId: row.contactId, call: row.call, subscribed: row.unsubscribedAt === null }}
      />
    ),
  },
]
