import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { Stat } from '@/components/admin/stats/stat'
import type { AiComparison, CompareRow } from '@/lib/admin/cold/compare'
import { ratioCount, ratioIsThin, ratioPct, type ColdTotals, type Ratio } from '@/lib/admin/cold/metrics'
import { plural } from '@/lib/ws/plural'

/**
 * Cold calling › Přehled › Vy a AI asistent (R-179, CC05). Data robota se jen
 * čtou (D-C8). Robotův „souhlas" = firma chce ukázku webu, ne schůzka; proto
 * je to u čísel napsané a srovnávat se dá hlavně dovolatelnost.
 */

const firem = (n: number) => plural(n, ['firma', 'firmy', 'firem'])
const hint = (r: Ratio) => (r.of ? `${ratioCount(r)}${ratioIsThin(r) ? ' · málo dat' : ''}` : 'zatím nic')

function Rate({ r, calls }: { r: Ratio | undefined; calls: number | undefined }) {
  if (!r || !calls) return <span className="text-quiet">–</span>
  return (
    <span className="inline-flex flex-col items-start whitespace-nowrap leading-tight sm:items-end">
      <span className="font-num text-ink">{ratioPct(r)}</span>
      <span className="font-num text-xs text-quiet">
        {ratioCount(r)}
        {ratioIsThin(r) && ' · málo dat'}
      </span>
    </span>
  )
}

const num = (v: number | undefined) => (v ? <span className="font-num">{v}</span> : <span className="text-quiet">–</span>)

const COLUMNS: AdminColumn<CompareRow>[] = [
  { key: 'name', header: 'Obor', mobile: 'title', cell: (r) => <span className="font-semibold text-ink">{r.label}</span> },
  { key: 'hc', header: 'Vaše hovory', align: 'right', cell: (r) => num(r.human?.calls) },
  { key: 'hb', header: 'Vy: schůzka z dovolaných', align: 'right', cell: (r) => <Rate r={r.human?.bookRate} calls={r.human?.calls} /> },
  { key: 'ac', header: 'Hovory AI', align: 'right', cell: (r) => num(r.ai?.calls) },
  { key: 'ab', header: 'AI: souhlas z dovolaných', align: 'right', cell: (r) => <Rate r={r.ai?.acceptRate} calls={r.ai?.calls} /> },
]

export function ColdVsAi({ human, ai, filtered }: { human: ColdTotals; ai: AiComparison; filtered: boolean }) {
  const a = ai.ai
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="cold-vs-ai">
      <div>
        <h2 id="cold-vs-ai" className="text-lg font-semibold text-ink">
          Vy a AI asistent
        </h2>
        <p className="text-sm text-quiet">
          Souhlas u AI asistenta znamená, že firma chce ukázku webu. Domluvená schůzka to není, takže srovnávejte hlavně, kolik hovorů někdo zvedne.
          {filtered && ' Filtr volajícího a seznamu platí jen pro vaše hovory.'}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Card>
          <CardHead title="Vy" />
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Hovory" value={human.calls} hint={`${firem(human.firms)} obvoláno`} />
            <Stat label="Dovoláno" value={ratioPct(human.reachRate)} hint={hint(human.reachRate)} />
            <Stat label="Domluvené schůzky" value={human.meetings} />
            <Stat label="Schůzka z dovolaných" value={ratioPct(human.bookRate)} hint={hint(human.bookRate)} />
          </div>
        </Card>
        <Card>
          <CardHead title="AI asistent" />
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Hovory" value={a.calls} hint={`${firem(a.firms)} obvoláno`} />
            <Stat label="Dovoláno" value={ratioPct(a.reachRate)} hint={hint(a.reachRate)} />
            <Stat label="Souhlas s ukázkou" value={a.acceptedFirms} hint={a.meetings ? `schůzky: ${a.meetings}` : 'schůzka zatím žádná'} />
            <Stat label="Souhlas z dovolaných" value={ratioPct(a.acceptRate)} hint={hint(a.acceptRate)} />
          </div>
        </Card>
      </div>

      <DataTable
        rows={ai.rows}
        columns={COLUMNS}
        rowKey={(r) => r.key || 'bez'}
        empty={{ title: 'Žádný obor', description: 'Obory se objeví s prvními hovory.' }}
      />
      <p className="text-xs text-quiet">
        Stejné obory pod jiným názvem spojíte v Importech › Stejné obory.
      </p>
    </section>
  )
}
