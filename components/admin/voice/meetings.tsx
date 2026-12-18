import Link from 'next/link'
import { Loader2, Mic } from 'lucide-react'
import { Card, CardHead } from '@/components/admin/card'
import { EmptyState } from '@/components/ws/brand'
import type { MeetingDetail, MeetingListItem } from '@/lib/admin/voice/meetings'
import { formatOffset } from '@/lib/admin/voice/meeting-transcript'
import { MIN_AUTO_SUMMARY_WORDS } from '@/lib/admin/voice/meeting-share'
import { formatDateTime } from '@/lib/utils'
import { MeetingActions, MeetingContact, MeetingCopyButton, MeetingSummarizeButton } from './meeting-controls'
import { MeetingSummaryEditor, type PortalState } from './meeting-summary-editor'
import { MeetingAutoRefresh } from './auto-refresh'
import { MeetingAnalysisCard } from './meeting-analysis'
import { buildMeetingAnalysisPrompt } from '@/lib/admin/voice/meeting-analysis-prompt'

/**
 * ZakazIQ Voice — schůzky (R-151): seznam a detail v adminu. Text přepisu
 * a shrnutí se vykresluje jen jako text (React escapuje), nikdy jako HTML.
 */

export const MEETINGS_PATH = '/dashboard/schuzky'

export function durationText(ms: number | null): string {
  if (ms === null) return 'probíhá'
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

export function VoiceMeetingsList({
  meetings,
  activeId,
  title,
  action = null,
}: {
  meetings: MeetingListItem[]
  activeId: string | null
  /** Nadpis karty (Schůzky › Proběhlé: „Nahrávky bez schůzky"). */
  title?: string
  /** Pod nadpisem (Přiřadit ke schůzkám z kalendáře, R-196). */
  action?: React.ReactNode
}) {
  if (!meetings.length) {
    return (
      <EmptyState
        title="Zatím žádná schůzka"
        description="Na Macu v liště ZakazIQ Voice zvolte Začít schůzku. Nahraje se váš mikrofon i zvuk hovoru, přepis se objeví tady a zůstane, dokud ho nesmažete."
      />
    )
  }
  return (
    <Card className="self-start p-0">
      {title && <h2 className="border-b border-navy-100 px-4 py-3 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">{title}</h2>}
      {action}
      <ul className="divide-y divide-navy-100">
        {meetings.map((m) => (
          <li key={m.id}>
            <Link
              href={`${MEETINGS_PATH}?pohled=probehle&schuzka=${m.id}`}
              aria-current={m.id === activeId ? 'page' : undefined}
              className={`flex min-h-14 flex-col gap-0.5 px-4 py-3 hover:bg-navy-50 ${m.id === activeId ? 'bg-navy-50' : ''}`}
            >
              <span className="text-sm font-semibold text-ink">{m.title ?? 'Schůzka bez názvu'}</span>
              <span className="text-xs text-quiet">
                {formatDateTime(m.startedAt)} · {durationText(m.durationMs)}
                {m.contactName ? ` · ${m.contactName}` : ''}
                {m.hasSummary ? ' · shrnuto' : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function VoiceMeetingDetail({
  meeting,
  aiReady,
  portal = null,
  meetingSlot = null,
}: {
  meeting: MeetingDetail
  aiReady: boolean
  /** Schůzka, ke které nahrávka patří, nebo Přiřadit ke schůzce (R-177, SC03). */
  meetingSlot?: React.ReactNode
  /** Klientský prostor kontaktu (KP21): zakázky a dřív odeslané shrnutí. */
  portal?: PortalState | null
}) {
  const s = meeting.summary
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-ink">{meeting.title ?? 'Schůzka bez názvu'}</h2>
              <p className="text-sm text-quiet">
                {formatDateTime(meeting.startedAt)} · {durationText(meeting.durationMs)}
                {meeting.appName ? ` · ${meeting.appName}` : ''} · {meeting.words} slov
              </p>
            </div>
            <MeetingActions id={meeting.id} title={meeting.title} />
          </div>
          {meetingSlot}
          <MeetingContact id={meeting.id} contactId={meeting.contactId} contactName={meeting.contactName} />
          {meeting.status === 'recording' && (
            <p className="text-sm text-quiet">Schůzka ještě běží, nebo se Mac neozval s koncem. Přepis přibývá průběžně.</p>
          )}
          {meeting.failedTurns > 0 && (
            <p className="text-sm text-quiet">
              {meeting.failedTurns} promluv se zatím nepodařilo přepsat. Mac je zkusí poslat znovu.
            </p>
          )}
        </div>
      </Card>

      <Card>
        <CardHead title="Shrnutí pro klienta" hint="Jedno shrnutí: upravíte ho tady a pošlete e-mailem, přes WhatsApp nebo do klientského prostoru." />
        {meeting.blocks.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            <MeetingSummarizeButton id={meeting.id} again={s !== null} disabled={!aiReady} />
            {meeting.summaryText && <MeetingCopyButton text={meeting.summaryText} label="Zkopírovat shrnutí" />}
          </div>
        )}
        {meeting.summaryPending && (
          <div role="status" className="mb-4 flex items-center gap-2 rounded-box bg-navy-50 px-3 py-2 text-sm text-ink">
            <Loader2 size={15} className="animate-spin text-navy-700" aria-hidden="true" />
            Shrnutí a zprávu pro klienta připravuji z přepisu. Za chvilku se tu objeví samo.
            <MeetingAutoRefresh />
          </div>
        )}
        {s && meeting.share ? (
          <MeetingSummaryEditor
            key={`${meeting.id}-${meeting.summaryAt ?? ''}`}
            meetingId={meeting.id}
            summary={s}
            defaultSubject={meeting.share.subject}
            contactName={meeting.contactName}
            contactEmail={meeting.contactEmail}
            contactPhone={meeting.contactPhone}
            shares={meeting.shares}
            portal={portal}
          />
        ) : meeting.summaryPending ? null : meeting.status === 'done' && meeting.words < MIN_AUTO_SUMMARY_WORDS ? (
          <p className="text-sm text-quiet">
            Přepis má jen {meeting.words} slov, schůzka se nejspíš nenahrála celá. Shrnutí z něj udělat nejde. Podívejte se na
            Mac do záložky Schůzky na Kontrolu obou stran.
          </p>
        ) : (
          <p className="text-sm text-quiet">
            {aiReady
              ? 'Shrnutí udělá AI z přepisu: o čem schůzka byla, na čem jste se domluvili a kdo co udělá. Stojí pár korun.'
              : 'AI není nastavená (chybí ANTHROPIC_API_KEY).'}
          </p>
        )}
      </Card>

      {meeting.analysis && (
        <MeetingAnalysisCard
          view={meeting.analysis}
          otherLabel={meeting.contactName?.trim() || 'Klient'}
          prompt={
            meeting.blocks.length > 0
              ? buildMeetingAnalysisPrompt({
                  title: meeting.title,
                  startedAt: formatDateTime(meeting.startedAt),
                  contactName: meeting.contactName,
                  transcript: meeting.transcript,
                  view: meeting.analysis,
                })
              : null
          }
        />
      )}

      <Card>
        <CardHead title="Přepis" />
        {meeting.blocks.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            <MeetingCopyButton text={meeting.transcript} label="Zkopírovat přepis" />
          </div>
        )}
        {meeting.blocks.length === 0 ? (
          <p className="text-sm text-quiet">Zatím tu nic není. Přepis se skládá z promluv, které Mac posílá během schůzky.</p>
        ) : (
          <ol className="flex flex-col gap-4">
            {meeting.blocks.map((b, i) => (
              <li key={`${b.startMs}-${i}`} className="flex gap-3">
                <span className="w-14 shrink-0 pt-0.5 font-num text-xs text-quiet">{formatOffset(b.startMs)}</span>
                <div className="min-w-0">
                  <p className={`text-xs font-semibold ${b.speaker === 'me' ? 'text-navy-700' : 'text-ink'}`}>
                    {b.speaker === 'me' ? <Mic size={12} strokeWidth={1.5} aria-hidden="true" className="mr-1 inline" /> : null}
                    {b.label}
                  </p>
                  <p className="whitespace-pre-line text-sm text-ink">{b.text}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  )
}
