import type { Metadata } from 'next'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card } from '@/components/admin/card'
import { VoiceMeetingDetail, VoiceMeetingsList } from '@/components/admin/voice/meetings'
import { isMissingVoiceSchema } from '@/lib/admin/voice/devices'
import { listMeetings, loadMeeting, type MeetingDetail } from '@/lib/admin/voice/meetings'
import { loadSummaryForMeeting, portalProjectsForContact } from '@/lib/admin/client-summary/store'
import type { PortalState } from '@/components/admin/voice/meeting-summary-editor'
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

/**
 * Klientský prostor kontaktu schůzky (KP21): zakázky, kam jde shrnutí poslat,
 * a shrnutí, které už do prostoru odešlo. Bez migrace 152 nebo bez zakázky
 * v prostoru `null`, sekce se pak neukáže.
 */
async function loadPortal(meeting: MeetingDetail): Promise<PortalState | null> {
  if (!meeting.contactId) return null
  const [projects, existing] = await Promise.all([
    portalProjectsForContact(meeting.contactId).catch(() => []),
    loadSummaryForMeeting(meeting.id).catch(() => null),
  ])
  if (projects.length === 0 && !existing) return null
  return {
    projects,
    existing: existing
      ? {
          id: existing.id,
          projectId: existing.projectId,
          projectName: existing.projectName,
          status: existing.status,
          sendAt: existing.sendAt,
          sentAt: existing.sentAt,
          hasMessage: existing.hasMessage,
          emailsSent: existing.emailsSent,
          recipients: existing.recipients,
          itemCount: existing.itemCount,
          sendError: existing.sendError,
        }
      : null,
  }
}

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
            <VoiceMeetingDetail meeting={active} aiReady={isAiConfigured()} portal={await loadPortal(active)} />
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
