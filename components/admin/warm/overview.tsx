import { Card, CardHead } from '@/components/admin/card'
import { ColdOverview } from '@/components/admin/cold/overview'
import { Bar } from '@/components/admin/stats/stat'
import { ratioCount, ratioIsThin, ratioPct, type Ratio } from '@/lib/admin/cold/metrics'
import type { WarmOverviewScreen } from '@/lib/admin/warm/overview'

type Data = Extract<WarmOverviewScreen, { available: true }>

const detail = (r: Ratio) => (r.of > 0 ? `${ratioCount(r)}${ratioIsThin(r) ? ' · málo dat' : ''}` : 'zatím nic')

/**
 * Přehled Warm Calls (R-219): stejné dlaždice, cesta a mřížka jako v cold
 * callingu a k tomu, jak hovory dopadají, na kolikátý hovor padne schůzka
 * a o kolik líp si vedou proti studeným hovorům.
 */
export function WarmOverview({ data }: { data: Data }) {
  const t = data.metrics.totals
  const versusMax = Math.max(0.01, ...data.versus.flatMap((v) => [v.warm, v.cold]).map((r) => (r.of > 0 ? r.n / r.of : 0)))
  const attemptsMax = Math.max(1, ...data.attempts.map((a) => a.count))
  const anyMeeting = data.attempts.some((a) => a.count > 0)

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <ColdOverview metrics={data.metrics} truncated={data.truncated} kind="warm" />
      {t.calls > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="min-w-0">
            <CardHead title="Jak hovory dopadly" hint="Podíl ze všech vytočených hovorů." />
            <ol className="flex flex-col gap-3">
              {data.outcomes.map((o) => (
                <li key={o.outcome} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
                  <span className="text-sm text-ink">{o.label}</span>
                  <span className="text-right font-num text-sm text-ink">
                    {o.count.n} <span className="text-xs text-quiet">{ratioPct(o.count)}</span>
                  </span>
                  <span className="col-span-2">
                    <Bar value={o.count.n} max={Math.max(1, o.count.of)} strong={o.outcome === 'meeting'} />
                  </span>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="min-w-0">
            <CardHead title="Na kolikátý hovor padla schůzka" hint="Napoví, jestli se vyplatí volat znovu." />
            {anyMeeting ? (
              <ol className="flex flex-col gap-3">
                {data.attempts.map((a) => (
                  <li key={a.label} className="grid grid-cols-[5.5rem_1fr_2rem] items-center gap-3">
                    <span className="text-sm text-ink">{a.label}</span>
                    <Bar value={a.count} max={attemptsMax} strong />
                    <span className="text-right font-num text-sm text-ink">{a.count}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-quiet">Zatím žádná schůzka domluvená ve Warm Calls.</p>
            )}
          </Card>

          <Card className="min-w-0">
            <CardHead title="Warm proti cold" hint="Stejné období, vaše hovory z obou sekcí." />
            {data.coldCalls > 0 ? (
              <ul className="flex flex-col gap-5">
                {data.versus.map((v) => (
                  <li key={v.label}>
                    <p className="text-sm font-semibold text-ink">{v.label}</p>
                    {(['warm', 'cold'] as const).map((k) => (
                      <div key={k} className="mt-2 grid grid-cols-[3rem_1fr] items-center gap-x-3">
                        <span className="text-sm text-ink">{k === 'warm' ? 'Warm' : 'Cold'}</span>
                        <Bar value={v[k].of > 0 ? v[k].n / v[k].of : 0} max={versusMax} strong={k === 'warm'} />
                        <span className="col-start-2 font-num text-xs text-quiet">
                          <span className="text-ink">{ratioPct(v[k])}</span> · {detail(v[k])}
                        </span>
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-quiet">V tomhle období není žádný studený hovor, není s čím srovnat.</p>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
