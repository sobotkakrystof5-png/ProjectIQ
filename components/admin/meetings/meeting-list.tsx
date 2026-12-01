'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Mic, Video } from 'lucide-react'
import type { MeetingListItem } from '@/lib/admin/meetings'
import { attendanceMarkOf, ATTENDANCE_MARK_LABELS, type AttendanceMark } from '@/lib/admin/attendance-mark'
import { Badge } from '@/components/ui/badge'
import { MeetingPanelDialog, meetingWhen, recordingHref } from './meeting-panel'

/**
 * Řádky schůzek (R-177, SC03): Schůzky › Nadcházející a Proběhlé, karta
 * Schůzky u kontaktu. Klik na řádek otevře tentýž panel jako v kalendáři.
 */

function guestNames(m: MeetingListItem): string {
  const names = m.guests.map((g) => g.name?.trim() || g.email || g.phone).filter(Boolean) as string[]
  if (names.length === 0) return m.contactName ?? 'Bez hosta'
  if (names.length <= 2) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} a ${names.length - 2} další`
}

/** Nejdůležitější stav účasti za všechny hosty: jiný termín > nepotvrdil > potvrdil. */
function attendanceSummary(m: MeetingListItem, now: Date): AttendanceMark | null {
  const marks = m.guests
    .map((g) => attendanceMarkOf({ attendance: g.attendance, inviteStatus: g.inviteStatus, endsAt: m.endsAt }, now))
    .filter((x): x is AttendanceMark => x !== null)
  if (marks.includes('reschedule')) return 'reschedule'
  if (marks.includes('unconfirmed')) return 'unconfirmed'
  if (marks.length > 0 && marks.every((x) => x === 'confirmed')) return 'confirmed'
  return null
}

const MARK_VARIANT: Record<AttendanceMark, 'confirmed' | 'signal' | 'neutral'> = {
  confirmed: 'confirmed',
  reschedule: 'signal',
  unconfirmed: 'neutral',
}

function MeetingRow({ meeting, past, onOpen }: { meeting: MeetingListItem; past: boolean; onOpen: () => void }) {
  const mark = past ? null : attendanceSummary(meeting, new Date())
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center rounded-chip px-2 text-left transition-colors hover:bg-navy-50"
      >
        <span className="font-num text-xs text-quiet">{meetingWhen(meeting.startsAt, meeting.endsAt)}</span>
        <span className="w-full truncate text-sm font-semibold text-ink">{meeting.title}</span>
        <span className="w-full truncate text-xs text-quiet">
          {guestNames(meeting)}
          {meeting.consultation ? ' · konzultace' : ''}
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-2 pl-2">
        {mark && <Badge variant={MARK_VARIANT[mark]}>{ATTENDANCE_MARK_LABELS[mark]}</Badge>}
        {past ? (
          meeting.recordings[0] ? (
            <Link
              href={recordingHref(meeting.recordings[0].id)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-navy-700 hover:bg-navy-50"
            >
              <Mic size={15} strokeWidth={1.5} aria-hidden="true" />
              {meeting.recordings[0].hasSummary ? 'Shrnutí' : 'Nahrávka'}
            </Link>
          ) : (
            <span className="text-xs text-quiet">Bez nahrávky</span>
          )
        ) : (
          <a
            href={meeting.meetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-input px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
          >
            <Video size={15} strokeWidth={1.5} aria-hidden="true" />
            Připojit se
          </a>
        )}
      </div>
    </li>
  )
}

export type MeetingGroup = { label: string; meetings: MeetingListItem[] }

export function MeetingGroups({
  groups,
  past = false,
  empty,
}: {
  groups: MeetingGroup[]
  past?: boolean
  empty: React.ReactNode
}) {
  const router = useRouter()
  const [open, setOpen] = useState<MeetingListItem | null>(null)
  const visible = groups.filter((g) => g.meetings.length > 0)
  if (visible.length === 0) return <>{empty}</>
  return (
    <div className="flex flex-col gap-5">
      {visible.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <h3 className="mb-1 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">{g.label}</h3>
          <ul className="divide-y divide-navy-100">
            {g.meetings.map((m) => (
              <MeetingRow
                key={m.id}
                meeting={m}
                past={past || new Date(m.endsAt).getTime() <= Date.now()}
                onOpen={() => setOpen(m)}
              />
            ))}
          </ul>
        </section>
      ))}
      {open && (
        <MeetingPanelDialog
          eventId={open.id}
          title={open.title}
          open
          onOpenChange={(o) => {
            if (!o) setOpen(null)
          }}
          onChanged={() => router.refresh()}
        />
      )}
    </div>
  )
}
