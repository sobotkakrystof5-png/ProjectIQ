'use client'

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { AnimatePresence, m } from 'framer-motion'
import {
  ChevronLeft, ChevronRight, Plus, ExternalLink,
  CalendarDays, Phone, Monitor, Video, MessageSquare,
  CalendarPlus, Lock, Trash2, Clock, Flag, Pencil,
  Building2, User, Users, Mail, MessageCircle, Coins, CalendarClock, Repeat, Check, CheckCheck, MailX, UserCheck, CircleHelp,
} from 'lucide-react'
import {
  ATTENDANCE_MARK_LABELS, attendanceMarkOf, attendanceNote, type AttendanceMark,
} from '@/lib/admin/attendance-mark'
import {
  deleteCalendarEvent, restoreCalendarEvent, deleteClientAvailability, restoreClientAvailability,
} from '@/app/calendar-actions'
import { getMeetingStatus, resendMeetingInvite } from '@/app/meeting-actions'
import type { MeetingStatus, ReminderRow } from '@/lib/admin/meeting-reminders'
import {
  INVITE_MARK_LABELS, inviteMarkOf, inviteNeedsResend, summarizeInviteMarks, type InviteMark, type InviteSummary,
} from '@/lib/admin/invite-mark'
import { toast } from '@/components/ui/toast'
import {
  APPOINTMENT_TYPES, APPOINTMENT_TYPE_LABELS, CHANNEL_LABELS, LEAD_ACTION_TYPE_LABELS, LEAD_STATUS_LABELS,
  type AppointmentType, type ConsultationChannel, type CalendarEventType, type LeadActionType, type LeadStatus,
} from '@/lib/types'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { EditableEvent } from './AdminEventModal'
import { MeetingReschedule } from '@/components/admin/meeting-reschedule'
import { MeetingDialog } from '@/components/admin/meetings/meeting-dialog-lazy'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Toolbar } from '@/components/ws/app/toolbar'
import { LEAD_STATUS_TONE, toneVariant } from '@/lib/admin-status'
import { cn } from '@/lib/utils'
import { staffAccent, staffTint } from '@/lib/ws/staff-colors'
import { ContactActions } from '@/components/admin/contact-actions'
import { mailtoHref } from '@/lib/contacts/href'
import {
  addIsoDays, getDaysInMonth, getMonthStartOffset, isoWeekday,
  pragueDayOf, pragueMinutesOf, pragueWallClockToISO, toMondayFirst,
} from '@/lib/prague-time'
import { loadCalendarMonth } from '@/app/calendar-actions'
import { layoutLanes, type Lane } from '@/lib/admin/calendar-lanes'
import type {
  CalendarData, RawAvailability, RawCalendarEvent, RawConsultation, RawDeadline, RawLead,
} from '@/lib/admin/calendar'
import {
  covers, mergeRanges, neighbourAnchor, startOfMonthIso, startOfWeekIso, viewRange,
  type CalendarView, type DayRange,
} from '@/lib/admin/calendar-window'

// Okna se stahují, až je někdo otevře (R-224): kalendář je i na Dnes a v Hovorech.
const AdminEventModal = dynamic(() => import('./AdminEventModal').then((mod) => mod.AdminEventModal), { ssr: false })
const MeetingPanel = dynamic(() => import('@/components/admin/meetings/meeting-panel').then((mod) => mod.MeetingPanel), { ssr: false })

// Tvary dat ze serveru žijí v `lib/admin/calendar.ts` — ten je čte z databáze
// a importuje je i server action pro dotažení dalšího období (AD08).

// ─── Unified event type ───────────────────────────────────────────────────────

type EventKind = 'consultation' | 'deadline' | 'manual' | 'block' | 'call'

interface UnifiedEvent {
  id: string
  kind: EventKind
  startsAt: Date
  endsAt: Date
  /**
   * Pražský kalendářní den a minuty od midnight. Mřížka se kreslí **jen**
   * z nich: `getHours()` čte zónu prohlížeče a zahazuje minuty, takže
   * událost v 10:15 se dřív nakreslila na linku 10:00 (AD08).
   */
  day: string
  startMin: number
  endMin: number
  allDay: boolean
  label: string
  sublabel: string
  channel?: ConsultationChannel
  meta: {
    projectId?: string
    meetingLink?: string | null
    /** Stav e-mailu s odkazem na schůzku (R-112). */
    inviteNote?: string | null
    /** Pozvánka neodešla nebo nedorazila: tlačítko „Poslat znovu" a červený text. */
    inviteResend?: boolean
    /** Značka pozvánky v mřížce: dostal klient pozvánku? */
    invite?: InviteMark | null
    /** Odpověď klienta na stránce schůzky (Z7): potvrdil, chce jiný termín, nepotvrdil. */
    attendance?: AttendanceMark | null
    attendanceText?: string | null
    /** Co klient napsal k jinému termínu. Jen text. */
    attendanceMessage?: string | null
    clientWish?: string
    clientEmail?: string | null
    description?: string | null
    clientName?: string
    /**
     * Druh ruční události (R-197): osobní schůzka, online schůzka, telefonát.
     * Starší událost bez druhu je osobní, se schůzkou přes Meet online.
     */
    appointmentType?: AppointmentType | null
    // kontakt z Hovorů — jen u kind === 'call'
    lead?: {
      id: string
      companyName: string
      contactName: string | null
      phone: string | null
      email: string | null
      status: LeadStatus
      estimatedValue: number | null
      notes: string | null
    }
    /**
     * Kontakt u ručně zapsané události — zrcadlený lead z migrace 051.
     * Je tu jen tehdy, když má telefon nebo e-mail; jinak by detail nabízel
     * akce, které nemají kam vést.
     */
    contact?: {
      name: string | null
      phone: string | null
      email: string | null
    }
    /** Kontakt pro formulář úpravy — i když je z něj vyplněné jen jméno. */
    contactDraft?: {
      name: string | null
      phone: string | null
      email: string | null
    }
    /** Pro klienta v prostoru (KP22): zakázka, „Vidí klient" a text pro klienta. */
    forClient?: {
      projectId: string | null
      visible: boolean
      title: string | null
      note: string | null
    }
    /**
     * Zrcadlová událost konzultace z klientského prostoru (SC04): přes ni ji
     * admin posune a zruší. Jen u `kind === 'consultation'`.
     */
    eventId?: string
    /**
     * Schůzku vede člověk z týmu ze svého Google účtu (TM08): v kalendáři jen
     * ke čtení, posunout a zrušit ji může jen on.
     */
    teamMember?: string
    /** Schůzka s Google Meet (R-114, R-121): kam jdou připomínky. */
    meeting?: {
      inviteStatus: string | null
      inviteTo: string | null
      phone: string | null
      remindersOn: boolean
    }
  }
}

// ─── Colour system ────────────────────────────────────────────────────────────

/**
 * Barva události (AD17). Druh události ani kanál konzultace nejsou stav, jen
 * kategorie — a kategorie se podle R-091 nebarví vlastní paletou. Dílky mají
 * přesně na tohle tóny termínů `--staff-1…5` (DESIGN.md → Colors: „rozlišují
 * vlastníky termínů, nikdy nenesou naléhavost ani chybu"). Devět vlastních
 * odstínů od zelené po fialovou tím mizí.
 *
 * Barva se vkládá stylem, ne třídou: tokeny jsou CSS proměnné a plocha je
 * jejich nádech přes `color-mix`.
 */
/**
 * Schůzka přes Google Meet je vždy fialová (`--staff-3`, R-140): ruční událost
 * s odkazem na Meet i konzultace přes Meet. Od R-197 i online schůzka bez Meetu
 * (je to totéž, jen s cizím odkazem). Fialovou proto nemá nic jiného.
 */
const MEETING_TONE = 2

const CHANNEL_TONE: Record<ConsultationChannel, number> = {
  whatsapp: 1,
  teams: 3,
  meet: MEETING_TONE,
  phone: 0,
  other: 4,
}

const KIND_TONE: Partial<Record<EventKind, number>> = {
  consultation: 0,
  deadline: 3,
  manual: 4,
  block: 0,
  call: 1,
}

export type EventStyle = {
  /** Plná barva: proužek, tečka, zvýraznění. */
  dot: React.CSSProperties
  /** Plocha bloku: nádech barvy, tenký okraj, text v barvě. */
  pill: React.CSSProperties
}

function eventTone(ev: UnifiedEvent): number {
  if (ev.kind === 'consultation' && ev.channel) return CHANNEL_TONE[ev.channel]
  // Telefonát má barvu hovorů z Hovorů — je to totéž „jen zavolat" (R-197).
  if (ev.kind === 'manual' && ev.meta.appointmentType === 'call') return KIND_TONE.call ?? 0
  if (ev.kind === 'manual' && (ev.meta.meeting || ev.meta.meetingLink || ev.meta.appointmentType === 'online')) return MEETING_TONE
  return KIND_TONE[ev.kind] ?? 0
}

function getEventStyle(ev: UnifiedEvent): EventStyle {
  const tone = eventTone(ev)
  const accent = staffAccent(null, tone)
  // Blokace je soukromá nedostupnost, ne něco, na co se kouká — proto tiše.
  if (ev.kind === 'block') {
    return {
      dot: { backgroundColor: 'rgb(var(--navy-300))' },
      pill: { backgroundColor: 'rgb(var(--navy-50))', borderColor: 'rgb(var(--navy-200))', color: 'rgb(var(--quiet))' },
    }
  }
  return {
    dot: { backgroundColor: accent },
    pill: {
      backgroundColor: staffTint(accent),
      borderColor: `color-mix(in srgb, ${accent} 35%, transparent)`,
      color: accent,
    },
  }
}

/** Ikona druhu ruční události (R-197); blokace a starší událost bez druhu nic. */
function AppointmentIcon({ type, size = 10 }: { type?: AppointmentType | null; size?: number }) {
  if (type === 'call') return <Phone size={size} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
  if (type === 'online') return <Video size={size} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
  if (type === 'meeting') return <Users size={size} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
  return null
}

/** Druh z databáze; neznámá hodnota se nepočítá. Schůzka s Meetem je online. */
function appointmentTypeOf(e: RawCalendarEvent): AppointmentType | null {
  if (e.event_type === 'block') return null
  const raw = e.appointment_type ?? null
  if (raw && (APPOINTMENT_TYPES as readonly string[]).includes(raw)) return raw as AppointmentType
  return e.meet_url ? 'online' : null
}

/** U telefonátu se chybějící pozvánka nehlásí; odeslaná zůstane vidět. */
function callInvite(mark: InviteMark | null): { invite: InviteMark | null; inviteResend: boolean } {
  const invite = mark === 'missing' ? null : mark
  return { invite, inviteResend: inviteNeedsResend(invite) }
}

/**
 * Sloupec bloku v mřížce dne (R-197): souběžné termíny stojí vedle sebe.
 * `inset` je místo, které mřížka nechává vlevo a vpravo (popisky hodin).
 */
function laneStyle(lane: Lane | undefined, inset: { left: string; right: string }): React.CSSProperties {
  const lanes = lane?.lanes ?? 1
  const index = lane?.lane ?? 0
  const area = `(100% - ${inset.left} - ${inset.right})`
  return {
    left: `calc(${inset.left} + ${area} * ${index} / ${lanes})`,
    width: `calc(${area} / ${lanes} - ${lanes > 1 ? 2 : 0}px)`,
  }
}

function ChannelIcon({ channel }: { channel: ConsultationChannel }) {
  const size = 12
  const sw = 1.5
  if (channel === 'whatsapp') return <MessageSquare size={size} strokeWidth={sw} />
  if (channel === 'teams')    return <Monitor size={size} strokeWidth={sw} />
  if (channel === 'meet')     return <Video size={size} strokeWidth={sw} />
  return <Phone size={size} strokeWidth={sw} />
}

// ─── Data unification ─────────────────────────────────────────────────────────

/** Pražský den a rozsah minut jednoho okamžiku; konec přes midnight se zkrátí. */
function moment(start: Date, end: Date): Pick<UnifiedEvent, 'day' | 'startMin' | 'endMin'> {
  const day = pragueDayOf(start)
  const startMin = pragueMinutesOf(start)
  const endMin = pragueDayOf(end) === day ? pragueMinutesOf(end) : 24 * 60
  return { day, startMin, endMin: Math.max(endMin, startMin) }
}

/** Stav schůzky s Meetem z události: pozvánka, účast, kam jdou připomínky. */
function meetingMetaOf(e: RawCalendarEvent, now: Date) {
  // Schůzku týmu zve Google z účtu toho člověka (TM08): pozvánky, účast
  // a připomínky ZakazIQ se jí netýkají, zůstane jen odkaz na Meet.
  if (e.organizer_name) {
    return {
      meetingLink: e.meet_url ?? null,
      invite: null,
      inviteNote: null,
      inviteResend: false,
      attendance: null,
      attendanceText: null,
      attendanceMessage: null,
      meeting: undefined,
    } satisfies Partial<UnifiedEvent['meta']>
  }
  const invite = inviteMarkOf({
    eventType: e.event_type,
    meetUrl: e.meet_url ?? null,
    inviteStatus: e.invite_status ?? null,
    delivery: e.invite_delivery ?? null,
    contactEmail: e.contact_email,
    contactPhone: e.contact_phone,
    endsAt: e.ends_at,
  }, now)
  const attendance = attendanceMarkOf(
    { attendance: e.attendance ?? null, inviteStatus: e.invite_status ?? null, endsAt: e.ends_at },
    now,
  )
  return {
    meetingLink: e.meet_url ?? null,
    invite,
    inviteNote: inviteNote(e.invite_status ?? null, e.invite_sent_at ?? null, e.invite_to ?? null, {
      status: e.invite_delivery ?? null,
      at: e.invite_delivery_at ?? null,
      bounceType: e.invite_bounce_type ?? null,
    }),
    inviteResend: inviteNeedsResend(invite),
    attendance,
    attendanceText: attendance ? attendanceNote(attendance, e.attendance_at ?? null) : null,
    attendanceMessage: attendance === 'reschedule' ? (e.attendance_note ?? null) : null,
    meeting: e.meet_url
      ? {
          inviteStatus: e.invite_status ?? null,
          inviteTo: e.invite_to ?? null,
          phone: e.meeting_phone ?? null,
          remindersOn: e.reminders_on === 'true',
        }
      : undefined,
  } satisfies Partial<UnifiedEvent['meta']>
}

function buildUnified({ consultations, deadlines, events, leads }: CalendarData, now: Date = new Date()): UnifiedEvent[] {
  const result: UnifiedEvent[] = []

  for (const c of consultations) {
    const start = new Date(c.scheduled_at)
    const end = new Date(start.getTime() + (c.duration_minutes ?? 60) * 60 * 1000)
    result.push({
      id: c.id,
      kind: 'consultation',
      startsAt: start,
      endsAt: end,
      ...moment(start, end),
      allDay: false,
      label: c.client_name,
      // Z klientského prostoru i z odkazu /p jde rezervace z volna (KP14).
      sublabel: c.booked_via === 'prostor' ? `${CHANNEL_LABELS[c.channel]} · z prostoru` : CHANNEL_LABELS[c.channel],
      channel: c.channel,
      meta: {
        // Konzultace je schůzka (SC04): pozvánka, účast a připomínky z její události.
        ...(c.event ? meetingMetaOf(c.event, now) : {}),
        eventId: c.event?.id,
        projectId: c.project_id,
        meetingLink: c.meeting_link ?? c.event?.meet_url ?? null,
        clientWish: c.client_wish,
        clientEmail: c.client_email,
        clientName: c.client_name,
        inviteNote:
          c.meet_status === 'failed' ? 'Odkaz na Meet se nevytvořil. Pošlete klientovi odkaz sami.'
          : c.meet_status === 'pending' || c.meet_status === 'creating' ? 'Odkaz na Meet se právě vytváří.'
          : c.event ? meetingMetaOf(c.event, now).inviteNote
          : null,
      },
    })
  }

  for (const d of deadlines) {
    const [y, m, day] = d.deadline.split('-').map(Number)
    const start = new Date(y, m - 1, day, 0, 0, 0)
    const end   = new Date(y, m - 1, day, 23, 59, 59)
    result.push({
      id: `deadline-${d.id}`,
      kind: 'deadline',
      startsAt: start,
      endsAt: end,
      // Deadline je datum bez času — `d.deadline` je už pražský den.
      day: d.deadline,
      startMin: 0,
      endMin: 24 * 60,
      allDay: true,
      label: d.client_name,
      sublabel: 'Deadline',
      meta: { clientName: d.client_name, projectId: d.id },
    })
  }

  for (const e of events) {
    const start = new Date(e.starts_at)
    const end = new Date(e.ends_at)
    const appointmentType = appointmentTypeOf(e)
    const meetingMeta = meetingMetaOf(e, now)
    result.push({
      id: e.id,
      kind: e.event_type as EventKind,
      startsAt: start,
      endsAt: end,
      ...moment(start, end),
      allDay: false,
      label: e.title,
      sublabel: e.organizer_name
        ? `Schůzka týmu: ${e.organizer_name}`
        : e.event_type === 'block'
          ? 'Blokovaný čas'
          : appointmentType
            ? APPOINTMENT_TYPE_LABELS[appointmentType]
            : 'Událost',
      meta: {
        ...(e.organizer_name ? { teamMember: e.organizer_name } : {}),
        description: e.description,
        appointmentType,
        // Volat se dá jen tam, kde je na co. Blokace je soukromá
        // nedostupnost bez kontaktu, takže u ní kontakt nehledáme.
        contact:
          e.event_type !== 'block' && (e.contact_phone !== null || e.contact_email !== null)
            ? { name: e.contact_name, phone: e.contact_phone, email: e.contact_email }
            : undefined,
        // Do úpravy jen jméno člověka — název firmy (= název události) by se
        // při uložení zapsal jako jméno kontaktu.
        contactDraft: { name: e.contact_person ?? null, phone: e.contact_phone, email: e.contact_email },
        forClient:
          e.event_type === 'block'
            ? undefined
            : { projectId: e.project_id, visible: e.client_visible === 'true', title: e.client_title ?? null, note: e.client_note ?? null },
        // Schůzka s Google Meet (R-112): tlačítko „Připojit se" a stav e-mailu klientovi.
        ...meetingMeta,
        // Telefonát se jen zavolá — „Bez pozvánky" by u něj strašilo (R-197).
        ...(appointmentType === 'call' ? callInvite(meetingMeta.invite) : {}),
      },
    })
  }

  for (const lead of leads) {
    const start = new Date(lead.action_at)
    const end = new Date(start.getTime() + 60 * 60 * 1000)
    result.push({
      id: `lead-${lead.id}`,
      kind: 'call',
      startsAt: start,
      endsAt: end,
      ...moment(start, end),
      allDay: false,
      label: lead.contact_name || lead.company_name,
      sublabel: LEAD_ACTION_TYPE_LABELS[lead.next_action_type as LeadActionType] ?? lead.next_action_type ?? 'Akce',
      meta: {
        description: lead.next_action,
        lead: {
          id: lead.id,
          companyName: lead.company_name,
          contactName: lead.contact_name,
          phone: lead.phone,
          email: lead.email,
          status: lead.lead_status,
          estimatedValue: lead.estimated_value,
          notes: lead.notes,
        },
      },
    })
  }

  return result.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

// ─── Date helpers ─────────────────────────────────────────────────────────────

const MONTHS_CZ = [
  'Leden','Únor','Březen','Duben','Květen','Červen',
  'Červenec','Srpen','Září','Říjen','Listopad','Prosinec',
]
const WEEKDAYS_LONG_CZ = ['Pondělí','Úterý','Středa','Čtvrtek','Pátek','Sobota','Neděle']
const WEEKDAYS_SHORT_CZ = ['Po','Út','St','Čt','Pá','So','Ne']

/** 'YYYY-MM-DD' → den měsíce (jen pro popisek v mřížce). */
function dayNumberOf(iso: string): number {
  return Number(iso.slice(8, 10))
}


/** Stejný text bez ohledu na velikost písmen a mezery (název události vs. jméno kontaktu). */
function sameText(a: string, b: string): boolean {
  const norm = (v: string) => v.trim().toLocaleLowerCase('cs-CZ').replace(/\s+/g, ' ')
  return norm(a) === norm(b)
}

const TIME_FORMAT = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })

function formatTime(date: Date): string {
  return TIME_FORMAT.format(date)
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'short', timeZone: 'Europe/Prague' })
}

function eventsForDay(events: UnifiedEvent[], iso: string): UnifiedEvent[] {
  return events.filter(ev => ev.day === iso)
}

// ─── Volno pro klienty (KP14) ─────────────────────────────────────────────────

function availabilityForDay(availability: RawAvailability[], iso: string): RawAvailability[] {
  return availability.filter(a => a.day === iso)
}

/** „14:00–17:00" v pražském čase. */
function availabilityRange(a: RawAvailability): string {
  return `${formatTime(new Date(a.starts_at))}–${formatTime(new Date(a.ends_at))}`
}

function repeatLabel(a: RawAvailability): string {
  if (!a.repeat_weekly) return 'Jen tento den'
  const weekday = WEEKDAYS_LONG_CZ[toMondayFirst(isoWeekday(a.day))].toLowerCase()
  if (!a.repeat_until) return `Každý týden (${weekday})`
  const [y, m, d] = a.repeat_until.split('-').map(Number)
  return `Každý týden (${weekday}) do ${d}. ${m}. ${y}`
}

function AvailabilityDetailModal({
  availability,
  onClose,
  onChanged,
}: {
  availability: RawAvailability
  onClose: () => void
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)

  async function remove(scope: 'series' | 'day') {
    setBusy(true)
    try {
      const snapshot = await deleteClientAvailability(availability.id, scope, availability.day)
      onChanged()
      onClose()
      if (snapshot === null) {
        toast.error('Volno už neexistuje.')
        return
      }
      toast.success(scope === 'day' ? 'Volno v tento den je smazané.' : 'Volno je smazané.', {
        undo: async () => {
          try {
            await restoreClientAvailability(snapshot)
            onChanged()
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Smazání se nepodařilo vrátit.')
          }
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Volno se nepodařilo smazat.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <div className="mb-2 inline-flex w-fit items-center gap-1.5 rounded-full border border-navy-200 bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-700">
            <CalendarClock size={12} strokeWidth={1.5} aria-hidden="true" />
            Volno pro klienty
          </div>
          <DialogTitle className="text-base leading-tight">
            {formatShortDate(new Date(availability.starts_at))}, {availabilityRange(availability)}
          </DialogTitle>
          <DialogDescription>
            Klienti si tu můžou zarezervovat konzultaci. Kdo už rezervaci má, o ni smazáním volna nepřijde.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 text-sm">
          <div className="flex items-center gap-2.5">
            <Clock size={14} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
            <span className="text-ink">Konzultace po {availability.slot_minutes} minutách</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Repeat size={14} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
            <span className="text-ink">{repeatLabel(availability)}</span>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2">
          {availability.repeat_weekly && (
            <button
              type="button"
              onClick={() => remove('day')}
              disabled={busy}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-input px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50 disabled:opacity-50"
            >
              Smazat jen tento den
            </button>
          )}
          <button
            type="button"
            onClick={() => remove('series')}
            disabled={busy}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-danger/30 px-4 text-sm font-semibold text-danger transition-colors hover:bg-danger/5 disabled:opacity-50"
          >
            <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
            {availability.repeat_weekly ? 'Smazat celé opakování' : 'Smazat volno'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Event detail modal ───────────────────────────────────────────────────────

function ResendInviteButton({ eventId }: { eventId: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await resendMeetingInvite(eventId)
          if (res.ok) toast.success('E-mail klientovi odešel.')
          else toast.error(res.error ?? 'E-mail se nepodařilo odeslat.')
        })
      }
      className="min-h-11 text-xs font-semibold text-navy-700 underline-offset-4 hover:underline disabled:opacity-60"
    >
      {pending ? 'Odesílám…' : 'Poslat e-mail znovu'}
    </button>
  )
}

type InviteDelivery = { status: string | null; at: string | null; bounceType: string | null }

function inviteNote(
  status: string | null,
  sentAt: string | null,
  to: string | null,
  delivery: InviteDelivery = { status: null, at: null, bounceType: null },
): string | null {
  switch (status) {
    case 'sent': {
      const when = sentAt ? ` ${shortDateTime(sentAt)}` : ''
      const where = to ? ` na ${to}` : ''
      const address = to ?? 'klienta'
      // Co se stalo po odeslání, ví jen webhook Resendu (R-146).
      switch (delivery.status) {
        case 'delivered':
          return `Pozvánka dorazila do schránky${where}${delivery.at ? ` (${shortDateTime(delivery.at)})` : ''}.`
        case 'complained':
          return `Pozvánka dorazila${where}, ale klient ji označil jako nevyžádanou.`
        case 'delayed':
          return `Pozvánka odešla${when}${where}, doručení se zatím zdržuje. Resend to zkouší dál.`
        case 'bounced':
          return delivery.bounceType === 'Transient'
            ? `Pozvánka se vrátila: schránka ${address} je plná nebo dočasně nedostupná. Zkuste ji poslat znovu později.`
            : `Pozvánka se vrátila: adresa ${address} asi neexistuje. Opravte e-mail u kontaktu a pošlete pozvánku znovu.`
        case 'suppressed':
          return `Pozvánka neodešla: na ${address} se dřív e-maily vracely, Resend na ni nic nepošle. Opravte e-mail u kontaktu.`
        case 'failed':
          return `Pozvánku na ${address} se nepodařilo doručit. Zkuste ji poslat znovu.`
        default:
          // „Odešla", ne „dostal": víme jen, že e-mail převzal Resend.
          return `Pozvánka s odkazem na schůzku odešla${when}${where}.`
      }
    }
    case 'pending':
    case 'sending':
      return 'Pozvánka s odkazem na schůzku se odesílá.'
    case 'failed':
      return 'Pozvánka s odkazem klientovi neodešla.'
    default:
      return null
  }
}

/**
 * Značka pozvánky v bloku kalendáře. „Bez pozvánky" je jediná věc, která po
 * vás něco chce, proto má plochu `signal` (R-091); chyba je `danger`, zbytek
 * nese barvu události.
 */
function InviteIcon({ mark, withLabel = false }: { mark: InviteMark; withLabel?: boolean }) {
  const label = INVITE_MARK_LABELS[mark]
  const icon = { size: 12, strokeWidth: 1.75, 'aria-hidden': true as const }
  return (
    <span
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center gap-1',
        (mark === 'failed' || mark === 'undelivered') && 'text-danger',
        mark === 'missing' && 'rounded-full bg-signal text-signal-ink',
        mark === 'missing' && (withLabel ? 'px-1.5 py-px' : 'p-px'),
      )}
    >
      {/* Samotná fajfka: fajfka v rohu obálky je v 12px nečitelná. Dvě = dorazila, jako u zpráv. */}
      {mark === 'delivered' && <CheckCheck {...icon} strokeWidth={2.5} />}
      {mark === 'sent' && <Check {...icon} strokeWidth={2.5} />}
      {mark === 'sending' && <Clock {...icon} />}
      {(mark === 'failed' || mark === 'undelivered') && <MailX {...icon} />}
      {mark === 'missing' && <Mail {...icon} />}
      {withLabel
        ? <span className="text-[11px] font-semibold">{label}</span>
        : <span className="sr-only">, {label.toLowerCase()}</span>}
    </span>
  )
}

/**
 * Značka účasti klienta (Z7). „Chce jiný termín" po vás něco chce, proto
 * plocha `signal` (R-091); „Nepotvrdil" je jen tichá otázka.
 */
function AttendanceIcon({ mark, withLabel = false }: { mark: AttendanceMark; withLabel?: boolean }) {
  const label = ATTENDANCE_MARK_LABELS[mark]
  const icon = { size: 12, strokeWidth: 1.75, 'aria-hidden': true as const }
  return (
    <span
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center gap-1',
        mark === 'reschedule' && 'rounded-full bg-signal text-signal-ink',
        mark === 'reschedule' && (withLabel ? 'px-1.5 py-px' : 'p-px'),
        mark === 'unconfirmed' && 'opacity-70',
      )}
    >
      {mark === 'confirmed' && <UserCheck {...icon} strokeWidth={2.25} />}
      {mark === 'reschedule' && <CalendarClock {...icon} />}
      {mark === 'unconfirmed' && <CircleHelp {...icon} />}
      {withLabel
        ? <span className="text-[11px] font-semibold">{label}</span>
        : <span className="sr-only">, {label.toLowerCase()}</span>}
    </span>
  )
}

/** Czech: 1 pozvánka, 2–4 pozvánky, 5+ pozvánek. */
function plural(n: number, forms: [string, string, string]): string {
  if (n === 1) return forms[0]
  if (n >= 2 && n <= 4) return forms[1]
  return forms[2]
}

/** Souhrn nad kalendářem: komu pozvánka odešla a komu ne, za zobrazené období. */
function InviteSummaryLine({ summary }: { summary: InviteSummary }) {
  const parts: { mark: InviteMark; text: string }[] = []
  const count = (n: number, forms: [string, string, string]) => `${n} ${plural(n, forms)}`
  if (summary.delivered > 0) {
    parts.push({ mark: 'delivered', text: count(summary.delivered, ['pozvánka dorazila', 'pozvánky dorazily', 'pozvánek dorazilo']) })
  }
  if (summary.sent > 0) {
    parts.push({ mark: 'sent', text: count(summary.sent, ['pozvánka odešla', 'pozvánky odešly', 'pozvánek odešlo']) })
  }
  if (summary.sending > 0) parts.push({ mark: 'sending', text: `${summary.sending} čeká na odeslání` })
  if (summary.undelivered > 0) {
    parts.push({
      mark: 'undelivered',
      text: count(summary.undelivered, ['pozvánka nedorazila', 'pozvánky nedorazily', 'pozvánek nedorazilo']),
    })
  }
  if (summary.failed > 0) {
    parts.push({ mark: 'failed', text: count(summary.failed, ['pozvánka neodešla', 'pozvánky neodešly', 'pozvánek neodešlo']) })
  }
  if (summary.missing > 0) parts.push({ mark: 'missing', text: `${summary.missing} bez pozvánky` })
  if (parts.length === 0) return null

  return (
    <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-quiet" role="status">
      <span className="font-medium text-ink">Nadcházející schůzky:</span>
      {parts.map(({ mark, text }) => (
        <span
          key={mark}
          className={cn(
            'inline-flex items-center gap-1.5',
            (mark === 'failed' || mark === 'undelivered') && 'text-danger',
            mark === 'missing' && 'rounded-full bg-signal px-2 py-0.5 font-semibold text-signal-ink',
          )}
        >
          {mark === 'delivered' && <CheckCheck size={14} strokeWidth={2.5} aria-hidden="true" />}
          {mark === 'sent' && <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
          {mark === 'sending' && <Clock size={14} strokeWidth={1.5} aria-hidden="true" />}
          {(mark === 'failed' || mark === 'undelivered') && <MailX size={14} strokeWidth={1.5} aria-hidden="true" />}
          {mark === 'missing' && <Mail size={14} strokeWidth={1.5} aria-hidden="true" />}
          {text}
        </span>
      ))}
    </p>
  )
}

const REMINDER_KIND: Record<ReminderRow['kind'], string> = {
  h24: 'Den předem',
  h1: 'Hodinu předem',
  m10: '10 minut předem',
  changed: 'Změna termínu',
}

function shortDateTime(iso: string): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))
}

function reminderState(r: ReminderRow): string {
  switch (r.status) {
    case 'pending':
      return `čeká na ${shortDateTime(r.sendAt)}`
    case 'sending':
      return 'odesílá se'
    case 'sent':
      return r.sentAt ? `odešla ${shortDateTime(r.sentAt)}` : 'odešla'
    case 'failed':
      return 'neodešla'
    case 'skipped':
      return 'vynechaná'
    case 'cancelled':
      return 'zrušená'
  }
}

/**
 * Stav připomínek klientovi u schůzky (R-137). Načítá se až při otevření
 * detailu, ať kalendář nečte frontu pro každou událost v okně.
 */
function MeetingReminders({ eventId }: { eventId: string }) {
  const [status, setStatus] = useState<MeetingStatus | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    getMeetingStatus(eventId)
      .then((s) => { if (alive) setStatus(s) })
      .catch(() => { if (alive) setStatus(null) })
    return () => { alive = false }
  }, [eventId])

  if (!status) return null
  const visible = status.reminders.filter((r) => r.status !== 'cancelled')
  if (!status.remindersOn && visible.length === 0) {
    return <p className="text-xs text-quiet">Připomínky klientovi jsou vypnuté.</p>
  }
  const waiting = visible.some((r) => r.status === 'pending')
  return (
    <div>
      <p className="mb-1 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">Připomínky klientovi</p>
      <ul className="flex flex-col gap-1 text-xs">
        {visible.map((r) => (
          <li key={`${r.kind}-${r.channel}`} className="flex flex-wrap justify-between gap-x-3">
            <span className="text-ink">
              {REMINDER_KIND[r.kind]} · {r.channel === 'sms' ? 'SMS' : 'e-mail'}
            </span>
            <span className={r.status === 'failed' ? 'text-danger' : 'text-quiet'} title={r.error ?? undefined}>
              {reminderState(r)}
            </span>
          </li>
        ))}
      </ul>
      {waiting && status.triggerOk !== true && (
        <p className="mt-2 text-xs text-quiet">
          {status.triggerOk === null
            ? 'Spouštěč připomínek ještě neběžel, připomínky zatím čekají.'
            : 'Spouštěč připomínek teď neběží. Připomínky odejdou, až se rozběhne.'}
        </p>
      )}
    </div>
  )
}

function EventDetailModal({
  event,
  onClose,
  onDeleted,
  onEdit,
}: {
  event: UnifiedEvent
  onClose: () => void
  onDeleted: () => void
  onEdit: (event: UnifiedEvent, options?: { startAsMeeting?: boolean }) => void
}) {
  const [deleting, setDeleting] = useState(false)
  const style = getEventStyle(event)
  // Schůzku člověka z týmu posouvá a ruší jen on ze svého Google účtu (TM08).
  const teamMember = event.meta.teamMember
  const isManualEvent = (event.kind === 'manual' || event.kind === 'block') && !teamMember
  // Konzultace z prostoru se posouvá a ruší přes svou zrcadlovou událost (SC04).
  const meetingEventId = event.kind === 'consultation' ? event.meta.eventId : isManualEvent ? event.id : undefined
  const lead = event.kind === 'call' ? event.meta.lead : undefined
  // Ručně zapsaná událost má kontakt zrcadlený v Hovorech, ne `lead` z mřížky
  // (ten kalendář pro spárované řádky záměrně nekreslí, R-010). Bez tohohle
  // řádku šlo z detailu volat jen u plánovaných hovorů.
  const contact = lead === undefined ? event.meta.contact : undefined
  // Schůzka s Meetem: detail je společný panel (R-177, SC03), hosté, Přidat
  // kontakt, Posunout a Zrušit. Bez migrace 162 zůstane starý detail.
  // Konzultace z prostoru s Meetem má panel taky, přes svou zrcadlovou událost (SC05).
  const panelMeeting = Boolean(meetingEventId && event.meta.meetingLink && event.meta.meetingLink !== '#')

  async function handleDelete() {
    // Žádné „opravdu smazat?" — smaže se hned a toast nabídne „Zpět" (AGENTS.md → B9).
    setDeleting(true)
    try {
      const snapshot = await deleteCalendarEvent(event.id)
      onDeleted()
      onClose()
      if (snapshot === null) {
        toast.error('Událost už neexistuje.')
        return
      }
      const clientKnows = snapshot.meeting?.invite_status === 'sent'
      toast.success(clientKnows ? 'Schůzka je smazaná.' : 'Událost je smazaná.', {
        // Pozvánka už odešla: o zrušení se klient sám nedozví (R-137).
        description: clientKnows ? 'Klient o zrušení zatím neví, dejte mu prosím vědět.' : undefined,
        undo: async () => {
          try {
            await restoreCalendarEvent(snapshot)
            onDeleted()
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Smazání se nepodařilo vrátit.')
          }
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Událost se nepodařilo smazat.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-sm overflow-hidden p-0">
        {/* Tón termínu — jediná barva, kterou okno nese (R-103) */}
        <div className="h-1.5" style={style.dot} />

        <div className="p-5">
          <DialogHeader className="mb-4">
            <div className="mb-2 inline-flex w-fit items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold" style={style.pill}>
              {event.kind === 'consultation' && event.channel && (
                <ChannelIcon channel={event.channel} />
              )}
              {event.kind === 'deadline' && <Flag size={10} strokeWidth={1.5} />}
              {event.kind === 'block' && <Lock size={10} strokeWidth={1.5} />}
              {event.kind === 'manual' && <AppointmentIcon type={event.meta.appointmentType} />}
              <span>{event.sublabel}</span>
            </div>
            <DialogTitle className="text-base leading-tight">{event.label}</DialogTitle>
            <DialogDescription className="sr-only">Detail záznamu v kalendáři</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-sm">
            {/* Date / time */}
            <div className="flex items-start gap-2.5">
              <Clock size={14} strokeWidth={1.5} className="text-quiet mt-0.5 shrink-0" />
              <div>
                <p className="text-ink font-medium">
                  {event.allDay
                    ? formatShortDate(event.startsAt)
                    : `${formatShortDate(event.startsAt)}, ${formatTime(event.startsAt)} – ${formatTime(event.endsAt)}`
                  }
                </p>
              </div>
            </div>

            {/* Kontakt u ručně zapsané události (AD10) */}
            {contact && (
              <div className="space-y-2.5 rounded-chip border border-navy-100 bg-navy-50/60 p-3">
                {contact.name !== null && contact.name !== '' && !sameText(contact.name, event.label) && (
                  <div className="flex items-center gap-2.5">
                    <Building2 size={14} strokeWidth={1.5} className="shrink-0 text-quiet" />
                    <span className="text-ink">{contact.name}</span>
                  </div>
                )}
                <ContactActions
                  phone={contact.phone}
                  email={contact.email}
                  context={{ at: event.startsAt, projectName: event.label }}
                />
              </div>
            )}

            {/* Kontakt z Hovorů */}
            {lead && (
              <div className="space-y-2.5 rounded-chip border border-navy-100 bg-navy-50/60 p-3">
                {lead.contactName && lead.companyName && !sameText(lead.companyName, event.label) && (
                  <div className="flex items-center gap-2.5">
                    <Building2 size={14} strokeWidth={1.5} className="text-quiet shrink-0" />
                    <span className="text-ink">{lead.companyName}</span>
                  </div>
                )}
                {!lead.contactName && lead.companyName && (
                  <div className="flex items-center gap-2.5">
                    <User size={14} strokeWidth={1.5} className="text-quiet shrink-0" />
                    <span className="text-quiet">Kontaktní osoba není vyplněná</span>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <Badge variant={toneVariant(LEAD_STATUS_TONE[lead.status])}>
                    {LEAD_STATUS_LABELS[lead.status]}
                  </Badge>
                  {lead.estimatedValue != null && (
                    <span className="inline-flex items-center gap-1 text-xs text-quiet">
                      <Coins size={12} strokeWidth={1.5} />
                      {lead.estimatedValue.toLocaleString('cs-CZ')} Kč
                    </span>
                  )}
                </div>

                {/* Volat, SMS, e-mail, WhatsApp i šablony z jednoho místa (AD10). */}
                <ContactActions
                  phone={lead.phone}
                  email={lead.email}
                  context={{ at: event.startsAt }}
                  emptyHint="Kontakt nemá vyplněný telefon ani e-mail."
                />

                {lead.notes && (
                  <div>
                    <p className="mb-1 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">Poznámky ke kontaktu</p>
                    <p className="text-ink leading-relaxed whitespace-pre-wrap">{lead.notes}</p>
                  </div>
                )}

              </div>
            )}

            {/* Client wish */}
            {event.meta.clientWish && (
              <div>
                <p className="mb-1 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">Přání klienta</p>
                <p className="text-ink leading-relaxed whitespace-pre-wrap">{event.meta.clientWish}</p>
              </div>
            )}

            {/* Client email */}
            {event.meta.clientEmail && (
              <div>
                <p className="mb-1 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">E-mail klienta</p>
                <a
                  href={mailtoHref(event.meta.clientEmail) ?? `mailto:${event.meta.clientEmail}`}
                  className="text-navy-700 hover:underline"
                >
                  {event.meta.clientEmail}
                </a>
              </div>
            )}

            {teamMember && (
              <p className="rounded-box bg-navy-50 px-3 py-2.5 text-sm text-ink">
                Schůzku vede {teamMember} z týmu ze svého Google účtu. Posunout nebo zrušit ji může jen on.
              </p>
            )}

            {panelMeeting ? (
              <MeetingPanel
                eventId={meetingEventId ?? event.id}
                showJoin={false}
                showWhen={false}
                onChanged={onDeleted}
                onClosed={() => {
                  onDeleted()
                  onClose()
                }}
                fallback={
                  <>
            {event.meta.inviteNote && (
              <div className="flex flex-wrap items-center gap-3">
                <p className={cn('text-xs', event.meta.inviteResend ? 'text-danger' : 'text-quiet')}>
                  {event.meta.inviteNote}
                </p>
                {event.meta.inviteResend && meetingEventId && <ResendInviteButton eventId={meetingEventId} />}
              </div>
            )}

            {event.meta.attendanceText && (
              <div
                className={cn(
                  'flex flex-col gap-1',
                  event.meta.attendance === 'reschedule' && 'rounded-chip border border-signal-line bg-signal-bg p-3',
                )}
              >
                <p className={cn('text-xs', event.meta.attendance === 'reschedule' ? 'text-signal-ink' : 'text-quiet')}>
                  {event.meta.attendanceText}
                  {event.meta.attendance === 'unconfirmed' && event.meta.contact?.phone && ' Zavolejte mu, jestli přijde.'}
                </p>
                {event.meta.attendanceMessage && (
                  <p className="whitespace-pre-line text-xs text-ink">„{event.meta.attendanceMessage}"</p>
                )}
              </div>
            )}


            {/* Přesun o kus nebo zrušení jedním kliknutím, klient dostane zprávu. */}
            {meetingEventId && (
              <MeetingReschedule
                eventId={meetingEventId}
                startsAt={event.startsAt}
                meeting={event.meta.meeting}
                consultation={event.kind === 'consultation'}
                onChanged={() => {
                  onDeleted()
                  onClose()
                }}
              />
            )}

                  </>
                }
              />
            ) : (
              <>
            {event.meta.inviteNote && (
              <div className="flex flex-wrap items-center gap-3">
                <p className={cn('text-xs', event.meta.inviteResend ? 'text-danger' : 'text-quiet')}>
                  {event.meta.inviteNote}
                </p>
                {event.meta.inviteResend && meetingEventId && <ResendInviteButton eventId={meetingEventId} />}
              </div>
            )}

            {event.meta.attendanceText && (
              <div
                className={cn(
                  'flex flex-col gap-1',
                  event.meta.attendance === 'reschedule' && 'rounded-chip border border-signal-line bg-signal-bg p-3',
                )}
              >
                <p className={cn('text-xs', event.meta.attendance === 'reschedule' ? 'text-signal-ink' : 'text-quiet')}>
                  {event.meta.attendanceText}
                  {event.meta.attendance === 'unconfirmed' && event.meta.contact?.phone && ' Zavolejte mu, jestli přijde.'}
                </p>
                {event.meta.attendanceMessage && (
                  <p className="whitespace-pre-line text-xs text-ink">„{event.meta.attendanceMessage}"</p>
                )}
              </div>
            )}


            {/* Přesun o kus nebo zrušení jedním kliknutím, klient dostane zprávu. */}
            {meetingEventId && (
              <MeetingReschedule
                eventId={meetingEventId}
                startsAt={event.startsAt}
                meeting={event.meta.meeting}
                consultation={event.kind === 'consultation'}
                onChanged={() => {
                  onDeleted()
                  onClose()
                }}
              />
            )}

              </>
            )}

            {/* Událost s klientem, kterému zatím nic nepřišlo: pozvánka jedním klikem do úpravy. */}
            {isManualEvent && event.meta.invite === 'missing' && (
              <div className="flex flex-wrap items-center gap-3 rounded-chip border border-signal-line bg-signal-bg p-3">
                <p className="flex-1 text-xs text-signal-ink">Klient zatím pozvánku na schůzku nedostal.</p>
                {!event.meta.meetingLink && (
                  <Button variant="outline" onClick={() => onEdit(event, { startAsMeeting: true })}>
                    <Mail size={14} strokeWidth={1.5} aria-hidden="true" />
                    Poslat pozvánku
                  </Button>
                )}
              </div>
            )}

            {event.meta.meeting && meetingEventId && <MeetingReminders eventId={meetingEventId} />}

            {/* Description */}
            {event.meta.description && (
              <div>
                <p className="mb-1 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">
                  {lead ? 'Co je v plánu' : 'Poznámka'}
                </p>
                <p className="text-ink leading-relaxed whitespace-pre-wrap">{event.meta.description}</p>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex gap-2 mt-5">
            {event.meta.meetingLink && event.meta.meetingLink !== '#' && (
              <a
                href={event.meta.meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-navy-700 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
              >
                <ExternalLink size={13} strokeWidth={1.5} />
                Připojit se
              </a>
            )}

            {event.meta.projectId && event.kind === 'consultation' && (
              <a
                href={`/dashboard/${event.meta.projectId}`}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-input text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
              >
                Detail zakázky
              </a>
            )}

            {event.kind === 'call' && (
              <a
                href={lead ? `/dashboard/calls?lead=${lead.id}` : '/dashboard/calls'}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-input text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
              >
                <ExternalLink size={13} strokeWidth={1.5} />
                Otevřít hovory
              </a>
            )}

            {isManualEvent && (
              <button
                type="button"
                onClick={() => onEdit(event)}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-input text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
              >
                <Pencil size={13} strokeWidth={1.5} aria-hidden="true" />
                Upravit
              </button>
            )}

            {/* Budoucí schůzku ruší „Zrušit schůzku" výš (se zprávou klientovi). */}
            {isManualEvent && !(event.meta.meeting && event.startsAt.getTime() > Date.now()) && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-danger/30 text-danger transition-colors hover:bg-danger/5 disabled:opacity-50"
                aria-label="Smazat událost"
              >
                <Trash2 size={14} strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Month view ───────────────────────────────────────────────────────────────

const MAX_PILLS_PER_DAY = 3

function MonthView({
  events,
  availability,
  year,
  month,
  todayIso,
  onSelectEvent,
  onSelectDay,
}: {
  events: UnifiedEvent[]
  availability: RawAvailability[]
  year: number
  month: number
  todayIso: string
  onSelectEvent: (ev: UnifiedEvent) => void
  onSelectDay: (iso: string) => void
}) {
  const daysInMonth = getDaysInMonth(year, month)
  const startOffset = getMonthStartOffset(year, month)
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7

  return (
    <div>
      {/* Weekday headers */}
      <div className="grid grid-cols-7 mb-1 border-b border-navy-100 pb-2">
        {WEEKDAYS_SHORT_CZ.map(d => (
          <div key={d} className="text-center text-[10px] font-semibold text-quiet uppercase tracking-wider py-1">
            {d}
          </div>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7 gap-px bg-border rounded-b-lg overflow-hidden">
        {Array.from({ length: totalCells }, (_, i) => {
          const dayNum = i - startOffset + 1
          if (dayNum < 1 || dayNum > daysInMonth) {
            return <div key={i} className="min-h-[60px] bg-navy-50/40 sm:min-h-[90px]" />
          }

          const iso = `${year}-${String(month).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
          const isToday = iso === todayIso
          const isWeekend = toMondayFirst(isoWeekday(iso)) >= 5
          const dayEvents = eventsForDay(events, iso)
          const visible = dayEvents.slice(0, MAX_PILLS_PER_DAY)
          const overflow = dayEvents.length - MAX_PILLS_PER_DAY

          return (
            <div
              key={i}
              className={cn(
                'group flex min-h-[60px] cursor-pointer flex-col bg-surface p-1 transition-colors hover:bg-navy-50/40 sm:min-h-[90px] sm:p-1.5',
                isWeekend && 'bg-navy-50/30',
              )}
              onClick={() => onSelectDay(iso)}
            >
              {/* Day number */}
              <span className={cn(
                'text-xs font-semibold self-end w-6 h-6 flex items-center justify-center rounded-full mb-1 transition-colors',
                isToday
                  ? 'bg-navy-700 text-white'
                  : 'text-ink group-hover:text-navy-800',
                isWeekend && !isToday && 'text-navy-500',
              )}>
                {dayNum}
              </span>

              {/* Event pills */}
              <div className="flex flex-col gap-0.5 flex-1">
                {visible.map(ev => {
                  const style = getEventStyle(ev)
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={e => { e.stopPropagation(); onSelectEvent(ev) }}
                      className={cn(
                        'flex w-full items-center gap-1 truncate rounded-tiny border px-1 py-0.5 text-left text-[10px] font-semibold',
                        'transition-opacity hover:opacity-80',
                      )}
                      style={style.pill}
                      title={ev.label}
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={style.dot} />
                      <span className="min-w-0 flex-1 truncate">
                        {!ev.allDay && `${formatTime(ev.startsAt)} `}
                        {ev.label}
                      </span>
                      {ev.meta.invite && <InviteIcon mark={ev.meta.invite} />}
{ev.meta.attendance && <AttendanceIcon mark={ev.meta.attendance} />}
                    </button>
                  )
                })}
                {overflow > 0 && (
                  <span className="px-1 text-[10px] font-medium text-quiet">+{overflow} dalších</span>
                )}
                {/* Volno pro klienty jen jako řádek — detail je v Týdnu a Dni (KP14). */}
                {availabilityForDay(availability, iso).map(a => (
                  <span key={`${a.id}-${a.day}`} className="mt-auto flex items-center gap-1 truncate px-1 text-[10px] font-medium text-navy-700">
                    <CalendarClock size={10} strokeWidth={1.5} aria-hidden="true" />
                    <span className="truncate">Volno {availabilityRange(a)}</span>
                  </span>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Week view ────────────────────────────────────────────────────────────────

const HOUR_PX = 52
const DAY_START = 8
const DAY_END = 22
const MIN_BLOCK_PX = 18

/**
 * Svislá pozice a výška bloku v mřížce dne, v minutách (AD08).
 *
 * Dřív se počítala z `getHours()`, takže schůzka 10:15–12:00 se nakreslila
 * od 10:00 a popisek vedle ní říkal 10:15. Událost začínající před
 * `DAY_START` navíc úplně zmizela — dnes se přilepí na horní hranu a je
 * poznat podle zkrácené výšky.
 */
function blockGeometry(ev: UnifiedEvent) {
  const gridStart = DAY_START * 60
  const gridEnd = (DAY_END + 1) * 60
  const from = Math.max(ev.startMin, gridStart)
  const to = Math.min(Math.max(ev.endMin, ev.startMin + 15), gridEnd)
  const topPx = ((from - gridStart) / 60) * HOUR_PX
  const heightPx = Math.max(MIN_BLOCK_PX, ((to - from) / 60) * HOUR_PX - 2)
  return { topPx, heightPx, clippedTop: ev.startMin < gridStart }
}

/** Padá aspoň část události do zobrazené části dne? */
function isInGrid(ev: UnifiedEvent): boolean {
  return !ev.allDay && ev.endMin > DAY_START * 60 && ev.startMin < (DAY_END + 1) * 60
}

/** Plocha volna pro klienty v mřížce dne; mimo zobrazené hodiny nic. */
function bandGeometry(a: RawAvailability): { topPx: number; heightPx: number } | null {
  const startMin = pragueMinutesOf(a.starts_at)
  const endMin = pragueDayOf(a.ends_at) === a.day ? pragueMinutesOf(a.ends_at) : 24 * 60
  const gridStart = DAY_START * 60
  const from = Math.max(startMin, gridStart)
  const to = Math.min(endMin, (DAY_END + 1) * 60)
  if (to <= from) return null
  return { topPx: ((from - gridStart) / 60) * HOUR_PX, heightPx: ((to - from) / 60) * HOUR_PX }
}

/**
 * Volno se kreslí **pod** událostmi a kliky na mřížku propouští (přidat
 * událost jde i do volna). Klikat jde jen na štítek, který otevře detail.
 */
function AvailabilityBands({
  items,
  className,
  onSelect,
}: {
  items: RawAvailability[]
  className?: string
  onSelect: (a: RawAvailability) => void
}) {
  return (
    <>
      {items.map(a => {
        const g = bandGeometry(a)
        if (!g) return null
        return (
          <div
            key={`${a.id}-${a.day}`}
            className={cn('pointer-events-none absolute border-l-2 border-navy-400 bg-navy-50/80', className)}
            style={{ top: `${g.topPx}px`, height: `${g.heightPx}px` }}
          >
            <span className="m-0.5 block truncate px-1 py-0.5 text-[10px] font-semibold text-navy-700">Volno</span>
            {/* Nad událostmi, aby šel detail otevřít, i když je první čas volna zarezervovaný. */}
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onSelect(a) }}
              className="pointer-events-auto absolute right-0.5 top-0.5 z-20 inline-flex h-5 w-5 items-center justify-center rounded-tiny border border-navy-200 bg-surface text-navy-700 hover:bg-navy-100"
              aria-label={`Volno pro klienty ${availabilityRange(a)}`}
              title={`Volno pro klienty ${availabilityRange(a)}`}
            >
              <CalendarClock size={11} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </>
  )
}

function WeekView({
  events,
  availability,
  weekStart,
  todayIso,
  onSelectEvent,
  onSelectAvailability,
  onClickSlot,
}: {
  events: UnifiedEvent[]
  availability: RawAvailability[]
  weekStart: string
  todayIso: string
  onSelectEvent: (ev: UnifiedEvent) => void
  onSelectAvailability: (a: RawAvailability) => void
  onClickSlot: (date: string, hour: number) => void
}) {
  const days = Array.from({ length: 7 }, (_, i) => addIsoDays(weekStart, i))
  const hours = Array.from({ length: DAY_END - DAY_START + 1 }, (_, i) => i + DAY_START)

  // All-day events (deadlines)
  const allDayForWeek = events.filter(ev => ev.allDay && days.includes(ev.day))

  return (
    <div className="flex flex-col overflow-x-auto">
      <div className="min-w-[560px]">
        {/* Day headers */}
        <div className="grid grid-cols-[48px_repeat(7,1fr)] border-b border-navy-100 mb-0">
          <div />
          {days.map((d, i) => {
            const isToday = d === todayIso
            return (
              <div key={i} className={cn(
                'text-center py-2 border-l border-navy-100',
                isToday && 'bg-navy-50',
              )}>
                <p className="text-[10px] font-semibold text-quiet uppercase">
                  {WEEKDAYS_SHORT_CZ[toMondayFirst(isoWeekday(d))]}
                </p>
                <p className={cn(
                  'text-sm font-semibold mx-auto mt-0.5 w-7 h-7 flex items-center justify-center rounded-full',
                  isToday ? 'bg-navy-700 text-white' : 'text-ink',
                )}>
                  {dayNumberOf(d)}
                </p>
              </div>
            )
          })}
        </div>

        {/* All-day row */}
        {allDayForWeek.length > 0 && (
          <div className="grid grid-cols-[48px_repeat(7,1fr)] border-b border-navy-100">
            <div className="text-[9px] text-quiet uppercase font-semibold flex items-center justify-end pr-2 py-1">
              Celý den
            </div>
            {days.map((d, i) => {
              const dayAllDay = allDayForWeek.filter(ev => ev.day === d)
              return (
                <div key={i} className="border-l border-navy-100 py-1 px-0.5 min-h-[28px]">
                  {dayAllDay.map(ev => {
                    const style = getEventStyle(ev)
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => onSelectEvent(ev)}
                        className="block w-full truncate rounded-tiny border px-1 py-0.5 text-[10px] font-semibold"
                        style={style.pill}
                      >
                        {ev.label}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}

        {/* Time grid */}
        <div className="overflow-y-auto" style={{ maxHeight: '520px' }}>
          <div className="grid grid-cols-[48px_repeat(7,1fr)]">
            {/* Hour labels */}
            <div>
              {hours.map(h => (
                <div key={h} style={{ height: `${HOUR_PX}px` }}
                  className="flex items-start justify-end pr-2 pt-0.5">
                  <span className="font-num text-[10px] font-medium text-quiet">{h}:00</span>
                </div>
              ))}
            </div>

            {/* Day columns */}
            {days.map((d, di) => {
              const isToday = d === todayIso
              const timedEvents = events.filter(ev => ev.day === d && isInGrid(ev))
              const lanes = layoutLanes(timedEvents)
              const dateStr = d

              return (
                <div
                  key={di}
                  className={cn('border-l border-navy-100 relative', isToday && 'bg-navy-50/30')}
                  style={{ height: `${HOUR_PX * hours.length}px` }}
                >
                  {/* Hour grid lines + click zones */}
                  {hours.map((h, hi) => (
                    <div
                      key={h}
                      className="absolute w-full cursor-pointer border-t border-navy-50 transition-colors hover:bg-navy-50/60"
                      style={{ top: `${hi * HOUR_PX}px`, height: `${HOUR_PX}px` }}
                      onClick={() => onClickSlot(dateStr, h)}
                      title={`Přidat ${h}:00`}
                    />
                  ))}

                  <AvailabilityBands
                    items={availabilityForDay(availability, d)}
                    className="inset-x-0"
                    onSelect={onSelectAvailability}
                  />

                  {/* Events */}
                  {timedEvents.map(ev => {
                    const style = getEventStyle(ev)
                    const { topPx, heightPx, clippedTop } = blockGeometry(ev)

                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={e => { e.stopPropagation(); onSelectEvent(ev) }}
                        className={cn(
                          'absolute z-10 overflow-hidden rounded-tiny border text-left',
                          'transition-all hover:brightness-95',
                          clippedTop && 'rounded-t-none border-t-2 border-t-current',
                        )}
                        style={{
                          ...style.pill,
                          ...laneStyle(lanes.get(ev.id), { left: '2px', right: '2px' }),
                          top: `${topPx + 1}px`,
                          height: `${heightPx}px`,
                        }}
                        title={`${ev.label} · ${ev.sublabel}`}
                      >
                        <div className="px-1.5 py-1 flex flex-col h-full">
                          <span className="flex items-center gap-1 text-[10px] font-bold leading-tight">
                            {ev.kind === 'manual' && <AppointmentIcon type={ev.meta.appointmentType} size={9} />}
                            <span className="min-w-0 flex-1 truncate">{ev.label}</span>
                            {ev.meta.invite && <InviteIcon mark={ev.meta.invite} />}
{ev.meta.attendance && <AttendanceIcon mark={ev.meta.attendance} />}
                          </span>
                          {heightPx > 30 && (
                            <span className="text-[9px] opacity-70 truncate">
                              {formatTime(ev.startsAt)}
                              {ev.channel && ` · ${CHANNEL_LABELS[ev.channel]}`}
                            </span>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Day view ─────────────────────────────────────────────────────────────────

function DayView({
  events,
  availability,
  date,
  onSelectEvent,
  onSelectAvailability,
  onClickSlot,
}: {
  events: UnifiedEvent[]
  availability: RawAvailability[]
  /** 'YYYY-MM-DD' pražského dne */
  date: string
  onSelectEvent: (ev: UnifiedEvent) => void
  onSelectAvailability: (a: RawAvailability) => void
  onClickSlot: (dateStr: string, hour: number) => void
}) {
  const hours = Array.from({ length: DAY_END - DAY_START + 1 }, (_, i) => i + DAY_START)
  const dayEvents = events.filter(ev => ev.day === date)
  const timedEvents = dayEvents.filter(isInGrid)
  const dayLanes = layoutLanes(timedEvents)
  const allDayEvents = dayEvents.filter(ev => ev.allDay)

  const dateStr = date

  return (
    <div className="flex gap-5">
      {/* Time grid */}
      <div className="flex-1">
        {/* All-day events */}
        {allDayEvents.length > 0 && (
          <div className="mb-3 flex flex-col gap-1">
            {allDayEvents.map(ev => {
              const style = getEventStyle(ev)
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onSelectEvent(ev)}
                  className="w-full rounded-chip border px-3 py-2 text-left text-xs font-semibold"
                  style={style.pill}
                >
                  <span className="flex items-center gap-1.5">
                    <Flag size={10} strokeWidth={1.5} />
                    {ev.label} — {ev.sublabel}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {/* Hour grid */}
        <div className="overflow-y-auto rounded-chip border border-navy-100" style={{ maxHeight: '560px' }}>
          <div className="relative" style={{ height: `${HOUR_PX * hours.length}px` }}>
            {/* Background grid lines */}
            {hours.map((h, hi) => (
              <div
                key={h}
                className="absolute flex w-full cursor-pointer items-start border-t border-navy-50 transition-colors hover:bg-navy-50/40"
                style={{ top: `${hi * HOUR_PX}px`, height: `${HOUR_PX}px` }}
                onClick={() => onClickSlot(dateStr, h)}
              >
                <span className="w-12 shrink-0 pr-3 pt-0.5 text-right font-num text-[10px] font-medium text-quiet">
                  {h}:00
                </span>
              </div>
            ))}

            <AvailabilityBands
              items={availabilityForDay(availability, date)}
              className="left-14 right-2"
              onSelect={onSelectAvailability}
            />

            {/* Events */}
            {timedEvents.map(ev => {
              const style = getEventStyle(ev)
              const { topPx, heightPx, clippedTop } = blockGeometry(ev)

              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={e => { e.stopPropagation(); onSelectEvent(ev) }}
                  className={cn(
                    'absolute z-10 overflow-hidden rounded-tiny border text-left',
                    'transition-all hover:brightness-95',
                    clippedTop && 'rounded-t-none border-t-2 border-t-current',
                  )}
                  style={{
                    ...style.pill,
                    ...laneStyle(dayLanes.get(ev.id), { left: '3.5rem', right: '0.5rem' }),
                    top: `${topPx + 1}px`,
                    height: `${heightPx}px`,
                  }}
                  title={`${ev.label} · ${ev.sublabel}`}
                >
                  <div className={cn('flex h-full px-3', heightPx < 40 ? 'items-center gap-2 py-0' : 'flex-col justify-center py-1.5')}>
                    <span className="flex min-w-0 items-center gap-2">
                      {ev.kind === 'manual' && <AppointmentIcon type={ev.meta.appointmentType} size={12} />}
                      <span className="min-w-0 truncate text-xs font-bold leading-tight">{ev.label}</span>
                      {ev.meta.invite && <InviteIcon mark={ev.meta.invite} withLabel />}
{ev.meta.attendance && <AttendanceIcon mark={ev.meta.attendance} withLabel />}
                    </span>
                    <span className={cn('shrink-0 text-[11px] opacity-70', heightPx >= 40 && 'mt-0.5 truncate')}>
                      {formatTime(ev.startsAt)} – {formatTime(ev.endsAt)}
                      {heightPx >= 40 && ev.channel && ` · ${CHANNEL_LABELS[ev.channel]}`}
                      {heightPx >= 40 && ev.kind === 'manual' && ev.meta.appointmentType && ` · ${APPOINTMENT_TYPE_LABELS[ev.meta.appointmentType]}`}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Day event list sidebar */}
      {timedEvents.length > 0 && (
        <div className="hidden sm:block w-52 shrink-0">
          <p className="mb-3 font-num text-xs font-medium uppercase tracking-[0.12em] text-quiet">
            {timedEvents.length} {timedEvents.length === 1 ? 'událost' : 'události'}
          </p>
          <div className="flex flex-col gap-2">
            {timedEvents.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()).map(ev => {
              const style = getEventStyle(ev)
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onSelectEvent(ev)}
                  className="flex w-full items-start gap-2.5 rounded-chip border px-3 py-2.5 text-left transition-all hover:brightness-95"
                  style={style.pill}
                >
                  <div className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={style.dot} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold truncate">{ev.label}</p>
                    <p className="text-[11px] opacity-70">{formatTime(ev.startsAt)}</p>
                    {ev.meta.invite && (
                      <span className="mt-1 flex">
                        <InviteIcon mark={ev.meta.invite} withLabel />
                      </span>
                    )}
                    {ev.meta.attendance && (
                      <span className="mt-1 flex">
                        <AttendanceIcon mark={ev.meta.attendance} withLabel />
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Legend ───────────────────────────────────────────────────────────────────

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-quiet">
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: staffAccent(null, MEETING_TONE) }} />
        <span>Online schůzka</span>
      </div>
      {(Object.keys(CHANNEL_TONE) as ConsultationChannel[]).filter((ch) => ch !== 'meet').map((ch) => (
        <div key={ch} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: staffAccent(null, CHANNEL_TONE[ch]) }} />
          <span>{CHANNEL_LABELS[ch]}</span>
        </div>
      ))}
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: staffAccent(null, KIND_TONE.deadline ?? 0) }} />
        <span>Deadline</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: staffAccent(null, KIND_TONE.manual ?? 0) }} />
        <span>Osobní schůzka</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full bg-navy-300" />
        <span>Blokovaný čas</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 border-l-2 border-navy-400 bg-navy-50" />
        <span>Volno pro klienty</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: staffAccent(null, KIND_TONE.call ?? 0) }} />
        <span>Telefonát a akce z Hovorů</span>
      </div>
      {/* Značky pozvánek: co klient od vás dostal (u nadcházejících schůzek). */}
      <div className="flex items-center gap-1.5">
        <CheckCheck size={12} strokeWidth={2.5} aria-hidden="true" />
        <span>Pozvánka dorazila</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Check size={12} strokeWidth={2.5} aria-hidden="true" />
        <span>Pozvánka odešla</span>
      </div>
      <div className="flex items-center gap-1.5">
        <MailX size={12} strokeWidth={1.75} aria-hidden="true" className="text-danger" />
        <span>Pozvánka neodešla nebo nedorazila</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="inline-flex rounded-full bg-signal p-px text-signal-ink">
          <Mail size={12} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span>Bez pozvánky</span>
      </div>
    </div>
  )
}

// ─── Main SmartCalendar ───────────────────────────────────────────────────────

type ViewMode = CalendarView

/** Co šipka posune — čte to `aria-label`, aby čtečka neříkala jen „tlačítko". */
const VIEW_STEP_LABELS: Record<ViewMode, string> = { month: 'měsíc', week: 'týden', day: 'den' }

export function SmartCalendar({
  initial,
  initialRange,
  today,
  defaultView = 'month',
  meetingsOnly = false,
}: {
  initial: CalendarData
  /** Okno, které přišlo se stránkou (AD08). */
  initialRange: DayRange
  /** Dnešní pražský den, 'YYYY-MM-DD' — spočítaný na serveru. */
  today: string
  /**
   * Čím kalendář začne. Sekce Kalendář měsícem, Dnes a Hovory týdnem
   * (R-110). Okno `windowFor(today)` pokrývá aktuální týden vždy.
   */
  defaultView?: ViewMode
  /**
   * Sekce Schůzky (R-177, SC03): jen schůzky s Meetem a konzultace, klik do
   * volného času a „Nová schůzka" otevřou formulář schůzky. Data i akce jsou
   * tytéž jako v hlavním kalendáři, takže změna je vidět v obou.
   */
  meetingsOnly?: boolean
}) {
  const router = useRouter()
  const [newMeeting, setNewMeeting] = useState<{ open: boolean; startsAt?: string }>({ open: false })

  const [view, setView] = useState<ViewMode>(defaultView)
  const [anchor, setAnchor] = useState(() => (defaultView === 'month' ? startOfMonthIso(today) : today))
  const [selectedEvent, setSelectedEvent] = useState<UnifiedEvent | null>(null)
  const [selectedAvailability, setSelectedAvailability] = useState<RawAvailability | null>(null)
  const [createModal, setCreateModal] = useState<{ open: boolean; date?: string; hour?: number; editing?: EditableEvent }>({ open: false })

  // Data kalendáře žijí tady, ne v propech: do prohlížeče přijde jen okno
  // kolem dneška a další měsíce se dotahují přes `loadCalendarMonth` (AD08).
  const [data, setData] = useState<CalendarData>(initial)
  const [loaded, setLoaded] = useState<DayRange[]>([initialRange])
  const [isLoading, startLoading] = useTransition()

  const unified = useMemo(() => {
    const all = buildUnified(data)
    return meetingsOnly
      ? all.filter((ev) => ev.kind === 'consultation' || (ev.kind === 'manual' && Boolean(ev.meta.meetingLink)))
      : all
  }, [data, meetingsOnly])

  // Souhrn pozvánek jen za nadcházející schůzky v zobrazeném období:
  // u proběhlých už nic udělat nejde.
  const inviteSummary = useMemo(() => {
    const range = viewRange(view, anchor)
    const now = Date.now()
    return summarizeInviteMarks(
      unified
        .filter((ev) => ev.day >= range.from && ev.day <= range.to && ev.endsAt.getTime() > now)
        .map((ev) => ev.meta.invite),
    )
  }, [unified, view, anchor])

  /**
   * Vymění vše, co padá do `range`, za nově stažené. Jednou funkcí se tak
   * řeší „dotáhni další měsíc" i „přečti znovu, něco se změnilo" — a není
   * potřeba nic dedupovat ani mazat podle id.
   */
  const replaceRange = useCallback((range: DayRange, incoming: CalendarData) => {
    const outside = (day: string) => day < range.from || day > range.to
    setData((prev) => ({
      consultations: [...prev.consultations.filter((c) => outside(pragueDayOf(c.scheduled_at))), ...incoming.consultations],
      deadlines: [...prev.deadlines.filter((d) => outside(d.deadline)), ...incoming.deadlines],
      events: [...prev.events.filter((e) => outside(pragueDayOf(e.starts_at))), ...incoming.events],
      leads: [...prev.leads.filter((l) => outside(pragueDayOf(l.action_at))), ...incoming.leads],
      availability: [...prev.availability.filter((a) => outside(a.day)), ...incoming.availability],
    }))
    setLoaded((prev) => mergeRanges([...prev, range]))
  }, [])

  /** Stáhne měsíc kolem kotvy, pokud zobrazení není celé v načteném okně. */
  const ensureLoaded = useCallback((nextView: ViewMode, nextAnchor: string, force = false) => {
    if (!force && covers(loaded, viewRange(nextView, nextAnchor))) return
    startLoading(async () => {
      const { range, data: fresh } = await loadCalendarMonth(nextAnchor)
      replaceRange(range, fresh)
    })
  }, [loaded, replaceRange])

  function goTo(nextView: ViewMode, nextAnchor: string) {
    setView(nextView)
    setAnchor(nextAnchor)
    ensureLoaded(nextView, nextAnchor)
  }

  // Navigation helpers
  function navigate(delta: number) {
    if (view === 'month') return goTo(view, neighbourAnchor(anchor, delta))
    if (view === 'week') return goTo(view, addIsoDays(anchor, delta * 7))
    return goTo(view, addIsoDays(anchor, delta))
  }

  function goToToday() {
    goTo(view, view === 'month' ? startOfMonthIso(today) : today)
  }

  function switchView(v: ViewMode) {
    // Měsíc se kotví na první den, aby krok vpřed nepřeskakoval kvůli
    // různě dlouhým měsícům.
    if (v === 'month') return goTo(v, startOfMonthIso(anchor))
    // Z měsíce na týden nebo den se jde na **dnešek**, pokud je v zobrazeném
    // měsíci. Kotva měsíce je jeho první den, takže bez tohohle by Den vždy
    // otevřel prvního — i když se člověk dívá na dnešek (ověřeno v prohlížeči).
    const sameMonth = anchor.slice(0, 7) === today.slice(0, 7)
    goTo(v, view === 'month' && sameMonth ? today : anchor)
  }

  // Header title
  function headerTitle() {
    const [y, mo] = anchor.split('-').map(Number)
    if (view === 'month') return `${MONTHS_CZ[mo - 1]} ${y}`
    if (view === 'week') {
      const ws = startOfWeekIso(anchor)
      const we = addIsoDays(ws, 6)
      const [wsY, wsM] = ws.split('-').map(Number)
      const [weY, weM] = we.split('-').map(Number)
      if (wsM === weM && wsY === weY) {
        return `${dayNumberOf(ws)}. – ${dayNumberOf(we)}. ${MONTHS_CZ[wsM - 1]} ${wsY}`
      }
      return `${dayNumberOf(ws)}. ${MONTHS_CZ[wsM - 1]} – ${dayNumberOf(we)}. ${MONTHS_CZ[weM - 1]} ${weY}`
    }
    const [dy, dm, dd] = anchor.split('-').map(Number)
    return new Date(Date.UTC(dy, dm - 1, dd)).toLocaleDateString('cs-CZ', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    })
  }

  const handleSelectDay = useCallback((iso: string) => {
    setView('day')
    setAnchor(iso)
  }, [])

  const handleClickSlot = useCallback((dateStr: string, hour: number) => {
    if (meetingsOnly) {
      const [y, mo, d] = dateStr.split('-').map(Number)
      setNewMeeting({ open: true, startsAt: pragueWallClockToISO(y, mo, d, hour, 0) })
      return
    }
    setCreateModal({ open: true, date: dateStr, hour })
  }, [meetingsOnly])

  /** Po změně v kalendáři se přečte znovu jen zobrazený měsíc. */
  const reloadCurrent = useCallback(() => {
    startLoading(async () => {
      const { range, data: fresh } = await loadCalendarMonth(anchor)
      replaceRange(range, fresh)
    })
    // Odznaky v menu a Hovory se počítají na serveru.
    router.refresh()
  }, [anchor, replaceRange, router])

  const handleCreateClose = useCallback((saved: boolean) => {
    setCreateModal({ open: false })
    if (saved) reloadCurrent()
  }, [reloadCurrent])

  return (
    <div>
      {/* Toolbar */}
      <Toolbar className="mb-5">
        <div className="flex items-center gap-2">
          {/*
            Šipky měly jen ikonu, takže je čtečka četla jako „tlačítko"
            (otevřený problém z AD10). `aria-label` říká, kam vedou — měsíc,
            týden nebo den podle zobrazení.
          */}
          <Button
            variant="outline"
            size="icon"
            onClick={() => navigate(-1)}
            aria-label={`Předchozí ${VIEW_STEP_LABELS[view]}`}
            title={`Předchozí ${VIEW_STEP_LABELS[view]}`}
          >
            <ChevronLeft size={18} strokeWidth={1.5} aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => navigate(1)}
            aria-label={`Následující ${VIEW_STEP_LABELS[view]}`}
            title={`Následující ${VIEW_STEP_LABELS[view]}`}
          >
            <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" />
          </Button>
          <Button variant="outline" onClick={goToToday}>
            Dnes
          </Button>
          <h2 className="ml-1 text-base font-semibold text-ink">{headerTitle()}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {/* Zobrazení: pilulky v jednom pouzdře jako v kalendáři Workspace. */}
          <div className="flex gap-1 rounded-full bg-navy-50 p-1" role="group" aria-label="Zobrazení kalendáře">
            {(['month', 'week', 'day'] as ViewMode[]).map(v => (
              <button
                key={v}
                type="button"
                onClick={() => switchView(v)}
                aria-pressed={view === v}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold transition-colors',
                  view === v ? 'bg-navy-700 text-white' : 'text-navy-900 hover:bg-navy-100',
                )}
              >
                {v === 'month' ? 'Měsíc' : v === 'week' ? 'Týden' : 'Den'}
              </button>
            ))}
          </div>

          {/* Jedna hlavní akce obrazovky. */}
          {meetingsOnly ? (
            <Button onClick={() => setNewMeeting({ open: true })}>
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
              Nová schůzka
            </Button>
          ) : (
            <Button onClick={() => setCreateModal({ open: true })}>
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
              Přidat
            </Button>
          )}
        </div>
      </Toolbar>

      {/* Komu pozvánka odešla a komu ne, za zobrazené období */}
      <InviteSummaryLine summary={inviteSummary} />

      {/* Calendar body */}
      <div className="overflow-hidden rounded-box border border-navy-100 bg-surface">
        <div className="p-4 sm:p-5">
          <AnimatePresence mode="wait">
            <m.div
              key={`${view}-${anchor}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              // Dokud se dotahuje další měsíc, mřížka zešedne — ale zůstane
              // vidět a klikatelná, místo aby zmizela za kostlivcem.
              className={cn(isLoading && 'opacity-60 transition-opacity')}
            >
              {view === 'month' && (
                <MonthView
                  events={unified}
                  availability={data.availability}
                  year={Number(anchor.slice(0, 4))}
                  month={Number(anchor.slice(5, 7))}
                  todayIso={today}
                  onSelectEvent={setSelectedEvent}
                  onSelectDay={handleSelectDay}
                />
              )}
              {view === 'week' && (
                <WeekView
                  events={unified}
                  availability={data.availability}
                  weekStart={startOfWeekIso(anchor)}
                  todayIso={today}
                  onSelectEvent={setSelectedEvent}
                  onSelectAvailability={setSelectedAvailability}
                  onClickSlot={handleClickSlot}
                />
              )}
              {view === 'day' && (
                <DayView
                  events={unified}
                  availability={data.availability}
                  date={anchor}
                  onSelectEvent={setSelectedEvent}
                  onSelectAvailability={setSelectedAvailability}
                  onClickSlot={handleClickSlot}
                />
              )}
            </m.div>
          </AnimatePresence>
        </div>

        {/* Legend footer */}
        <div className="border-t border-navy-100 px-5 py-3">
          <Legend />
        </div>
      </div>

      {/* Modals */}
      {selectedEvent && (
        <EventDetailModal
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onDeleted={reloadCurrent}
          onEdit={(ev, options) => {
            setSelectedEvent(null)
            setCreateModal({
              open: true,
              editing: {
                id: ev.id,
                type: ev.kind === 'block' ? 'block' : 'manual',
                appointmentType: ev.meta.appointmentType ?? null,
                title: ev.label,
                description: ev.meta.description ?? null,
                startsAt: ev.startsAt.toISOString(),
                endsAt: ev.endsAt.toISOString(),
                contactName: ev.meta.contactDraft?.name ?? null,
                phone: ev.meta.contactDraft?.phone ?? null,
                email: ev.meta.contactDraft?.email ?? null,
                meeting: ev.meta.meeting ?? null,
                forClient: ev.meta.forClient,
                startAsMeeting: options?.startAsMeeting === true,
              },
            })
          }}
        />
      )}

      {selectedAvailability && (
        <AvailabilityDetailModal
          availability={selectedAvailability}
          onClose={() => setSelectedAvailability(null)}
          onChanged={reloadCurrent}
        />
      )}

      {/*
        Modal se mountuje až při otevření (AD08). Dřív nikdy neodmountoval,
        takže se `useState` inicializátory spustily jen při prvním načtení
        stránky a formulář navždy držel „dnes 10:00"; klik na slot v 11:00
        se do něj nepropsal. Animaci si od AD18 řeší Radix sám.
      */}
      {meetingsOnly && (
        <MeetingDialog
          open={newMeeting.open}
          onOpenChange={(open) => setNewMeeting((prev) => ({ ...prev, open }))}
          context={{ kind: 'schuzky' }}
          initial={newMeeting.startsAt ? { startsAt: newMeeting.startsAt } : undefined}
          onDone={() => reloadCurrent()}
          onReload={reloadCurrent}
        />
      )}

      {createModal.open && (
        <AdminEventModal
          onClose={handleCreateClose}
          onReload={reloadCurrent}
          defaultDate={createModal.date}
          defaultHour={createModal.hour}
          editing={createModal.editing}
        />
      )}
    </div>
  )
}
