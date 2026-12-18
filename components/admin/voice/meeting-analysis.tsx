import { Card, CardHead, SECTION_LABEL } from '@/components/admin/card'
import { formatDuration, type MeetingAnalysis, type MeetingMoment, type WordCount } from '@/lib/admin/voice/meeting-analysis'
import type { MeetingAnalysisView } from '@/lib/admin/voice/meetings'
import { formatOffset, type MeetingTrack } from '@/lib/admin/voice/meeting-transcript'
import { cn } from '@/lib/utils'
import { MeetingCopyButton } from './meeting-controls'

/**
 * Rozbor schůzky (R-204) v detailu nahrávky. Kreslí se na serveru bez
 * knihovny grafů (vzor `overview.tsx`): vy = `navy-700`, klient = `navy-300`,
 * stejně jako jméno v přepisu (R-103). Čtečka dostane čísla jako tabulku.
 * Citace z přepisu jsou jen text (React escapuje), nikdy HTML.
 */

const nf = (n: number) => n.toLocaleString('cs-CZ')
const ME = 'bg-navy-700'
const OTHER = 'bg-navy-300'

const pct = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0)
const seconds = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} s`)

function Legend({ otherLabel }: { otherLabel: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-quiet" aria-hidden="true">
      <span className="inline-flex items-center gap-1.5">
        <span className={cn('h-3 w-3 rounded-[3px]', ME)} />
        Vy
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={cn('h-3 w-3 rounded-[3px]', OTHER)} />
        {otherLabel}
      </span>
    </p>
  )
}

/** Pruh podílu řeči: vy vlevo, klient vpravo. */
export function TalkShareBar({ me, other, otherLabel }: { me: number; other: number; otherLabel: string }) {
  const total = me + other
  const mePct = total > 0 ? Math.round((me / total) * 100) : 0
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3 text-sm">
        <p className="min-w-0">
          <span className="font-semibold text-ink">Vy</span>
          <span className="ml-2 font-num text-ink">{total ? `${mePct} %` : '—'}</span>
          <span className="block text-xs text-quiet">{formatDuration(me)}</span>
        </p>
        <p className="min-w-0 text-right">
          <span className="font-semibold text-ink">{otherLabel}</span>
          <span className="ml-2 font-num text-ink">{total ? `${100 - mePct} %` : '—'}</span>
          <span className="block text-xs text-quiet">{formatDuration(other)}</span>
        </p>
      </div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-navy-50" aria-hidden="true">
        {total > 0 && (
          <>
            <div className={ME} style={{ width: `${mePct}%` }} />
            <div className={OTHER} style={{ width: `${100 - mePct}%` }} />
          </>
        )}
      </div>
    </div>
  )
}

type Row = { label: string; hint?: string; me: React.ReactNode; other: React.ReactNode }

function compareRows(a: MeetingAnalysis): Row[] {
  const longest = (ms: number, at: number | null) =>
    at === null ? (
      '—'
    ) : (
      <>
        {formatDuration(ms)}
        <span className="block text-xs text-quiet">od {formatOffset(at)}</span>
      </>
    )
  return [
    {
      label: 'Čas řeči',
      me: formatDuration(a.me.talkMs),
      other: formatDuration(a.other.talkMs),
    },
    { label: 'Slova', me: nf(a.me.words), other: nf(a.other.words) },
    {
      label: 'Tempo',
      hint: 'Slov za minutu řeči, z aspoň 30 s řeči.',
      me: a.me.wpm === null ? '—' : `${nf(a.me.wpm)} / min`,
      other: a.other.wpm === null ? '—' : `${nf(a.other.wpm)} / min`,
    },
    {
      label: 'Úseky řeči',
      hint: 'Kolikrát strana mluvila, než se vystřídala.',
      me: `${nf(a.me.floors)}×`,
      other: `${nf(a.other.floors)}×`,
    },
    {
      label: 'Nejdelší řeč v kuse',
      me: longest(a.me.longestMs, a.me.longestAtMs),
      other: longest(a.other.longestMs, a.other.longestAtMs),
    },
    { label: 'Otázky', me: nf(a.me.questions), other: nf(a.other.questions) },
    {
      label: 'Vstupy do řeči',
      hint: 'Začátek řeči, když druhá strana ještě mluví.',
      me: nf(a.me.interruptions),
      other: nf(a.other.interruptions),
    },
    {
      label: 'Pauza před odpovědí',
      hint: 'Medián, ze tří a víc odpovědí.',
      me: seconds(a.me.replyPauseMs),
      other: seconds(a.other.replyPauseMs),
    },
    {
      label: 'Slovní vata',
      hint: 'prostě, vlastně, jakoby, v podstatě, ehm',
      me: `${nf(a.me.fillers)}×`,
      other: `${nf(a.other.fillers)}×`,
    },
  ]
}

function CompareTable({ a, otherLabel }: { a: MeetingAnalysis; otherLabel: string }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Srovnání vás a druhé strany</caption>
      <thead>
        <tr className="border-b border-navy-100 text-left text-xs text-quiet">
          <th scope="col" className="py-2 pr-3 font-medium">
            <span className="sr-only">Údaj</span>
          </th>
          <th scope="col" className="py-2 pr-3 text-right font-medium">
            Vy
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            {otherLabel}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-navy-100">
        {compareRows(a).map((r) => (
          <tr key={r.label}>
            <th scope="row" className="py-2.5 pr-3 text-left align-top font-normal text-ink">
              {r.label}
              {r.hint && <span className="block text-xs text-quiet">{r.hint}</span>}
            </th>
            <td className="whitespace-nowrap py-2.5 pr-3 text-right align-top font-num text-ink">{r.me}</td>
            <td className="whitespace-nowrap py-2.5 text-right align-top font-num text-ink">{r.other}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Dvě dráhy (vy, klient) přes celou délku schůzky. */
function Timeline({ view, otherLabel }: { view: MeetingAnalysisView; otherLabel: string }) {
  const length = view.stats.durationMs
  if (length <= 0) return null
  const lanes: { track: MeetingTrack; label: string; color: string }[] = [
    { track: 'me', label: 'Vy', color: ME },
    { track: 'other', label: otherLabel, color: OTHER },
  ]
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className={SECTION_LABEL}>Kdo kdy mluvil</figcaption>
      <div aria-hidden="true" className="flex flex-col gap-1.5">
        {lanes.map((lane) => (
          <div key={lane.track} className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-2">
            <span className="truncate text-xs text-quiet">{lane.label}</span>
            <div className="relative h-5 overflow-hidden rounded-[6px] bg-navy-50">
              {view.timeline[lane.track].map((s) => (
                <span
                  key={s.startMs}
                  className={cn('absolute inset-y-0', lane.color)}
                  style={{
                    left: `${pct(s.startMs, length)}%`,
                    width: `max(1px, ${pct(s.endMs - s.startMs, length)}%)`,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
          <span />
          <div className="flex justify-between font-num text-xs text-quiet">
            <span>0:00</span>
            <span>{formatOffset(length / 2)}</span>
            <span>{formatOffset(length)}</span>
          </div>
        </div>
      </div>
      <p className="sr-only">
        Váš čas řeči {formatDuration(view.stats.me.talkMs)}, druhá strana {formatDuration(view.stats.other.talkMs)}, schůzka celkem{' '}
        {formatDuration(length)}.
      </p>
    </figure>
  )
}

/** Řeč po úsecích: výška sloupce = kolik se v úseku mluvilo, barvy = kdo. */
function Phases({ a, otherLabel }: { a: MeetingAnalysis; otherLabel: string }) {
  if (a.buckets.length < 2 || a.bucketMs <= 0) return null
  const height = 96
  const minutes = Math.round(a.bucketMs / 60_000)
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className={SECTION_LABEL}>Řeč po {minutes} min</figcaption>
      <div aria-hidden="true">
        <div className="flex items-end gap-[3px]" style={{ height }}>
          {a.buckets.map((b) => {
            const total = b.meMs + b.otherMs
            const h = total === 0 ? 2 : Math.max(4, Math.round((Math.min(total, a.bucketMs) / a.bucketMs) * height))
            return (
              <div
                key={b.startMs}
                className="flex min-w-0 flex-1 flex-col-reverse overflow-hidden rounded-t-[4px]"
                style={{ height: h }}
                title={`${formatOffset(b.startMs)}: vy ${formatDuration(b.meMs)}, ${otherLabel.toLocaleLowerCase('cs')} ${formatDuration(b.otherMs)}`}
              >
                {total === 0 ? (
                  <div className="h-full bg-navy-100" />
                ) : (
                  <>
                    <div className={ME} style={{ height: `${pct(b.meMs, total)}%` }} />
                    <div className={OTHER} style={{ height: `${pct(b.otherMs, total)}%` }} />
                  </>
                )}
              </div>
            )
          })}
        </div>
        <div className="mt-1 flex justify-between border-t border-navy-100 pt-1 font-num text-xs text-quiet">
          <span>0:00</span>
          <span>{formatOffset(a.durationMs)}</span>
        </div>
      </div>
      <div className="sr-only">
        <table>
          <caption>Řeč po úsecích schůzky</caption>
          <thead>
            <tr>
              <th scope="col">Od</th>
              <th scope="col">Vy</th>
              <th scope="col">{otherLabel}</th>
            </tr>
          </thead>
          <tbody>
            {a.buckets.map((b) => (
              <tr key={b.startMs}>
                <th scope="row">{formatOffset(b.startMs)}</th>
                <td>{formatDuration(b.meMs)}</td>
                <td>{formatDuration(b.otherMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}

function Words({ title, words }: { title: string; words: WordCount[] }) {
  return (
    <div className="min-w-0">
      <h3 className={SECTION_LABEL}>{title}</h3>
      {words.length === 0 ? (
        <p className="mt-2 text-sm text-quiet">Žádné slovo nezaznělo víckrát.</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {words.map((w) => (
            <li key={w.word} className="inline-flex items-center gap-1.5 rounded-full bg-navy-50 px-3 py-1 text-sm text-ink">
              {w.word}
              <span className="font-num text-xs text-quiet">{w.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Moments({ title, items, empty, otherLabel }: { title: string; items: MeetingMoment[]; empty: string; otherLabel: string }) {
  return (
    <div className="min-w-0">
      <h3 className={SECTION_LABEL}>{title}</h3>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-quiet">{empty}</p>
      ) : (
        <ol className="mt-2 flex flex-col gap-2">
          {items.map((m, i) => (
            <li key={`${m.atMs}-${i}`} className="flex gap-3 text-sm">
              <span className="w-12 shrink-0 pt-0.5 font-num text-xs text-quiet">{formatOffset(m.atMs)}</span>
              <span className="min-w-0 text-ink">
                <span className={cn('mr-1 text-xs font-semibold', m.speaker === 'me' ? 'text-navy-700' : 'text-ink')}>
                  {m.speaker === 'me' ? 'Vy' : otherLabel}:
                </span>
                {m.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function MeetingAnalysisCard({
  view,
  otherLabel,
  prompt,
}: {
  view: MeetingAnalysisView
  /** Jméno druhé strany (kontakt), jinak „Klient". */
  otherLabel: string
  /** Zadání pro rozbor v Claude; bez přepisu `null`. */
  prompt: string | null
}) {
  const a = view.stats
  const empty = a.talkMs === 0
  return (
    <Card id="rozbor">
      <CardHead
        title="Rozbor schůzky"
        hint="Spočítané z přepisu, bez AI a zdarma. Podrobný rozbor napíše Claude ve vašem předplatném."
        action={prompt ? <MeetingCopyButton text={prompt} label="Zkopírovat pro Claude" /> : undefined}
      />
      {empty ? (
        <p className="text-sm text-quiet">Rozbor se spočítá, až bude v přepisu aspoň jedna promluva.</p>
      ) : (
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-quiet">Délka</dt>
              <dd className="mt-1 font-num text-xl font-semibold text-ink">{formatDuration(a.durationMs)}</dd>
            </div>
            <div>
              <dt className="text-xs text-quiet">Mluvilo se</dt>
              <dd className="mt-1 font-num text-xl font-semibold text-ink">{formatDuration(a.talkMs)}</dd>
            </div>
            <div>
              <dt className="text-xs text-quiet">Ticho</dt>
              <dd className="mt-1 font-num text-xl font-semibold text-ink">{formatDuration(a.silenceMs)}</dd>
            </div>
            <div>
              <dt className="text-xs text-quiet">Střídání</dt>
              <dd className="mt-1 font-num text-xl font-semibold text-ink">{nf(a.switches)}×</dd>
            </div>
          </dl>

          <TalkShareBar me={a.me.talkMs} other={a.other.talkMs} otherLabel={otherLabel} />

          {view.insights.length > 0 && (
            <div className="rounded-chip bg-navy-50 px-4 py-3">
              <h3 className={SECTION_LABEL}>Co z čísel plyne</h3>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink">
                {view.insights.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col gap-5">
            <Timeline view={view} otherLabel={otherLabel} />
            <Phases a={a} otherLabel={otherLabel} />
            <Legend otherLabel={otherLabel} />
          </div>

          <CompareTable a={a} otherLabel={otherLabel} />

          <div className="grid gap-5 sm:grid-cols-2">
            <Words title="Nejčastější slova: vy" words={a.me.topWords} />
            <Words title={`Nejčastější slova: ${otherLabel}`} words={a.other.topWords} />
          </div>

          <Moments
            title={`Otázky: ${otherLabel} (${view.moments.clientQuestions.length})`}
            items={view.moments.clientQuestions}
            empty="Druhá strana se na nic nezeptala."
            otherLabel={otherLabel}
          />
          <Moments title="Padly částky" items={view.moments.money} empty="Žádná částka nezazněla." otherLabel={otherLabel} />

          {(a.echoTurns > 0 || a.failedTurns > 0) && (
            <p className="text-xs text-quiet">
              {a.echoTurns > 0 && `Ozvěna z reproduktorů vynechaná z rozboru: ${nf(a.echoTurns)}×. `}
              {a.failedTurns > 0 && `Nepřepsané promluvy: ${nf(a.failedTurns)}, v číslech chybí.`}
            </p>
          )}
        </div>
      )}
    </Card>
  )
}
