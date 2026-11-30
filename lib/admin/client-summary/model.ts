import { stripControlChars } from '@/lib/security/html'
import { stripHidden } from '@/lib/ai/untrusted'

/**
 * Shrnutí po schůzce pro klienta (KP21, R-162, D-K26). Čistý soubor bez
 * databáze: čtou ho server, formulář i testy.
 *
 * Obsah shrnutí je text, který Kryštof před odesláním vidí a upraví. Nic se
 * nevykresluje jako HTML; do e-mailu jde přes `escapeHtml`, do chatu jako text.
 */

export const SUMMARY_SEND_DELAY_MS = 15_000
export const SUBJECT_MAX = 160
export const INTRO_MAX = 2000
export const ITEM_MAX = 400
export const LIST_MAX = 12
/** Zpráva v chatu zakázky má v databázi strop 2000 znaků. */
export const CHAT_BODY_MAX = 2000

export type SummaryStatus = 'draft' | 'sending' | 'sent'
export type SummarySource = 'voice' | 'consultation' | 'manual'

export interface SummaryContent {
  subject: string
  intro: string
  agreements: string[]
  mySteps: string[]
  clientSteps: string[]
  openQuestions: string[]
  /** Jen pro Kryštofa, do e-mailu ani do chatu nikdy. */
  internalNotes: string[]
  /** Indexy bodů „co udělám já", které se po odeslání založí jako položky Procesu. */
  itemPicks: number[]
}

export const EMPTY_CONTENT: SummaryContent = {
  subject: '',
  intro: '',
  agreements: [],
  mySteps: [],
  clientSteps: [],
  openQuestions: [],
  internalNotes: [],
  itemPicks: [],
}

export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return stripControlChars(stripHidden(value)).replace(/[ \t]+/g, ' ').trim().slice(0, max)
}

/** Jednořádkové body: bez zalomení, bez prázdných a bez opakování. */
export function cleanList(values: unknown, max = ITEM_MAX): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of values) {
    const text = cleanText(v, max).replace(/\s*\n+\s*/g, ' ')
    const key = text.toLowerCase()
    if (text.length < 2 || seen.has(key)) continue
    seen.add(key)
    out.push(text)
    if (out.length >= LIST_MAX) break
  }
  return out
}

/** Sjednotí cokoli z formuláře nebo od modelu do tvaru, který smí do databáze. */
export function normalizeContent(raw: Partial<Record<keyof SummaryContent, unknown>>): SummaryContent {
  const mySteps = cleanList(raw.mySteps)
  const picks = Array.isArray(raw.itemPicks)
    ? [...new Set(raw.itemPicks.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < mySteps.length))].sort((a, b) => a - b)
    : []
  return {
    subject: cleanText(raw.subject, SUBJECT_MAX).replace(/\s*\n+\s*/g, ' '),
    // Odstavce v úvodu zůstávají, jen ne víc než dva prázdné řádky.
    intro: cleanText(raw.intro, INTRO_MAX).replace(/\n{3,}/g, '\n\n'),
    agreements: cleanList(raw.agreements),
    mySteps,
    clientSteps: cleanList(raw.clientSteps),
    openQuestions: cleanList(raw.openQuestions),
    internalNotes: cleanList(raw.internalNotes, 600),
    itemPicks: picks,
  }
}

/** Co klient dostane, když ho shrnutí něco říká. */
export function hasClientBody(c: SummaryContent): boolean {
  return (
    c.intro.length >= 3 ||
    c.agreements.length > 0 ||
    c.mySteps.length > 0 ||
    c.clientSteps.length > 0 ||
    c.openQuestions.length > 0
  )
}

/** Hláška, proč shrnutí nejde odeslat; `null` = jde. */
export function sendError(c: SummaryContent): string | null {
  if (c.subject.length < 1) return 'Doplňte předmět e-mailu.'
  if (!hasClientBody(c)) return 'Napište aspoň krátké shrnutí nebo jednu dohodu, ať má klient co číst.'
  if (clientChatBody(c, null).length > CHAT_BODY_MAX) {
    return 'Shrnutí je na zprávu v chatu moc dlouhé. Zkraťte úvod nebo ubyňte pár bodů.'
  }
  return null
}

const PRAGUE = 'Europe/Prague'

/** „3. prosince" — pražský den bez roku, do věty. */
export function czDay(iso: string | Date): string {
  return new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'long', timeZone: PRAGUE }).format(new Date(iso))
}

/** Výchozí předmět: „Shrnutí schůzky z 3. prosince". */
export function defaultSubject(meetingAt: string | Date | null): string {
  return meetingAt ? `Shrnutí schůzky z ${czDay(meetingAt)}` : 'Shrnutí schůzky'
}

/** Osnova pro schůzku bez přepisu: Kryštof body dopíše sám. */
export const OUTLINE_HINTS = {
  intro: 'O čem byla řeč a jak schůzka skončila, dvě tři věty.',
  agreements: 'Na čem jsme se domluvili (cena, termín, rozsah).',
  mySteps: 'Co udělám já a do kdy.',
  clientSteps: 'Co od vás potřebuji.',
  openQuestions: 'Co zůstalo otevřené.',
} as const

const bullets = (items: string[]) => items.map((i) => `• ${i}`).join('\n')

/**
 * Zpráva v chatu zakázky: stejný obsah jako e-mail, jen jako prostý text.
 * Poznámky jen pro Kryštofa tu nejsou nikdy.
 */
export function clientChatBody(c: SummaryContent, meetingAt: string | Date | null): string {
  const parts: string[] = [c.subject || defaultSubject(meetingAt)]
  if (c.intro) parts.push(c.intro)
  if (c.agreements.length) parts.push(`Na čem jsme se domluvili:\n${bullets(c.agreements)}`)
  if (c.mySteps.length) parts.push(`Co udělám já:\n${bullets(c.mySteps)}`)
  if (c.clientSteps.length) parts.push(`Co od vás potřebuji:\n${bullets(c.clientSteps)}`)
  if (c.openQuestions.length) parts.push(`Co zůstalo otevřené:\n${bullets(c.openQuestions)}`)
  return parts.join('\n\n')
}
