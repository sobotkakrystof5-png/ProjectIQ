import 'server-only'
import type { SummaryContent } from '@/lib/admin/client-summary/model'
import { loadSummaryForMeeting, portalProjectsForContact, type ClientSummary } from '@/lib/admin/client-summary/store'
import { contentFromMeetingSummary } from './meeting-share'
import type { MeetingDetail } from './meetings'

/**
 * Data pro jednu kartu „Shrnutí pro klienta" u schůzky (R-167 + KP21).
 *
 * Text: odeslané nebo rozepsané shrnutí do prostoru (KP21) → rozepsaný text
 * u schůzky → výchozí z AI shrnutí. Bez shrnutí i bez konceptu karta není.
 * Bez migrace 152 se prostor jen neukáže, nic nespadne.
 */

export interface ClientCardData {
  initial: SummaryContent
  projects: { id: string; name: string }[]
  /** Shrnutí, které už do prostoru odešlo (nebo se odesílá). */
  portalDone: { at: string | null; projectName: string | null; itemCount: number; hasMessage: boolean } | null
  /** Zakázka rozepsaného shrnutí do prostoru; jinou vybrat nejde. */
  lockedProjectId: string | null
}

export async function loadClientCard(m: MeetingDetail): Promise<ClientCardData | null> {
  const [kp21, projects] = await Promise.all([
    loadSummaryForMeeting(m.id).catch((): ClientSummary | null => null),
    m.contactId ? portalProjectsForContact(m.contactId).catch(() => []) : Promise.resolve([]),
  ])
  const initial = kp21?.content ?? m.clientDraft ?? (m.summary ? contentFromMeetingSummary(m.summary, m.startedAt) : null)
  if (!initial) return null
  return {
    initial,
    projects,
    portalDone:
      kp21 && kp21.status !== 'draft'
        ? { at: kp21.sentAt ?? kp21.sendAt, projectName: kp21.projectName, itemCount: kp21.itemCount, hasMessage: kp21.hasMessage }
        : null,
    lockedProjectId: kp21?.projectId ?? null,
  }
}
