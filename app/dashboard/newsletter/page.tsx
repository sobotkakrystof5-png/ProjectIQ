import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav, Toolbar } from '@/components/ws/app/toolbar'
import { Badge } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { TableSearch } from '@/components/admin/table-search'
import { AddFromMail, ExportButton } from '@/components/admin/newsletter/header-actions'
import { SubscriberActions } from '@/components/admin/newsletter/subscriber-actions'
import { parseTableParams, tableHref, tableLinks } from '@/lib/admin-table'
import { ECOMAIL_FROM, NEWSLETTER_VIEWS, VIEW_LABEL, parseView, sourceLabel, type NewsletterView } from '@/lib/admin/newsletter/model'
import { isNewsletterReady, loadNewsletter, NEWSLETTER_SORT, type NewsletterScreen, type Subscriber } from '@/lib/admin/newsletter/store'
import { formatPragueShortDateTime } from '@/lib/prague-time'

// Newsletter z vizeon.cz (R-215): kdo odebírá, komu jsme slíbili hovor a odkud
// lidi přišli. Rozesílá se jinde (Ecomail), tady se jen eviduje a vyváží.

const PATH = '/dashboard/newsletter'

const day = (iso: string): string =>
  new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(iso))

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
          <p className="text-sm text-quiet">Newsletter se ukáže, až databáze dostane migraci 207. Do té doby chodí odběratelé z webu na info@vizeon.cz.</p>
        </Card>
      </PageShell>
    )
  }

  const view = parseView(one('pohled'))
  const query = one('q') ?? ''
  const params = parseTableParams(searchParams, { allowed: NEWSLETTER_SORT, defaultSort: 'potvrzeno', pageSize: 50, tiebreak: 'x.id' })
  const screen = await loadNewsletter(view, params, query)
  const links = tableLinks(PATH, searchParams)

  return (
    <PageShell>
      <PageHeader
        title="Newsletter"
        subtitle="Lidé, kteří se přihlásili na vizeon.cz a potvrdili to odkazem v e-mailu."
        subtitleFont="sans"
        action={
          <>
            <AddFromMail />
            <ExportButton count={screen.counts.odebiraji} />
          </>
        }
      />

      <Numbers screen={screen} />

      <DataTable
        rows={screen.rows}
        columns={COLUMNS}
        rowKey={(row) => row.id}
        sort={{ params, links }}
        page={{ params, total: screen.matched, links }}
        empty={query ? { title: 'Nic jsme nenašli', description: 'Zkuste jiný e-mail nebo adresu webu.' } : EMPTY[view]}
        toolbar={
          <Toolbar>
            <PillNav
              label="Pohled"
              variant="segmented"
              items={NEWSLETTER_VIEWS.map((key) => ({
                key,
                label: VIEW_LABEL[key],
                href: tableHref(PATH, searchParams, { pohled: key === 'odebiraji' ? null : key, page: null }),
                active: view === key,
                count: screen.counts[key],
              }))}
            />
            <TableSearch action={PATH} searchParams={searchParams} placeholder="E-mail nebo web" label="Hledat odběratele" />
          </Toolbar>
        }
      />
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

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-chip border border-navy-100 bg-surface px-4 py-3">
      <p className="text-xs text-quiet">{label}</p>
      <p className="mt-1 font-num text-xl font-semibold text-ink">{value}</p>
      {hint && <p className="text-xs text-quiet">{hint}</p>}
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

const COLUMNS: AdminColumn<Subscriber>[] = [
  {
    key: 'email',
    header: 'E-mail',
    sortable: true,
    defaultDir: 'asc',
    mobile: 'title',
    cell: (row) => (
      <span className="block min-w-0">
        <span className="block font-medium break-all">{row.email}</span>
        <span className="block text-xs font-normal break-all text-quiet">{row.website ?? 'web neuvedl'}</span>
      </span>
    ),
  },
  { key: 'odkud', header: 'Odkud', sortable: true, defaultDir: 'asc', cell: (row) => sourceLabel(row.source) },
  {
    key: 'potvrzeno',
    header: 'Potvrzeno',
    sortable: true,
    cell: (row) => (
      <span className="font-num text-sm whitespace-nowrap">
        {day(row.confirmedAt)}
        {row.unsubscribedAt && <span className="block text-xs text-quiet">odhlášen {day(row.unsubscribedAt)}</span>}
      </span>
    ),
  },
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
