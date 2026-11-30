import { foldForQuote, quoteHasAmount, quoteInTranscript } from '@/lib/admin/offers/meeting-hints-check'
import { stripControlChars } from '@/lib/security/html'
import { cleanText, defaultSubject, normalizeContent, type SummaryContent } from './model'

/**
 * Kontrola návrhu shrnutí od modelu (KP21, D-K26). Čistý soubor bez databáze.
 *
 * Model si může vymyslet (B10), a shrnutí jde klientovi. Proto každý bod
 * dohod, kroků a otevřených otázek musí nést citaci z přepisu a projde, jen
 * když:
 *  - citace v přepisu opravdu je (stejné hledání jako u navrhovače nabídek),
 *  - každá částka v textu bodu zazněla v jeho citaci (i „30 tisíc").
 * Úvod se píše volně, ale věta s částkou, která v přepisu nezazněla, z něj
 * zmizí. Co neprojde, se jen vyřadí a spočítá, Kryštof o tom ví. Nic z
 * toho nejde klientovi bez klepnutí (R-084).
 */

export type RawPoint = { text: string; quote: string }

export type RawDraft = {
  title?: string
  summary?: string
  agreements?: RawPoint[]
  my_steps?: RawPoint[]
  client_steps?: RawPoint[]
  open_questions?: RawPoint[]
  internal_notes?: string[]
}

const QUOTE_MAX = 300
const clipQuote = (q: string): string => stripControlChars(q ?? '').replace(/\s+/g, ' ').trim().slice(0, QUOTE_MAX)

/**
 * Částky v textu: „30 000 Kč", „30 tisíc", „1,5 milionu", „2 500 korun".
 * Vrací hodnoty v korunách. Samotná čísla (datum, počet) se nekontrolují.
 */
export function amountsIn(text: string): number[] {
  const out: number[] = []
  const re = /(\d{1,3}(?:[  ]\d{3})+|\d+)(?:[.,](\d+))?\s*(tis[ií]c\w*|mili?on\w*|kč|korun\w*|czk)/giu
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const whole = Number(m[1].replace(/[  ]/g, ''))
    const value = m[2] ? Number(`${whole}.${m[2]}`) : whole
    const unit = m[3].toLowerCase()
    const mult = unit.startsWith('tis') ? 1000 : unit.startsWith('mil') ? 1_000_000 : 1
    const czk = Math.round(value * mult)
    if (Number.isFinite(czk) && czk > 0) out.push(czk)
  }
  return out
}

/** Zazněly všechny částky z `text` ve `source`? */
export function amountsSupported(text: string, source: string): boolean {
  return amountsIn(text).every((czk) => quoteHasAmount(source, czk))
}

function checkPoints(raw: RawPoint[] | undefined, folded: string): { kept: string[]; dropped: number } {
  const kept: string[] = []
  let dropped = 0
  for (const p of raw ?? []) {
    const text = cleanText(p?.text, 600)
    const quote = clipQuote(p?.quote ?? '')
    if (text.length < 2) continue
    if (!quoteInTranscript(quote, folded) || !amountsSupported(text, quote)) {
      dropped += 1
      continue
    }
    kept.push(text)
  }
  return { kept, dropped }
}

/** Věty úvodu s částkou, která v přepisu nezazněla, se vyřadí. */
export function checkIntro(intro: string, transcript: string): { text: string; dropped: number } {
  let dropped = 0
  const paragraphs = intro.split(/\n{2,}/).map((para) => {
    const sentences = para.match(/[^.!?]+[.!?]*\s*/g) ?? [para]
    return sentences
      .filter((s) => {
        if (amountsSupported(s, transcript)) return true
        dropped += 1
        return false
      })
      .join('')
      .trim()
  })
  return { text: paragraphs.filter(Boolean).join('\n\n'), dropped }
}

export type CheckedDraft = { content: SummaryContent; dropped: number }

/**
 * Převede a prověří návrh od modelu. Předmět je vždy z data schůzky, ne od
 * modelu: nikdo nemusí číst vymyšlený nadpis.
 */
export function checkDraft(raw: RawDraft, transcript: string, meetingAt: string | Date | null): CheckedDraft {
  const folded = foldForQuote(transcript)
  const agreements = checkPoints(raw.agreements, folded)
  const mySteps = checkPoints(raw.my_steps, folded)
  const clientSteps = checkPoints(raw.client_steps, folded)
  const open = checkPoints(raw.open_questions, folded)
  const intro = checkIntro(cleanText(raw.summary, 2000), transcript)
  const content = normalizeContent({
    subject: defaultSubject(meetingAt),
    intro: intro.text,
    agreements: agreements.kept,
    mySteps: mySteps.kept,
    clientSteps: clientSteps.kept,
    openQuestions: open.kept,
    internalNotes: raw.internal_notes ?? [],
    // Co udělám já se nabídne jako položky Procesu, ale nic není předzaškrtnuté:
    // položka vznikne jen tam, kde ji Kryštof zaškrtne (R-084).
    itemPicks: [],
  })
  return {
    content,
    dropped: agreements.dropped + mySteps.dropped + clientSteps.dropped + open.dropped + intro.dropped,
  }
}
