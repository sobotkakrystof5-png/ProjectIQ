import { addIsoDays, pragueDayOf } from '@/lib/prague-time'
import { INSIGHT, formatDuration, type MeetingAnalysis, type WordCount } from './meeting-analysis'
import { mondayOf, sharePercent } from './stats'

/**
 * ZakazIQ Voice — rozbor schůzek za období (R-195): součty z rozborů
 * jednotlivých schůzek (`meeting-analysis.ts`). Čistá logika bez databáze;
 * čísla jsou tatáž jako v detailu schůzky, protože vznikají stejnou funkcí.
 */

export const MEETING_PERIODS = [
  { key: '30', label: '30 dní', days: 30 },
  { key: '90', label: '90 dní', days: 90 },
  { key: 'rok', label: 'Rok', days: 365 },
] as const
export type MeetingPeriod = (typeof MEETING_PERIODS)[number]['key']
export const DEFAULT_MEETING_PERIOD: MeetingPeriod = '90'

export const isMeetingPeriod = (v: string | undefined): v is MeetingPeriod => MEETING_PERIODS.some((p) => p.key === v)
export const periodDays = (p: MeetingPeriod): number => MEETING_PERIODS.find((x) => x.key === p)?.days ?? 90

/** Rozbor bere nejvýš tolik nejnovějších schůzek (každá znamená načíst celý přepis). */
export const OVERVIEW_MEETINGS_MAX = 80

export interface AnalyzedMeeting {
  id: string
  title: string | null
  startedAt: string
  status: 'recording' | 'done'
  contactName: string | null
  analysis: MeetingAnalysis
}

export interface MeetingOverviewRow {
  id: string
  title: string | null
  startedAt: string
  status: 'recording' | 'done'
  contactName: string | null
  durationMs: number
  meShare: number | null
  words: number
  clientQuestions: number
  myQuestions: number
  switches: number
  myLongestMs: number
}

export interface PeriodBar {
  /** Začátek týdne (pondělí) nebo měsíce, 'YYYY-MM-DD'. */
  start: string
  meetings: number
  ms: number
  meTalkMs: number
  otherTalkMs: number
}

export interface ContactRow {
  name: string
  meetings: number
  ms: number
  meShare: number | null
}

export interface MeetingsOverview {
  period: MeetingPeriod
  from: string
  to: string
  count: number
  /** Schůzky, které ještě běží (nebo se Mac neozval s koncem). */
  recording: number
  /** Víc schůzek, než rozbor načte; bere jen nejnovější. */
  capped: boolean
  totalMs: number
  avgMs: number | null
  talkMs: number
  meTalkMs: number
  otherTalkMs: number
  silenceMs: number
  meShare: number | null
  meWords: number
  otherWords: number
  meWpm: number | null
  otherWpm: number | null
  myQuestions: number
  clientQuestions: number
  myInterruptions: number
  clientInterruptions: number
  grouping: 'week' | 'month'
  bars: PeriodBar[]
  contacts: ContactRow[]
  clientWords: WordCount[]
  myWords: WordCount[]
  rows: MeetingOverviewRow[]
  insights: string[]
}

const CONTACTS_MAX = 8
const WORDS_MAX = 15
/** Rychlost řeči za období až z aspoň 2 minut řeči. */
const WPM_MIN_MS = 120_000

const monthOf = (day: string): string => `${day.slice(0, 7)}-01`

function addMonth(day: string): string {
  const [y, m] = day.split('-').map(Number)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}

function mergeWords(lists: WordCount[][], limit: number): WordCount[] {
  const map = new Map<string, number>()
  for (const list of lists) for (const w of list) map.set(w.word, (map.get(w.word) ?? 0) + w.count)
  return [...map.entries()]
    .map(([word, count]) => ({ word, count }))
    .filter((w) => w.count >= 2)
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, 'cs'))
    .slice(0, limit)
}

const wpmOf = (words: number, ms: number): number | null => (ms >= WPM_MIN_MS && words > 0 ? Math.round(words / (ms / 60_000)) : null)

const nf = (n: number) => n.toLocaleString('cs-CZ')

/** Součty za období. `meetings` od nejnovější; `from`/`to` jsou pražské dny. */
export function summarizeMeetings(
  meetings: AnalyzedMeeting[],
  opts: { period: MeetingPeriod; from: string; to: string; capped?: boolean },
): MeetingsOverview {
  const grouping: 'week' | 'month' = periodDays(opts.period) > 120 ? 'month' : 'week'
  const bucketOf = grouping === 'week' ? mondayOf : monthOf
  const bars = new Map<string, PeriodBar>()
  for (let d = bucketOf(opts.from); d <= opts.to; d = grouping === 'week' ? addIsoDays(d, 7) : addMonth(d)) {
    bars.set(d, { start: d, meetings: 0, ms: 0, meTalkMs: 0, otherTalkMs: 0 })
  }

  const contacts = new Map<string, { meetings: number; ms: number; me: number; other: number }>()
  let totalMs = 0
  let meTalkMs = 0
  let otherTalkMs = 0
  let silenceMs = 0
  let meWords = 0
  let otherWords = 0
  let myQuestions = 0
  let clientQuestions = 0
  let myInterruptions = 0
  let clientInterruptions = 0

  for (const m of meetings) {
    const a = m.analysis
    totalMs += a.durationMs
    meTalkMs += a.me.talkMs
    otherTalkMs += a.other.talkMs
    silenceMs += a.silenceMs
    meWords += a.me.words
    otherWords += a.other.words
    myQuestions += a.me.questions
    clientQuestions += a.other.questions
    myInterruptions += a.me.interruptions
    clientInterruptions += a.other.interruptions

    const bar = bars.get(bucketOf(pragueDayOf(m.startedAt)))
    if (bar) {
      bar.meetings++
      bar.ms += a.durationMs
      bar.meTalkMs += a.me.talkMs
      bar.otherTalkMs += a.other.talkMs
    }
    const name = m.contactName?.trim() || 'Bez kontaktu'
    const c = contacts.get(name) ?? { meetings: 0, ms: 0, me: 0, other: 0 }
    c.meetings++
    c.ms += a.durationMs
    c.me += a.me.talkMs
    c.other += a.other.talkMs
    contacts.set(name, c)
  }

  const count = meetings.length
  const talkMs = meTalkMs + otherTalkMs
  const rows: MeetingOverviewRow[] = meetings.map((m) => ({
    id: m.id,
    title: m.title,
    startedAt: m.startedAt,
    status: m.status,
    contactName: m.contactName,
    durationMs: m.analysis.durationMs,
    meShare: m.analysis.meShare,
    words: m.analysis.me.words + m.analysis.other.words,
    clientQuestions: m.analysis.other.questions,
    myQuestions: m.analysis.me.questions,
    switches: m.analysis.switches,
    myLongestMs: m.analysis.me.longestMs,
  }))

  const overview: MeetingsOverview = {
    period: opts.period,
    from: opts.from,
    to: opts.to,
    count,
    recording: meetings.filter((m) => m.status === 'recording').length,
    capped: Boolean(opts.capped),
    totalMs,
    avgMs: count ? Math.round(totalMs / count) : null,
    talkMs,
    meTalkMs,
    otherTalkMs,
    silenceMs,
    meShare: sharePercent(meTalkMs, talkMs),
    meWords,
    otherWords,
    meWpm: wpmOf(meWords, meTalkMs),
    otherWpm: wpmOf(otherWords, otherTalkMs),
    myQuestions,
    clientQuestions,
    myInterruptions,
    clientInterruptions,
    grouping,
    bars: [...bars.values()],
    contacts: [...contacts.entries()]
      .map(([name, c]) => ({ name, meetings: c.meetings, ms: c.ms, meShare: sharePercent(c.me, c.me + c.other) }))
      .sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name, 'cs'))
      .slice(0, CONTACTS_MAX),
    clientWords: mergeWords(
      meetings.map((m) => m.analysis.other.topWords),
      WORDS_MAX,
    ),
    myWords: mergeWords(
      meetings.map((m) => m.analysis.me.topWords),
      WORDS_MAX,
    ),
    rows,
    insights: [],
  }
  overview.insights = overviewInsights(meetings, overview)
  return overview
}

/** Věty k období, jen z čísel schůzek. Do dvou schůzek nic (z jedné nejde nic vyvodit). */
export function overviewInsights(meetings: AnalyzedMeeting[], o: MeetingsOverview): string[] {
  const out: string[] = []
  const talked = meetings.filter((m) => m.analysis.meShare !== null && m.analysis.other.talkMs > 0)
  if (talked.length < 2) return out

  if (o.meShare !== null) out.push(`Za období mluvíte ${o.meShare} % času řeči, klienti ${100 - o.meShare} %.`)
  const heavy = talked.filter((m) => (m.analysis.meShare ?? 0) >= INSIGHT.mineHighShare).length
  if (heavy > 0) out.push(`Na ${nf(heavy)} z ${nf(talked.length)} schůzek mluvíte víc než ${INSIGHT.mineHighShare} % času.`)

  // Vývoj: starší polovina schůzek proti novější (od 4 schůzek, rozdíl aspoň 5 bodů).
  if (talked.length >= 4) {
    const ordered = [...talked].sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    const half = Math.floor(ordered.length / 2)
    const share = (list: AnalyzedMeeting[]) =>
      sharePercent(
        list.reduce((s, m) => s + m.analysis.me.talkMs, 0),
        list.reduce((s, m) => s + m.analysis.me.talkMs + m.analysis.other.talkMs, 0),
      )
    const older = share(ordered.slice(0, half))
    const newer = share(ordered.slice(half))
    if (older !== null && newer !== null && Math.abs(newer - older) >= 5) {
      out.push(
        `Váš podíl řeči ${newer < older ? 'klesá' : 'roste'}: u starších schůzek ${older} %, u novějších ${newer} %.`,
      )
    }
  }

  const perMeeting = o.clientQuestions / talked.length
  out.push(`Klienti se ptají v průměru ${perMeeting.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}× za schůzku, vy ${(o.myQuestions / talked.length).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}×.`)

  const longest = [...meetings].sort((a, b) => b.analysis.me.longestMs - a.analysis.me.longestMs)[0]
  if (longest && longest.analysis.me.longestMs >= INSIGHT.monologueMs) {
    out.push(`Nejdelší váš výklad v kuse: ${formatDuration(longest.analysis.me.longestMs)} na schůzce ${longest.title ? `„${longest.title}“` : 'bez názvu'}.`)
  }

  const echo = meetings.filter((m) => m.analysis.echoTurns >= INSIGHT.echoTurns).length
  if (echo > 0) {
    out.push(
      echo === 1
        ? 'Jedna schůzka byla nejspíš bez sluchátek, její čísla jsou méně přesná.'
        : `${nf(echo)} ${echo <= 4 ? 'schůzky byly' : 'schůzek bylo'} nejspíš bez sluchátek, jejich čísla jsou méně přesná.`,
    )
  }
  return out
}
