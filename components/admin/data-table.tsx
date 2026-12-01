import Link from 'next/link'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { Pagination } from '@/components/admin/pagination'
import { EmptyState } from '@/components/ws/brand'
import { cn } from '@/lib/ws/utils'
import { flipDir, rangeLabel, type SortDir, type TableLinks, type TableParams } from '@/lib/admin-table'

/**
 * Jedna tabulka pro celý admin (AD07).
 *
 * Je to **serverová** komponenta: řazení i stránkování jsou obyčejné odkazy se
 * stavem v URL, takže se nic nehydratuje, funguje tlačítko Zpět a seřazený
 * seznam jde poslat odkazem. Interaktivní části (zatržítka, inline úpravy)
 * si volající vkládá jako hotové uzly přes `selection` a `cell`.
 *
 * Na telefonu se netlačí jedenáct sloupců do posuvníku — pod 640 px se ze
 * stejných dat kreslí karty podle rolí `mobile` (titulek, štítek, údaje).
 */

export type AdminColumnMobile = 'title' | 'meta' | 'badge' | 'hidden'

export type AdminColumn<T> = {
  /** Klíč řazení; musí být v `allowed` u `parseTableParams`. */
  key: string
  header: string
  sortable?: boolean
  align?: 'left' | 'right'
  /** Směr při prvním kliknutí (data a částky odshora dolů). */
  defaultDir?: SortDir
  /** Šířka sloupce, když se má držet (např. `w-28`). */
  className?: string
  cell: (row: T) => React.ReactNode
  /** Role na telefonu. Výchozí `meta`. */
  mobile?: AdminColumnMobile
}

export type AdminTableSelection<T> = {
  /** Zatržítko v hlavičce (vybrat vše). */
  header?: React.ReactNode
  cell: (row: T) => React.ReactNode
}

export type AdminTablePage = {
  params: TableParams
  total: number
  links: TableLinks
}

export type AdminTableProps<T> = {
  rows: T[]
  columns: AdminColumn<T>[]
  rowKey: (row: T) => string
  /** Odkaz na detail řádku. Na telefonu je odkazem celá karta. */
  href?: (row: T) => string
  /** Aktuální řazení a odkazy na jeho změnu. Bez něj se hlavička neřadí. */
  sort?: { params: TableParams; links: TableLinks }
  /** Stránkování. Bez něj se patička se stránkami nekreslí. */
  page?: AdminTablePage
  empty: { title: string; description: string; action?: React.ReactNode }
  /** Řádek nad tabulkou (filtry, hledání). */
  toolbar?: React.ReactNode
  /** Vlastní patička (součty) nad stránkováním. */
  footer?: React.ReactNode
  selection?: AdminTableSelection<T>
  className?: string
}

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <ChevronsUpDown size={13} strokeWidth={1.5} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-60" />
  return dir === 'asc' ? (
    <ArrowUp size={13} strokeWidth={1.5} className="shrink-0" />
  ) : (
    <ArrowDown size={13} strokeWidth={1.5} className="shrink-0" />
  )
}

function HeaderCell<T>({ column, sort }: { column: AdminColumn<T>; sort?: { params: TableParams; links: TableLinks } }) {
  const align = column.align === 'right' ? 'text-right' : 'text-left'
  const base = cn('px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-quiet', align, column.className)

  if (!column.sortable || !sort) return <th className={base}>{column.header}</th>

  const active = sort.params.sortKey === column.key
  const nextDir = active ? flipDir(sort.params.dir) : (column.defaultDir ?? 'desc')
  return (
    <th className={base} aria-sort={active ? (sort.params.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <Link
        href={sort.links.sortHref(column.key, nextDir)}
        scroll={false}
        className={cn(
          // Plocha 44 px (AD17): řazení je akce, ne popisek.
          'group -mx-2 inline-flex min-h-11 items-center gap-1.5 rounded-chip px-2 uppercase transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          column.align === 'right' && 'flex-row-reverse',
          active && 'text-ink',
        )}
      >
        {column.header}
        <SortIcon active={active} dir={sort.params.dir} />
      </Link>
    </th>
  )
}

/**
 * Odkaz řádku pokrývá každou buňku zvlášť (buňka je `relative`, odkaz
 * `absolute inset-0`). Dřív byl jeden odkaz roztažený přes `<tr>`, jenže
 * `position: relative` na řádku tabulky Safari nebere jako ohraničení —
 * odkazy se pak roztáhly přes celou tabulku a každý klik otevřel poslední
 * řádek. Tlačítka, odkazy a pole v buňkách musí ležet nad odkazem řádku,
 * jinak klik na „Zaplaceno" otevře detail místo akce.
 */
const ABOVE_ROW_LINK =
  '[&_a:not([data-row-link])]:relative [&_a:not([data-row-link])]:z-[1] ' +
  '[&_button]:relative [&_button]:z-[1] [&_input]:relative [&_input]:z-[1] ' +
  '[&_select]:relative [&_select]:z-[1] [&_label]:relative [&_label]:z-[1]'

/** Karta jednoho řádku na telefonu — stejná data, jiné rozložení. */
function MobileCard<T>({
  row,
  columns,
  href,
  selection,
}: {
  row: T
  columns: AdminColumn<T>[]
  href?: string
  selection?: AdminTableSelection<T>
}) {
  const title = columns.find((c) => c.mobile === 'title') ?? columns[0]
  const badges = columns.filter((c) => c.mobile === 'badge')
  const meta = columns.filter((c) => c !== title && c.mobile !== 'badge' && c.mobile !== 'hidden')

  const head = (
    <div className="flex items-start justify-between gap-3">
      <span className="text-[15px] font-semibold text-ink">{title.cell(row)}</span>
      {badges.length > 0 && <span className="flex shrink-0 flex-wrap items-center gap-1.5">{badges.map((c) => <span key={c.key}>{c.cell(row)}</span>)}</span>}
    </div>
  )

  return (
    <li className="relative border-t border-navy-100 px-4 py-3 first:border-t-0">
      <div className="flex items-start gap-3">
        {selection && <span className={cn('pt-1', ABOVE_ROW_LINK)}>{selection.cell(row)}</span>}
        <div className="min-w-0 flex-1">
          {href ? (
            <Link href={href} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-tiny after:absolute after:inset-0">
              {head}
            </Link>
          ) : (
            head
          )}
          {/* `min-w-0` na hodnotě: bez něj roztáhl dlouhý popis kartu přes okno (AD17). */}
          {meta.length > 0 && (
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
              {meta.map((c) => (
                <div key={c.key} className="contents">
                  <dt className="text-xs text-quiet">{c.header}</dt>
                  <dd className={cn('min-w-0 text-sm text-ink', ABOVE_ROW_LINK)}>{c.cell(row)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </li>
  )
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  href,
  sort,
  page,
  empty,
  toolbar,
  footer,
  selection,
  className,
}: AdminTableProps<T>) {
  const titleKey = (columns.find((c) => c.mobile === 'title') ?? columns[0])?.key
  const total = page?.total ?? rows.length

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {(toolbar || page) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">{toolbar}</div>
          {page && rows.length > 0 && (
            <p className="font-num text-xs text-quiet">{rangeLabel(page.params, rows.length, total)}</p>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState title={empty.title} description={empty.description} action={empty.action} />
      ) : (
        <div className="overflow-hidden rounded-box border border-navy-100 bg-surface">
          {/* Od 640 px tabulka, pod tím karty — stejná data, čitelné na telefonu. */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-navy-100 bg-navy-50">
                  {selection && <th className="w-10 px-3 py-2.5">{selection.header}</th>}
                  {columns.map((column) => (
                    <HeaderCell key={column.key} column={column} sort={sort} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const rowHref = href?.(row)
                  return (
                    <tr key={rowKey(row)} className="border-t border-navy-100 transition-colors first:border-t-0 hover:bg-navy-50/60">
                      {selection && <td className={cn('px-3 py-2.5 align-top', ABOVE_ROW_LINK)}>{selection.cell(row)}</td>}
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className={cn(
                            'px-3 py-2.5 text-sm text-ink align-top',
                            rowHref && 'relative',
                            column.align === 'right' && 'text-right',
                            column.className,
                            rowHref && column.key !== titleKey && ABOVE_ROW_LINK,
                          )}
                        >
                          {rowHref && column.key === titleKey ? (
                            <Link
                              href={rowHref}
                              className="font-medium text-ink after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {column.cell(row)}
                            </Link>
                          ) : (
                            <>
                              {/* Klik kamkoli do buňky otevře řádek; pro klávesnici a čtečky je odkaz jen v titulku. */}
                              {rowHref && (
                                <Link
                                  href={rowHref}
                                  prefetch={false}
                                  tabIndex={-1}
                                  aria-hidden="true"
                                  data-row-link=""
                                  className="absolute inset-0"
                                />
                              )}
                              {column.cell(row)}
                            </>
                          )}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="sm:hidden">
            {rows.map((row) => (
              <MobileCard key={rowKey(row)} row={row} columns={columns} href={href?.(row)} selection={selection} />
            ))}
          </ul>

          {footer}
          {page && (
            <Pagination params={page.params} total={page.total} links={page.links} className="border-t border-navy-100 px-3 py-2" />
          )}
        </div>
      )}
    </div>
  )
}
