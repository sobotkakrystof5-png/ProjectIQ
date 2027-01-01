'use client'

import { useEffect, useId, useState, useTransition } from 'react'
import { Loader2, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { domluvitSchuzku, getMeetingReadiness, undoCalendarMeeting, type MeetingReadiness } from '@/app/meeting-actions'
import { calendarIntro, defaultSubject } from '@/lib/admin/meeting-email'
import { approxIso, initialSlot } from '@/lib/admin/meeting-slot'
import { durationLabel, looksLikeEmail } from '@/lib/admin/meetings/form'
import type { MeetingFormInitial } from '@/components/admin/meetings/meeting-form'
import { FIELD_CLASS } from '@/components/admin/cold/lead-panel'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'

/**
 * Rychlá schůzka přímo v kartě volacího režimu (R-192): den, čas, délka
 * a e-mail firmy, pak Domluvit. Meet, pozvánka, kontakt i řádek v Hovorech
 * vzniknou stejnou službou jako z velkého formuláře (kontext `cold`); e-mail
 * se uloží k firmě, kontaktu i do Hovorů. „Víc možností" otevře velký
 * formulář s tím, co je tu vyplněné.
 */

const QUICK_DURATIONS = [15, 30, 45, 60, 90] as const

const TEXTS = {
  cold: { where: 'Firma půjde do Kontaktů i do Hovorů.', email: 'Uloží se k firmě, do Kontaktů i do Hovorů.' },
  warm: { where: 'Schůzka se ukáže v kalendáři i v Hovorech.', email: 'Uloží se do Hovorů i do Kontaktů.' },
} as const

export type QuickMeetingLead = { id: string; company: string; contactName: string | null; email: string | null; phone: string }

export function QuickMeeting({
  kind = 'cold',
  lead,
  callerId,
  note,
  durationS,
  nowIso,
  onDone,
  onReload,
  onMore,
  onCancel,
}: {
  /** Odkud se volá: cold calling, nebo Warm Calls (R-219). */
  kind?: 'cold' | 'warm'
  lead: QuickMeetingLead
  callerId: string | null
  note: string
  /** Délka hovoru v sekundách v okamžiku odeslání. */
  durationS: () => number | null
  nowIso: string
  onDone: () => void
  onReload: () => void
  onMore: (initial: MeetingFormInitial) => void
  onCancel: () => void
}) {
  const ids = useId()
  const [pending, start] = useTransition()
  const [slot] = useState(() => initialSlot(null, nowIso))
  const [date, setDate] = useState(slot.date)
  const [time, setTime] = useState(slot.time)
  const [minutes, setMinutes] = useState<number>(30)
  const [email, setEmail] = useState(lead.email ?? '')
  const [error, setError] = useState<string | null>(null)
  const [readiness, setReadiness] = useState<MeetingReadiness | null>(null)

  useEffect(() => {
    let alive = true
    getMeetingReadiness()
      .then((r) => alive && setReadiness(r))
      .catch((err) => {
        console.error('[cold] připravenost schůzky se nenačetla', err)
      })
    return () => {
      alive = false
    }
  }, [])

  const blocked = readiness !== null && (!readiness.available || !readiness.google)
  const typed = email.trim()
  const emailOk = typed === '' || looksLikeEmail(typed)
  const invite = typed !== '' && emailOk && readiness?.mail !== false
  const guestName = lead.contactName ?? lead.company

  function initialForMore(): MeetingFormInitial {
    return {
      title: `Schůzka: ${lead.company}`,
      startsAt: approxIso(date, time),
      minutes,
      guests: [{ contactId: null, name: guestName, email: typed, phone: lead.phone }],
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    const startsIso = approxIso(date, time)
    if (!startsIso || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setError('Vyberte prosím den a čas schůzky.')
      return
    }
    if (Date.parse(startsIso) < Date.now() - 5 * 60_000) {
      setError('Ten čas už byl. Vyberte prosím pozdější.')
      return
    }
    if (!emailOk) {
      setError('E-mail nejde přečíst. Zkontrolujte ho prosím, nebo ho smažte.')
      return
    }
    if (blocked) {
      setError('Schůzku přes Google Meet teď nejde založit. Propojte Google v Profilu.')
      return
    }
    setError(null)
    start(async () => {
      try {
        const result = await domluvitSchuzku({
          context: { kind, leadId: lead.id, callerId, callNote: note.trim() || null, durationS: durationS() },
          title: `Schůzka: ${lead.company}`.slice(0, 120),
          date,
          time,
          minutes,
          note: null,
          guests: [{ name: guestName, email: typed || null, phone: lead.phone }],
          projectId: null,
          clientVisible: false,
          sendInvites: invite,
          subject: defaultSubject(startsIso),
          intro: calendarIntro(startsIso, false),
          demoUrl: null,
          reminders: true,
        })
        if (!result.ok) {
          setError(result.error)
          return
        }
        onDone()
        const eventId = result.eventId
        const mode = result.undo
        toast.success(`${lead.company}: schůzka je v kalendáři`, {
          description: result.invitesQueued > 0 ? 'Pozvánka s odkazem na Meet odejde za 15 s.' : 'Bez e-mailu pozvánka neodešla, odkaz pošlete sami.',
          duration: 15_000,
          undo: async () => {
            const undone = await undoCalendarMeeting(eventId, mode)
            if (undone.ok) toast.success(mode === 'delete' ? 'Schůzka zrušená, pozvánka neodešla.' : 'Pozvánka neodešla, událost zůstala v kalendáři.')
            else toast.error(undone.error)
            onReload()
          },
        })
        if (result.warning) toast.error(result.warning)
      } catch (err) {
        console.error('[cold] rychlá schůzka', err)
        setError('Schůzku se nepodařilo založit. Zkuste to prosím znovu.')
      }
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 rounded-chip border border-navy-100 p-4 dark:border-navy-800" aria-label="Domluvit schůzku">
      <div>
        <p className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
          <Video size={16} strokeWidth={1.5} aria-hidden />
          Schůzka přes Google Meet
        </p>
        <p className="mt-0.5 text-sm text-quiet">Odkaz na Meet, pozvánka e-mailem a připomínky. {TEXTS[kind].where}</p>
      </div>

      {blocked && (
        <p className="rounded-chip bg-navy-50 px-3 py-2 text-sm text-ink dark:bg-navy-900">
          Google účet není propojený, schůzka s Meetem teď nevznikne. Propojíte ho v Profilu.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_8rem_9rem]">
        <label htmlFor={`${ids}-den`} className="col-span-2 flex flex-col gap-1 text-sm font-semibold text-ink sm:col-span-1">
          Den
          <input id={`${ids}-den`} type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={FIELD_CLASS} />
        </label>
        <label htmlFor={`${ids}-cas`} className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Čas
          <input id={`${ids}-cas`} type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} required className={FIELD_CLASS} />
        </label>
        <label htmlFor={`${ids}-delka`} className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Délka
          <select id={`${ids}-delka`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={COLD_SELECT_CLASS}>
            {QUICK_DURATIONS.map((m) => (
              <option key={m} value={m}>
                {durationLabel(m)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label htmlFor={`${ids}-email`} className="flex flex-col gap-1 text-sm font-semibold text-ink">
        E-mail pro pozvánku
        <input
          id={`${ids}-email`}
          type="email"
          inputMode="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="info@firma.cz"
          className={FIELD_CLASS}
        />
        <span className="text-xs font-normal text-quiet">
          {typed === '' ? 'Bez e-mailu vznikne schůzka bez pozvánky.' : TEXTS[kind].email}
        </span>
      </label>

      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 size={16} className="animate-spin" aria-hidden />}
          Domluvit schůzku
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => onMore(initialForMore())}>
          Víc možností
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
          Zpět na výsledky
        </Button>
      </div>
    </form>
  )
}
