'use client'

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { Loader2, UserPlus, UserRound, Video, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { ContactPicker, keepDialogForPicker } from '@/components/admin/contact-picker'
import { domluvitSchuzku, getMeetingReadiness, undoCalendarMeeting, type MeetingReadiness } from '@/app/meeting-actions'
import { listClientSpaceProjects, type ClientSpaceProject } from '@/app/calendar-client-actions'
import { calendarIntro, defaultSubject } from '@/lib/admin/meeting-email'
import { approxIso, initialSlot, pragueParts } from '@/lib/admin/meeting-slot'
import {
  MEETING_DURATIONS,
  canSendInvites,
  defaultMeetingTitle,
  durationLabel,
  guestPayload,
  hasGuest,
  invitableGuests,
  looksLikeEmail,
  nearestDuration,
  validateMeetingForm,
  type GuestDraft,
} from '@/lib/admin/meetings/form'
import type { MeetingContext } from '@/lib/admin/meetings/entry'
import { cn } from '@/lib/utils'

/**
 * Jeden formulář schůzky s Google Meet pro celý admin (R-177, SC02): Kalendář,
 * Hovory, Kontakt, Poptávky, AI asistent a okno Poslat e-mail. Kontakty
 * (víc, i nový), den a čas, délka, poznámka, zakázka, pozvánka a připomínky.
 * Jedna hlavní akce „Domluvit schůzku"; pozvánka čeká 15 s na „Zpět".
 */

export type MeetingFormInitial = {
  title?: string
  /** Začátek (ISO); bez něj zítra v 10:00. */
  startsAt?: string | null
  minutes?: number
  note?: string | null
  guests?: Omit<GuestDraft, 'key'>[]
  subject?: string
  /** Pevný úvod pozvánky (okno e-mailu, asistent); bez něj se skládá podle času. */
  intro?: string
  demoUrl?: string | null
  projectId?: string | null
  /** Věta nad formulářem, třeba co klient řekl v hovoru. */
  hint?: string | null
}

const inputCls =
  'w-full rounded-chip border border-navy-100 bg-surface px-3 py-2 text-sm text-ink placeholder:text-quiet ' +
  'focus:outline-none focus:ring-2 focus:ring-navy-700 focus:border-transparent transition-shadow'
const fieldCls = cn(inputCls, 'min-h-11')
const labelCls = 'text-sm font-medium text-ink'
const hintCls = 'text-xs leading-snug text-quiet'

let guestSeq = 0
const newKey = () => `g${++guestSeq}`

function remindersPlanText(hasPhone: boolean, smsReady: boolean): string {
  if (hasPhone && smsReady) return 'Den předem e-mail a SMS, hodinu předem e-mail, 10 minut předem SMS.'
  if (hasPhone) return 'Den předem a hodinu předem e-mailem. SMS zatím nejsou nastavené.'
  return 'Den předem a hodinu předem e-mailem. Pro SMS doplňte telefon v Kontaktech.'
}

export function MeetingForm({
  context,
  initial = {},
  onDone,
  onCancel,
  onReload,
  readiness: knownReadiness,
}: {
  context: MeetingContext
  initial?: MeetingFormInitial
  /** Nastavení Google a pošty, když ho volající už zná; jinak se načte. */
  readiness?: MeetingReadiness
  /** Po úspěšném založení (okno se má zavřít). */
  onDone: (eventId: string) => void
  onCancel: () => void
  /** Přečíst data znovu i po „Zpět" v oznámení. */
  onReload?: () => void
}) {
  const ids = useId()
  const first = useMemo(() => {
    if (initial.startsAt && Date.parse(initial.startsAt) > Date.now()) return pragueParts(new Date(initial.startsAt))
    return initialSlot(null, new Date().toISOString())
  }, [initial.startsAt])

  const [guests, setGuests] = useState<GuestDraft[]>(() => (initial.guests ?? []).map((g) => ({ ...g, key: newKey() })))
  const [titleEdited, setTitleEdited] = useState<string | null>(initial.title ?? null)
  const [date, setDate] = useState(first.date)
  const [time, setTime] = useState(first.time)
  const [minutes, setMinutes] = useState<number>(() => nearestDuration(initial.minutes))
  const [note, setNote] = useState(initial.note ?? '')
  const [projectId, setProjectId] = useState(initial.projectId ?? '')
  const [clientVisible, setClientVisible] = useState(false)
  const [sendInvites, setSendInvites] = useState(true)
  const [subjectEdited, setSubjectEdited] = useState<string | null>(initial.subject ?? null)
  const [introEdited, setIntroEdited] = useState<string | null>(initial.intro ?? null)
  const [demoUrl, setDemoUrl] = useState(initial.demoUrl ?? '')
  const [reminders, setReminders] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  // Našeptávač a nový kontakt
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [newPhone, setNewPhone] = useState('')

  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus()
  }, [])

  const [readiness, setReadiness] = useState<MeetingReadiness | null>(knownReadiness ?? null)
  const [projects, setProjects] = useState<ClientSpaceProject[] | null>(null)

  useEffect(() => {
    let alive = true
    if (!knownReadiness) {
      getMeetingReadiness()
        .then((r) => { if (alive) setReadiness(r) })
        .catch((err: unknown) => {
          console.error('[schůzka] nastavení Google Meet se nenačetlo', err)
          if (alive) setReadiness({ available: false, google: false, mail: false, sms: false, trigger: null })
        })
    }
    listClientSpaceProjects()
      .then((list) => { if (alive) setProjects(list) })
      .catch((err: unknown) => {
        console.error('[schůzka] zakázky se nenačetly', err)
        if (alive) setProjects([])
      })
    return () => { alive = false }
  }, [knownReadiness])

  const startsIso = approxIso(date, time)
  const title = titleEdited ?? defaultMeetingTitle(guests)
  const subject = subjectEdited ?? (startsIso ? defaultSubject(startsIso) : 'Naše schůzka')
  const intro = introEdited ?? (startsIso ? calendarIntro(startsIso, Boolean(demoUrl.trim())) : '')
  const invitable = invitableGuests(guests)
  const inviteOn = sendInvites && canSendInvites(guests) && Boolean(readiness?.mail)
  const withoutEmail = guests.filter((g) => !looksLikeEmail(g.email))
  const blocked = readiness !== null && (!readiness.available || !readiness.google)

  function addGuest(g: Omit<GuestDraft, 'key'>) {
    if (hasGuest(guests, g)) {
      setError('Tenhle kontakt už na schůzce je.')
      return
    }
    setError(null)
    setGuests((list) => [...list, { ...g, key: newKey() }])
  }

  function openNewContact() {
    const typed = query.trim()
    setAdding(true)
    if (looksLikeEmail(typed)) {
      setNewEmail(typed)
      setQuery('')
    }
  }

  function confirmNewContact() {
    const name = query.trim()
    const email = newEmail.trim()
    const phone = newPhone.trim()
    if (!name && !email && !phone) {
      setError('Napište jméno, e-mail nebo telefon nového kontaktu.')
      return
    }
    if (email && !looksLikeEmail(email)) {
      setError('E-mail nového kontaktu nejde přečíst. Zkontrolujte ho prosím.')
      return
    }
    addGuest({ contactId: null, name: name || email || phone, email, phone })
    setQuery('')
    setNewEmail('')
    setNewPhone('')
    setAdding(false)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    const problem = validateMeetingForm({ title, date, time, minutes, guests, sendInvites: inviteOn, subject, intro })
    if (problem) {
      setError(problem)
      return
    }
    if (blocked) {
      setError('Schůzku přes Google Meet teď nejde založit. Podívejte se na upozornění nahoře.')
      return
    }
    setError(null)
    start(async () => {
      try {
        const result = await domluvitSchuzku({
          context,
          title: title.trim(),
          date,
          time,
          minutes,
          note: note.trim() || null,
          guests: guestPayload(guests),
          projectId: projectId || null,
          clientVisible: Boolean(projectId) && clientVisible,
          sendInvites: inviteOn,
          subject: subject.trim(),
          intro: intro.trim(),
          demoUrl: demoUrl.trim() || null,
          reminders,
        })
        if (!result.ok) {
          setError(result.error)
          return
        }
        onDone(result.eventId)
        const eventId = result.eventId
        const mode = result.undo
        toast.success(result.invitesQueued > 0 ? 'Schůzka je v kalendáři. Pozvánka odejde za 15 s.' : 'Schůzka je v kalendáři.', {
          description: reminders && result.invitesQueued > 0 ? 'Připomínky jsou naplánované.' : undefined,
          duration: 15_000,
          undo: async () => {
            const undone = await undoCalendarMeeting(eventId, mode)
            if (undone.ok) toast.success(mode === 'delete' ? 'Schůzka zrušená, pozvánka neodešla.' : 'Pozvánka neodešla, událost zůstala v kalendáři.')
            else toast.error(undone.error)
            onReload?.()
          },
        })
        if (result.warning) toast.error(result.warning)
      } catch (err) {
        setError(err instanceof Error && err.message ? err.message : 'Schůzku se nepodařilo založit. Zkuste to prosím znovu.')
      }
    })
  }

  return (
    <form ref={formRef} onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {initial.hint && <p className={hintCls}>{initial.hint}</p>}

      {readiness !== null && !readiness.available && (
        <p className="rounded-chip border border-navy-100 bg-navy-50/60 px-3 py-2 text-sm text-ink">
          Schůzku přes Google Meet teď nejde založit. Databáze čeká na aktualizaci.
        </p>
      )}
      {readiness !== null && readiness.available && !readiness.google && (
        <p className="rounded-chip border border-navy-100 bg-navy-50/60 px-3 py-2 text-sm text-ink">
          Odkaz na Meet vzniká ve vašem Google Kalendáři. Nejdřív ho{' '}
          <a href="/dashboard/profil#google" className="font-semibold text-navy-700 underline-offset-4 hover:underline">
            propojte v Profilu
          </a>
          .
        </p>
      )}

      {/* Kontakty */}
      <fieldset className="flex flex-col gap-2">
        <legend className={cn(labelCls, 'mb-1.5')}>Kdo přijde</legend>
        {guests.length > 0 && (
          <ul className="flex flex-col gap-1.5" aria-label="Kontakty na schůzce">
            {guests.map((g) => (
              <li key={g.key} className="flex items-center gap-2 rounded-chip border border-navy-100 bg-navy-50/40 pl-3">
                <UserRound size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-quiet" />
                <span className="min-w-0 flex-1 py-1.5">
                  <span className="block truncate text-sm font-medium text-ink">{g.name || g.email || g.phone}</span>
                  <span className="block truncate text-xs text-quiet">
                    {looksLikeEmail(g.email) ? [g.email, g.phone].filter(Boolean).join(' · ') : 'Bez e-mailu, pozvánku nedostane'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setGuests((list) => list.filter((x) => x.key !== g.key))}
                  aria-label={`Odebrat ${g.name || g.email || 'kontakt'}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-chip text-quiet transition-colors hover:bg-navy-50 hover:text-navy-700"
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <ContactPicker
          value={query}
          onChange={setQuery}
          onPick={(c) => {
            addGuest({ contactId: c.id, name: c.name, email: c.email ?? '', phone: c.phone ?? '' })
            setQuery('')
            setAdding(false)
          }}
          placeholder={guests.length > 0 ? 'Přidat další kontakt' : 'Jméno, firma, e-mail nebo telefon'}
          className={fieldCls}
        />
        {!adding ? (
          <button
            type="button"
            onClick={openNewContact}
            className="inline-flex min-h-11 items-center gap-2 self-start rounded-full px-3 text-sm font-medium text-navy-700 transition-colors hover:bg-navy-50"
          >
            <UserPlus size={16} strokeWidth={1.5} aria-hidden="true" />
            {query.trim() && !looksLikeEmail(query) ? `Přidat „${query.trim()}" jako nový kontakt` : 'Nový kontakt'}
          </button>
        ) : (
          <div className="flex flex-col gap-2 rounded-chip border border-navy-100 p-3">
            <p className="text-xs text-quiet">Nový kontakt se uloží do Kontaktů.</p>
            <input
              aria-label="Jméno nového kontaktu"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Jméno"
              maxLength={120}
              className={fieldCls}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="email"
                aria-label="E-mail nového kontaktu"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="E-mail"
                maxLength={254}
                className={fieldCls}
              />
              <input
                type="tel"
                aria-label="Telefon nového kontaktu"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="Telefon"
                maxLength={40}
                className={fieldCls}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={confirmNewContact}
                className="inline-flex min-h-11 items-center rounded-full border border-navy-200 px-4 text-sm font-semibold text-navy-800 transition-colors hover:bg-navy-50"
              >
                Přidat kontakt
              </button>
              <button
                type="button"
                onClick={() => { setAdding(false); setNewEmail(''); setNewPhone('') }}
                className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium text-quiet transition-colors hover:bg-navy-50"
              >
                Zavřít
              </button>
            </div>
          </div>
        )}
      </fieldset>

      {/* Název */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${ids}-title`} className={labelCls}>Název</label>
        <input
          id={`${ids}-title`}
          value={title}
          onChange={(e) => setTitleEdited(e.target.value)}
          maxLength={120}
          className={fieldCls}
        />
      </div>

      {/* Kdy */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-date`} className={labelCls}>Den</label>
          <input id={`${ids}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={fieldCls} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-time`} className={labelCls}>Čas</label>
          <input id={`${ids}-time`} type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} required className={fieldCls} />
        </div>
        <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
          <label htmlFor={`${ids}-len`} className={labelCls}>Délka</label>
          <select id={`${ids}-len`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={fieldCls}>
            {MEETING_DURATIONS.map((m) => (
              <option key={m} value={m}>{durationLabel(m)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Poznámka */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${ids}-note`} className={labelCls}>Poznámka (nepovinné)</label>
        <textarea
          id={`${ids}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="O čem bude řeč, co připravit…"
          className={cn(inputCls, 'resize-none')}
        />
      </div>

      {/* Zakázka */}
      {projects !== null && (projects.length > 0 || projectId) && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-project`} className={labelCls}>Zakázka (nepovinné)</label>
          <select id={`${ids}-project`} value={projectId} onChange={(e) => setProjectId(e.target.value)} className={fieldCls}>
            <option value="">Bez zakázky</option>
            {projectId && !projects.some((p) => p.id === projectId) && <option value={projectId}>Zakázka bez přístupu do prostoru</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          {projectId && (
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input
                type="checkbox"
                checked={clientVisible}
                onChange={(e) => setClientVisible(e.target.checked)}
                className="size-5 shrink-0 accent-navy-700"
              />
              Ukázat klientovi v jeho prostoru
            </label>
          )}
        </div>
      )}

      {/* Pozvánka */}
      <div className="flex flex-col gap-2 rounded-chip border border-navy-100 p-3">
        <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={inviteOn}
            disabled={!canSendInvites(guests) || readiness?.mail === false}
            onChange={(e) => setSendInvites(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-navy-700 disabled:opacity-50"
          />
          <span>
            <span className="flex items-center gap-1.5">
              <Video size={14} strokeWidth={1.5} aria-hidden="true" className="text-navy-700" />
              Poslat pozvánku
            </span>
            <span className={cn(hintCls, 'block')}>
              {readiness?.mail === false
                ? 'Odesílání e-mailů z vizeon.cz není nastavené. Schůzka vznikne, pozvánku pošlete sami.'
                : !canSendInvites(guests)
                  ? 'Pozvánka jde jen na e-mail. Přidejte kontakt s e-mailem.'
                  : `E-mail s odkazem na Meet, souborem do kalendáře a potvrzením účasti: ${invitable.map((g) => g.name || g.email).join(', ')}.`}
            </span>
          </span>
        </label>
        {inviteOn && withoutEmail.length > 0 && (
          <p className={hintCls}>Bez pozvánky: {withoutEmail.map((g) => g.name || g.phone).join(', ')} (nemá e-mail).</p>
        )}
        {inviteOn && (
          <details className="group" open={initial.intro !== undefined}>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-navy-700">
              Upravit text pozvánky
            </summary>
            <div className="mt-2 flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-subject`} className={labelCls}>Předmět</label>
                <input
                  id={`${ids}-subject`}
                  value={subject}
                  maxLength={200}
                  onChange={(e) => setSubjectEdited(e.target.value)}
                  className={fieldCls}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-intro`} className={labelCls}>Text pozvánky</label>
                <textarea
                  id={`${ids}-intro`}
                  value={intro}
                  rows={7}
                  maxLength={4000}
                  onChange={(e) => setIntroEdited(e.target.value)}
                  className={cn(inputCls, 'resize-y')}
                />
                <p className={hintCls}>Pod text sami doplníme termín, tlačítko Připojit se, odkaz na potvrzení účasti a váš podpis.</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-demo`} className={labelCls}>Odkaz na ukázku (nepovinné)</label>
                <input
                  id={`${ids}-demo`}
                  type="url"
                  inputMode="url"
                  value={demoUrl}
                  maxLength={500}
                  placeholder="https://…"
                  onChange={(e) => setDemoUrl(e.target.value)}
                  className={fieldCls}
                />
              </div>
            </div>
          </details>
        )}
        {inviteOn && (
          <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={reminders}
              onChange={(e) => setReminders(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-navy-700"
            />
            <span>
              Připomenout
              <span className={cn(hintCls, 'block')}>
                {remindersPlanText(invitable.some((g) => g.phone.trim()), Boolean(readiness?.sms))}
              </span>
            </span>
          </label>
        )}
        {inviteOn && reminders && readiness?.available && readiness.trigger !== true && (
          <p className={hintCls}>
            {readiness.trigger === null
              ? 'Spouštěč připomínek ještě neběžel. Dokud ho nenastavíte, připomínky počkají.'
              : 'Spouštěč připomínek teď neběží. Připomínky odejdou, až se zase rozběhne.'}
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-chip border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          disabled={pending || readiness === null}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-[15px] font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-60"
        >
          {pending ? (
            <>
              <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" /> Zakládám schůzku…
            </>
          ) : (
            'Domluvit schůzku'
          )}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="inline-flex min-h-11 items-center rounded-full border border-input px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-navy-50"
        >
          Zrušit
        </button>
      </div>
    </form>
  )
}

/** Formulář v okně. Escape v našeptávači zavře jen našeptávač. */
export function MeetingDialog({
  open,
  onOpenChange,
  title = 'Domluvit schůzku',
  description = 'Odkaz na Google Meet, schůzka v kalendáři a pozvánka každému kontaktu.',
  context,
  initial,
  onDone,
  onReload,
  readiness,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  description?: string
  context: MeetingContext
  initial?: MeetingFormInitial
  onDone?: (eventId: string) => void
  onReload?: () => void
  readiness?: MeetingReadiness
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] max-w-lg overflow-y-auto"
        onEscapeKeyDown={keepDialogForPicker}
        // Fokus dá formulář do pole kontaktů, ne Radix na „Odebrat" u prvního kontaktu.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {open && (
          <MeetingForm
            context={context}
            initial={initial}
            onCancel={() => onOpenChange(false)}
            onReload={onReload}
            readiness={readiness}
            onDone={(id) => {
              onOpenChange(false)
              onDone?.(id)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
