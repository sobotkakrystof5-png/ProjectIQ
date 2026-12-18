import { UNTRUSTED_RULE, cleanForPrompt, frame } from '@/lib/ai/untrusted'
import { formatDuration, type SpeakerStats } from './meeting-analysis'
import type { MeetingAnalysisView } from './meetings'
import { formatOffset } from './meeting-transcript'

/**
 * Zadání pro podrobný rozbor schůzky v Claude (R-195). Skládá se šablonou
 * z čísel a přepisu, nic nevolá: Kryštof ho zkopíruje do Claude Code nebo do
 * chatu v předplatném (stejně jako rozbor cold callingu, R-184), bez placeného
 * API. Přepis a jméno kontaktu jsou cizí text, proto jdou v rámci
 * a přes `cleanForPrompt`.
 */

/** Přepis do zadání: do 150 000 znaků (zhruba dvě hodiny hovoru). */
export const PROMPT_TRANSCRIPT_MAX = 150_000

const nf = (n: number) => n.toLocaleString('cs-CZ')

function side(label: string, s: SpeakerStats): string[] {
  const L = [
    `- ${label}: řeč ${formatDuration(s.talkMs)}, ${nf(s.words)} slov${s.wpm !== null ? `, ${nf(s.wpm)} slov za minutu` : ''}, slovo ${nf(s.floors)}×`,
    `  otázky ${nf(s.questions)}, vstupy do řeči ${nf(s.interruptions)}, slovní vata ${nf(s.fillers)}×` +
      (s.longestAtMs !== null ? `, nejdelší řeč v kuse ${formatDuration(s.longestMs)} od ${formatOffset(s.longestAtMs)}` : '') +
      (s.replyPauseMs !== null ? `, pauza před odpovědí (medián) ${(s.replyPauseMs / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} s` : ''),
  ]
  if (s.topWords.length) L.push(`  nejčastější slova: ${s.topWords.map((w) => `${cleanForPrompt(w.word, 40)} (${w.count})`).join(', ')}`)
  return L
}

export function buildMeetingAnalysisPrompt(input: {
  title: string | null
  startedAt: string
  contactName: string | null
  transcript: string
  view: MeetingAnalysisView
}): string {
  const a = input.view.stats
  const L: string[] = []
  L.push('Jsi můj sparing partner pro schůzky s klienty. Dělám weby a systémy pro malé firmy a na online schůzkách je prodávám a domlouvám.')
  L.push('Níže jsou čísla z mého adminu ZakazIQ (spočítaná z nahrávky) a přepis schůzky. „Kryštof" jsem já, druhá strana je klient.')
  L.push('')
  L.push('Udělej prosím podrobný rozbor:')
  L.push('1. Co klient chtěl, co ho trápí a na co se ptal. U každé otázky řekni, jestli dostal jasnou odpověď (s časem z přepisu).')
  L.push('2. Kde mluvím zbytečně dlouho a kde můžu víc poslouchat a ptát se. Opři to o čísla a krátké citace s časem.')
  L.push('3. Námitky, pochybnosti a signály zájmu o nákup, které zazněly.')
  L.push('4. Co klientovi po schůzce poslat nebo slíbit a do kdy.')
  L.push('5. Tři konkrétní věci, které příště udělat jinak, a jak poznám, že zabraly.')
  L.push('Když přepis něco neukazuje, řekni to a nedomýšlej. Přepis dělal stroj, ojedinělá slova můžou být špatně. Odpověz česky, stručně.')
  L.push(UNTRUSTED_RULE)
  L.push('')
  L.push('## Schůzka')
  if (input.title) L.push(`Název: ${cleanForPrompt(input.title, 160).replace(/\s+/g, ' ')}`)
  if (input.contactName) L.push(`Klient: ${cleanForPrompt(input.contactName, 120).replace(/\s+/g, ' ')}`)
  L.push(`Začátek: ${input.startedAt}`)
  L.push(`Délka ${formatDuration(a.durationMs)}, řeč obou stran ${formatDuration(a.talkMs)}, ticho ${formatDuration(a.silenceMs)}.`)
  if (a.meShare !== null) L.push(`Můj podíl na čase řeči: ${a.meShare} %, klient ${100 - a.meShare} %. Mluvčí se vystřídali ${nf(a.switches)}×.`)
  L.push(...side('Já', a.me))
  L.push(...side('Klient', a.other))
  if (a.echoTurns > 0) L.push(`Ozvěna z reproduktorů vynechaná z přepisu: ${nf(a.echoTurns)} promluv.`)
  L.push('')
  L.push('## Přepis')
  L.push(frame('prepis', input.transcript, PROMPT_TRANSCRIPT_MAX))
  return L.join('\n')
}
