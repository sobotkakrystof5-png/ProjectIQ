import Link from 'next/link'
import { z } from 'zod'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card, CardHead } from '@/components/admin/card'
import { Bar, Stat } from '@/components/admin/stats/stat'
import { LogWorkButton, RunningTimerBar } from '@/components/admin/process/add-time-entry'
import { BoardItemCard } from '@/components/admin/process/board-item'
import { WeekChart } from '@/components/admin/process/week-chart'
import type { WorkBoard } from '@/lib/admin/work-time'
import { projectPath } from '@/lib/lead-origins'
import { cn } from '@/lib/utils'
import {
  BOARD_COLUMNS,
  boardClients,
  daysSince,
  fillWeeks,
  monthKeys,
  overallRate,
  rateExtremes,
  splitBoard,
} from '@/lib/process/board'
import { effectiveRate, formatHours, formatRate, monthLabel } from '@/lib/process/time'

/**
 * Práce › Proces (KP20, R-162): co čeká na Kryštofa, rozpracované položky
 * přes všechny klienty ve čtyřech sloupcích s akcemi přímo na kartě, filtr
 * podle klienta (`?klient=`), zápis práce k libovolné zakázce a výkaz času
 * (týden, měsíc, graf po týdnech, sazby). Délky a sazby jsou jen pro Kryštofa.
 */

const chip = (active: boolean) =>
  cn(
    'inline-flex min-h-11 max-w-full items-center truncate rounded-full border px-4 text-sm',
    active ? 'border-navy-700 bg-navy-700 font-semibold text-white' : 'border-navy-100 bg-surface text-ink hover:border-navy-300',
  )

const EMPTY: Record<string, string> = {
  accepted: 'Nic nečeká na začátek.',
  in_progress: 'Teď na ničem nepracujete.',
  with_client: 'Klient nemá nic na stole.',
  done: 'Za poslední dva týdny nic.',
}

/** Kolik hotových položek ukázat, než se zbytek schová do počtu. */
const DONE_SHOWN = 8

export function ProcessBoardView({ board, klient, now }: { board: WorkBoard; klient?: string; now: Date }) {
  const clients = boardClients(board.items)
  const wanted = z.string().uuid().safeParse(klient)
  const clientFilter = wanted.success && clients.some((c) => c.id === wanted.data) ? wanted.data : null
  const shown = clientFilter ? board.items.filter((i) => i.clientId === clientFilter) : board.items
  const { onMe, columns } = splitBoard(shown)
  const showClient = !clientFilter && clients.length > 1

  const workable = board.items
    .filter((i) => i.status === 'accepted' || i.status === 'in_progress' || i.status === 'review')
    .map((i) => ({ id: i.id, body: i.body, projectId: i.projectId }))

  const weeks = fillWeeks(board.weeks, now)
  const thisWeek = weeks[weeks.length - 1].minutes
  const lastWeek = weeks[weeks.length - 2].minutes
  const month = monthKeys(now)
  const thisMonth = board.months.find((m) => m.month === month.current)?.minutes ?? 0
  const prevMonth = board.months.find((m) => m.month === month.previous)?.minutes ?? 0
  const yearMinutes = board.months.reduce((a, m) => a + m.minutes, 0)
  const avgRate = overallRate(board.projects)
  const extremes = rateExtremes(board.projects)
  const bestRate = extremes?.best.rate ?? avgRate ?? 0

  return (
    <PageShell width="wide">
      <PageHeader
        title="Proces"
        subtitle="Co se dělá u všech klientů a kolik času to vzalo."
        subtitleFont="sans"
        action={board.available ? <LogWorkButton projects={board.openProjects} items={workable} running={board.running} /> : undefined}
      />

      {!board.available ? (
        <Card>
          <p className="text-sm text-quiet">Proces tu bude, až se v databázi objeví záznam práce (migrace 151).</p>
        </Card>
      ) : (
        <>
          {board.running && <RunningTimerBar timer={board.running} />}

          {clients.length > 1 && (
            <nav aria-label="Klient" className="flex flex-wrap gap-2">
              <Link href="/dashboard/proces" aria-current={clientFilter === null ? 'page' : undefined} className={chip(clientFilter === null)}>
                Všichni klienti
              </Link>
              {clients.map((c) => (
                <Link
                  key={c.id}
                  href={`/dashboard/proces?klient=${c.id}`}
                  aria-current={clientFilter === c.id ? 'page' : undefined}
                  className={chip(clientFilter === c.id)}
                >
                  {c.name}
                </Link>
              ))}
            </nav>
          )}

          {onMe.length > 0 && (
            <section aria-labelledby="proces-na-vas">
              <h2 id="proces-na-vas" className="text-sm font-semibold text-ink">
                Čeká na vás <span className="font-normal text-quiet">· {onMe.length}</span>
              </h2>
              <p className="mb-2 text-xs text-quiet">Co klient chce udělat. Přijměte to, nebo napište, proč ne. Nejdéle čekající nahoře.</p>
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {onMe.map((i) => (
                  <BoardItemCard key={i.id} item={i} place="on_me" days={daysSince(i.updatedAt, now)} running={board.running} showClient={showClient} />
                ))}
              </ul>
            </section>
          )}

          {shown.length === 0 ? (
            <Card>
              <p className="text-sm text-quiet">
                {clientFilter
                  ? 'U tohohle klienta teď nic neběží.'
                  : 'Zatím žádná rozpracovaná položka. Vznikají v chatu u zakázky: klient klepne „Chci tohle udělat“, vy „Přidat do Procesu“.'}
              </p>
            </Card>
          ) : (
            <section aria-label="Položky podle stavu" className="grid gap-x-4 gap-y-6 md:grid-cols-2 xl:grid-cols-4">
              {BOARD_COLUMNS.map((col) => {
                const items = columns[col.key]
                const visible = col.key === 'done' ? items.slice(0, DONE_SHOWN) : items
                return (
                  <div key={col.key} className="min-w-0">
                    <h2 className="text-sm font-semibold text-ink">
                      {col.title} <span className="font-normal text-quiet">· {items.length}</span>
                    </h2>
                    <p className="mb-2 text-xs text-quiet">{col.hint}</p>
                    {items.length === 0 ? (
                      <p className="text-sm text-quiet md:rounded-box md:border md:border-dashed md:border-navy-100 md:p-3">{EMPTY[col.key]}</p>
                    ) : (
                      <ul className="space-y-2">
                        {visible.map((i) => (
                          <BoardItemCard key={i.id} item={i} place={col.key} days={daysSince(i.updatedAt, now)} running={board.running} showClient={showClient} />
                        ))}
                      </ul>
                    )}
                    {items.length > visible.length && <p className="mt-2 text-xs text-quiet">a {items.length - visible.length} dalších</p>}
                  </div>
                )
              })}
            </section>
          )}

          <Card>
            <CardHead title="Výkaz času" hint="Jen pro vás, klient délky nevidí." />
            {board.months.length === 0 && board.projects.length === 0 ? (
              <p className="text-sm text-quiet">
                Zatím žádná zapsaná práce. Spusťte stopky u položky tlačítkem Začít, nebo nahoře klepněte na Zapsat práci.
              </p>
            ) : (
              <div className="space-y-6">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Stat label="Tento týden" value={formatHours(thisWeek)} hint={`Minulý týden ${formatHours(lastWeek)}`} />
                  <Stat
                    label="Tento měsíc"
                    value={formatHours(thisMonth)}
                    hint={<span className="block first-letter:uppercase">{`${monthLabel(month.previous)} ${formatHours(prevMonth)}`}</span>}
                  />
                  <Stat
                    label="Průměrně vychází na hodinu"
                    value={avgRate === null ? '—' : formatRate(avgRate)}
                    hint={avgRate === null ? 'Až bude práce na zakázce s cenou.' : 'Cena zakázek děleno jejich hodinami.'}
                  />
                </div>

                <WeekChart weeks={weeks} />

                <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                  <div className="min-w-0">
                    <h3 className="mb-2 text-sm font-semibold text-ink">Po měsících</h3>
                    {board.months.length === 0 ? (
                      <p className="text-sm text-quiet">Za posledních 12 měsíců nic.</p>
                    ) : (
                      <ul className="divide-y divide-navy-100">
                        {board.months.map((m) => (
                          <li key={m.month} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                            <span className="text-ink first-letter:uppercase">{monthLabel(m.month)}</span>
                            <span className="font-num text-ink">{formatHours(m.minutes)}</span>
                          </li>
                        ))}
                        <li className="flex items-baseline justify-between gap-3 py-2 text-sm font-semibold">
                          <span className="text-ink">Za 12 měsíců</span>
                          <span className="font-num text-ink">{formatHours(yearMinutes)}</span>
                        </li>
                      </ul>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-ink">Po zakázkách</h3>
                    <p className="mb-2 text-xs text-quiet">Hodiny za celou zakázku. Sazba je cena zakázky děleno hodinami.</p>
                    {extremes && (
                      <p className="mb-2 rounded-box bg-navy-50 px-3 py-2 text-sm text-ink">
                        Nejlíp vychází {extremes.best.projectName} ({formatRate(extremes.best.rate)}), nejhůř {extremes.worst.projectName} (
                        {formatRate(extremes.worst.rate)}).
                      </p>
                    )}
                    <ul className="divide-y divide-navy-100">
                      {board.projects.map((p) => {
                        const rate = effectiveRate(p.price, p.minutes)
                        return (
                          <li key={p.projectId} className="py-2 text-sm">
                            <div className="flex items-baseline justify-between gap-3">
                              <Link
                                href={`${projectPath(p.projectId)}?zalozka=proces`}
                                className="-my-3 inline-flex min-h-11 min-w-0 items-center truncate text-ink hover:underline"
                              >
                                {p.projectName}
                              </Link>
                              <span className="shrink-0 font-num text-ink">{formatHours(p.minutes)}</span>
                            </div>
                            <div className="mt-1 flex items-center gap-3">
                              <p className="min-w-0 flex-1 text-xs text-quiet">
                                {rate !== null ? `Vychází na ${formatRate(rate)}` : p.price ? 'Sazba po prvních 15 minutách' : 'Zakázka nemá cenu'}
                                {p.withoutLength > 0 ? ` · ${p.withoutLength}× bez délky` : ''}
                              </p>
                              {rate !== null && bestRate > 0 && (
                                <div className="w-24 shrink-0 sm:w-32">
                                  <Bar value={rate} max={bestRate} />
                                </div>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </>
      )}
    </PageShell>
  )
}
