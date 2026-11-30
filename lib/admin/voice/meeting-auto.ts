import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { draftSummaryFromTranscript } from '@/lib/admin/client-summary/draft-ai'
import { createSummary, loadSummaryForMeeting, missingSummaries, portalProjectsForContact } from '@/lib/admin/client-summary/store'
import { isAiConfigured } from '@/lib/ai/models'
import { summarizeMeeting } from './meeting-summary'
import { loadMeeting, saveMeetingSummaryIfMissing, type MeetingDetail } from './meetings'
import { MIN_AUTO_SUMMARY_WORDS } from './meeting-share'

/**
 * ZakazIQ Voice — schůzky: shrnutí a zprávy pro klienta se připraví samy
 * (Kryštof 2026-11-30: „ať to předvyplní z přepisu a napíše odpověď, abych
 * nic nemusel psát").
 *
 * Běží po konci schůzky (`after()` ve vstupu `finish`) a po přiřazení schůzky
 * ke kontaktu. Připraví jen **koncepty**: shrnutí schůzky (z něj se skládá
 * předvyplněný e-mail a zpráva pro WhatsApp) a u klienta s jednou zakázkou
 * v klientském prostoru i návrh „Shrnutí pro klienta" (KP21). Klientovi nic
 * neodejde, odeslání je dál jen na kliknutí (R-084, R-111).
 *
 * Nikdy nevyhazuje: chyba se jen zaloguje a Kryštof má dál tlačítka ručně.
 * Hotové shrnutí nepřepisuje (ruční „Shrnout znovu" má přednost).
 */

export type AutoOutcome = { summary: 'created' | 'exists' | 'skipped' | 'failed'; clientDraft: 'created' | 'exists' | 'skipped' | 'failed' }

export type AutoDeps = {
  summarize?: typeof summarizeMeeting
  draft?: typeof draftSummaryFromTranscript
}

/** Přepis s pár slovy (výpadek nahrávání, zkomolený začátek) model jen popíše jako nesmysl. */
export function worthSummarizing(meeting: Pick<MeetingDetail, 'words' | 'status'>): boolean {
  return meeting.status === 'done' && meeting.words >= MIN_AUTO_SUMMARY_WORDS
}

async function autoSummary(meeting: MeetingDetail, deps: AutoDeps): Promise<AutoOutcome['summary']> {
  if (meeting.summary) return 'exists'
  const res = await (deps.summarize ?? summarizeMeeting)(meeting.transcript, meeting.startedAt)
  if (!res.ok) {
    console.error('[voice/meeting-auto] shrnutí se nepovedlo:', res.code)
    return 'failed'
  }
  return (await saveMeetingSummaryIfMissing(meeting.id, res.summary, res.model, res.costUsd)) ? 'created' : 'exists'
}

/** Návrh KP21 jen u kontaktu s jedinou zakázkou v prostoru; jinak Kryštof vybírá zakázku sám. */
async function autoClientDraft(meeting: MeetingDetail, deps: AutoDeps): Promise<AutoOutcome['clientDraft']> {
  if (!meeting.contactId) return 'skipped'
  try {
    const projects = await portalProjectsForContact(meeting.contactId)
    if (projects.length !== 1) return 'skipped'
    if (await loadSummaryForMeeting(meeting.id)) return 'exists'
    const ai = await (deps.draft ?? draftSummaryFromTranscript)(meeting.transcript, meeting.startedAt)
    if (!ai.ok) {
      console.error('[voice/meeting-auto] návrh pro klienta se nepovedl:', ai.code)
      return 'failed'
    }
    const created = await createSummary({
      projectId: projects[0].id,
      source: 'voice',
      voiceMeetingId: meeting.id,
      meetingAt: meeting.startedAt,
      content: ai.content,
      dropped: ai.dropped,
      model: ai.model,
      costUsd: ai.costUsd,
    })
    if (created.created) {
      await adminDb`UPDATE voice_meetings SET cost_usd = cost_usd + ${Number(ai.costUsd.toFixed(6))}, updated_at = now() WHERE id = ${meeting.id}`
    }
    return created.created ? 'created' : 'exists'
  } catch (err) {
    // Bez migrace 152 karta KP21 neexistuje: to není chyba.
    if (missingSummaries(err)) return 'skipped'
    console.error('[voice/meeting-auto] návrh pro klienta selhal:', err instanceof Error ? err.name : 'unknown')
    return 'failed'
  }
}

export async function autoPrepareMeeting(id: string, deps: AutoDeps = {}): Promise<AutoOutcome> {
  const skipped: AutoOutcome = { summary: 'skipped', clientDraft: 'skipped' }
  try {
    if (!isAiConfigured() && !deps.summarize && !deps.draft) return skipped
    const meeting = await loadMeeting(id, null)
    if (!meeting || !worthSummarizing(meeting)) return skipped
    // Obě volání modelu najednou: na Vercelu má `after()` strop 300 s.
    const [summary, clientDraft] = await Promise.all([autoSummary(meeting, deps), autoClientDraft(meeting, deps)])
    return { summary, clientDraft }
  } catch (err) {
    console.error('[voice/meeting-auto] selhalo:', err instanceof Error ? err.name : 'unknown')
    return { summary: 'failed', clientDraft: 'failed' }
  }
}
