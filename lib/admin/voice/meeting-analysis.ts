import { audibleTurns, buildTranscript, formatOffset, transcriptCheck, type MeetingTrack, type MeetingTurnRow } from './meeting-transcript'
import { percentile, sharePercent } from './stats'
import { fold, isNumberToken, words } from './text'

/**
 * ZakazIQ Voice — rozbor schůzky (R-195): čísla o řeči obou stran spočítaná
 * pravidly z promluv, bez modelu a bez placeného API. Čistá logika bez
 * databáze; detail schůzky ji počítá z načtených promluv, přehled schůzek čte
 * uložený výsledek (`voice_meetings.analysis`, migrace 182).
 *
 * Základ je tentýž jako u přepisu: promluvy s textem bez ozvěny
 * (`audibleTurns`) a odstavce rozhovoru (`buildTranscript`). „Slovo měl" =
 * jeden odstavec přepisu, tedy úsek, kdy mluvila jen jedna strana.
 */

/** Zvýšit, když se změní výpočet: uložené rozbory se přepočítají. */
export const ANALYSIS_VERSION = 1

/** Pauza před odpovědí se počítá do 10 s; delší ticho není odpověď, ale přestávka. */
export const REPLY_PAUSE_MAX_MS = 10_000
/** Medián pauzy až ze tří odpovědí, méně by číslo rozhodilo. */
export const REPLY_PAUSE_MIN_SAMPLES = 3
/** Vstup do řeči: promluva aspoň se 3 slovy začne, když druhá strana ještě aspoň 1 s mluví. */
export const INTERRUPT_MIN_WORDS = 3
export const INTERRUPT_MIN_REST_MS = 1_000
/** Rychlost řeči jen z aspoň 30 s řeči. */
export const WPM_MIN_TALK_MS = 30_000
/** Nejčastější slova: kolik a od kolika výskytů. */
export const TOP_WORDS = 12
export const TOP_WORD_MIN_COUNT = 2
/** Časová osa: nejvýš tolik úseků. */
export const MAX_BUCKETS = 20
const BUCKET_MINUTES = [1, 2, 5, 10, 15, 20, 30]

export interface WordCount {
  word: string
  count: number
}

export interface SpeakerStats {
  /** Čas řeči (ms) bez ticha uvnitř promluv. */
  talkMs: number
  words: number
  /** Slova za minutu řeči; z méně než 30 s řeči `null`. */
  wpm: number | null
  /** Kolikrát měla strana slovo (odstavce přepisu). */
  floors: number
  avgFloorMs: number | null
  /** Nejdelší řeč v kuse a kdy začala (od začátku schůzky). */
  longestMs: number
  longestAtMs: number | null
  /** Věty zakončené otazníkem. */
  questions: number
  /** Slovní vata: prostě, vlastně, jakoby, v podstatě, ehm… */
  fillers: number
  /** Kolikrát strana začala mluvit, když druhá ještě mluvila. */
  interruptions: number
  /** Medián pauzy, než strana odpověděla. */
  replyPauseMs: number | null
  topWords: WordCount[]
}

export interface AnalysisBucket {
  startMs: number
  meMs: number
  otherMs: number
}

export interface MeetingAnalysis {
  v: number
  durationMs: number
  /** Čas řeči obou stran dohromady. */
  talkMs: number
  /** Čas, kdy nemluvil nikdo. */
  silenceMs: number
  /** Váš podíl na čase řeči v % (0–100); bez řeči `null`. */
  meShare: number | null
  /** Kolikrát se mluvčí vystřídali. */
  switches: number
  me: SpeakerStats
  other: SpeakerStats
  /** Délka jednoho úseku časové osy. */
  bucketMs: number
  buckets: AnalysisBucket[]
  /** Promluvy z mikrofonu, které byly jen ozvěnou druhé strany (hovor bez sluchátek). */
  echoTurns: number
  /** Promluvy, které se nepodařilo přepsat. */
  failedTurns: number
}

// --- Slova ---------------------------------------------------------------------

/** Slovní vata (bez diakritiky). „mhm" chybí záměrně: znamená „ano". */
const FILLER_WORDS = new Set(['proste', 'vlastne', 'jakoby', 'ehm', 'ehmm', 'eh', 'ee', 'eee', 'hm', 'hmm', 'emm', 'uhm', 'ahm'])

/** Slova bez obsahu (bez diakritiky), která mezi nejčastějšími nemají co dělat. */
const STOPWORDS = new Set(
  `a aby abych abys abyste abychom aha ahoj ale alespon ani ano asi az bez bude budem budeme budes budete budou budu by byl byla
  byli bylo byly bych bychom bys byste byt celou cely cele co cokoli coz dal dale dalsi dekuji dekuju den diky do dobra dobre
  dobry docela dnes dneska fakt hned ho hodne chce chcete chci chtel chtela chteli i ja jak jaka jake jaky jako jakoze je jeho
  jej jeji jejich jemu jen jenom jenze jeste jestli jestlize jde jdeme jdu ji jich jim jimi jinak jit jo jsem jses jsi jsme
  jsou jste k kam kazdy kazde kde kdo kdy kdyz ke kolik ktera ktere kteri kterou ktery kterym ku kvuli ma maji mam mame mas mate
  me mel mela meli melo mezi mhm mi mit mne mnou moc mohl mohla mohli mohlo moje mu muj musi musime musim musite muze muzeme muzete
  muzes muzu my myslim na nad nam nami nas nase nasi ne nebo nebyl neco nejak nejaka nejake nejaky nekdo nekdy neni nejsem nejsou
  nez ni nic nich nikdo nim nimi no o od ok okay on ona oni ono ony opravdu pak pane pani po pod podle pokud porad potom pote potreba
  prave pred predtim pres pri pro proc prosim protoze prvni rekl rekla reknu rict rikal rikala rikam s se si sice snad spis super
  sve svou svuj svym ta tady tahle tak take takhle takova takove takovy taky takze tam te teda ted tedy tebe tech tem ten tenhle
  tento ti tim to tobe toho tohle tohoto tom tomto tomu totiz treba tu tudiz tuhle tuto tvuj ty tyhle tyto u udelat uplne uz v vam
  vami vas vase vasi ve vic vice vidim vim vis vite vlastne vsak vse vsechno vsechny vsichni vubec vy vzdycky z za zase zda ze
  zrovna dela delam delat jasne jasny`
    .split(/\s+/)
    .filter(Boolean),
)

const QUESTION_END = /\?+["“”»)\]]*$/u

/** Věty textu (podle tečky, otazníku, vykřičníku a trojtečky). */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…]["“”»)\]]*)\s+/u)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function countQuestions(text: string): number {
  return sentences(text).filter((s) => QUESTION_END.test(s)).length
}

export function countFillers(text: string): number {
  const folded = words(text).map(fold)
  let n = 0
  for (let i = 0; i < folded.length; i++) {
    if (FILLER_WORDS.has(folded[i])) n++
    else if (folded[i] === 'v' && folded[i + 1] === 'podstate') n++
  }
  return n
}

/** Nejčastější slova s obsahem; tvar slova se ukáže ten, který zazněl nejčastěji. */
export function topWords(texts: string[], limit = TOP_WORDS): WordCount[] {
  const counts = new Map<string, { count: number; forms: Map<string, number> }>()
  for (const text of texts) {
    for (const raw of words(text)) {
      const key = fold(raw)
      if (key.length < 3 || isNumberToken(key) || STOPWORDS.has(key) || FILLER_WORDS.has(key)) continue
      const form = raw.toLocaleLowerCase('cs')
      const entry = counts.get(key) ?? { count: 0, forms: new Map<string, number>() }
      entry.count++
      entry.forms.set(form, (entry.forms.get(form) ?? 0) + 1)
      counts.set(key, entry)
    }
  }
  return [...counts.values()]
    .filter((e) => e.count >= TOP_WORD_MIN_COUNT)
    .map((e) => ({ word: [...e.forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'cs'))[0][0], count: e.count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, 'cs'))
    .slice(0, limit)
}

// --- Čas -----------------------------------------------------------------------

const endOf = (t: MeetingTurnRow): number => t.startMs + t.durationMs

/** Čas řeči promluvy: bez ticha, když ho Mac poslal, nikdy víc než délka promluvy. */
export const talkOf = (t: MeetingTurnRow): number =>
  Math.max(0, Math.min(t.durationMs, t.speechMs ?? t.durationMs))

/** Délka schůzky: podle Macu, jinak konec poslední promluvy. */
export function meetingLength(turns: MeetingTurnRow[], durationMs: number | null): number {
  if (durationMs !== null && durationMs > 0) return durationMs
  return turns.reduce((max, t) => Math.max(max, endOf(t)), 0)
}

/** Součet délek sjednocených úseků (překryv se počítá jednou). */
function unionMs(intervals: [number, number][]): number {
  const sorted = intervals.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0])
  let total = 0
  let curS = -1
  let curE = -1
  for (const [s, e] of sorted) {
    if (s > curE) {
      if (curE > curS) total += curE - curS
      curS = s
      curE = e
    } else curE = Math.max(curE, e)
  }
  if (curE > curS) total += curE - curS
  return total
}

/** Délka úseku časové osy: nejkratší z 1, 2, 5… min, aby úseků nebylo víc než 20. */
export function bucketSize(durationMs: number): number {
  for (const min of BUCKET_MINUTES) if (Math.ceil(durationMs / (min * 60_000)) <= MAX_BUCKETS) return min * 60_000
  return Math.ceil(durationMs / MAX_BUCKETS / 60_000) * 60_000
}

function buildBuckets(turns: MeetingTurnRow[], durationMs: number): { bucketMs: number; buckets: AnalysisBucket[] } {
  if (durationMs <= 0) return { bucketMs: 0, buckets: [] }
  const size = bucketSize(durationMs)
  const n = Math.max(1, Math.ceil(durationMs / size))
  const acc = Array.from({ length: n }, (_, i) => ({ startMs: i * size, meMs: 0, otherMs: 0 }))
  for (const t of turns) {
    const talk = talkOf(t)
    if (talk <= 0) continue
    const s = Math.max(0, t.startMs)
    const e = Math.max(s, endOf(t))
    const add = (i: number, ms: number) => {
      const b = acc[Math.min(n - 1, Math.max(0, i))]
      if (t.track === 'me') b.meMs += ms
      else b.otherMs += ms
    }
    if (e === s) {
      add(Math.floor(s / size), talk)
      continue
    }
    for (let i = Math.floor(s / size); i <= Math.floor((e - 1) / size) && i < n; i++) {
      const overlap = Math.min(e, (i + 1) * size) - Math.max(s, i * size)
      if (overlap > 0) add(i, (talk * overlap) / (e - s))
    }
  }
  return { bucketMs: size, buckets: acc.map((b) => ({ startMs: b.startMs, meMs: Math.round(b.meMs), otherMs: Math.round(b.otherMs) })) }
}

// --- Rozbor --------------------------------------------------------------------

function emptySpeaker(): SpeakerStats {
  return {
    talkMs: 0,
    words: 0,
    wpm: null,
    floors: 0,
    avgFloorMs: null,
    longestMs: 0,
    longestAtMs: null,
    questions: 0,
    fillers: 0,
    interruptions: 0,
    replyPauseMs: null,
    topWords: [],
  }
}

/** Rozbor schůzky z promluv obou stop. `durationMs` je délka podle Macu (u běžící schůzky `null`). */
export function analyzeMeeting(turns: MeetingTurnRow[], durationMs: number | null): MeetingAnalysis {
  const audible = audibleTurns(turns)
  const blocks = buildTranscript(turns)
  const length = meetingLength(turns, durationMs)
  const sides: Record<MeetingTrack, SpeakerStats> = { me: emptySpeaker(), other: emptySpeaker() }
  const texts: Record<MeetingTrack, string[]> = { me: [], other: [] }

  for (const t of audible) {
    const s = sides[t.track]
    const text = t.text ?? ''
    s.talkMs += talkOf(t)
    s.words += words(text).length
    s.questions += countQuestions(text)
    s.fillers += countFillers(text)
    texts[t.track].push(text)
  }

  // Vstupy do řeči: druhá strana začala dřív a ještě aspoň 1 s mluví.
  for (const a of audible) {
    if (words(a.text ?? '').length < INTERRUPT_MIN_WORDS) continue
    const cut = audible.some(
      (b) => b.track !== a.track && b.startMs < a.startMs && a.startMs <= endOf(b) - INTERRUPT_MIN_REST_MS,
    )
    if (cut) sides[a.track].interruptions++
  }

  // Slovo, střídání a pauzy před odpovědí z odstavců přepisu.
  const floorMs: Record<MeetingTrack, number[]> = { me: [], other: [] }
  const pauses: Record<MeetingTrack, number[]> = { me: [], other: [] }
  let switches = 0
  blocks.forEach((b, i) => {
    const len = Math.max(0, b.endMs - b.startMs)
    floorMs[b.speaker].push(len)
    const s = sides[b.speaker]
    if (len > s.longestMs) {
      s.longestMs = len
      s.longestAtMs = b.startMs
    }
    const prev = blocks[i - 1]
    if (prev && prev.speaker !== b.speaker) {
      switches++
      const gap = b.startMs - prev.endMs
      if (gap >= 0 && gap <= REPLY_PAUSE_MAX_MS) pauses[b.speaker].push(gap)
    }
  })

  for (const track of ['me', 'other'] as const) {
    const s = sides[track]
    s.wpm = s.talkMs >= WPM_MIN_TALK_MS && s.words > 0 ? Math.round(s.words / (s.talkMs / 60_000)) : null
    s.floors = floorMs[track].length
    s.avgFloorMs = s.floors ? Math.round(floorMs[track].reduce((a, b) => a + b, 0) / s.floors) : null
    s.replyPauseMs = pauses[track].length >= REPLY_PAUSE_MIN_SAMPLES ? percentile(pauses[track], 0.5) : null
    s.topWords = topWords(texts[track])
  }

  const spokenMs = unionMs(audible.map((t) => [Math.max(0, t.startMs), Math.min(length, endOf(t))]))
  const talkMs = sides.me.talkMs + sides.other.talkMs
  const check = transcriptCheck(turns)
  return {
    v: ANALYSIS_VERSION,
    durationMs: length,
    talkMs,
    silenceMs: Math.max(0, length - spokenMs),
    meShare: sharePercent(sides.me.talkMs, talkMs),
    switches,
    me: sides.me,
    other: sides.other,
    ...buildBuckets(audible, length),
    echoTurns: check.echoTurns,
    failedTurns: turns.filter((t) => t.status === 'error').length,
  }
}

// --- Momenty (jen detail, neukládají se) ------------------------------------------

export interface MeetingMoment {
  speaker: MeetingTrack
  atMs: number
  text: string
}

export interface MeetingMoments {
  /** Otázky klienta v pořadí, jak zazněly. */
  clientQuestions: MeetingMoment[]
  /** Věty, ve kterých padla částka. */
  money: MeetingMoment[]
}

export const MOMENTS_MAX = 20
const MOMENT_TEXT_MAX = 220
const MONEY_RE =
  /(?<![\p{L}\p{N}])\d{1,3}(?:[  .]\d{3})*(?:,\d+)?\s*(?:tis(?:íc\p{L}*|\.)?|mil(?:ion\p{L}*|\.)?|Kč|kč|korun\p{L}*|eur\p{L}*|€|dolar\p{L}*)(?![\p{L}])/iu

const clip = (s: string): string => (s.length > MOMENT_TEXT_MAX ? `${s.slice(0, MOMENT_TEXT_MAX - 1).trimEnd()}…` : s)

/** Otázky klienta a částky z přepisu, s časem promluvy. */
export function meetingMoments(turns: MeetingTurnRow[]): MeetingMoments {
  const clientQuestions: MeetingMoment[] = []
  const money: MeetingMoment[] = []
  const seen = new Set<string>()
  for (const t of audibleTurns(turns)) {
    for (const s of sentences(t.text ?? '')) {
      if (t.track === 'other' && QUESTION_END.test(s) && words(s).length >= 2 && clientQuestions.length < MOMENTS_MAX) {
        clientQuestions.push({ speaker: t.track, atMs: t.startMs, text: clip(s) })
      }
      if (MONEY_RE.test(s) && money.length < MOMENTS_MAX) {
        const key = `${t.track}:${fold(s)}`
        if (!seen.has(key)) {
          seen.add(key)
          money.push({ speaker: t.track, atMs: t.startMs, text: clip(s) })
        }
      }
    }
  }
  return { clientQuestions, money }
}

// --- Časová osa (jen detail) --------------------------------------------------------

export interface TimelineSegment {
  startMs: number
  endMs: number
}

/**
 * Kdy kdo mluvil, pro pruh v detailu. Blízké promluvy téže strany se slijí
 * (mezera do 2 s nebo do 0,25 % délky schůzky), ať pruh nemá tisíce kousků.
 */
export function timelineSegments(turns: MeetingTurnRow[], durationMs: number | null): Record<MeetingTrack, TimelineSegment[]> {
  const length = meetingLength(turns, durationMs)
  const gap = Math.max(2_000, length * 0.0025)
  const out: Record<MeetingTrack, TimelineSegment[]> = { me: [], other: [] }
  for (const t of audibleTurns(turns)) {
    const list = out[t.track]
    const s = Math.max(0, t.startMs)
    const e = Math.min(length, Math.max(s, endOf(t)))
    const last = list[list.length - 1]
    if (last && s - last.endMs <= gap) last.endMs = Math.max(last.endMs, e)
    else list.push({ startMs: s, endMs: e })
  }
  return out
}

// --- Co z čísel plyne -----------------------------------------------------------

/** Prahy pro věty pod rozborem. Nejsou to normy, jen hranice, od kdy stojí za zmínku. */
export const INSIGHT = {
  mineHighShare: 65,
  mineLowShare: 35,
  clientQuestions: 3,
  monologueMs: 3 * 60_000,
  interruptions: 3,
  fasterRatio: 1.25,
  echoTurns: 5,
  minMeetingMs: 5 * 60_000,
  fillersPer100: 3,
} as const

const nf = (n: number) => n.toLocaleString('cs-CZ')

/** 45 s · 4 min 10 s · 1 h 5 min */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total} s`
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return m ? `${h} h ${m} min` : `${h} h`
  return s ? `${m} min ${s} s` : `${m} min`
}

/** Krátce do dlaždice: 28 min · 4,2 h */
export function formatDurationShort(ms: number): string {
  const min = Math.max(0, ms) / 60_000
  if (min < 60) return `${Math.round(min)} min`
  return `${(min / 60).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} h`
}

/** Krátké věty k rozboru, jen z čísel schůzky. Bez dat nic. */
export function meetingInsights(a: MeetingAnalysis): string[] {
  const out: string[] = []
  if (a.other.talkMs === 0 && a.me.talkMs > 0) {
    out.push('Ze zvuku počítače nic nezaznělo, rozbor ukazuje jen vaši stranu. Na Macu zkontrolujte Kontrolu obou stran.')
    return out
  }
  if (a.talkMs === 0) return out
  if (a.meShare !== null && a.meShare >= INSIGHT.mineHighShare) {
    out.push(`Většinu času mluvíte vy: ${a.meShare} % řeči. Klient měl slovo ${100 - a.meShare} % času.`)
  } else if (a.meShare !== null && a.meShare <= INSIGHT.mineLowShare) {
    out.push(`Většinu času mluví klient: ${100 - a.meShare} % řeči, vy ${a.meShare} %.`)
  }
  if (a.other.questions >= INSIGHT.clientQuestions) {
    out.push(`Klient se ptá ${nf(a.other.questions)}×. Otázky jsou níž, stojí za to projít, že na každou zazněla odpověď.`)
  }
  if (a.me.questions === 0 && a.durationMs >= INSIGHT.minMeetingMs) {
    out.push('Od vás nezazněla žádná otázka.')
  }
  if (a.me.longestMs >= INSIGHT.monologueMs && a.me.longestAtMs !== null) {
    out.push(`Nejdelší váš výklad v kuse trvá ${formatDuration(a.me.longestMs)} (od ${formatOffset(a.me.longestAtMs)}).`)
  }
  if (a.me.interruptions >= INSIGHT.interruptions) {
    out.push(`Do řeči klientovi vstupujete ${nf(a.me.interruptions)}×.`)
  }
  if (a.me.wpm !== null && a.other.wpm !== null && a.me.wpm >= a.other.wpm * INSIGHT.fasterRatio) {
    const pct = Math.round((a.me.wpm / a.other.wpm - 1) * 100)
    out.push(`Mluvíte o ${pct} % rychleji než klient (${nf(a.me.wpm)} proti ${nf(a.other.wpm)} slovům za minutu).`)
  }
  if (a.me.words >= 100 && (a.me.fillers / a.me.words) * 100 >= INSIGHT.fillersPer100) {
    out.push(`Slovní vata (prostě, vlastně, jakoby…) u vás padla ${nf(a.me.fillers)}× na ${nf(a.me.words)} slov.`)
  }
  if (a.echoTurns >= INSIGHT.echoTurns) {
    out.push(
      `Hovor byl nejspíš bez sluchátek: mikrofon ${nf(a.echoTurns)}× zachytil jen ozvěnu klienta a do rozboru se nepočítá. Se sluchátky budou čísla přesnější.`,
    )
  }
  return out
}
