'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Loader2, CalendarPlus, Lock, CalendarClock, Video, Phone, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { ContactPicker, keepDialogForPicker } from '@/components/admin/contact-picker'
import { MeetingForm } from '@/components/admin/meetings/meeting-form'
import { createClientAvailability, saveCalendarEvent } from '@/app/calendar-actions'
import { listClientSpaceProjects, setEventForClient, type ClientSpaceProject } from '@/app/calendar-client-actions'
import {
  findClientPhone,
  getMeetingReadiness,
  makeEventMeeting,
  saveMeetingSettings,
  undoCalendarMeeting,
  type MeetingReadiness,
} from '@/app/meeting-actions'
import { calendarIntro, defaultSubject } from '@/lib/admin/meeting-email'
import type { PhoneSource } from '@/lib/admin/contact-phone'
import { normalizeEmail } from '@/lib/contacts/normalize'
import { CONSULTATION_DEFAULT_MINUTES, CONSULTATION_SLOT_MINUTES } from '@/lib/consultations/rules'
import { cn } from '@/lib/utils'
import { getPragueTodayISO, isoToPragueDateAndTime, parsePragueDatetimeLocalToISO } from '@/lib/prague-time'
import type { AppointmentType, CalendarEventType } from '@/lib/types'

interface AdminEventModalProps {
  /** `saved` říká, jestli se má kalendář přečíst znovu. */
  onClose: (saved: boolean) => void
  /** Přečíst kalendář znovu i po zavření okna (třeba po „Zpět" v toastu). */
  onReload?: () => void
  defaultDate?: string   // 'YYYY-MM-DD' pre-fill the date field
  defaultHour?: number   // pre-fill the start hour
  /** Úprava existující události — formulář se předvyplní a uloží se jako změna. */
  editing?: EditableEvent
  /**
   * Nová událost předvyplněná odjinud (schůzka z poptávky z webu). Volba
   * druhu se nenabízí a „Zpět" u schůzky nechá událost i řádek v Hovorech
   * (jen zruší Meet a pozvánku), aby se text poptávky neztratil.
   */
  prefill?: EventPrefill
  /** Po uložení, před zavřením okna. Chyby si ošetří volající. */
  onSaved?: (eventId: string) => Promise<void>
}

export type EventPrefill = {
  title: string
  description: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  startsAt?: string // ISO
  endsAt?: string   // ISO
  /** Otevřít se „Schůzka přes Google Meet? Ano". */
  meeting?: boolean
  /** Předvybraný druh (R-197); bez něj osobní schůzka, s `meeting` online. */
  appointmentType?: AppointmentType
}

export type EditableEvent = {
  id: string
  type: CalendarEventType
  /** Druh ruční události (R-197). Starší události ho nemají. */
  appointmentType?: AppointmentType | null
  title: string
  description: string | null
  startsAt: string // ISO
  endsAt: string   // ISO
  contactName: string | null
  phone: string | null
  email: string | null
  /** Pro klienta v prostoru (KP22): zakázka, „Vidí klient" a text pro klienta. */
  forClient?: {
    projectId: string | null
    visible: boolean
    title: string | null
    note: string | null
  }
  /** Událost je schůzka s Google Meet (R-114, R-121). */
  meeting?: {
    inviteStatus: string | null
    inviteTo: string | null
    phone: string | null
    remindersOn: boolean
  } | null
  /** Otevřít rovnou s „Schůzka přes Google Meet? Ano" (tlačítko Poslat pozvánku). */
  startAsMeeting?: boolean
}

/** ISO okamžik → hodnota pro `datetime-local` v pražském čase. */
function isoToLocalValue(iso: string): string {
  const { date, time } = isoToPragueDateAndTime(iso)
  return `${date}T${time.slice(0, 5)}`
}

/*
 * Modal se **mountuje až při otevření** (AD08). Dokud byl pořád v DOM,
 * komponenta se nikdy neodmountovala: `useState` inicializátory níž se spustily
 * jedinkrát při načtení stránky a formulář pak navždy nabízel „dnes 10:00",
 * ať se kliklo na jakýkoli slot.
 *
 * Od AD18 je okno Radix dialog — focus trap, `Escape` a `aria-modal` zadarmo.
 */

function toLocalDatetimeValue(date: string, hour: number): string {
  const h = String(hour).padStart(2, '0')
  return `${date}T${h}:00`
}

function localDatetimeToISO(localDt: string): string {
  // The datetime-local input has no timezone info — we treat it as Prague
  // wall-clock time regardless of the browser's own timezone, and convert
  // it to a UTC ISO string correctly across CET/CEST transitions.
  return parsePragueDatetimeLocalToISO(localDt)
}

/** Volno pro klienty není událost (vlastní tabulka, KP14) — jen třetí volba formuláře. */
type FormType = CalendarEventType | 'availability'

const pad2 = (n: number) => String(n).padStart(2, '0')

/**
 * Druh termínu (R-197) — hlavní volba okna. Kolize hlídá databáze jen mezi
 * schůzkami; telefonát smí být ve stejném čase jako schůzka i jiný telefonát.
 */
const APPOINTMENT_CHOICES: { id: AppointmentType; label: string; hint: string; icon: typeof Lock }[] = [
  {
    id: 'meeting',
    label: 'Osobní schůzka',
    hint: 'Sejdete se osobně. Ve stejném čase nesmí být jiná schůzka.',
    icon: Users,
  },
  {
    id: 'online',
    label: 'Online schůzka',
    hint: 'Přes Google Meet nebo jiný odkaz. Ve stejném čase nesmí být jiná schůzka.',
    icon: Video,
  },
  {
    id: 'call',
    label: 'Telefonát',
    hint: 'Jen zavolat. Může být ve stejném čase jako schůzka i jako další telefonát.',
    icon: Phone,
  },
]

/** Vedlejší volby nového záznamu: nejsou to termíny s klientem. */
const OTHER_CHOICES: { id: 'block' | 'availability'; label: string; hint: string; icon: typeof Lock }[] = [
  { id: 'block', label: 'Blokovat čas', hint: 'Klienti v tomhle čase neuvidí volný termín.', icon: Lock },
  { id: 'availability', label: 'Volno pro klienty', hint: 'Čas, kdy si klienti můžou zarezervovat konzultaci.', icon: CalendarClock },
]

/** Výchozí délka podle druhu: telefonát čtvrt hodiny, schůzka hodinu. */
const DEFAULT_MINUTES: Record<AppointmentType, number> = { meeting: 60, online: 60, call: 15 }

/** Hodnota `datetime-local` posunutá o minuty (počítá se v zóně prohlížeče, jako dosud). */
function shiftLocal(local: string, minutes: number): string | null {
  const d = new Date(local)
  if (Number.isNaN(d.getTime())) return null
  const t = new Date(d.getTime() + minutes * 60_000)
  return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}T${pad2(t.getHours())}:${pad2(t.getMinutes())}`
}

function safeIso(local: string): string | null {
  try {
    const iso = parsePragueDatetimeLocalToISO(local)
    return Number.isNaN(Date.parse(iso)) ? null : iso
  } catch {
    return null
  }
}

/** Odkud se vzal telefon doplněný podle e-mailu. */
const PHONE_SOURCE_LABEL: Record<PhoneSource, string> = {
  contacts: 'z Kontaktů',
  calls: 'z Hovorů',
  outreach: 'od AI asistenta',
  projects: 'ze zakázky',
  agent: 'z AI leadu',
}

/** Co klient dostane, podle toho, jestli je telefon a jestli jsou SMS nastavené. */
function remindersPlanText(hasPhone: boolean, smsReady: boolean): string {
  if (hasPhone && smsReady) return 'Den předem e-mail a SMS, hodinu předem e-mail, 10 minut předem SMS.'
  if (hasPhone) return 'Den předem a hodinu předem e-mailem. SMS zatím nejsou nastavené.'
  return 'Den předem a hodinu předem e-mailem. Pro SMS doplňte telefon.'
}

function inviteStatusText(status: string | null): string {
  switch (status) {
    case 'sent':
      return 'Pozvánka klientovi odešla.'
    case 'pending':
    case 'sending':
      return 'Pozvánka se odesílá.'
    case 'failed':
      return 'Pozvánka klientovi neodešla. Pošlete ji znovu z detailu.'
    default:
      return 'Pozvánka se klientovi neposílala.'
  }
}

export function AdminEventModal({ onClose, onReload, defaultDate, defaultHour, editing, prefill, onSaved }: AdminEventModalProps) {
  const today = getPragueTodayISO()
  const initDate = defaultDate ?? today
  const initHour = defaultHour ?? 10

  const [title, setTitle] = useState(editing?.title ?? prefill?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? prefill?.description ?? '')
  const [eventType, setEventType] = useState<FormType>(editing?.type ?? 'manual')
  // Druh termínu (R-197). Schůzka s Meetem je vždy online; starší událost bez
  // druhu se otevře jako osobní schůzka (tak ji hlídá i databáze).
  const [appointmentType, setAppointmentType] = useState<AppointmentType>(
    editing?.appointmentType ??
      (editing?.meeting || editing?.startAsMeeting || (!editing && prefill?.meeting)
        ? 'online'
        : prefill?.appointmentType ?? 'meeting'),
  )
  // Konec, který kdo přepsal ručně, se při změně druhu nepřepíše.
  const [endTouched, setEndTouched] = useState(Boolean(editing) || Boolean(prefill?.endsAt))
  // Volno pro klienty (KP14): den, od–do, délka konzultace, opakování.
  const [avDay, setAvDay] = useState(initDate)
  const [avStart, setAvStart] = useState(`${pad2(Math.min(initHour, 22))}:00`)
  const [avEnd, setAvEnd] = useState(`${pad2(Math.min(initHour + 2, 23))}:00`)
  const [avSlot, setAvSlot] = useState<number>(CONSULTATION_DEFAULT_MINUTES)
  const [avRepeat, setAvRepeat] = useState(false)
  const [avUntil, setAvUntil] = useState('')
  const [contactName, setContactName] = useState(editing?.contactName ?? prefill?.contactName ?? '')
  const [phone, setPhone] = useState(editing?.phone ?? prefill?.phone ?? '')
  const [email, setEmail] = useState(editing?.email ?? prefill?.email ?? '')
  const startIso = editing?.startsAt ?? prefill?.startsAt
  const endIso = editing?.endsAt ?? prefill?.endsAt
  const [startsAt, setStartsAt] = useState(
    startIso ? isoToLocalValue(startIso) : toLocalDatetimeValue(initDate, initHour),
  )
  const [endsAt, setEndsAt] = useState(() => {
    if (endIso) return isoToLocalValue(endIso)
    // Telefonát předvybraný odjinud začíná na čtvrthodině, ne na hodině.
    const start = startIso ? isoToLocalValue(startIso) : toLocalDatetimeValue(initDate, initHour)
    return prefill?.appointmentType === 'call'
      ? shiftLocal(start, DEFAULT_MINUTES.call) ?? toLocalDatetimeValue(initDate, initHour + 1)
      : toLocalDatetimeValue(initDate, initHour + 1)
  })
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  // ─── Pro klienta v prostoru (KP22) ───
  const [clVisible, setClVisible] = useState(editing?.forClient?.visible ?? false)
  const [clProject, setClProject] = useState(editing?.forClient?.projectId ?? '')
  const [clTitle, setClTitle] = useState(editing?.forClient?.title ?? '')
  const [clNote, setClNote] = useState(editing?.forClient?.note ?? '')
  const [clProjects, setClProjects] = useState<ClientSpaceProject[] | null>(null)

  useEffect(() => {
    if (eventType !== 'manual' || clProjects) return
    let alive = true
    listClientSpaceProjects()
      .then((list) => { if (alive) setClProjects(list) })
      .catch((err: unknown) => {
        console.error('[kalendář] zakázky klientského prostoru se nenačetly', err)
        if (alive) setClProjects([])
      })
    return () => { alive = false }
  }, [eventType, clProjects])

  // ─── Schůzka přes Google Meet (R-137) ───
  const existingMeeting = editing?.meeting ?? null
  const [readiness, setReadiness] = useState<MeetingReadiness | null>(null)
  const [meetingOn, setMeetingOn] = useState(
    (editing?.startAsMeeting === true || (!editing && prefill?.meeting === true)) && !existingMeeting,
  )
  const [subjectEdited, setSubjectEdited] = useState<string | null>(null)
  const [introEdited, setIntroEdited] = useState<string | null>(null)
  const [demoUrl, setDemoUrl] = useState('')
  const [reminders, setReminders] = useState(existingMeeting ? existingMeeting.remindersOn : true)
  const [notifyChange, setNotifyChange] = useState(true)

  useEffect(() => {
    if (eventType !== 'manual' || readiness) return
    let alive = true
    getMeetingReadiness()
      .then((r) => {
        if (!alive) return
        setReadiness(r)
        if (!r.available) setMeetingOn(false)
      })
      // Bez odpovědi serveru Meet nabídnout nejde; volba „Ano" se zamkne s vysvětlením.
      .catch((err: unknown) => {
        console.error('[kalendář] nastavení Google Meet se nenačetlo', err)
        if (!alive) return
        setReadiness({ available: false, google: false, mail: false, sms: false, trigger: null })
        setMeetingOn(false)
      })
    return () => { alive = false }
  }, [eventType, readiness])

  // ─── Telefon podle e-mailu: bez něj nejdou SMS připomínky, ať se neopisuje ───
  const [phoneFound, setPhoneFound] = useState<{ phone: string; source: PhoneSource; ambiguous: boolean } | null>(null)
  // E-mail, pro který už se hledalo — smazaný doplněný telefon se znovu nevrátí.
  const phoneLookedUp = useRef<string | null>(null)

  useEffect(() => {
    if (eventType !== 'manual' || phone.trim()) return
    const key = normalizeEmail(email)
    if (!key || phoneLookedUp.current === key) return
    let alive = true
    const timer = setTimeout(() => {
      phoneLookedUp.current = key
      findClientPhone(key)
        .then((found) => {
          if (!alive || !found) return
          // Číslo, které mezitím napsal Kryštof, má přednost.
          setPhone((current) => (current.trim() ? current : found.phone))
          setPhoneFound(found)
        })
        .catch((err: unknown) => console.error('[kalendář] telefon podle e-mailu se nenačetl', err))
    }, 400)
    return () => { alive = false; clearTimeout(timer) }
  }, [eventType, email, phone])

  const startsIso = useMemo(() => safeIso(startsAt), [startsAt])
  const endsIso = useMemo(() => safeIso(endsAt), [endsAt])
  const subject = subjectEdited ?? (startsIso ? defaultSubject(startsIso) : 'Naše schůzka')
  const intro = introEdited ?? (startsIso ? calendarIntro(startsIso, Boolean(demoUrl.trim())) : '')
  const timeChanged =
    Boolean(editing) &&
    (startsIso === null || endsIso === null ||
      Date.parse(startsIso) !== Date.parse(editing!.startsAt) ||
      Date.parse(endsIso) !== Date.parse(editing!.endsAt))
  const inviteSent = existingMeeting?.inviteStatus === 'sent'
  const canMeet = Boolean(readiness?.available && readiness.google && readiness.mail)
  const settingUp = eventType === 'manual' && appointmentType === 'online' && !existingMeeting && meetingOn
  /** Nová schůzka jde jedním formulářem pro celý admin (R-177, SC02). */
  const newMeeting = settingUp && !editing
  const Shell = newMeeting ? 'div' : 'form'

  // Žádné „vrať formulář na dnes 10:00" — stav umírá s odmountováním, takže
  // druhá událost v sezení začíná tam, kam uživatel klikl (AD08).
  const close = (saved: boolean) => onClose(saved)

  /** Hlavní volba okna: osobní schůzka, online schůzka, nebo telefonát. */
  function chooseAppointment(type: AppointmentType) {
    setEventType('manual')
    setAppointmentType(type)
    // Online schůzka u nového termínu rovnou nabídne Google Meet; u úpravy ne,
    // ať se omylem nepošle pozvánka k už domluvenému termínu.
    setMeetingOn(type === 'online' && !existingMeeting && !editing && (readiness === null || readiness.available))
    if (!endTouched) {
      const end = shiftLocal(startsAt, DEFAULT_MINUTES[type])
      if (end) setEndsAt(end)
    }
    setError(null)
  }

  function chooseOther(type: 'block' | 'availability') {
    setEventType(type)
    setMeetingOn(false)
    if (!endTouched) {
      const end = shiftLocal(startsAt, 60)
      if (end) setEndsAt(end)
    }
    setError(null)
  }

  function handleStartsAtChange(val: string) {
    setStartsAt(val)
    // Délka zůstává, dokud konec nikdo nepřepsal ručně.
    if (!endTouched) {
      const minutes = eventType === 'manual' ? DEFAULT_MINUTES[appointmentType] : 60
      const end = shiftLocal(val, minutes)
      if (end) { setEndsAt(end); return }
    }
    // Auto-advance ends_at by 1 hour if it's now before starts_at
    const start = new Date(val)
    const end = new Date(endsAt)
    if (!isNaN(start.getTime()) && end <= start) {
      const newEnd = new Date(start.getTime() + 60 * 60 * 1000)
      const pad = (n: number) => String(n).padStart(2, '0')
      setEndsAt(
        `${newEnd.getFullYear()}-${pad(newEnd.getMonth() + 1)}-${pad(newEnd.getDate())}T${pad(newEnd.getHours())}:${pad(newEnd.getMinutes())}`
      )
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (eventType === 'availability') {
      if (avEnd <= avStart) { setError('Konec musí být po začátku.'); return }
      setError(null)
      startTransition(async () => {
        try {
          await createClientAvailability({
            day: avDay,
            start: avStart,
            end: avEnd,
            slotMinutes: avSlot,
            repeatWeekly: avRepeat,
            repeatUntil: avRepeat && avUntil ? avUntil : null,
          })
          close(true)
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Volno se nepodařilo uložit.')
        }
      })
      return
    }
    if (!title.trim()) { setError('Název je povinný.'); return }
    if (new Date(endsAt) <= new Date(startsAt)) {
      setError('Čas konce musí být po čase začátku.')
      return
    }
    if (settingUp && !email.trim()) {
      setError('Zadejte prosím e-mail klienta. Pošleme na něj pozvánku.')
      return
    }
    if (settingUp && !canMeet) {
      setError('Schůzku přes Google Meet teď nejde založit. Podívejte se na upozornění pod volbou Google Meet.')
      return
    }
    if (eventType === 'manual' && clVisible && !clProject) {
      setError('Vyberte zakázku, ke které událost patří, nebo klientovi událost neukazujte.')
      return
    }
    setError(null)
    startTransition(async () => {
      try {
        const draft = {
          email: email.trim(),
          phone: phone.trim() || null,
          subject,
          intro,
          demoUrl: demoUrl.trim() || null,
          reminders,
        }

        // Nová schůzka jde přes MeetingForm (R-177); sem se dostane jen úprava a převod.
        const payload = {
          title: title.trim(),
          description: description.trim() || null,
          starts_at: localDatetimeToISO(startsAt),
          ends_at: localDatetimeToISO(endsAt),
          event_type: eventType as CalendarEventType,
          appointment_type: eventType === 'manual' ? appointmentType : null,
          // Blokace je soukromá — do Hovorů se nezrcadlí, takže ani kontakt
          // nemá komu patřit.
          contact_name: eventType === 'manual' ? contactName.trim() || null : null,
          phone: eventType === 'manual' ? phone.trim() || null : null,
          email: eventType === 'manual' ? email.trim() || null : null,
        }
        if (!editing) {
          const saved = await saveCalendarEvent(null, payload)
          if (!saved.ok) { setError(saved.error); return }
          const created = saved.data
          const clientErr = await applyForClient(created.id)
          if (created.id) await onSaved?.(created.id)
          close(true)
          if (clientErr) toast.error(clientErr)
          return
        }

        const updated = await saveCalendarEvent(editing.id, payload, {
          notifyClient: Boolean(existingMeeting) && inviteSent && timeChanged && notifyChange,
        })
        if (!updated.ok) { setError(updated.error); return }
        const update = updated.data
        if (existingMeeting && readiness?.available) {
          const saved = await saveMeetingSettings({
            eventId: editing.id,
            email: email.trim() || null,
            phone: phone.trim() || null,
            reminders,
          })
          if (!saved.ok) { setError(saved.error); return }
        }
        const clientErr = await applyForClient(editing.id)
        if (settingUp) {
          const res = await makeEventMeeting({ eventId: editing.id, draft })
          if (!res.ok) { setError(res.error); return }
          await onSaved?.(editing.id)
          close(true)
          announceInvite(res.eventId, 'revert')
          if (clientErr) toast.error(clientErr)
          return
        }
        await onSaved?.(editing.id)
        close(true)
        if (clientErr) toast.error(clientErr)
        else if (update.warning) toast.error(update.warning)
        else if (update.noticeQueued) toast.success('Uloženo. Klient dostane zprávu o změně termínu.')
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Chyba serveru.')
      }
    })
  }

  /** Uloží „Vidí klient" po uložení události. Vrací text chyby, nebo `null`. */
  async function applyForClient(eventId: string | null): Promise<string | null> {
    if (eventType !== 'manual' || !eventId) return null
    const before = editing?.forClient
    const touched = clVisible || before?.visible === true || (before?.projectId ?? '') !== clProject
    if (!touched) return null
    const res = await setEventForClient({
      eventId,
      projectId: clProject || null,
      visible: clVisible,
      title: clTitle.trim() || title.trim(),
      note: clNote.trim(),
    })
    return res.ok ? null : `Událost je uložená, ale klientovi se neukázala: ${res.error}`
  }

  function announceInvite(eventId: string, mode: 'delete' | 'revert') {
    toast.success('Schůzka je v kalendáři. Pozvánka odejde za 15 s.', {
      description: reminders ? 'Připomínky klientovi jsou naplánované.' : undefined,
      duration: 15_000,
      undo: async () => {
        const undone = await undoCalendarMeeting(eventId, mode)
        if (undone.ok) toast.success(mode === 'delete' ? 'Schůzka zrušená, pozvánka neodešla.' : 'Pozvánka neodešla, událost zůstala.')
        else toast.error(undone.error)
        onReload?.()
      },
    })
  }

  const inputCls =
    'w-full border border-navy-100 rounded-chip px-3 py-2 text-sm text-ink placeholder:text-quiet ' +
    'focus:outline-none focus:ring-2 focus:ring-navy-700 focus:border-transparent transition-shadow bg-surface'

  return (
    <Dialog open onOpenChange={open => { if (!open) close(false) }}>
      <DialogContent className={settingUp ? 'max-w-lg' : 'max-w-md'} onEscapeKeyDown={keepDialogForPicker}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <CalendarPlus size={16} strokeWidth={1.5} className="text-navy-600" aria-hidden="true" />
            {editing ? 'Upravit v kalendáři' : 'Přidat do kalendáře'}
          </DialogTitle>
          <DialogDescription>{eventType === 'availability' ? 'Klienti si v tomhle čase zarezervují konzultaci. Co už máte v kalendáři, zůstane obsazené.' : editing ? 'Změňte, co potřebujete, a uložte. Dvě schůzky se překrývat nesmí, telefonát ano.' : 'Dvě schůzky se překrývat nesmí. Telefonát může být ve stejném čase jako schůzka i jako další telefonát.'}</DialogDescription>
        </DialogHeader>

      {/* Nová schůzka má vlastní formulář; formulář ve formuláři HTML nedovolí. */}
      <Shell onSubmit={newMeeting ? undefined : handleSubmit} className="space-y-4">
        {/* Druh termínu (R-197): hlavní volba okna. Blokace se při úpravě nemění
            a schůzka s Meetem zůstává online. */}
        {!(editing && eventType === 'block') && !existingMeeting && (
          <div role="group" aria-labelledby="appointment-choice-label" className="flex flex-col gap-2">
            <span id="appointment-choice-label" className="text-sm font-medium text-ink">Co přidáváte?</span>
            <div className="grid grid-cols-3 gap-2">
              {APPOINTMENT_CHOICES.map(({ id, label, icon: Icon }) => {
                const selected = eventType === 'manual' && appointmentType === id
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => chooseAppointment(id)}
                    className={cn(
                      'flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-chip border px-2 py-2.5 text-center transition-colors duration-150',
                      selected
                        ? 'border-navy-700 bg-navy-50 text-navy-800'
                        : 'border-navy-100 bg-surface text-ink hover:border-navy-200 hover:bg-navy-50/50',
                    )}
                  >
                    <Icon size={18} strokeWidth={1.5} aria-hidden="true" className={selected ? 'text-navy-700' : 'text-quiet'} />
                    <span className="text-xs font-semibold leading-tight">{label}</span>
                  </button>
                )
              })}
            </div>
            {eventType === 'manual' && (
              <p className="text-[11px] leading-snug text-quiet" aria-live="polite">
                {APPOINTMENT_CHOICES.find((c) => c.id === appointmentType)?.hint}
              </p>
            )}
            {!editing && !prefill && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-quiet">Nebo</span>
                {OTHER_CHOICES.map(({ id, label, icon: Icon }) => {
                  const selected = eventType === id
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => chooseOther(id)}
                      className={cn(
                        'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors duration-150',
                        selected
                          ? 'border-navy-700 bg-navy-50 text-navy-800'
                          : 'border-navy-100 bg-surface text-ink hover:border-navy-200 hover:bg-navy-50/50',
                      )}
                    >
                      <Icon size={13} strokeWidth={1.5} aria-hidden="true" />
                      {label}
                    </button>
                  )
                })}
              </div>
            )}
            {eventType !== 'manual' && (
              <p className="text-[11px] leading-snug text-quiet">
                {OTHER_CHOICES.find((c) => c.id === eventType)?.hint}
              </p>
            )}
          </div>
        )}

        {/* Google Meet ano/ne (R-140) — jen u online schůzky, hned pod druhem */}
        {eventType === 'manual' && appointmentType === 'online' && !existingMeeting && (
          <div role="group" aria-labelledby="meet-choice-label" className="flex flex-col gap-1.5">
            <span id="meet-choice-label" className="text-sm font-medium text-ink">Založit odkaz přes Google Meet?</span>
            <div className="grid grid-cols-2 gap-2">
              {([
                { on: false, label: 'Ne' },
                { on: true, label: 'Ano' },
              ] as const).map(({ on, label }) => {
                const selected = meetingOn === on
                const disabled = on && readiness !== null && !readiness.available
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => setMeetingOn(on)}
                    className={cn(
                      'flex min-h-11 items-center justify-center gap-1.5 rounded-chip border px-3 text-sm font-medium transition-colors duration-150',
                      'disabled:cursor-not-allowed disabled:opacity-50',
                      selected
                        ? 'border-navy-400 bg-navy-50 text-navy-800'
                        : 'border-navy-100 bg-surface text-ink hover:border-navy-200 hover:bg-navy-50/50',
                    )}
                  >
                    {on && <Video size={14} strokeWidth={1.5} aria-hidden="true" />}
                    {label}
                  </button>
                )
              })}
            </div>
            <p className="text-[11px] leading-snug text-quiet">
              {readiness !== null && !readiness.available
                ? 'Schůzku přes Google Meet teď nejde založit.'
                : meetingOn
                  ? 'Klient dostane pozvánku s odkazem a připomínky. V kalendáři bude fialová.'
                  : 'Bez pozvánky. Odkaz na jinou schůzku můžete napsat do popisu.'}
            </p>
          </div>
        )}

        {eventType === 'availability' && (
          <div className="space-y-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="av-day" className="text-sm font-medium text-ink">Den *</label>
              <input id="av-day" type="date" value={avDay} min={today} onChange={e => setAvDay(e.target.value)} className={inputCls} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="av-start" className="text-sm font-medium text-ink">Od *</label>
                <input id="av-start" type="time" step={900} value={avStart} onChange={e => setAvStart(e.target.value)} className={inputCls} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="av-end" className="text-sm font-medium text-ink">Do *</label>
                <input id="av-end" type="time" step={900} value={avEnd} onChange={e => setAvEnd(e.target.value)} className={inputCls} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="av-slot" className="text-sm font-medium text-ink">Délka jedné konzultace</label>
              <select id="av-slot" value={avSlot} onChange={e => setAvSlot(Number(e.target.value))} className={cn(inputCls, 'min-h-11')}>
                {CONSULTATION_SLOT_MINUTES.map(m => <option key={m} value={m}>{m} minut</option>)}
              </select>
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink">
              <input type="checkbox" checked={avRepeat} onChange={e => setAvRepeat(e.target.checked)} className="h-4 w-4 accent-navy-700" />
              Opakovat každý týden
            </label>
            {avRepeat && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="av-until" className="text-sm font-medium text-ink">Opakovat do (nepovinné)</label>
                <input id="av-until" type="date" value={avUntil} min={avDay} onChange={e => setAvUntil(e.target.value)} className={inputCls} />
                <p className="text-[11px] leading-snug text-quiet">Bez data se volno opakuje, dokud ho nesmažete.</p>
              </div>
            )}
          </div>
        )}

        {newMeeting && (
          <MeetingForm
            context={{ kind: 'kalendar' }}
            initial={{
              title: title.trim() || undefined,
              startsAt: safeIso(startsAt),
              minutes: (() => {
                const s = safeIso(startsAt)
                const e = safeIso(endsAt)
                return s && e ? Math.round((Date.parse(e) - Date.parse(s)) / 60_000) : 60
              })(),
              note: description.trim() || null,
              guests:
                contactName.trim() || email.trim() || phone.trim()
                  ? [{ contactId: null, name: contactName.trim(), email: email.trim(), phone: phone.trim() }]
                  : [],
            }}
            onCancel={() => close(false)}
            onReload={onReload}
            onDone={async (eventId) => {
              await onSaved?.(eventId)
              close(true)
            }}
          />
        )}

        {eventType !== 'availability' && !newMeeting && <>
        {/* Title */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-ink">
            Název *
          </label>
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder={eventType === 'block' ? 'Např. Nedostupný' : appointmentType === 'call' ? 'Např. Zavolat Novákovi' : 'Např. Schůzka s partnerem'}
            maxLength={120}
            className={inputCls}
            autoFocus
          />
        </div>

        {/* Times */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-ink">
              Začátek *
            </label>
            <input
              type="datetime-local"
              value={startsAt}
              onChange={e => handleStartsAtChange(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-ink">
              Konec *
            </label>
            <input
              type="datetime-local"
              value={endsAt}
              min={startsAt}
              onChange={e => { setEndsAt(e.target.value); setEndTouched(true) }}
              className={inputCls}
            />
          </div>
        </div>

        {/* Kontakt (AD10) — jen u událostí, blokace se nezrcadlí */}
        {eventType === 'manual' && (
          <div className="flex flex-col gap-2 rounded-chip border border-navy-100 bg-navy-50/40 p-3">
            <p className="text-sm font-medium text-ink">
              Kontakt (nepovinné)
            </p>
            <p className="text-[11px] leading-snug text-quiet">
              Začněte psát jméno, firmu nebo telefon a vyberte z Kontaktů. Telefon a e-mail se doplní samy.
            </p>
            <ContactPicker
              value={contactName}
              onChange={setContactName}
              onPick={(c) => {
                setContactName(c.name)
                // Prázdné pole se doplní, ručně napsané se přepíše jen tím, co kontakt opravdu má.
                if (c.phone) setPhone(c.phone)
                if (c.email) setEmail(c.email)
              }}
              className={inputCls}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="Telefon"
                maxLength={40}
                className={inputCls}
              />
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder={settingUp ? 'E-mail (povinný)' : 'E-mail'}
                required={settingUp}
                maxLength={200}
                className={inputCls}
              />
            </div>
            {phoneFound && phone === phoneFound.phone && (
              <p className="text-[11px] leading-snug text-quiet" aria-live="polite">
                Telefon je doplněný podle e-mailu {PHONE_SOURCE_LABEL[phoneFound.source]}.
                {phoneFound.ambiguous ? ' U klienta je uložené i jiné číslo, zkontrolujte ho.' : ''}
              </p>
            )}
          </div>
        )}

        {/* Schůzka přes Google Meet (R-137) — jen u událostí */}
        {eventType === 'manual' && existingMeeting && (
          <div className="flex flex-col gap-2 rounded-chip border border-navy-100 bg-navy-50/40 p-3">
            <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <Video size={14} strokeWidth={1.5} aria-hidden="true" className="text-navy-700" />
              Schůzka přes Google Meet
            </p>
            <p className="text-[11px] leading-snug text-quiet">{inviteStatusText(existingMeeting.inviteStatus)}</p>
            {readiness?.available && (
              <ReminderCheckbox
                checked={reminders}
                onChange={setReminders}
                hint={remindersPlanText(Boolean(phone.trim()), Boolean(readiness.sms))}
              />
            )}
            {inviteSent && timeChanged && (
              <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={notifyChange}
                  onChange={(e) => setNotifyChange(e.target.checked)}
                  className="mt-0.5 size-5 shrink-0 accent-navy-700"
                />
                <span>
                  Poslat klientovi zprávu o změně termínu
                  <span className="block text-[11px] leading-snug text-quiet">
                    {existingMeeting.phone ? 'E-mailem a SMS' : 'E-mailem'} s novým časem. Odkaz na připojení zůstává.
                  </span>
                </span>
              </label>
            )}
            {reminders && readiness?.available && readiness.trigger !== true && <TriggerWarning neverRan={readiness.trigger === null} />}
          </div>
        )}

        {settingUp && !readiness && (
          <p className="text-xs text-quiet">Načítám nastavení Google Meet…</p>
        )}

        {settingUp && readiness?.available && (
          <div className="flex flex-col gap-3 rounded-chip border border-navy-100 p-3">
            <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <Video size={14} strokeWidth={1.5} aria-hidden="true" className="text-navy-700" />
              Pozvánka pro klienta
            </p>

            {meetingOn && !readiness.google && (
              <p className="text-xs text-quiet">
                Odkaz na Meet vzniká ve vašem Google Kalendáři. Nejdřív ho propojte{' '}
                <a href="/dashboard/profil#google" className="font-semibold text-navy-700 underline-offset-4 hover:underline">
                  v Profilu
                </a>
                .
              </p>
            )}
            {meetingOn && readiness.google && !readiness.mail && (
              <p className="text-xs text-quiet">Odesílání e-mailů z vizeon.cz není nastavené, pozvánka by neodešla.</p>
            )}

            {meetingOn && canMeet && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="meeting-subject" className="text-sm font-medium text-ink">Předmět</label>
                  <input
                    id="meeting-subject"
                    type="text"
                    value={subject}
                    maxLength={200}
                    onChange={(e) => setSubjectEdited(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="meeting-intro" className="text-sm font-medium text-ink">Text pozvánky</label>
                  <textarea
                    id="meeting-intro"
                    value={intro}
                    rows={8}
                    maxLength={4000}
                    onChange={(e) => setIntroEdited(e.target.value)}
                    className={cn(inputCls, 'resize-y')}
                  />
                  <p className="flex items-start gap-1.5 text-[11px] leading-snug text-quiet">
                    Pod text sami doplníme termín, tlačítko Připojit se, ukázku a váš podpis. Přiložíme i soubor do kalendáře.
                  </p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="meeting-demo" className="text-sm font-medium text-ink">Odkaz na ukázku (nepovinné)</label>
                  <input
                    id="meeting-demo"
                    type="url"
                    inputMode="url"
                    value={demoUrl}
                    maxLength={500}
                    placeholder="https://…"
                    onChange={(e) => setDemoUrl(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <ReminderCheckbox
                  checked={reminders}
                  onChange={setReminders}
                  hint={remindersPlanText(Boolean(phone.trim()), readiness.sms)}
                />
                {reminders && readiness.trigger !== true && <TriggerWarning neverRan={readiness.trigger === null} />}
              </div>
            )}
          </div>
        )}

        {/* Description (only for manual events) */}
        {eventType === 'manual' && (
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-ink">
              Poznámka (nepovinné)
            </label>
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Detail nebo připomínka…"
              className={cn(inputCls, 'resize-none')}
            />
          </div>
        )}

        {/* Ukázat klientovi v prostoru (KP22, D-K21) */}
        {eventType === 'manual' && (
          <div role="group" aria-labelledby="for-client-label" className="flex flex-col gap-1.5">
            <span id="for-client-label" className="text-sm font-medium text-ink">Ukázat klientovi v jeho prostoru?</span>
            <div className="grid grid-cols-2 gap-2">
              {([
                { on: false, label: 'Ne' },
                { on: true, label: 'Ano' },
              ] as const).map(({ on, label }) => {
                const selected = clVisible === on
                const disabled = on && clProjects !== null && clProjects.length === 0 && !clProject
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => {
                      setClVisible(on)
                      if (on && !clTitle.trim()) setClTitle(title.trim())
                    }}
                    className={cn(
                      'flex min-h-11 items-center justify-center rounded-chip border px-3 text-sm font-medium transition-colors duration-150',
                      'disabled:cursor-not-allowed disabled:opacity-50',
                      selected
                        ? 'border-navy-400 bg-navy-50 text-navy-800'
                        : 'border-navy-100 bg-surface text-ink hover:border-navy-200 hover:bg-navy-50/50',
                    )}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
            {clProjects !== null && clProjects.length === 0 && !clProject && (
              <p className="text-[11px] leading-snug text-quiet">
                Zatím nemáte klienta s přístupem do prostoru. Pozvěte ho u zakázky (Pozvat do prostoru).
              </p>
            )}
            {clVisible && (
              <div className="mt-1 flex flex-col gap-3 rounded-chip border border-navy-100 p-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="for-client-project" className="text-sm font-medium text-ink">Zakázka</label>
                  <select
                    id="for-client-project"
                    value={clProject}
                    onChange={(e) => setClProject(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Vyberte zakázku…</option>
                    {clProject && !(clProjects ?? []).some((p) => p.id === clProject) && (
                      <option value={clProject}>Zakázka bez přístupu do prostoru</option>
                    )}
                    {(clProjects ?? []).map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="for-client-title" className="text-sm font-medium text-ink">Jak se to jmenuje u klienta</label>
                  <input
                    id="for-client-title"
                    type="text"
                    value={clTitle}
                    maxLength={120}
                    onChange={(e) => setClTitle(e.target.value)}
                    placeholder="Třeba: Schůzka k návrhu úvodní stránky"
                    className={inputCls}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="for-client-note" className="text-sm font-medium text-ink">Poznámka pro klienta (nepovinné)</label>
                  <textarea
                    id="for-client-note"
                    value={clNote}
                    onChange={(e) => setClNote(e.target.value)}
                    rows={2}
                    maxLength={500}
                    placeholder="Co si má připravit, kde se sejdete…"
                    className={cn(inputCls, 'resize-none')}
                  />
                </div>
                <p className="text-[11px] leading-snug text-quiet">
                  Klient uvidí jen tenhle název a poznámku, čas a odkaz na Google Meet. Váš interní název, popis a kontakt neuvidí.
                </p>
              </div>
            )}
          </div>
        )}

        </>}

        {error && !newMeeting && (
          <p className="rounded-chip border border-danger/30 bg-danger/5 px-3 py-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}

        {!newMeeting && <div className="flex gap-2 pt-1">
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-[15px] font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-60"
          >
            {isPending
              ? <><Loader2 size={14} strokeWidth={1.5} className="animate-spin" /> Ukládám…</>
              : settingUp
                ? 'Poslat pozvánku'
                : editing
                  ? 'Uložit změny'
                  : eventType === 'availability'
                    ? 'Uložit volno'
                    : eventType === 'block'
                      ? 'Blokovat čas'
                      : appointmentType === 'call'
                        ? 'Uložit telefonát'
                        : 'Uložit schůzku'
            }
          </button>
          <button
            type="button"
            onClick={() => close(false)}
            className="inline-flex min-h-11 items-center rounded-full border border-input px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-navy-50"
          >
            Zrušit
          </button>
        </div>}
      </Shell>
      </DialogContent>
    </Dialog>
  )
}

function ReminderCheckbox({
  checked,
  onChange,
  hint,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  hint: string
}) {
  return (
    <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-5 shrink-0 accent-navy-700"
      />
      <span>
        Připomenout klientovi
        <span className="block text-[11px] leading-snug text-quiet">{hint}</span>
      </span>
    </label>
  )
}

function TriggerWarning({ neverRan }: { neverRan: boolean }) {
  return (
    <p className="rounded-chip border border-navy-100 bg-surface px-3 py-2 text-[11px] leading-snug text-quiet">
      {neverRan
        ? 'Spouštěč připomínek ještě neběžel. Dokud ho nenastavíte, připomínky počkají.'
        : 'Spouštěč připomínek teď neběží. Připomínky odejdou, až se zase rozběhne.'}
    </p>
  )
}
