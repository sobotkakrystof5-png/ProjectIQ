import Link from 'next/link'
import { Card, CardHead, SECTION_LABEL } from '@/components/admin/card'
import { Stat } from '@/components/admin/stats/stat'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { formatDuration, formatDurationShort, type WordCount } from '@/lib/admin/voice/meeting-analysis'
import { MEETING_PERIODS, OVERVIEW_MEETINGS_MAX, type MeetingsOverview, type PeriodBar } from '@/lib/admin/voice/meeting-overview'
import { formatDateTime, cn } from '@/lib/utils'
import { TalkShareBar } from './meeting-analysis'

/**
 * ZakazIQ Voice › Rozbor schůzek (R-204): součty za období z rozborů
 * jednotlivých schůzek. Kreslí se na serveru bez knihovny grafů; vy =
 * `navy-700`, klienti = `navy-300`, ticho `navy-100` (R-103).
 */

export const OVERVIEW_PATH = '/dashboard/voice?tab=rozbor'
const MEETING_HREF = (id: string) => `/dashboard/schuzky?pohled=probehle&schuzka=${id}#rozbor`

const nf = (n: number) => n.toLocaleString('cs-CZ')
const ME = 'bg-navy-700'
const OTHER = 'bg-navy-300'

const meetingsNoun = (n: number) => (n === 1 ? 'schůzka' : n >= 2 && n <= 4 ? 'schůzky' : 'schůzek')

function barLabel(start: string, grouping: 'week' | 'month'): string {
  const d = new Date(`${start}T12:00:00Z`)
  return grouping === 'month'
    ? new Intl.DateTimeFormat('cs-CZ', {
        month: 'short',
        timeZone: 'UTC',
      }).format(d)
    : new Intl.DateTimeFormat('cs-CZ', {
        day: 'numeric',
        month: 'numeric',
        timeZone: 'UTC',
      }).format(d)
}

function PeriodChart({ o }: { o: MeetingsOverview }) {
  const max = Math.max(0, ...o.bars.map((b) => b.ms))
  const height = 132
  const n = o.bars.length
  const what = o.grouping === 'month' ? 'měsících' : 'týdnech'
  const tip = (b: PeriodBar) =>
    `${o.grouping === 'month' ? barLabel(b.start, 'month') : `týden od ${barLabel(b.start, 'week')}`}: ${nf(b.meetings)} ${meetingsNoun(b.meetings)}, ${formatDuration(b.ms)}`
  return (
    <Card className="min-w-0">
      <CardHead
        title={`Čas na schůzkách po ${what}`}
        hint="Výška sloupce je délka schůzek, barvy ukazují, kdo mluvil. Najetím myší uvidíte čísla."
      />
      {max === 0 ? (
        <p className="text-sm text-quiet">Za tohle období žádná schůzka.</p>
      ) : (
        <figure>
          <div aria-hidden="true">
            <div className="flex items-end gap-[3px]" style={{ height }}>
              {o.bars.map((b, i) => {
                const h = b.ms === 0 ? 2 : Math.max(6, Math.round((b.ms / max) * (height - 8)))
                const edge = i < 3 ? 'left-0' : i > n - 4 ? 'right-0' : 'left-1/2 -translate-x-1/2'
                const rest = Math.max(0, b.ms - b.meTalkMs - b.otherTalkMs)
                return (
                  <div key={b.start} className="group relative flex h-full min-w-0 flex-1 items-end">
                    <div className="flex w-full flex-col-reverse overflow-hidden rounded-t-[4px]" style={{ height: h }}>
                      {b.ms === 0 ? (
                        <div className="h-full rounded-sm bg-navy-100" />
                      ) : (
                        <>
                          <div className={ME} style={{ height: `${(b.meTalkMs / b.ms) * 100}%` }} />
                          <div
                            className={OTHER}
                            style={{
                              height: `${(b.otherTalkMs / b.ms) * 100}%`,
                            }}
                          />
                          <div className="bg-navy-100" style={{ height: `${(rest / b.ms) * 100}%` }} />
                        </>
                      )}
                    </div>
                    <span
                      className={cn(
                        'pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-chip bg-navy-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100',
                        edge,
                      )}
                    >
                      {tip(b)}
                    </span>
                  </div>
                )
              })}
            </div>
            <div className="mt-1 flex justify-between border-t border-navy-100 pt-1 font-num text-xs text-quiet">
              <span>{barLabel(o.bars[0].start, o.grouping)}</span>
              {n > 2 && <span>{barLabel(o.bars[Math.floor(n / 2)].start, o.grouping)}</span>}
              <span>{barLabel(o.bars[n - 1].start, o.grouping)}</span>
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-quiet">
              <span className="inline-flex items-center gap-1.5">
                <span className={cn('h-3 w-3 rounded-[3px]', ME)} />
                Vy
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className={cn('h-3 w-3 rounded-[3px]', OTHER)} />
                Klienti
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-navy-100" />
                Ticho
              </span>
            </p>
          </div>
          <div className="sr-only">
            <table>
              <caption>Čas na schůzkách po {what}</caption>
              <thead>
                <tr>
                  <th scope="col">Období</th>
                  <th scope="col">Schůzky</th>
                  <th scope="col">Délka</th>
                  <th scope="col">Vaše řeč</th>
                  <th scope="col">Řeč klientů</th>
                </tr>
              </thead>
              <tbody>
                {o.bars.map((b) => (
                  <tr key={b.start}>
                    <th scope="row">{barLabel(b.start, o.grouping)}</th>
                    <td>{b.meetings}</td>
                    <td>{formatDuration(b.ms)}</td>
                    <td>{formatDuration(b.meTalkMs)}</td>
                    <td>{formatDuration(b.otherTalkMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </figure>
      )}
    </Card>
  )
}

function ShareMini({ share }: { share: number | null }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex h-2 w-16 overflow-hidden rounded-full bg-navy-50" aria-hidden="true">
        {share !== null && (
          <>
            <span className={ME} style={{ width: `${share}%` }} />
            <span className={OTHER} style={{ width: `${100 - share}%` }} />
          </>
        )}
      </span>
      <span className="font-num text-ink">{share === null ? '—' : `${share} %`}</span>
    </span>
  )
}

function MeetingRows({ o }: { o: MeetingsOverview }) {
  return (
    <Card className="min-w-0 p-0 sm:p-0">
      <h2 className={cn(SECTION_LABEL, 'border-b border-navy-100 px-5 py-4 sm:px-6')}>Schůzky v období</h2>
      <ul className="divide-y divide-navy-100">
        {o.rows.map((r) => (
          <li key={r.id}>
            <Link href={MEETING_HREF(r.id)} className="flex min-h-14 flex-col gap-1.5 px-5 py-3 hover:bg-navy-50 sm:px-6">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="min-w-0 text-sm font-semibold text-ink">{r.title ?? 'Schůzka bez názvu'}</span>
                <span className="font-num text-xs text-quiet">
                  {formatDateTime(r.startedAt)}
                  {r.status === 'recording' ? ' · probíhá' : ''}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-quiet">
                {r.contactName && <span className="text-ink">{r.contactName}</span>}
                <span>
                  Délka <span className="font-num text-ink">{formatDuration(r.durationMs)}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  Váš podíl <ShareMini share={r.meShare} />
                </span>
                <span>
                  Otázky klienta <span className="font-num text-ink">{nf(r.clientQuestions)}</span>
                </span>
                <span>
                  Vaše otázky <span className="font-num text-ink">{nf(r.myQuestions)}</span>
                </span>
                <span>
                  Slova <span className="font-num text-ink">{nf(r.words)}</span>
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Contacts({ o }: { o: MeetingsOverview }) {
  if (!o.contacts.length) return null
  const max = Math.max(...o.contacts.map((c) => c.ms))
  return (
    <Card className="min-w-0">
      <CardHead title="Podle klientů" hint="S kým trávíte na schůzkách nejvíc času." />
      <ul className="flex flex-col gap-3">
        {o.contacts.map((c) => (
          <li key={c.name} className="flex flex-col gap-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className={cn('min-w-0 truncate', c.name === 'Bez kontaktu' ? 'text-quiet' : 'text-ink')}>{c.name}</span>
              <span className="font-num text-xs text-quiet">
                {nf(c.meetings)} {meetingsNoun(c.meetings)} · {formatDuration(c.ms)}
                {c.meShare !== null ? ` · vy ${c.meShare} %` : ''}
              </span>
            </span>
            <span className="h-2 w-full overflow-hidden rounded-full bg-navy-50" aria-hidden="true">
              <span
                className="block h-full rounded-full bg-navy-400"
                style={{
                  width: `${max ? Math.max(2, (c.ms / max) * 100) : 0}%`,
                }}
              />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function WordCloud({ title, hint, words }: { title: string; hint: string; words: WordCount[] }) {
  return (
    <Card className="min-w-0">
      <CardHead title={title} hint={hint} />
      {words.length === 0 ? (
        <p className="text-sm text-quiet">Zatím žádné slovo, které by se opakovalo.</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {words.map((w) => (
            <li key={w.word} className="inline-flex items-center gap-1.5 rounded-full bg-navy-50 px-3 py-1 text-sm text-ink">
              {w.word}
              <span className="font-num text-xs text-quiet">{w.count}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function VoiceMeetingsOverview({ o }: { o: MeetingsOverview }) {
  const periods = (
    <PillNav
      label="Období rozboru"
      variant="segmented"
      className="self-start"
      items={MEETING_PERIODS.map((p) => ({
        key: p.key,
        label: p.label,
        href: `${OVERVIEW_PATH}&obdobi=${p.key}`,
        active: p.key === o.period,
      }))}
    />
  )

  if (o.count === 0) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        {periods}
        <EmptyState
          title="Za tohle období žádná nahraná schůzka"
          description="Na Macu v liště ZakazIQ Voice zvolte Začít schůzku. Po schůzce tu uvidíte, jak se dělila řeč mezi vás a klienta, na co se klient ptal a kde se schůzka táhla."
          action={
            <Link
              href="/dashboard/schuzky?pohled=probehle"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-navy-700 px-5 text-[15px] font-semibold text-white hover:bg-navy-800"
            >
              Otevřít Schůzky
            </Link>
          }
        />
      </div>
    )
  }

  const perMeeting = (n: number) => (o.count ? (n / o.count).toLocaleString('cs-CZ', { maximumFractionDigits: 1 }) : '0')
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {periods}
      <Card>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Stat label="Schůzky" value={nf(o.count)} hint={o.recording ? `${nf(o.recording)} ještě běží` : undefined} />
          <Stat label="Na schůzkách" value={formatDurationShort(o.totalMs)} />
          <Stat label="Průměrná délka" value={o.avgMs === null ? '—' : formatDurationShort(o.avgMs)} />
          <Stat
            label="Váš podíl řeči"
            value={o.meShare === null ? '—' : `${o.meShare} %`}
            hint={`Klienti ${o.meShare === null ? '—' : `${100 - o.meShare} %`}`}
          />
          <Stat label="Otázky klientů" value={nf(o.clientQuestions)} hint={`${perMeeting(o.clientQuestions)} na schůzku`} />
          <Stat label="Vaše otázky" value={nf(o.myQuestions)} hint={`${perMeeting(o.myQuestions)} na schůzku`} />
        </div>
        <div className="mt-5">
          <TalkShareBar me={o.meTalkMs} other={o.otherTalkMs} otherLabel="Klienti" />
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-quiet">Vaše slova</dt>
            <dd className="font-num text-ink">{nf(o.meWords)}</dd>
          </div>
          <div>
            <dt className="text-xs text-quiet">Slova klientů</dt>
            <dd className="font-num text-ink">{nf(o.otherWords)}</dd>
          </div>
          <div>
            <dt className="text-xs text-quiet">Vaše tempo</dt>
            <dd className="font-num text-ink">{o.meWpm === null ? '—' : `${nf(o.meWpm)} slov / min`}</dd>
          </div>
          <div>
            <dt className="text-xs text-quiet">Tempo klientů</dt>
            <dd className="font-num text-ink">{o.otherWpm === null ? '—' : `${nf(o.otherWpm)} slov / min`}</dd>
          </div>
        </dl>
      </Card>

      {o.insights.length > 0 && (
        <Card>
          <CardHead
            title="Co z čísel plyne"
            hint="Jen z vašich schůzek, bez AI. Podrobný rozbor jedné schůzky zkopírujete v jejím detailu pro Claude."
          />
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-ink">
            {o.insights.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <PeriodChart o={o} />
        <Contacts o={o} />
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <WordCloud title="O čem mluví klienti" hint="Nejčastější slova klientů na schůzkách v období." words={o.clientWords} />
        <WordCloud title="Vaše nejčastější slova" hint="Bez slov jako „tak“, „jako“ nebo „prostě“." words={o.myWords} />
      </div>

      <MeetingRows o={o} />
      {o.capped && <p className="text-xs text-quiet">Rozbor bere posledních {OVERVIEW_MEETINGS_MAX} schůzek v období, starší vynechává.</p>}
    </div>
  )
}
