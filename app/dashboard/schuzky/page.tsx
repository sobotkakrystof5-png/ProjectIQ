import type { Metadata } from 'next'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card } from '@/components/admin/card'
import { VoiceMeetingDetail, VoiceMeetingsList } from '@/components/admin/voice/meetings'
import { MeetingClientSummary } from '@/components/admin/client-summary/meeting-panel'
import { isMissingVoiceSchema } from '@/lib/admin/voice/devices'
import { listMeetings, loadMeeting } from '@/lib/admin/voice/meetings'
import { isAiConfigured } from '@/lib/ai/models'
import { requireAdminPage } from '@/lib/auth'

export const metadata: Metadata = { title: 'Schůzky' }
export const dynamic = 'force-dynamic'

/**
 * Schůzky s klienty (ZakazIQ Voice, R-151): seznam všech nahraných schůzek,
 * přepis, shrnutí od AI a odeslání shrnutí klientovi (e-mail s PDF, WhatsApp).
 * Přepis zůstává, dokud ho Kryštof nesmaže, takže se ke schůzce jde vrátit kdykoli.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  const raw = one((await searchParams).schuzka)
  const id = raw && UUID_RE.test(raw) ? raw : null

  let body: React.ReactNode
  try {
    const [meetings, detail] = await Promise.all([listMeetings(null), id ? loadMeeting(id, null) : Promise.resolve(null)])
    const active = detail ?? (meetings[0] ? await loadMeeting(meetings[0].id, null) : null)
    body = (
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <VoiceMeetingsList meetings={meetings} activeId={active?.id ?? null} />
        {active && (
          <div className="flex min-w-0 flex-col gap-4">
            <VoiceMeetingDetail meeting={active} aiReady={isAiConfigured()} />
            {/* Shrnutí do klientského prostoru (KP21): chat zakázky, e-mail členům, položky Procesu. */}
            <MeetingClientSummary
              meetingId={active.id}
              contactId={active.contactId}
              hasTranscript={active.blocks.length > 0}
              pending={active.summaryPending}
            />
          </div>
        )}
      </div>
    )
  } catch (err) {
    if (!isMissingVoiceSchema(err)) throw err
    body = (
      <Card>
        <p className="text-sm text-quiet">Databáze ještě nemá tabulky schůzek. Až proběhne migrace 139, uvidíte tady přepisy schůzek.</p>
      </Card>
    )
  }

  return (
    <PageShell width="wide">
      <PageHeader
        title="Schůzky"
        subtitle="Nahrané online schůzky s klienty: přepis, shrnutí a odeslání shrnutí klientovi."
        subtitleFont="sans"
      />
      {body}
    </PageShell>
  )
}
