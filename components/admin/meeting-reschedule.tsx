'use client'

import { useState } from 'react'
import { CalendarX, PhoneCall } from 'lucide-react'
import {
  callLaterInsteadOfMeeting,
  undoCallLaterInsteadOfMeeting,
  deleteCalendarEvent,
  tryMoveCalendarEvent,
  restoreCalendarEvent,
  tryUndoMoveCalendarEvent,
} from '@/app/calendar-actions'
import { SECTION_LABEL } from '@/components/admin/card'
import { whatsappMeetingHref } from '@/lib/admin/meetings/whatsapp'
import { sendMeetingWhatsapp } from '@/app/whatsapp-actions'
import { toast } from '@/components/ui/toast'
import { isoToPragueDateAndTime, parsePragueDatetimeLocalToISO } from '@/lib/prague-time'
import { cn } from '@/lib/utils'

/**
 * Přesun a zrušení události přímo z detailu v kalendáři. Klient řekne
 * „posuneme o půl hodiny": jedno kliknutí, schůzka se posune i v Googlu
 * a klientovi za chvíli odejde e-mail a SMS s novým časem. Zrušení pošle
 * zprávu o zrušení se souborem, který schůzku odebere z jeho kalendáře.
 * Obojí jde 12 s vrátit; zpráva klientovi čeká 15 s.
 *
 * „Zavolat později" schůzku zruší a kontakt v Hovorech dostane „Zavolat" na
 * zvolený den a čas; v kalendáři je pak jako telefonát s jménem.
 *
 * Konzultaci z klientského prostoru (SC04) admin posune i zruší stejně,
 * i mimo volno a do 24 h; klient změnu uvidí ve svém prostoru.
 */

const SHIFTS: { minutes: number; label: string }[] = [
  { minutes: 15, label: 'o 15 min' },
  { minutes: 30, label: 'o 30 min' },
  { minutes: 60, label: 'o hodinu' },
]

const UNDO_MS = 12_000

const chipCls =
  'inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full border border-input px-2 text-sm font-semibold text-ink ' +
  'transition-colors hover:bg-navy-50 disabled:opacity-50'
const inputCls =
  'min-h-11 w-full rounded-chip border border-navy-100 bg-surface px-3 py-2 text-sm text-ink ' +
  'focus:outline-none focus:ring-2 focus:ring-navy-700 focus:border-transparent'

function whenLabel(iso: string): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))
}

export type RescheduleMeeting = {
  inviteStatus: string | null
  inviteTo: string | null
  phone: string | null
}

export function MeetingReschedule({
  eventId,
  startsAt,
  meeting,
  consultation = false,
  onChanged,
  whatsapp = null,
}: {
  eventId: string
  startsAt: Date
  /** Jen u schůzky s Google Meet; obyčejná událost se přesouvá bez zprávy. */
  meeting?: RescheduleMeeting
  /** Konzultace z klientského prostoru: zrušit jde i bez Meetu. */
  consultation?: boolean
  /** Po změně: znovu načíst kalendář a zavřít detail. */
  onChanged: () => void
  /** Host s telefonem: po přesunu a zrušení nabídnout zprávu přes WhatsApp (R-208, R-209). */
  whatsapp?: { phone: string; guestId: string; meetUrl: string | null; api: boolean } | null
}) {
  const future = startsAt.getTime() > Date.now()
  const channels =
    meeting?.inviteTo && meeting.phone ? 'e-mailem a SMS' : meeting?.inviteTo ? 'e-mailem' : meeting?.phone ? 'SMS' : null
  const canNotify = Boolean(meeting && meeting.inviteStatus === 'sent' && channels && future)

  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  const [other, setOther] = useState(false)
  const initial = isoToPragueDateAndTime(startsAt.toISOString())
  const [day, setDay] = useState(initial.date)
  const [time, setTime] = useState(initial.time.slice(0, 5))
  const [callLater, setCallLater] = useState(false)
  const [callDay, setCallDay] = useState(
    () => isoToPragueDateAndTime(new Date(Date.now() + 24 * 3_600_000).toISOString()).date,
  )
  const [callTime, setCallTime] = useState('09:00')

  const tell = canNotify && notify

  /** Bez API odkaz na ruční zprávu; s API tlačítko, které hotovou zprávu pošle. */
  function whatsappOffer(kind: 'moved' | 'cancelled', at: string) {
    if (!whatsapp) return {}
    if (whatsapp.api) {
      const wa = whatsapp
      return {
        action: {
          label: 'Poslat klientovi přes WhatsApp',
          onClick: () => {
            const payload =
              kind === 'moved'
                ? { eventId, guestId: wa.guestId, kind }
                : { kind, phone: wa.phone, startsAt: at }
            void sendMeetingWhatsapp(payload)
              .then((r) =>
                r.ok
                  ? toast.success(kind === 'moved' ? 'Zpráva o přesunu odešla přes WhatsApp.' : 'Zpráva o zrušení odešla přes WhatsApp.')
                  : toast.error(r.error),
              )
              .catch(() => toast.error('Zprávu přes WhatsApp se nepodařilo odeslat.'))
          },
        },
      }
    }
    const href = whatsappMeetingHref(whatsapp.phone, kind, { startsAt: at, meetUrl: whatsapp.meetUrl })
    return href ? { link: { label: 'Napsat klientovi přes WhatsApp', href } } : {}
  }

  async function move(newStartIso: string) {
    setBusy(true)
    try {
      const moved = await tryMoveCalendarEvent(eventId, newStartIso, { notifyClient: tell })
      if (!moved.ok) { toast.error(moved.error); return }
      const res = moved.data
      onChanged()
      if (res.warning) toast.warning(res.warning)
      toast.success(`Přesunuto na ${whenLabel(res.startsAt)}`, {
        ...whatsappOffer('moved', res.startsAt),
        description: res.noticeQueued
          ? `Klientovi za chvíli odejde ${channels === 'SMS' ? 'SMS' : 'zpráva'} s novým časem.`
          : undefined,
        duration: UNDO_MS,
        undo: async () => {
          try {
            const undone = await tryUndoMoveCalendarEvent(eventId, res.previousStartsAt, res.movedAt)
            if (!undone.ok) { toast.error(undone.error); return }
            const back = undone.data
            onChanged()
            toast.message(
              back.noticeQueued ? 'Vráceno. Zpráva už odešla, klient dostane i původní čas.' : 'Přesun je vrácený.',
            )
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Přesun se nepodařilo vrátit.')
          }
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Přesunout se nepodařilo.')
    } finally {
      setBusy(false)
    }
  }

  function shift(minutes: number) {
    void move(new Date(startsAt.getTime() + minutes * 60_000).toISOString())
  }

  function moveToOther(e: React.FormEvent) {
    e.preventDefault()
    if (!day || !time) {
      toast.error('Vyberte den a čas.')
      return
    }
    void move(parsePragueDatetimeLocalToISO(`${day}T${time}`))
  }

  async function scheduleCall(e: React.FormEvent) {
    e.preventDefault()
    if (!callDay || !callTime) {
      toast.error('Vyberte den a čas hovoru.')
      return
    }
    setBusy(true)
    try {
      const res = await callLaterInsteadOfMeeting(eventId, parsePragueDatetimeLocalToISO(`${callDay}T${callTime}`), {
        notifyClient: tell,
      })
      if (!res.ok) { toast.error(res.error); return }
      const { snapshot, createdLeadId, startsAt: callAt } = res.data
      onChanged()
      toast.success(`Hovor naplánovaný na ${whenLabel(callAt)}`, {
        description: snapshot.clientNotice
          ? `Je v Hovorech i v kalendáři. Klientovi za chvíli odejde ${channels === 'SMS' ? 'SMS' : 'zpráva'}, že schůzka nebude.`
          : 'Je v Hovorech i v kalendáři, schůzka je zrušená.',
        duration: UNDO_MS,
        undo: async () => {
          const back = await undoCallLaterInsteadOfMeeting(snapshot, createdLeadId)
          if (!back.ok) { toast.error(back.error); return }
          onChanged()
          toast.message('Schůzka je zpátky.')
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Hovor se nepodařilo naplánovat.')
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    setBusy(true)
    try {
      const snapshot = await deleteCalendarEvent(eventId, { notifyClient: tell })
      onChanged()
      if (snapshot === null) {
        toast.error('Schůzka už neexistuje.')
        return
      }
      const clientKnew = snapshot.meeting?.invite_status === 'sent'
      toast.success(consultation ? 'Konzultace je zrušená.' : 'Schůzka je zrušená.', {
        ...(future ? whatsappOffer('cancelled', startsAt.toISOString()) : {}),
        description: snapshot.clientNotice
          ? `Klientovi za chvíli odejde ${channels === 'SMS' ? 'SMS' : 'zpráva'} o zrušení.`
          : consultation
            ? 'Klient ji ve svém prostoru už neuvidí.'
            : clientKnew && future
            ? 'Klient o zrušení neví, dejte mu prosím vědět.'
            : undefined,
        duration: UNDO_MS,
        undo: async () => {
          try {
            await restoreCalendarEvent(snapshot)
            onChanged()
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Zrušení se nepodařilo vrátit.')
          }
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : consultation ? 'Konzultaci se nepodařilo zrušit.' : 'Schůzku se nepodařilo zrušit.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby={`resched-${eventId}`} className="space-y-3 rounded-chip border border-navy-100 p-3">
      <h3 id={`resched-${eventId}`} className={SECTION_LABEL}>
        Posunout
      </h3>
      <div className="grid grid-cols-4 gap-1.5">
        {SHIFTS.map((s) => (
          <button key={s.minutes} type="button" className={chipCls} disabled={busy} onClick={() => shift(s.minutes)}>
            {s.label}
          </button>
        ))}
        <button
          type="button"
          className={cn(chipCls, other && 'border-navy-700 bg-navy-50')}
          aria-expanded={other}
          disabled={busy}
          onClick={() => setOther((v) => !v)}
        >
          Jiný čas
        </button>
      </div>

      {other && (
        <form onSubmit={moveToOther} className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[9rem] flex-1 flex-col gap-1 text-xs text-quiet">
            Den
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={inputCls} required />
          </label>
          <label className="flex w-28 flex-col gap-1 text-xs text-quiet">
            Čas
            <input
              type="time"
              step={300}
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={inputCls}
              required
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-navy-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
          >
            Přesunout
          </button>
        </form>
      )}

      {canNotify && (
        <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => setNotify(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-navy-700"
          />
          <span>
            Dát klientovi vědět {channels}
            <span className="block text-[11px] leading-snug text-quiet">
              Platí pro přesun, zrušení i Zavolat později. Zpráva odejde až po chvíli, do té doby jde vše vrátit.
            </span>
          </span>
        </label>
      )}

      {consultation && future && (
        <p className="text-xs leading-snug text-quiet">Klient změnu uvidí ve svém prostoru.</p>
      )}

      {meeting && !consultation && future && (
        <div className="space-y-2">
          <button
            type="button"
            aria-expanded={callLater}
            disabled={busy}
            onClick={() => setCallLater((v) => !v)}
            className={cn(
              'inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-input text-sm font-semibold text-ink transition-colors hover:bg-navy-50 disabled:opacity-50',
              callLater && 'border-navy-700 bg-navy-50',
            )}
          >
            <PhoneCall size={14} strokeWidth={1.5} aria-hidden="true" />
            Zavolat později
          </button>
          {callLater && (
            <form onSubmit={scheduleCall} className="space-y-2">
              <p className="text-xs leading-snug text-quiet">
                Schůzka se zruší a hovor se objeví v Hovorech i v kalendáři.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-[9rem] flex-1 flex-col gap-1 text-xs text-quiet">
                  Den hovoru
                  <input
                    type="date"
                    value={callDay}
                    onChange={(e) => setCallDay(e.target.value)}
                    className={inputCls}
                    required
                  />
                </label>
                <label className="flex w-28 flex-col gap-1 text-xs text-quiet">
                  Čas
                  <input
                    type="time"
                    step={300}
                    value={callTime}
                    onChange={(e) => setCallTime(e.target.value)}
                    className={inputCls}
                    required
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-11 items-center justify-center rounded-full bg-navy-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
                >
                  Naplánovat hovor
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {(meeting || consultation) && future && (
        <button
          type="button"
          onClick={cancel}
          disabled={busy}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-danger/30 text-sm font-semibold text-danger transition-colors hover:bg-danger/5 disabled:opacity-50"
        >
          <CalendarX size={14} strokeWidth={1.5} aria-hidden="true" />
          {consultation ? 'Zrušit konzultaci' : 'Zrušit schůzku'}
        </button>
      )}
    </section>
  )
}
