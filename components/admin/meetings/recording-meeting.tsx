'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarCheck, Link2, Loader2, Unlink } from 'lucide-react'
import { assignRecordingToMeeting, recordingSuggestions } from '@/app/meeting-actions'
import type { RecordingMeeting } from '@/lib/admin/meetings'
import { toast } from '@/components/ui/toast'
import { MeetingPanelButton } from './meeting-panel'

/**
 * Nahrávka Voice a její schůzka (R-177, D-S7, SC03). U přiřazené ukáže
 * schůzku s detailem a Odpojit; u nepřiřazené Přiřadit ke schůzce s návrhy
 * schůzek, které začaly do tří hodin od nahrávky.
 */

function when(iso: string): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))
}

const pillCls =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full border border-input px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50 disabled:opacity-50'

export function RecordingMeetingLink({ voiceId, meeting }: { voiceId: string; meeting: RecordingMeeting | null }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [options, setOptions] = useState<RecordingMeeting[] | null>(null)

  async function assign(eventId: string | null, previous: string | null) {
    setBusy(true)
    try {
      const result = await assignRecordingToMeeting(voiceId, eventId)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setOptions(null)
      router.refresh()
      toast.success(eventId ? 'Nahrávka je u schůzky.' : 'Nahrávka už u schůzky není.', {
        undo: async () => {
          const back = await assignRecordingToMeeting(voiceId, previous)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    } catch {
      toast.error('Nepodařilo se to uložit. Zkuste to prosím znovu.')
    } finally {
      setBusy(false)
    }
  }

  async function loadOptions() {
    setBusy(true)
    try {
      setOptions(await recordingSuggestions(voiceId))
    } catch {
      setOptions([])
    } finally {
      setBusy(false)
    }
  }

  if (meeting) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-chip bg-navy-50 px-3 py-2">
        <CalendarCheck size={16} strokeWidth={1.5} className="text-navy-700" aria-hidden="true" />
        <span className="min-w-[12rem] flex-1 text-sm text-ink">
          Schůzka <span className="font-medium">{meeting.title}</span> · <span className="font-num">{when(meeting.startsAt)}</span>
        </span>
        <MeetingPanelButton eventId={meeting.eventId} title={meeting.title} onChanged={() => router.refresh()} />
        <button type="button" onClick={() => assign(null, meeting.eventId)} disabled={busy} className={pillCls}>
          <Unlink size={14} strokeWidth={1.5} aria-hidden="true" />
          Odpojit
        </button>
      </div>
    )
  }

  if (options === null) {
    return (
      <button type="button" onClick={loadOptions} disabled={busy} className={`${pillCls} self-start`}>
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Link2 size={14} strokeWidth={1.5} aria-hidden="true" />}
        Přiřadit ke schůzce
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-chip border border-navy-100 p-3">
      {options.length === 0 ? (
        <p className="text-sm text-quiet">Kolem času nahrávky žádná schůzka s Google Meet není. Nahrávka zůstane bez schůzky.</p>
      ) : (
        <>
          <p className="text-sm text-ink">Ke které schůzce nahrávka patří?</p>
          <ul className="flex flex-col gap-1">
            {options.map((o) => (
              <li key={o.eventId}>
                <button
                  type="button"
                  onClick={() => assign(o.eventId, null)}
                  disabled={busy}
                  className="flex min-h-11 w-full flex-col items-start justify-center rounded-chip px-3 text-left transition-colors hover:bg-navy-50 disabled:opacity-50"
                >
                  <span className="text-sm font-medium text-ink">{o.title}</span>
                  <span className="font-num text-xs text-quiet">{when(o.startsAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" onClick={() => setOptions(null)} className="inline-flex min-h-11 items-center self-start px-1 text-sm font-medium text-quiet hover:text-ink">
        Zavřít
      </button>
    </div>
  )
}
