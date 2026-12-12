import { ArrowDown, ArrowUp, Flame, Info, TrendingUp, TriangleAlert } from 'lucide-react'
import { Card, CardHead, SECTION_LABEL } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { Bar, Stat } from '@/components/admin/stats/stat'
import { GoalTiles } from '@/components/admin/cold/progress/goal-tiles'
import { GoalEditor } from '@/components/admin/cold/progress/goal-editor'
import { CopyAnalysisPrompt } from '@/components/admin/cold/progress/copy-prompt'
import { COLD_OUTCOMES, COLD_OUTCOME_LABELS } from '@/lib/admin/cold/model'
import { ratioCount, ratioPct, type Ratio } from '@/lib/admin/cold/metrics'
import {
  COLD_BUCKETS,
  COLD_BUCKET_HINTS,
  COLD_BUCKET_LABELS,
  COLD_SCORE_LABELS,
  bucketOf,
  type CalendarWeek,
  type ColdBucket,
  type ColdMilestone,
  type ColdMonth,
  type ColdProgress,
  type ColdScoreCard,
  type ProgressDay,
} from '@/lib/admin/cold/progress'
import type { ColdInsight } from '@/lib/admin/cold/insights'
import type { ColdCallerGoal } from '@/lib/admin/cold/progress-load'
import { plural } from '@/lib/ws/plural'
import { cn } from '@/lib/utils'

/**
 * Cold calling › Přehled › Výkon (R-184, plán oddíl 15): jak se daří dnes,
 * tento týden a měsíc proti stejnému úseku předtím, série, rekordy, dny,
 * měsíce, milníky a „co z čísel plyne". Úspěch = domluvená schůzka.
 * Jen zobrazení, počítá `lib/admin/cold/progress.ts`.
 */

const hovoru = (n: number) => plural(n, ['hovor', 'hovory', 'hovorů'])
const schuzek = (n: number) => plural(n, ['schůzka', 'schůzky', 'schůzek'])
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}.`
const fullDay = (iso: string) => `${dayLabel(iso)} ${iso.slice(0, 4)}`
const monthLabel = (ym: string) =>
  new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'Europe/Prague' })

/** Barva skupiny jen s významem (R-103): Ano nejtmavší, Ne tlumeně červené, zbytek neutrální. */
const BUCKET_FILL: Record<ColdBucket, string> = {
  yes: 'bg-navy-900 dark:bg-navy-50',
  open: 'bg-navy-500',
  no: 'bg-danger/60',
  unreached: 'bg-navy-200 dark:bg-navy-700',
}

function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-quiet">
      {COLD_BUCKETS.map((b) => (
        <li key={b} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-[3px]', BUCKET_FILL[b])} />
          {COLD_BUCKET_LABELS[b]} <span>({COLD_BUCKET_HINTS[b]})</span>
        </li>
      ))}
    </ul>
  )
}

function Delta({ cur, prev, against }: { cur: number; prev: number; against: string }) {
  const d = cur - prev
  if (cur === 0 && prev === 0) return <p className="text-xs text-quiet">zatím nic, {against} taky ne</p>
  return (
    <p className="inline-flex items-center gap-1 text-xs text-quiet">
      {d > 0 ? (
        <ArrowUp size={14} strokeWidth={2} className="text-navy-700 dark:text-navy-200" aria-hidden="true" />
      ) : d < 0 ? (
        <ArrowDown size={14} strokeWidth={2} className="text-danger" aria-hidden="true" />
      ) : null}
      <span>
        {d === 0 ? 'stejně jako' : <span className="font-num font-semibold text-ink">{d > 0 ? `o ${d} víc` : `o ${-d} míň`}</span>}
        {d === 0 ? ` ${against}` : ` než ${against}`}
      </span>
    </p>
  )
}

function ScoreCard({ card, goal }: { card: ColdScoreCard; goal: number }) {
  const { current: c, previous: p } = card
  const labels = COLD_SCORE_LABELS[card.key]
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-5">
      <p className={SECTION_LABEL}>{labels.title}</p>
      <div>
        <p className="font-num text-3xl font-semibold text-ink">
          {c.calls}
          <span className="ml-1.5 font-sans text-base font-normal text-quiet">{card.key === 'day' ? `z ${goal} hovorů` : hovoru(c.calls).replace(/^\d+ /, '')}</span>
        </p>
        <Delta cur={c.calls} prev={p.calls} against={labels.previous} />
        {c.dials > c.calls && <p className="mt-1 text-xs text-quiet">vytočeno {c.dials}, zvedlo {c.calls}</p>}
      </div>
      {card.key === 'day' && <GoalTiles calls={c.calls} goal={goal} meetings={c.meetings} size="sm" />}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div className="col-span-2 rounded-chip bg-navy-50 px-3 py-2 dark:bg-navy-800">
          <dt className="text-xs text-quiet">Ano · domluvené schůzky</dt>
          <dd className="font-num text-xl font-semibold text-ink">
            {c.meetings}
            <span className="ml-2 font-sans text-xs font-normal text-quiet">předtím {p.meetings}</span>
          </dd>
        </div>
        {(['no', 'unreached', 'open'] as const).map((b) => (
          <div key={b}>
            <dt className="text-xs text-quiet">{COLD_BUCKET_LABELS[b]}</dt>
            <dd className="font-num text-ink">{c.buckets[b]}</dd>
          </div>
        ))}
        <div>
          <dt className="text-xs text-quiet">Úspěšnost</dt>
          <dd className="font-num text-ink" title="Schůzky ze zvednutých hovorů">
            {ratioPct(c.success)}
            {c.success.of > 0 && <span className="ml-1 text-xs text-quiet">{ratioCount(c.success)}</span>}
          </dd>
        </div>
      </dl>
      <p className="text-xs text-quiet">
        Úspěšnost předtím {ratioPct(p.success)}
        {card.goalDays && card.goalDays.of > 0 && (
          <>
            {' · '}cíl splněný {card.goalDays.n} z {card.goalDays.of} {card.goalDays.of === 1 ? 'dne' : 'dnů'}
          </>
        )}
      </p>
    </Card>
  )
}

function DayChart({ days, goal }: { days: ProgressDay[]; goal: number }) {
  const max = Math.max(Math.ceil(goal * 1.2), ...days.map((d) => d.dials), 1)
  const goalAt = Math.min(100, (goal / max) * 100)
  const active = days.filter((d) => d.dials > 0)
  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <div className="relative h-44 pl-1">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-navy-700/50 dark:border-navy-200/50"
          style={{ bottom: `${goalAt}%` }}
        >
          <span className="absolute -top-5 right-0 bg-surface px-1 font-num text-xs text-quiet">cíl {goal}</span>
        </div>
        <div className="flex h-full items-end gap-[3px]" aria-hidden="true">
          {days.map((d) => (
            <div
              key={d.date}
              title={`${dayLabel(d.date)}: ${hovoru(d.calls)} z ${d.dials} vytočení, ${schuzek(d.meetings)}, ne ${d.buckets.no}, nedovoláno ${d.buckets.unreached}, rozjednané ${d.buckets.open}`}
              className="flex h-full min-w-0 flex-1 flex-col-reverse"
            >
              {d.dials === 0 ? (
                <span className="h-0.5 rounded-full bg-navy-100 dark:bg-navy-800" />
              ) : (
                COLD_BUCKETS.map((b) =>
                  d.buckets[b] > 0 ? (
                    <span
                      key={b}
                      className={cn('w-full origin-bottom first:rounded-b-[2px] last:rounded-t-[3px] motion-safe:animate-zq-grow', BUCKET_FILL[b])}
                      style={{ height: `${(d.buckets[b] / max) * 100}%` }}
                    />
                  ) : null,
                )
              )}
              {d.meetings > d.buckets.yes && <span className="mx-auto mb-1 h-1.5 w-1.5 rounded-full bg-navy-900 dark:bg-navy-50" />}
            </div>
          ))}
        </div>
      </div>
      <div className="flex gap-[3px] pl-1" aria-hidden="true">
        {days.map((d, i) => (
          <span key={d.date} className="min-w-0 flex-1 text-center font-num text-xs text-quiet">
            {i % 5 === 0 || i === days.length - 1 ? Number(d.date.slice(8, 10)) : ''}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">
        Hovory po dnech za posledních {days.length} dní, cíl {goal}.{' '}
        {active.map((d) => `${dayLabel(d.date)} ${hovoru(d.calls)}, ${schuzek(d.meetings)}`).join('; ')}
      </figcaption>
      <Legend />
    </figure>
  )
}

const WEEKDAY_SHORT = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne']

function calendarTone(calls: number, goal: number): string {
  if (calls === 0) return 'bg-navy-50 dark:bg-navy-800'
  if (calls < goal / 2) return 'bg-navy-100 dark:bg-navy-700'
  if (calls < goal) return 'bg-navy-300 dark:bg-navy-500'
  if (calls < goal * 1.5) return 'bg-navy-700 dark:bg-navy-300'
  return 'bg-navy-900 dark:bg-navy-50'
}

function DayCalendar({ weeks, goal }: { weeks: CalendarWeek[]; goal: number }) {
  const cells = weeks.flatMap((w) => w.cells).filter((c) => !c.future)
  const active = cells.filter((c) => c.calls > 0).length
  const met = cells.filter((c) => c.goalMet).length
  const withMeeting = cells.filter((c) => c.meetings > 0).length
  const summary = `Za ${weeks.length} týdnů ${plural(active, ['den', 'dny', 'dní'])} volání, ${met} se splněným cílem a ${withMeeting} se schůzkou.`
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="flex gap-1.5" role="img" aria-label={summary}>
          <div className="grid grid-rows-7 gap-1 pr-1" aria-hidden="true">
            {WEEKDAY_SHORT.map((d, i) => (
              <span key={d} className="flex h-4 items-center text-xs leading-none text-quiet">
                {i % 2 === 0 ? d : ''}
              </span>
            ))}
          </div>
          {weeks.map((w) => (
            <div key={w.week} className="grid grid-rows-7 gap-1" aria-hidden="true">
              {w.cells.map((c) => (
                <span
                  key={c.date}
                  title={c.future ? undefined : `${dayLabel(c.date)}: ${hovoru(c.calls)}${c.meetings ? `, ${schuzek(c.meetings)}` : ''}${c.goalMet ? ', cíl splněný' : ''}`}
                  className={cn(
                    'relative flex h-4 w-4 items-center justify-center rounded-[3px]',
                    c.future ? 'border border-dashed border-navy-100 dark:border-navy-800' : calendarTone(c.calls, goal),
                  )}
                >
                  {c.meetings > 0 && <span className="h-1.5 w-1.5 rounded-full bg-signal ring-1 ring-white dark:ring-navy-900" />}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-quiet">{summary}</p>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-quiet" aria-hidden="true">
        <li className="inline-flex items-center gap-1.5">
          méně
          {[0, goal / 3, goal * 0.75, goal, goal * 1.5].map((v, i) => (
            <span key={i} className={cn('h-3 w-3 rounded-[3px]', calendarTone(Math.ceil(v), goal))} />
          ))}
          víc hovorů
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-signal" /> den se schůzkou
        </li>
      </ul>
    </div>
  )
}

function Insights({ items, prompt }: { items: ColdInsight[]; prompt: string }) {
  const icon = (tone: ColdInsight['tone']) =>
    tone === 'good' ? (
      <TrendingUp size={16} strokeWidth={1.5} className="text-navy-700 dark:text-navy-200" aria-hidden="true" />
    ) : tone === 'warn' ? (
      <TriangleAlert size={16} strokeWidth={1.5} className="text-signal-ink" aria-hidden="true" />
    ) : (
      <Info size={16} strokeWidth={1.5} className="text-quiet" aria-hidden="true" />
    )
  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <CardHead title="Co z čísel plyne" hint="Věty z pravidel nad vašimi čísly. Rozbor do hloubky vám udělá Claude." />
      {items.length ? (
        <ul className="flex flex-col gap-3">
          {items.map((i) => (
            <li key={i.key} className="flex gap-2.5 text-sm text-ink">
              <span className="mt-0.5 shrink-0">{icon(i.tone)}</span>
              {i.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-quiet">Na rady je zatím málo dat. Po pár dnech volání se tu objeví, kdy volat a co funguje.</p>
      )}
      <div className="flex flex-col gap-2 border-t border-navy-100 pt-4 dark:border-navy-800">
        <CopyAnalysisPrompt text={prompt} />
        <p className="text-xs text-quiet">Zkopíruje čísla po dnech, měsících, oborech a hodinách. Jména firem ani telefony v tom nejsou.</p>
      </div>
    </Card>
  )
}

function OutcomeSplit({ outcomes, total, periodLabel }: { outcomes: ColdProgress['outcomes']; total: number; periodLabel: string }) {
  const max = Math.max(1, ...COLD_OUTCOMES.map((o) => outcomes[o]))
  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <CardHead title="Jak hovory dopadly" hint={`Za období ${periodLabel}, ${plural(total, ['vytočení', 'vytočení', 'vytočení'])} včetně nezvednutých. Procento je ze všech vytočení.`} />
      {total === 0 ? (
        <p className="text-sm text-quiet">Za tohle období žádný hovor.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {COLD_BUCKETS.map((b) => {
            const items = COLD_OUTCOMES.filter((o) => bucketOf(o) === b)
            const sum = items.reduce((s, o) => s + outcomes[o], 0)
            return (
              <div key={b} className="flex flex-col gap-1.5">
                <p className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="inline-flex items-center gap-2 font-semibold text-ink">
                    <span aria-hidden="true" className={cn('h-2.5 w-2.5 rounded-[3px]', BUCKET_FILL[b])} />
                    {COLD_BUCKET_LABELS[b]}
                  </span>
                  <span className="font-num text-ink">
                    {sum} <span className="text-xs text-quiet">{ratioPct({ n: sum, of: total })}</span>
                  </span>
                </p>
                {items.map((o) => (
                  <div key={o} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 pl-[18px]">
                    <span className="text-xs text-quiet">{COLD_OUTCOME_LABELS[o]}</span>
                    <Bar value={outcomes[o]} max={max} strong={o === 'meeting'} />
                    <span className="text-right font-num text-xs text-ink">{outcomes[o]}</span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

function monthColumns(): AdminColumn<ColdMonth>[] {
  const num = (v: number) => <span className="font-num">{v}</span>
  const rate = (r: Ratio) => (
    <span className="inline-flex flex-col items-start whitespace-nowrap leading-tight sm:items-end">
      <span className="font-num text-ink">{ratioPct(r)}</span>
      {r.of > 0 && <span className="font-num text-xs text-quiet">{ratioCount(r)}</span>}
    </span>
  )
  return [
    { key: 'month', header: 'Měsíc', mobile: 'title', cell: (m) => <span className="font-semibold capitalize text-ink">{monthLabel(m.month)}</span> },
    { key: 'calls', header: 'Hovory', align: 'right', cell: (m) => num(m.calls) },
    { key: 'dials', header: 'Vytočeno', align: 'right', cell: (m) => num(m.dials) },
    { key: 'days', header: 'Dní volání', align: 'right', cell: (m) => num(m.activeDays) },
    { key: 'perDay', header: 'Na den', align: 'right', cell: (m) => num(m.perDay === null ? 0 : Math.round(m.perDay)) },
    { key: 'goal', header: 'Dny s cílem', align: 'right', cell: (m) => num(m.goalDays) },
    { key: 'yes', header: 'Ano', align: 'right', cell: (m) => <span className="font-num font-semibold text-ink">{m.meetings}</span> },
    { key: 'no', header: 'Ne', align: 'right', cell: (m) => num(m.buckets.no) },
    { key: 'unreached', header: 'Nedovoláno', align: 'right', cell: (m) => num(m.buckets.unreached) },
    { key: 'success', header: 'Úspěšnost', align: 'right', cell: (m) => rate(m.success) },
    { key: 'held', header: 'Proběhlé', align: 'right', cell: (m) => num(m.held) },
    { key: 'won', header: 'Klienti', align: 'right', cell: (m) => num(m.won) },
  ]
}

/** Dílek z loga: 2×2 čtverce, u získaného milníku plné. */
function DilekMark({ done }: { done: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className="shrink-0">
      {[
        [1, 1],
        [11, 1],
        [1, 11],
        [11, 11],
      ].map(([x, y], i) => (
        <rect
          key={i}
          x={x}
          y={y}
          width="8"
          height="8"
          rx="2"
          className={done ? (i === 3 ? 'fill-navy-300' : 'fill-navy-700 dark:fill-navy-200') : 'fill-navy-100 dark:fill-navy-800'}
        />
      ))}
    </svg>
  )
}

function Milestones({ list, next }: { list: ColdMilestone[]; next: ColdMilestone | null }) {
  const done = list.filter((m) => m.achievedAt)
  return (
    <Card className="flex min-w-0 flex-col gap-4">
      <CardHead title="Milníky" hint={`Získané ${done.length} z ${list.length}. Počítají se z historie hovorů a schůzek.`} />
      {next && (
        <div className="flex flex-col gap-2 rounded-chip bg-navy-50 px-4 py-3 dark:bg-navy-800">
          <p className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-quiet">
              Nejblíž: <span className="font-semibold text-ink">{next.label}</span>
            </span>
            <span className="font-num text-ink">
              {next.progress.n} z {next.progress.of}
            </span>
          </p>
          <Bar value={next.progress.n} max={next.progress.of} strong />
        </div>
      )}
      <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {list.map((m) => (
          <li
            key={m.key}
            className={cn(
              'flex min-h-11 items-center gap-2.5 rounded-chip border px-3 py-2',
              m.achievedAt ? 'border-navy-200 bg-surface dark:border-navy-700' : 'border-dashed border-navy-100 dark:border-navy-800',
            )}
          >
            <DilekMark done={Boolean(m.achievedAt)} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className={cn('text-sm', m.achievedAt ? 'font-semibold text-ink' : 'text-quiet')}>{m.label}</span>
              <span className="font-num text-xs text-quiet">
                {m.achievedAt ? fullDay(m.achievedAt) : `${m.progress.n} z ${m.progress.of}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function ColdProgressSection({
  progress: p,
  insights,
  analysisPrompt,
  goalCaller,
  goalCallerName,
  periodLabel,
}: {
  progress: ColdProgress
  insights: ColdInsight[]
  analysisPrompt: string
  goalCaller: ColdCallerGoal | null
  goalCallerName: string | null
  periodLabel: string
}) {
  const r = p.records
  const started = p.snapshot.totalCalls > 0
  return (
    <section className="flex min-w-0 flex-col gap-6" aria-labelledby="cold-vykon">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="cold-vykon" className="text-lg font-semibold text-ink">
            Výkon
          </h2>
          <p className="text-sm text-quiet">Úspěch je domluvená schůzka. Srovnání je vždy se stejně dlouhým úsekem předtím, do stejné hodiny.</p>
        </div>
        {goalCaller && <GoalEditor callerId={goalCaller.id} goal={goalCaller.goal} callerName={goalCallerName} />}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {p.scores.map((s) => (
          <ScoreCard key={s.key} card={s} goal={p.goal} />
        ))}
      </div>

      {started && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <div className="rounded-chip border border-navy-100 bg-surface px-4 py-3">
              <p className="text-xs text-quiet">Série dní se splněným cílem</p>
              <p className="mt-1 inline-flex items-center gap-1.5 font-num text-xl font-semibold text-ink">
                {p.snapshot.streak > 0 && <Flame size={18} strokeWidth={1.5} className="text-navy-700 dark:text-navy-200" aria-hidden="true" />}
                {plural(p.snapshot.streak, ['den', 'dny', 'dní'])}
              </p>
              <p className="text-xs text-quiet">nejdelší {plural(r.longestStreak, ['den', 'dny', 'dní'])}</p>
            </div>
            <Stat label="Nejvíc hovorů za den" value={r.bestDayCalls?.value ?? 0} hint={r.bestDayCalls ? fullDay(r.bestDayCalls.date) : 'zatím nic'} />
            <Stat label="Nejvíc schůzek za den" value={r.bestDayMeetings?.value ?? 0} hint={r.bestDayMeetings ? fullDay(r.bestDayMeetings.date) : 'zatím žádná'} />
            <Stat
              label="Nejvíc schůzek za týden"
              value={r.bestWeekMeetings?.value ?? 0}
              hint={r.bestWeekMeetings ? `týden od ${dayLabel(r.bestWeekMeetings.week)}` : 'zatím žádná'}
            />
            <Stat
              label="Nejlepší úspěšnost dne"
              value={r.bestSuccessDay ? ratioPct(r.bestSuccessDay.success) : '–'}
              hint={r.bestSuccessDay ? `${dayLabel(r.bestSuccessDay.date)} · ${ratioCount(r.bestSuccessDay.success)}` : 'den s aspoň 15 dovolanými'}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Card className="min-w-0">
              <CardHead title="Posledních 30 dní" hint="Vytočení po dnech podle výsledku, nahoře nezvednutá. Čárkovaná čára je denní cíl ze zvednutých hovorů. Tečka nad sloupcem = schůzka domluvená jinde než hovorem." />
              <DayChart days={p.chart} goal={p.goal} />
            </Card>
            <Card className="min-w-0">
              <CardHead title="Dny volání" hint="Posledních 16 týdnů. Čím tmavší, tím víc hovorů proti cíli." />
              <DayCalendar weeks={p.calendar} goal={p.goal} />
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Insights items={insights} prompt={analysisPrompt} />
            <OutcomeSplit outcomes={p.outcomes} total={p.outcomeCalls} periodLabel={periodLabel} />
          </div>

          <section className="flex flex-col gap-3" aria-labelledby="cold-mesice">
            <h2 id="cold-mesice" className="text-lg font-semibold text-ink">
              Po měsících
            </h2>
            <DataTable rows={p.months} columns={monthColumns()} rowKey={(m) => m.month} empty={{ title: 'Zatím žádný měsíc', description: 'Měsíc přibude s prvním hovorem.' }} />
          </section>

          <Milestones list={p.milestones} next={p.next} />
        </>
      )}
    </section>
  )
}
