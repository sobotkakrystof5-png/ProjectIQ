import 'server-only'
import { isAiConfigured } from '@/lib/ai/models'
import { summarizeMeeting } from './meeting-summary'
import { loadMeeting, loadMeetingSttContext, saveMeetingSummaryIfMissing, type MeetingDetail } from './meetings'
import { MIN_AUTO_SUMMARY_WORDS } from './meeting-share'

/**
 * ZakazIQ Voice — schůzky: shrnutí a zprávy pro klienta se připraví samy
 * (Kryštof 2026-11-30: „ať to předvyplní z přepisu a napíše odpověď, abych
 * nic nemusel psát").
 *
 * Běží po konci schůzky (`after()` ve vstupu `finish`) a po přiřazení schůzky
 * ke kontaktu. Připraví jedno shrnutí schůzky (R-170): z něj se skládá e-mail,
 * zpráva pro WhatsApp i shrnutí do klientského prostoru. Klientovi nic
 * neodejde, odeslání je dál jen na kliknutí (R-084, R-111).
 *
 * Nikdy nevyhazuje: chyba se jen zaloguje a Kryštof má dál tlačítka ručně.
 * Hotové shrnutí nepřepisuje (ruční „Shrnout znovu" má přednost).
 */

export type AutoOutcome = { summary: 'created' | 'exists' | 'skipped' | 'failed' }

export type AutoDeps = {
  summarize?: typeof summarizeMeeting
}

/** Přepis s pár slovy (výpadek nahrávání, zkomolený začátek) model jen popíše jako nesmysl. */
export function worthSummarizing(meeting: Pick<MeetingDetail, 'words' | 'status'>): boolean {
  return meeting.status === 'done' && meeting.words >= MIN_AUTO_SUMMARY_WORDS
}

async function autoSummary(meeting: MeetingDetail, deps: AutoDeps): Promise<AutoOutcome['summary']> {
  if (meeting.summary) return 'exists'
  const { people, topic } = await loadMeetingSttContext(meeting.id)
  const res = await (deps.summarize ?? summarizeMeeting)(meeting.transcript, meeting.startedAt, { people, topic })
  if (!res.ok) {
    console.error('[voice/meeting-auto] shrnutí se nepovedlo:', res.code)
    return 'failed'
  }
  return (await saveMeetingSummaryIfMissing(meeting.id, res.summary, res.model, res.costUsd)) ? 'created' : 'exists'
}

export async function autoPrepareMeeting(id: string, deps: AutoDeps = {}): Promise<AutoOutcome> {
  const skipped: AutoOutcome = { summary: 'skipped' }
  try {
    if (!isAiConfigured() && !deps.summarize) return skipped
    const meeting = await loadMeeting(id, null)
    if (!meeting || !worthSummarizing(meeting)) return skipped
    return { summary: await autoSummary(meeting, deps) }
  } catch (err) {
    console.error('[voice/meeting-auto] selhalo:', err instanceof Error ? err.name : 'unknown')
    return { summary: 'failed' }
  }
}
