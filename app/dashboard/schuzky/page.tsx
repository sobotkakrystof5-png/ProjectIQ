import type { Metadata } from 'next'
import Link from 'next/link'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card } from '@/components/admin/card'
import { EmptyState } from '@/components/ws/brand'
import { SmartCalendar } from '@/components/SmartCalendar'
import { VoiceMeetingDetail, VoiceMeetingsList } from '@/components/admin/voice/meetings'
import { MeetingButton } from '@/components/admin/meetings/meeting-button'
import { MeetingGroups } from '@/components/admin/meetings/meeting-list'
import { LinkRecordingsButton, RecordingMeetingLink } from '@/components/admin/meetings/recording-meeting'
import { isMissingVoiceSchema } from '@/lib/admin/voice/devices'
import { listMeetings as listRecordings, loadMeeting, type MeetingDetail, type MeetingListItem as RecordingItem } from '@/lib/admin/voice/meetings'
import { linkableRecordingsCount, listMeetings, meetingOfRecording, recordingsWithoutMeeting, voiceLinkAvailable } from '@/lib/admin/meetings'
import { groupUpcoming } from '@/lib/admin/meetings/group'
import { loadSummaryForMeeting, portalProjectsForContact } from '@/lib/admin/client-summary/store'
import type { PortalState } from '@/components/admin/voice/meeting-summary-editor'
import { loadCalendarWindow } from '@/lib/admin/calendar'
import { windowFor } from '@/lib/admin/calendar-window'
import { addIsoDays, getPragueTodayISO, pragueWallClockToISO } from '@/lib/prague-time'
import { isAiConfigured } from '@/lib/ai/models'
import { requireAdminPage } from '@/lib/auth'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Schůzky' }
export const dynamic = 'force-dynamic'

/**
 * Schůzky (R-177, SC03): tři pohledy v URL `?pohled=`.
 *  - **Nadcházející** — schůzky s Meetem po dnech (Dnes, Tento týden, Později).
 *  - **Kalendář** — `SmartCalendar` jen se schůzkami; data i akce jsou tytéž
 *    jako v hlavním kalendáři, změna je vidět v obou.
 *  - **Proběhlé** — schůzky s nahrávkou a shrnutím z Voice (R-151, R-170)
 *    a nahrávky, které ke schůzce ještě nepatří.
 * Starý odkaz `?schuzka=<nahrávka>` vede do Proběhlých.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type View = 'nadchazejici' | 'kalendar' | 'probehle'
const VIEWS: { id: View; label: string }[] = [
  { id: 'nadchazejici', label: 'Nadcházející' },
  { id: 'kalendar', label: 'Kalendář' },
  { id: 'probehle', label: 'Proběhlé' },
]

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)

/** Začátek pražského dne jako okamžik. */
function dayStart(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return pragueWallClockToISO(y, m, d, 0, 0)
}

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

function ViewTabs({ active }: { active: View }) {
  return (
    <nav aria-label="Pohled na schůzky" className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-navy-50 p-1">
      {VIEWS.map((v) => (
        <Link
          key={v.id}
          href={`/dashboard/schuzky?pohled=${v.id}`}
          aria-current={v.id === active ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition-colors',
            v.id === active ? 'bg-navy-700 text-white' : 'text-navy-900 hover:bg-navy-100',
          )}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  )
}

async function UpcomingView({ today }: { today: string }) {
  const meetings = await listMeetings({ from: dayStart(today), to: dayStart(addIsoDays(today, 120)) })
  return (
    <Card>
      <MeetingGroups
        groups={groupUpcoming(meetings, today)}
        empty={
          <EmptyState
            title="Žádná schůzka v plánu"
            description="Schůzku s odkazem na Google Meet domluvíte tlačítkem Nová schůzka. Každý přidaný kontakt dostane pozvánku a odkaz na potvrzení účasti."
          />
        }
      />
    </Card>
  )
}

async function CalendarView({ today }: { today: string }) {
  const range = windowFor(today)
  const data = await loadCalendarWindow(range)
  return <SmartCalendar initial={data} initialRange={range} today={today} defaultView="week" meetingsOnly />
}

async function PastView({ today, selected }: { today: string; selected: string | null }) {
  const pastPromise = listMeetings({
    from: dayStart(addIsoDays(today, -365)),
    to: new Date().toISOString(),
    order: 'desc',
    limit: 100,
  })

  let recordings: RecordingItem[] = []
  let loose: RecordingItem[] = []
  let detail: MeetingDetail | null = null
  let linkable = 0
  let voiceReady = true
  // Bez migrace 162 nahrávky ke schůzkám přiřadit nejde: ukážou se všechny.
  const linkReady = await voiceLinkAvailable().catch(() => false)
  try {
    const [all, without, chosen, canLink] = await Promise.all([
      listRecordings(null),
      linkReady ? recordingsWithoutMeeting(100) : Promise.resolve(null),
      selected ? loadMeeting(selected, null, { withAnalysis: true }) : Promise.resolve(null),
      linkReady ? linkableRecordingsCount() : Promise.resolve(0),
    ])
    recordings = all
    linkable = canLink
    const looseIds = without ? new Set(without.map((r) => r.id)) : null
    loose = looseIds ? all.filter((r) => looseIds.has(r.id)) : all
    detail = chosen ?? (all[0] ? await loadMeeting(all[0].id, null, { withAnalysis: true }) : null)
  } catch (err) {
    if (!isMissingVoiceSchema(err)) throw err
    voiceReady = false
  }
  const past = (await pastPromise).filter((m) => new Date(m.endsAt).getTime() <= Date.now())
  const [portal, linked] = detail ? await Promise.all([loadPortal(detail), meetingOfRecording(detail.id)]) : [null, null]

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card>
          <MeetingGroups
            past
            groups={[{ label: 'Proběhlé schůzky', meetings: past }]}
            empty={<p className="text-sm text-quiet">Za poslední rok tu žádná schůzka s Google Meet není.</p>}
          />
        </Card>
        {voiceReady && (loose.length > 0 || recordings.length === 0) && (
          <VoiceMeetingsList
            meetings={loose}
            activeId={detail?.id ?? null}
            title={linkReady ? 'Nahrávky bez schůzky' : 'Nahrávky'}
            action={linkable > 0 ? <LinkRecordingsButton count={linkable} /> : null}
          />
        )}
      </div>
      {!voiceReady ? (
        <Card>
          <p className="text-sm text-quiet">Databáze ještě nemá tabulky nahrávek. Až proběhne migrace 139, uvidíte tady přepisy schůzek.</p>
        </Card>
      ) : detail ? (
        <VoiceMeetingDetail
          meeting={detail}
          aiReady={isAiConfigured()}
          portal={portal}
          meetingSlot={linkReady ? <RecordingMeetingLink voiceId={detail.id} meeting={linked} /> : null}
        />
      ) : null}
    </div>
  )
}

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  const params = await searchParams
  const raw = one(params.schuzka)
  const selected = raw && UUID_RE.test(raw) ? raw : null
  const asked = one(params.pohled)
  const view: View = VIEWS.some((v) => v.id === asked) ? (asked as View) : selected ? 'probehle' : 'nadchazejici'
  const today = getPragueTodayISO()

  return (
    <PageShell width="wide">
      <PageHeader
        title="Schůzky"
        subtitle="Schůzky s Google Meet: co je v plánu, kalendář a proběhlé s nahrávkou a shrnutím."
        subtitleFont="sans"
        // V Kalendáři má „Nová schůzka" vlastní tlačítko v liště, dvě hlavní akce by tu byly navíc.
        action={view === 'kalendar' ? undefined : <MeetingButton context={{ kind: 'schuzky' }} variant="primary" label="Nová schůzka" />}
      />
      <ViewTabs active={view} />
      {view === 'nadchazejici' && <UpcomingView today={today} />}
      {view === 'kalendar' && <CalendarView today={today} />}
      {view === 'probehle' && <PastView today={today} selected={selected} />}
    </PageShell>
  )
}
