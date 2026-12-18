import { stripControlChars } from '@/lib/security/html'
import { stripHidden } from '@/lib/ai/untrusted'
import type { VoiceTerm } from './dictionary'
import { foldText, words } from './text'

/**
 * ZakazIQ Voice — schůzky (R-196): nápověda pro přepis jedné promluvy.
 *
 * Promluva je krátký kus hovoru (často pár sekund) a přepis bez souvislosti
 * hádá. `gpt-4o-transcribe` dostane, kdo spolu mluví (jména a firma z kontaktu
 * a schůzky v kalendáři), o čem schůzka je (název v kalendáři), výrazy ze
 * slovníku a poslední věty rozhovoru. Test 2026-12-12: chybných slov z 10,4 %
 * na 5,2 % (oddíl 12b plánu Voice).
 *
 * Nápověda není pokyn: model ji bere jako text, který promluvě předcházel.
 * Na šumu ji ale umí opsat jako přepis (ověřeno: vrátil celé věty z nápovědy),
 * proto `stripPromptEcho` věty opsané z nápovědy zahodí (G12 pro schůzky).
 */

export interface MeetingSttContext {
  /** Druhá strana: „Jana Horáková (Ateliér Horák)". Prázdné = nevíme. */
  people: string[]
  /** Název schůzky v kalendáři nebo nahrávky. */
  topic: string | null
  /** Text rozhovoru před promluvou (obě strany, v pořadí). */
  previous: string
}

export const EMPTY_MEETING_CONTEXT: MeetingSttContext = { people: [], topic: null, previous: '' }

/** Začátek nápovědy; podle něj se pozná, že přepis opsal úvod. */
export const MEETING_PROMPT_LEAD = 'Schůzka v češtině'

/** Kdo je na schůzce vždy (mikrofon). */
export const MEETING_HOST = 'Kryštof Sobotka (VIZEON)'

/** Úvod (lidé, téma, výrazy) nejvýš tolik znaků, co se nevejde, odpadne. */
export const MEETING_PROMPT_HEAD_MAX = 450
/** Kolik znaků předchozího rozhovoru dostane přepis. */
export const MEETING_PROMPT_PREVIOUS_MAX = 400

/**
 * Opsaná věta se pozná od tolika slov. Kratší věty („Dobře, ten vám pošlu.",
 * „Děkuju, na shledanou.") v hovoru říkají obě strany běžně, ty zůstanou,
 * pokud přepis zároveň neopsal i delší větu (pak je celý výstup opis).
 */
export const ECHO_SENTENCE_MIN_WORDS = 5

/** Hodnota z kontaktu nebo kalendáře do nápovědy: jeden řádek, bez skrytých znaků. */
function clean(value: string | null | undefined, max: number): string {
  return stripControlChars(stripHidden(value ?? ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/** Konec textu do `max` znaků, uříznutý na hranici slova. */
export function tailWords(text: string, max: number): string {
  const t = clean(text, Number.MAX_SAFE_INTEGER)
  if (t.length <= max) return t
  const cut = t.slice(t.length - max)
  const space = cut.indexOf(' ')
  return (space >= 0 ? cut.slice(space + 1) : cut).trim()
}

/** Nápověda pro `gpt-4o-transcribe`: úvod (lidé, téma, výrazy) a pak poslední věty rozhovoru. */
export function buildMeetingPrompt(ctx: MeetingSttContext, terms: VoiceTerm[]): string {
  const people = [...new Set(ctx.people.map((p) => clean(p, 120)).filter(Boolean))].slice(0, 4)
  let head = `${MEETING_PROMPT_LEAD}: ${[MEETING_HOST, ...people].join(', ')}.`
  const topic = clean(ctx.topic, 120)
  if (topic && head.length + topic.length + 8 <= MEETING_PROMPT_HEAD_MAX) head += ` Téma: ${topic}.`
  let list = ''
  for (const t of terms) {
    const term = clean(t.term, 60)
    if (!term) continue
    const next = `${list ? ', ' : ' Výrazy: '}${term}`
    if (head.length + list.length + next.length + 1 > MEETING_PROMPT_HEAD_MAX) break
    list += next
  }
  if (list) head += `${list}.`
  const previous = tailWords(ctx.previous, MEETING_PROMPT_PREVIOUS_MAX)
  return previous ? `${head} ${previous}` : head
}

/** Věty přepisu (podle . ! ? …), bez prázdných. */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean)
}

/**
 * G12 pro schůzky: zahodí věty přepisu, které jsou slovo od slova kusem
 * nápovědy (aspoň pět slov za sebou), a celý přepis, když opsal úvod
 * („Schůzka v češtině…"). Když po opsané větě zbyly jen kratší věty, které
 * v nápovědě taky jsou, je opis celý výstup a nezůstane nic.
 */
export function stripPromptEcho(text: string, prompt: string): { text: string; echoed: number } {
  if (!prompt.trim() || !text.trim()) return { text, echoed: 0 }
  const hint = ` ${foldText(prompt)} `
  const inHint = (s: string): boolean => {
    const folded = foldText(s)
    return folded.length > 0 && hint.includes(` ${folded} `)
  }
  const lead = foldText(MEETING_PROMPT_LEAD)
  if (` ${foldText(text)} `.includes(` ${lead} `)) return { text: '', echoed: 1 }
  const all = sentences(text)
  const kept = all.filter((s) => words(foldText(s)).length < ECHO_SENTENCE_MIN_WORDS || !inHint(s))
  const echoed = all.length - kept.length
  if (!echoed) return { text, echoed: 0 }
  if (kept.every(inHint)) return { text: '', echoed: all.length }
  return { text: kept.join(' '), echoed }
}
