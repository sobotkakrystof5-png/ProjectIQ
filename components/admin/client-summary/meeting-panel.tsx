import { Card, CardHead } from '@/components/admin/card'
import { loadSummaryForMeeting, portalProjectsForContact } from '@/lib/admin/client-summary/store'
import { isAiConfigured } from '@/lib/ai/models'
import { PrepareSummary } from './prepare-button'
import { SummaryEditor } from './summary-editor'

/**
 * Karta „Shrnutí pro klienta" u schůzky ve Voice (KP21). Bez migrace 152
 * a u schůzky bez kontaktu se chová jako vysvětlení, nikdy nespadne.
 */
export async function MeetingClientSummary({ meetingId, contactId, hasTranscript }: { meetingId: string; contactId: string | null; hasTranscript: boolean }) {
  const [summary, projects] = await Promise.all([
    loadSummaryForMeeting(meetingId).catch(() => null),
    contactId ? portalProjectsForContact(contactId).catch(() => []) : Promise.resolve([]),
  ])

  return (
    <Card>
      <CardHead title="Shrnutí pro klienta" hint="Návrh z přepisu, každý bod s oporou v něm. Nic neodejde, dokud neklepnete na Poslat." />
      {summary ? (
        <SummaryEditor summary={summary} recipients={null} />
      ) : !contactId ? (
        <p className="text-sm text-quiet">Nejdřív přiřaďte schůzku ke kontaktu, ať je jasné, komu shrnutí patří.</p>
      ) : !hasTranscript ? (
        <p className="text-sm text-quiet">Schůzka zatím nemá přepis, není z čeho shrnutí navrhnout.</p>
      ) : (
        <PrepareSummary meetingId={meetingId} projects={projects} aiReady={isAiConfigured()} />
      )}
    </Card>
  )
}
