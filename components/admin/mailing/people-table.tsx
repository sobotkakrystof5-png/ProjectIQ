import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { BlockButton } from '@/components/admin/mailing/actions'
import { RecordConsentButton } from '@/components/admin/mailing/consent'
import { TableSearch } from '@/components/admin/table-search'
import { Badge } from '@/components/ui/badge'
import { PillNav, Toolbar } from '@/components/ws/app/toolbar'
import { tableHref, tableLinks, type SearchParamsLike, type TableParams } from '@/lib/admin-table'
import { consentLabel } from '@/lib/admin/mailing/consent-model'
import { BLOCK_LABEL, SEGMENT_KEYS, segmentLabel, type Segment } from '@/lib/admin/mailing/model'
import { PEOPLE_VIEWS, type PeopleView, type Person } from '@/lib/admin/mailing/store'
import { formatPragueShortDateTime } from '@/lib/prague-time'

const PATH = '/dashboard/mailing'
const VIEW_LABEL: Record<PeopleView, string> = { posilat: 'Jde jim psát', 'bez-souhlasu': 'Chybí souhlas', neposilat: 'Neposílat' }

type Props = {
  data: { rows: Person[]; matched: number; counts: Record<PeopleView, number> }
  view: PeopleView
  segment: Segment | null
  params: TableParams
  searchParams: NonNullable<SearchParamsLike>
}

/** Komu jde psát a komu ne, s historií e-mailů (R-216). */
export function PeopleTable({ data, view, segment, params, searchParams }: Props) {
  const links = tableLinks(PATH, searchParams)
  return (
    <DataTable
      rows={data.rows}
      columns={PEOPLE_COLUMNS}
      rowKey={(p) => p.email}
      sort={{ params, links }}
      page={{ params, total: data.matched, links }}
      empty={{ title: 'Nikdo tu není', description: 'Zkuste jinou skupinu nebo hledání.' }}
      toolbar={
        <Toolbar>
          <PillNav
            label="Smí dostat e-mail"
            variant="segmented"
            items={PEOPLE_VIEWS.map((key) => ({
              key, label: VIEW_LABEL[key], active: view === key, count: data.counts[key],
              href: tableHref(PATH, searchParams, { stav: key === 'posilat' ? null : key, page: null }),
            }))}
          />
          <PillNav
            label="Skupina"
            items={[null, ...SEGMENT_KEYS].map((key) => ({
              key: key ?? 'vse', label: key ? segmentLabel(key) : 'Všichni', active: segment === key, href: tableHref(PATH, searchParams, { skupina: key, page: null }),
            }))}
          />
          <TableSearch action={PATH} searchParams={searchParams} placeholder="E-mail nebo firma" label="Hledat člověka" />
        </Toolbar>
      }
    />
  )
}

const PEOPLE_COLUMNS: AdminColumn<Person>[] = [
  {
    key: 'email', header: 'Komu', sortable: true, defaultDir: 'asc', mobile: 'title',
    cell: (p) => (
      <span className="block min-w-0">
        <span className="block font-medium break-all">{p.email}</span>
        <span className="block text-xs font-normal text-quiet">{p.company ?? 'firmu neznáme'}</span>
      </span>
    ),
  },
  { key: 'odkud', header: 'Odkud', cell: (p) => <span className="text-sm">{p.segments.map(segmentLabel).join(', ')}</span> },
  { key: 'souhlas', header: 'Souhlas', cell: (p) => (p.consent ? <span className="text-sm">{consentLabel(p.consent)}</span> : <span className="text-sm text-quiet">chybí</span>) },
  { key: 'poslano', header: 'Posláno', sortable: true, align: 'right', cell: (p) => <span className="font-num">{p.sent}</span> },
  { key: 'reakce', header: 'Reakce', cell: (p) => (p.replied > 0 ? 'odpověděl' : p.clicked > 0 ? 'klikl' : <span className="text-quiet">žádná</span>) },
  { key: 'naposledy', header: 'Naposledy', sortable: true, cell: (p) => <span className="font-num whitespace-nowrap">{p.lastSentAt ? formatPragueShortDateTime(p.lastSentAt) : '–'}</span> },
  {
    key: 'akce', header: 'Akce', align: 'right',
    cell: (p) =>
      p.blocked && p.blocked !== 'manual' ? (
        <Badge variant="neutral">{BLOCK_LABEL[p.blocked]}</Badge>
      ) : (
        <span className="flex flex-wrap justify-end gap-x-2 xl:flex-nowrap">
          {!p.consent && !p.blocked && <RecordConsentButton email={p.email} name={p.company} />}
          <BlockButton email={p.email} blocked={p.blocked === 'manual'} />
        </span>
      ),
  },
]
