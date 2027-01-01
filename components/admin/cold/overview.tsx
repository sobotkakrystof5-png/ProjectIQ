import { Badge } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { Bar, Stat } from '@/components/admin/stats/stat'
import { Heatmap, type HeatmapRow } from '@/components/admin/stats/heatmap'
import { EmptyState } from '@/components/ws/brand'
import {
  COLD_HOURS,
  COLD_THRESHOLDS,
  SEGMENT_MARK_LABELS,
  ratioCount,
  ratioIsThin,
  ratioPct,
  type ColdHeatmap,
  type ColdMetrics,
  type ColdSegment,
  type Ratio,
  type SegmentMark,
} from '@/lib/admin/cold/metrics'
import { formatMoney } from '@/lib/money-currency'
import { plural } from '@/lib/ws/plural'

/**
 * Cold calling › Přehled (R-179, plán oddíl 6): kolik hovorů vede ke schůzce
 * a ke klientovi, které obory fungují a kdy se vyplatí volat. U každého
 * procenta je i počet; z malého základu poznámka „málo dat".
 * Jen zobrazení: data počítá `lib/admin/cold/metrics.ts`.
 */

const MARK_BADGE: Record<SegmentMark, 'strong' | 'danger' | 'confirmed' | 'outline'> = {
  works: 'strong',
  fails: 'danger',
  average: 'confirmed',
  little: 'outline',
}

const WEEKDAYS = ['', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne']

/** Pondělí týdne jako „31. 8.". */
const weekLabel = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}.`

const hovoru = (n: number) => plural(n, ['hovor', 'hovory', 'hovorů'])

/** Cold calling počítá firmy, Warm Calls lidi (R-219). */
const WORDS = {
  cold: { count: (n: number) => plural(n, ['firma', 'firmy', 'firem']), of: 'firem', column: 'Firmy' },
  warm: { count: (n: number) => plural(n, ['člověk', 'lidé', 'lidí']), of: 'lidí', column: 'Lidé' },
} as const

/** „12 %" a pod tím „3 z 25", u malého základu „· málo dat". */
function RatioCell({ r }: { r: Ratio }) {
  return (
    <span className="inline-flex flex-col items-start whitespace-nowrap leading-tight sm:items-end">
      <span className="font-num text-ink">{ratioPct(r)}</span>
      {r.of > 0 && (
        <span className="font-num text-xs text-quiet">
          {ratioCount(r)}
          {ratioIsThin(r) && ' · málo dat'}
        </span>
      )}
    </span>
  )
}

const ratioHint = (r: Ratio, what: string) => (r.of ? `${ratioCount(r)} ${what}${ratioIsThin(r) ? ' · málo dat' : ''}` : 'zatím nic')

function segmentColumns(first: string, firms: string): AdminColumn<ColdSegment>[] {
  const num = (v: number) => <span className="font-num">{v}</span>
  return [
    { key: 'name', header: first, mobile: 'title', cell: (s) => <span className="font-semibold text-ink">{s.label}</span> },
    { key: 'mark', header: 'Výsledek', mobile: 'badge', cell: (s) => <Badge variant={MARK_BADGE[s.mark]}>{SEGMENT_MARK_LABELS[s.mark]}</Badge> },
    { key: 'firms', header: firms, align: 'right', cell: (s) => num(s.totals.firms) },
    { key: 'calls', header: 'Vytočeno', align: 'right', cell: (s) => num(s.totals.calls) },
    { key: 'reach', header: 'Dovoláno', align: 'right', cell: (s) => <RatioCell r={s.totals.reachRate} /> },
    { key: 'meetings', header: 'Schůzky', align: 'right', cell: (s) => num(s.totals.meetings) },
    { key: 'book', header: 'Schůzka z dovolaných', align: 'right', cell: (s) => <RatioCell r={s.totals.bookRate} /> },
    { key: 'held', header: 'Proběhlé', align: 'right', cell: (s) => num(s.totals.held) },
    { key: 'won', header: 'Klienti', align: 'right', cell: (s) => num(s.totals.clients) },
  ]
}

function heatRows(h: ColdHeatmap): { rows: HeatmapRow[]; any: boolean } {
  let max = 0
  for (const row of h.rows) for (const c of row.cells) if (c.calls >= COLD_THRESHOLDS.cellCalls) max = Math.max(max, c.reached / c.calls)
  let any = false
  const rows = h.rows.map((row) => ({
    label: WEEKDAYS[row.weekday],
    cells: row.cells.map((c) => {
      const when = `${WEEKDAYS[row.weekday]} ${c.hour}–${c.hour + 1} h`
      if (c.calls < COLD_THRESHOLDS.cellCalls) {
        return { value: null, text: '', title: `${when}: ${hovoru(c.calls)}, málo dat` }
      }
      any = true
      const r = { n: c.reached, of: c.calls }
      return {
        value: max > 0 ? r.n / r.of / max : 0,
        text: ratioPct(r),
        title: `${when}: dovoláno ${ratioPct(r)} (${ratioCount(r)})`,
      }
    }),
  }))
  return { rows, any }
}

export function ColdOverview({ metrics, truncated, kind = 'cold' }: { metrics: ColdMetrics; truncated: boolean; kind?: 'cold' | 'warm' }) {
  const t = metrics.totals
  const words = WORDS[kind]
  if (t.calls === 0 && t.meetings === 0 && t.held + t.noShow + t.cancelled === 0) {
    return (
      <EmptyState
        size="large"
        title="Za tohle období žádné hovory"
        description="Zkuste delší období nebo jiný filtr. Čísla se objeví po prvním zapsaném výsledku hovoru."
      />
    )
  }

  const stepMax = Math.max(metrics.funnel[0]?.count ?? 0, 1)
  const heat = heatRows(metrics.heatmap)
  const weekMax = Math.max(1, ...metrics.weeks.map((w) => w.reached))
  const meetingsDone = t.held + t.noShow + t.cancelled

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {truncated && (
        <p className="text-sm text-quiet">Hovorů je v tomhle období přes 50 000, čísla jsou z těch posledních. Zkuste kratší období.</p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Hovory" value={t.reachedCalls} hint={`zvedli · vytočeno ${t.calls} · ${words.count(t.firms)}`} />
        <Stat label="Dovoláno" value={ratioPct(t.reachRate)} hint={ratioHint(t.reachRate, 'hovorů')} />
        <Stat
          label="Domluvené schůzky"
          value={t.meetings}
          hint={t.callsPerMeeting !== null ? `jedna na ${hovoru(Math.round(t.callsPerMeeting))}, které zvedli` : 'zatím žádná'}
        />
        <Stat
          label="Schůzka z dovolaných"
          value={ratioPct(t.bookRate)}
          hint={t.bookRate.of ? `${ratioHint(t.bookRate, words.of)} · z obvolaných ${ratioPct(t.bookRateDialed)}` : 'zatím nic'}
        />
        <Stat
          label="Proběhlé schůzky"
          value={t.held}
          hint={meetingsDone ? `přišlo ${ratioPct(t.showRate)} (${ratioCount(t.showRate)})` : 'zatím žádná s výsledkem'}
        />
        <Stat label="Klienti" value={t.clients} hint={t.clients > 0 ? `zakázky za ${formatMoney(t.clientsValue)}` : 'zatím žádný'} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHead title="Cesta ke klientovi" hint={`Kolik ${words.of} došlo jak daleko. Procento je z předchozího kroku.`} />
          <ol className="flex flex-col gap-3">
            {metrics.funnel.map((s) => (
              <li key={s.key} className="grid grid-cols-[minmax(0,8.5rem)_1fr_auto] items-center gap-3 sm:grid-cols-[11rem_1fr_6.5rem]">
                <span className="text-sm text-ink">{s.label}</span>
                <Bar value={s.count} max={stepMax} strong={s.key === 'meeting' || s.key === 'won'} />
                <span className="text-right font-num text-sm text-ink">
                  {s.count}
                  {s.ofPrevious && <span className="ml-2 text-xs text-quiet">{ratioPct(s.ofPrevious)}</span>}
                </span>
              </li>
            ))}
          </ol>
        </Card>

        <Card>
          <CardHead title="Vývoj po týdnech" hint="Týden od pondělí: zvednuté hovory, všechna vytočení a domluvené schůzky." />
          <ol className="flex flex-col gap-2.5">
            {metrics.weeks.map((w) => (
              <li key={w.week} className="grid grid-cols-[3.5rem_1fr] items-center gap-x-3 gap-y-1 sm:grid-cols-[3.5rem_1fr_auto]">
                <span className="whitespace-nowrap font-num text-xs text-quiet">{weekLabel(w.week)}</span>
                <Bar value={w.reached} max={weekMax} />
                <span className="col-span-2 font-num text-xs text-quiet sm:col-span-1 sm:text-right">
                  hovory <span className="text-ink">{w.reached}</span> · vytočeno {w.calls} · schůzky <span className="text-ink">{w.meetings}</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      {kind === 'cold' && (
        <section className="flex flex-col gap-3" aria-labelledby="cold-obory">
          <div>
            <h2 id="cold-obory" className="text-lg font-semibold text-ink">
              Obory
            </h2>
            <p className="text-sm text-quiet">
              Funguje: aspoň {COLD_THRESHOLDS.segmentCalls} hovorů a schůzka z dovolaných aspoň {COLD_THRESHOLDS.worksRatio.toLocaleString('cs-CZ')}× průměr
              ({ratioPct(t.bookRate)}). Nefunguje: nanejvýš {COLD_THRESHOLDS.failsRatio.toLocaleString('cs-CZ')}× průměr.
            </p>
          </div>
          <DataTable
            rows={metrics.industries}
            columns={segmentColumns('Obor', words.column)}
            rowKey={(s) => s.key || 'bez'}
            empty={{ title: 'Žádný obor', description: 'Firmy zatím nemají obor.' }}
          />
        </section>
      )}

      <Card>
        <CardHead
          title="Kdy volat"
          hint={`Kolik hovorů v danou hodinu někdo zvedl. Tmavší je lepší. Buňka s méně než ${COLD_THRESHOLDS.cellCalls} hovory zůstane prázdná.`}
        />
        {heat.any ? (
          <Heatmap
            caption="Dovolatelnost podle dne v týdnu a hodiny"
            columns={COLD_HOURS.map(String)}
            rows={heat.rows}
            legendLow="méně"
            legendHigh="víc dovoláno"
            emptyLabel="málo dat"
          />
        ) : (
          <p className="text-sm text-quiet">Na mřížku je zatím málo hovorů. Stačí pár dní volání.</p>
        )}
        {metrics.heatmap.outside > 0 && (
          <p className="mt-3 text-xs text-quiet">{hovoru(metrics.heatmap.outside)} mimo 8–19 h v mřížce není.</p>
        )}
      </Card>

      {metrics.lists.length > 1 && (
        <section className="flex flex-col gap-3" aria-labelledby="cold-seznamy">
          <h2 id="cold-seznamy" className="text-lg font-semibold text-ink">
            Podle seznamů
          </h2>
          <DataTable
            rows={metrics.lists}
            columns={segmentColumns('Seznam', words.column)}
            rowKey={(s) => s.key || 'bez'}
            empty={{ title: 'Žádný seznam', description: 'Seznamy přibudou importem.' }}
          />
        </section>
      )}

      {metrics.callers.length > 1 && (
        <section className="flex flex-col gap-3" aria-labelledby="cold-volajici">
          <h2 id="cold-volajici" className="text-lg font-semibold text-ink">
            Podle volajících
          </h2>
          <DataTable
            rows={metrics.callers}
            columns={segmentColumns('Volající', words.column)}
            rowKey={(s) => s.key || 'bez'}
            empty={{ title: 'Nikdo nevolal', description: 'Volající přibude s prvním hovorem.' }}
          />
        </section>
      )}
    </div>
  )
}
