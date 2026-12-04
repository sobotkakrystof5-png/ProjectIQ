import { cn } from '@/lib/utils'

/**
 * Mřížka s intenzitou (cold calling › Kdy volat, R-179). Jeden odstín Dílků
 * od světlé po tmavou (sekvenční škála, žádná duha), v buňce vždy i text,
 * takže se čte i bez barvy. Buňka bez dostatku dat je čárkovaná a prázdná.
 */

export type HeatmapCell = {
  /** Intenzita 0–1; `null` = málo dat. */
  value: number | null
  /** Text v buňce, např. „45 %". */
  text: string
  /** Popis pro najetí myší a čtečku. */
  title: string
}

export type HeatmapRow = { label: string; cells: HeatmapCell[] }

/** Pět kroků jednoho odstínu; na tmavých bílý text. */
const STEPS = [
  'bg-navy-50 text-ink',
  'bg-navy-100 text-ink',
  'bg-navy-200 text-ink',
  'bg-navy-500 text-white',
  'bg-navy-700 text-white',
] as const

export function heatStep(value: number): number {
  return Math.min(STEPS.length - 1, Math.max(0, Math.floor(value * STEPS.length)))
}

export function Heatmap({
  caption,
  columns,
  rows,
  legendLow,
  legendHigh,
  emptyLabel,
}: {
  caption: string
  columns: string[]
  rows: HeatmapRow[]
  legendLow: string
  legendHigh: string
  emptyLabel: string
}) {
  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3">
      <div className="-mx-1 max-w-full overflow-x-auto px-1 pb-1">
        <table className="relative border-separate border-spacing-1">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-10" />
              {columns.map((c) => (
                <th key={c} scope="col" className="min-w-11 px-0.5 text-center font-num text-xs font-medium text-quiet">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="pr-1 text-left text-xs font-medium text-quiet">
                  {row.label}
                </th>
                {row.cells.map((cell, i) => (
                  <td
                    key={i}
                    title={cell.title}
                    className={cn(
                      'relative h-11 min-w-11 rounded-tiny text-center font-num text-xs',
                      cell.value === null ? 'border border-dashed border-navy-100 text-quiet' : STEPS[heatStep(cell.value)],
                    )}
                  >
                    <span aria-hidden="true">{cell.text}</span>
                    <span className="sr-only">{cell.title}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-quiet">
        <span className="flex items-center gap-1.5">
          {legendLow}
          <span className="flex gap-0.5" aria-hidden="true">
            {STEPS.map((s) => (
              <span key={s} className={cn('h-3 w-5 rounded-[3px]', s.split(' ')[0])} />
            ))}
          </span>
          {legendHigh}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-5 rounded-[3px] border border-dashed border-navy-100" aria-hidden="true" />
          {emptyLabel}
        </span>
      </div>
    </div>
  )
}
