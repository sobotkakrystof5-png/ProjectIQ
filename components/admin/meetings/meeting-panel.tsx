'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Briefcase, Clock, ExternalLink, Loader2, Mic, RotateCw, User, UserPlus, Video, X } from 'lucide-react'
import {
  addMeetingGuest,
  getMeetingPanel,
  removeMeetingGuest,
  resendGuestInviteAction,
  restoreMeetingGuest,
  undoAddMeetingGuest,
  type MeetingPanelData,
} from '@/app/meeting-actions'
import { MeetingReschedule } from '@/components/admin/meeting-reschedule'
import { PrepSection } from '@/components/admin/meetings/prep-section'
import { RecordingSend, meetingSummaryRecipients } from '@/components/admin/meetings/recording-send'
import { WhatsappCompose } from '@/components/admin/meetings/whatsapp-compose'
import type { WhatsappMeeting, WhatsappSent } from '@/lib/admin/meetings/whatsapp'
import { ContactPicker } from '@/components/admin/contact-picker'
import { SECTION_LABEL } from '@/components/admin/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { attendanceMarkOf, ATTENDANCE_MARK_LABELS, type AttendanceMark } from '@/lib/admin/attendance-mark'
import { looksLikeEmail } from '@/lib/admin/meetings/form'
import { staffAccent } from '@/lib/ws/staff-colors'
import { cn } from '@/lib/utils'

/**
 * Detail schůzky všude stejně (R-177, SC03): čas, Připojit se, hosté s účastí
 * a stavem pozvánky, Přidat kontakt, Odebrat, Poslat znovu, Posunout a Zrušit,
 * zakázka, kontakt a po schůzce nahrávka. Kalendář (i jeho kopie v Dnes
 * a Hovorech), Schůzky, Hovory, Kontakt a AI asistent používají tenhle panel.
 *
 * Žádné „opravdu?": přidání i odebrání proběhne hned a toast nabídne „Zpět".
 * Pozvánka novému hostovi i zpráva odebranému čekají 15 s.
 */

/** Fialová schůzky (R-140), stejný tón jako v kalendáři. */
export const MEETING_ACCENT = staffAccent(null, 2)

const PRAGUE = 'Europe/Prague'

export const MEETINGS_PATH = '/dashboard/schuzky'

export function recordingHref(voiceId: string): string {
  return `${MEETINGS_PATH}?pohled=probehle&schuzka=${voiceId}`
}

export function meetingWhen(startsAt: string, endsAt: string): string {
  const day = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, weekday: 'short', day: 'numeric', month: 'numeric' }).format(
    new Date(startsAt),
  )
  const time = (iso: string) =>
    new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
  return `${day} ${time(startsAt)}–${time(endsAt)}`
}

type Guest = MeetingPanelData['guests'][number]

function inviteLabel(g: Guest, past: boolean): { text: string; problem: boolean } | null {
  if (!g.email) return { text: 'Bez e-mailu, pozvánka nejde poslat', problem: false }
  switch (g.inviteStatus) {
    case 'pending':
    case 'sending':
      return { text: 'Pozvánka odchází', problem: false }
    case 'sent':
      return { text: 'Pozvánka odešla', problem: false }
    case 'failed':
      return { text: 'Pozvánka neodešla', problem: !past }
    case 'cancelled':
      return { text: 'Pozvánka zastavená', problem: false }
    default:
      return past ? null : { text: 'Pozvánka zatím neodešla', problem: false }
  }
}

const MARK_VARIANT: Record<AttendanceMark, 'confirmed' | 'signal' | 'neutral'> = {
  confirmed: 'confirmed',
  reschedule: 'signal',
  unconfirmed: 'neutral',
}

function guestName(g: Pick<Guest, 'name' | 'email' | 'phone'>): string {
  return g.name?.trim() || g.email || g.phone || 'Host bez jména'
}

function rescheduleInfo(guests: Guest[]) {
  const sent = guests.filter((g) => g.inviteStatus === 'sent')
  return {
    inviteStatus: sent.length > 0 ? 'sent' : null,
    inviteTo: sent.find((g) => g.email)?.email ?? null,
    phone: sent.find((g) => g.phone)?.phone ?? null,
  }
}

const fieldCls =
  'min-h-11 w-full rounded-chip border border-navy-100 bg-surface px-3 py-2 text-sm text-ink placeholder:text-quiet ' +
  'focus:outline-none focus:ring-2 focus:ring-navy-700 focus:border-transparent'

const linkCls = 'inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-navy-700 underline-offset-4 hover:underline'

// ─── Přidat kontakt ──────────────────────────────────────────────────────────

type NewGuest = { contactId: string } | { name: string | null; email: string | null; phone: string | null }

function AddGuest({ eventId, onAdded }: { eventId: string; onAdded: () => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [manual, setManual] = useState(false)
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function reset() {
    setQuery('')
    setEmail('')
    setPhone('')
    setManual(false)
    setError(null)
    setOpen(false)
  }

  async function add(guest: NewGuest, label: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await addMeetingGuest({ eventId, guest })
      if (!result.ok) {
        setError(result.error)
        return
      }
      reset()
      onAdded()
      toast.success(`${label} je na schůzce.`, {
        description: result.inviteQueued ? 'Pozvánka mu odejde za 15 s.' : 'Pozvánka nepůjde, host nemá e-mail.',
        undo: async () => {
          const undone = await undoAddMeetingGuest(result.guestId)
          if (!undone.ok) toast.error(undone.error)
          onAdded()
        },
      })
    } catch {
      setError('Kontakt se nepodařilo přidat. Zkuste to prosím znovu.')
    } finally {
      setBusy(false)
    }
  }

  function submitManual() {
    const name = query.trim()
    const mail = email.trim()
    const tel = phone.trim()
    if (!name && !mail && !tel) {
      setError('Napište jméno, e-mail nebo telefon.')
      return
    }
    if (mail && !looksLikeEmail(mail)) {
      setError('E-mail nejde přečíst. Zkontrolujte ho prosím.')
      return
    }
    void add({ name: name || null, email: mail || null, phone: tel || null }, name || mail || tel)
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-2 self-start rounded-full px-3 text-sm font-semibold text-navy-700 transition-colors hover:bg-navy-50"
      >
        <UserPlus size={16} strokeWidth={1.5} aria-hidden="true" />
        Přidat kontakt
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-chip border border-navy-100 p-3">
      <ContactPicker
        value={query}
        onChange={setQuery}
        onPick={(c) => void add(c.id !== null ? { contactId: c.id } : { name: c.name, email: c.email, phone: c.phone }, c.name)}
        placeholder="Jméno, firma, e-mail nebo telefon"
        className={fieldCls}
      />
      {manual && (
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="email"
            aria-label="E-mail nového kontaktu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-mail"
            maxLength={254}
            className={fieldCls}
          />
          <input
            type="tel"
            aria-label="Telefon nového kontaktu"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Telefon"
            maxLength={40}
            className={fieldCls}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {manual ? (
          <Button type="button" onClick={submitManual} disabled={busy}>
            {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            Přidat a pozvat
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={() => setManual(true)}>
            <UserPlus size={15} strokeWidth={1.5} aria-hidden="true" />
            {query.trim() ? `Nový kontakt „${query.trim().slice(0, 30)}"` : 'Nový kontakt'}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={reset}>
          Zavřít
        </Button>
      </div>
      <p className="text-xs text-quiet">Pozvánku s odkazem na Meet dostane jen přidaný kontakt. Ostatní hosté nic.</p>
    </div>
  )
}

// ─── Host ────────────────────────────────────────────────────────────────────

function GuestRow({
  guest,
  past,
  whatsapp,
  onChanged,
}: {
  guest: Guest
  past: boolean
  /** Schůzka pro zprávu přes WhatsApp (R-208, R-209); jen před koncem a s telefonem. */
  whatsapp: { meeting: WhatsappMeeting; api: boolean; lastSent: WhatsappSent | null } | null
  onChanged: () => void
}) {
  const [busy, setBusy] = useState<'remove' | 'resend' | null>(null)
  const mark = attendanceMarkOf({ attendance: guest.attendance, inviteStatus: guest.inviteStatus, endsAt: past ? '1970-01-01T00:00:00Z' : '9999-01-01T00:00:00Z' })
  const invite = inviteLabel(guest, past)
  const name = guestName(guest)
  const canResend = !past && Boolean(guest.email) && (guest.inviteStatus === 'failed' || guest.inviteStatus === null)

  async function remove() {
    setBusy('remove')
    try {
      // Kdo pozvánku dostal, dostane i zprávu o zrušení (15 s na „Zpět").
      const result = await removeMeetingGuest(guest.id, !past)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      onChanged()
      toast.success(`${name} už na schůzce není.`, {
        description: result.noticeQueued ? 'Za 15 s mu odejde zpráva, že na schůzku nepřijde.' : undefined,
        undo: async () => {
          const back =
            result.mode === 'removed'
              ? await restoreMeetingGuest(guest.id)
              : await addMeetingGuest({
                  eventId: guest.eventId,
                  guest: guest.contactId ? { contactId: guest.contactId } : { name: guest.name, email: guest.email, phone: guest.phone },
                })
          if (!back.ok) toast.error(back.error)
          onChanged()
        },
      })
    } catch {
      toast.error('Hosta se nepodařilo odebrat.')
    } finally {
      setBusy(null)
    }
  }

  async function resend() {
    setBusy('resend')
    try {
      const result = await resendGuestInviteAction(guest.id)
      if (result.ok) toast.success(`Pozvánka pro ${name} odešla znovu.`)
      else toast.error(result.error ?? 'Pozvánka neodešla.')
      onChanged()
    } catch {
      toast.error('Pozvánka neodešla.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <li className="flex items-start gap-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">
          {guest.contactId ? (
            <Link href={`/dashboard/kontakty/${guest.contactId}`} className="underline-offset-4 hover:underline">
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {mark && <Badge variant={MARK_VARIANT[mark]}>{ATTENDANCE_MARK_LABELS[mark]}</Badge>}
          {invite && <span className={invite.problem ? 'text-danger' : 'text-quiet'}>{invite.text}</span>}
        </div>
        {guest.attendance === 'reschedule' && guest.attendanceNote && (
          <p className="mt-1 whitespace-pre-line text-xs text-ink">„{guest.attendanceNote}"</p>
        )}
        {canResend && (
          <button
            type="button"
            onClick={resend}
            disabled={busy !== null}
            className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-navy-700 hover:underline disabled:opacity-50"
          >
            {busy === 'resend' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RotateCw size={14} strokeWidth={1.5} aria-hidden="true" />}
            Poslat znovu
          </button>
        )}
        {whatsapp && guest.phone && (
          <WhatsappCompose
            eventId={guest.eventId}
            guestId={guest.id}
            phone={guest.phone}
            name={name}
            meeting={whatsapp.meeting}
            api={whatsapp.api}
            lastSent={whatsapp.lastSent}
            onSent={onChanged}
          />
        )}
      </div>
      {!past && (
        <button
          type="button"
          onClick={remove}
          disabled={busy !== null}
          aria-label={`Odebrat ${name} ze schůzky`}
          className="flex size-11 shrink-0 items-center justify-center rounded-chip text-quiet transition-colors hover:bg-navy-50 hover:text-danger disabled:opacity-50"
        >
          {busy === 'remove' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <X size={16} strokeWidth={1.5} aria-hidden="true" />}
        </button>
      )}
    </li>
  )
}

// ─── Panel ───────────────────────────────────────────────────────────────────

export function MeetingPanelBody({
  data,
  onChanged,
  onClosed,
  showJoin = true,
  showWhen = true,
}: {
  data: MeetingPanelData
  /** Něco se změnilo (host, přesun): načíst panel i obrazovku znovu. */
  onChanged: () => void
  /** Schůzka se posunula nebo zrušila: zavřít detail. */
  onClosed: () => void
  /** Připojit se nahoře (kalendář si ho kreslí sám ve spodní liště). */
  showJoin?: boolean
  /** Čas nahoře (kalendář ho má v hlavičce okna sám). */
  showWhen?: boolean
}) {
  const { past } = data
  return (
    <div className="flex flex-col gap-4 text-sm">
      {(showWhen || past || data.consultation) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {showWhen && (
            <span className="inline-flex items-center gap-2 font-medium text-ink">
              <Clock size={14} strokeWidth={1.5} className="text-quiet" aria-hidden="true" />
              <span className="font-num">{meetingWhen(data.startsAt, data.endsAt)}</span>
            </span>
          )}
          {past && <Badge variant="neutral">Proběhla</Badge>}
          {data.consultation && <Badge variant="outline">Konzultace</Badge>}
        </div>
      )}

      {showJoin && !past && (
        <a
          href={data.meetUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
        >
          <Video size={16} strokeWidth={1.5} aria-hidden="true" />
          Připojit se
        </a>
      )}

      <section aria-label="Hosté">
        <p className={SECTION_LABEL}>Hosté</p>
        {data.guests.length === 0 ? (
          <p className="mt-1 text-quiet">Schůzka zatím nemá žádného hosta.</p>
        ) : (
          <ul className="divide-y divide-navy-100">
            {data.guests.map((g) => (
              <GuestRow
                key={g.id}
                guest={g}
                past={past}
                whatsapp={
                  past
                    ? null
                    : {
                        meeting: {
                          startsAt: data.startsAt,
                          meetUrl: data.meetUrl,
                          attendanceUrl: data.attendanceUrls?.[g.id] ?? null,
                        },
                        api: data.whatsappApi,
                        lastSent: data.whatsappSent?.[g.id] ?? null,
                      }
                }
                onChanged={onChanged}
              />
            ))}
          </ul>
        )}
        {!past && <AddGuest eventId={data.id} onAdded={onChanged} />}
      </section>

      {!past && (
        <MeetingReschedule
          eventId={data.id}
          startsAt={new Date(data.startsAt)}
          meeting={rescheduleInfo(data.guests)}
          consultation={data.consultation}
          onChanged={onClosed}
          whatsapp={(() => {
            const guest = data.guests.find((g) => g.phone)
            return guest?.phone
              ? { phone: guest.phone, guestId: guest.id, meetUrl: data.meetUrl, api: data.whatsappApi }
              : null
          })()}
        />
      )}

      {(data.projectId || data.contactId) && (
        <div className="flex flex-col gap-0.5">
          {data.contactId && (
            <Link href={`/dashboard/kontakty/${data.contactId}`} className={linkCls}>
              <User size={15} strokeWidth={1.5} aria-hidden="true" />
              {data.contactName ?? 'Kontakt'}
            </Link>
          )}
          {data.projectId && (
            <Link href={`/dashboard/${data.projectId}`} className={linkCls}>
              <Briefcase size={15} strokeWidth={1.5} aria-hidden="true" />
              {data.projectName ?? 'Zakázka'}
            </Link>
          )}
        </div>
      )}

      {/* Podklady ke schůzce (R-191, RP02): jen s kontaktem, jinak nemají z čeho být. */}
      {data.contactId && <PrepSection eventId={data.id} />}

      {data.note && (
        <div>
          <p className={SECTION_LABEL}>Poznámka</p>
          <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink">{data.note}</p>
        </div>
      )}

      {(past || data.recordings.length > 0) && (
        <section aria-label="Nahrávka">
          <p className={SECTION_LABEL}>Nahrávka a shrnutí</p>
          {data.recordings.length === 0 ? (
            <p className="mt-1 text-quiet">
              Nahrávka u schůzky není. Nahrávka ze ZakazIQ Voice se ke schůzce přiřadí sama podle času, starší přiřadíte ve{' '}
              <Link href={`${MEETINGS_PATH}?pohled=probehle`} className="font-medium text-navy-700 underline-offset-4 hover:underline">
                Schůzkách › Proběhlé
              </Link>
              .
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.recordings.map((r) => (
                <li key={r.id} className="flex flex-col gap-1">
                  <Link href={recordingHref(r.id)} className={linkCls}>
                    <Mic size={15} strokeWidth={1.5} aria-hidden="true" />
                    {`Přepis a shrnutí${r.title ? ` · ${r.title}` : ''}`}
                  </Link>
                  <RecordingSend
                    recording={r}
                    recipients={meetingSummaryRecipients(
                      data.guests.map((g) => g.email),
                      r.contactEmail,
                    )}
                    onSent={onChanged}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

/** Panel, který si data načte sám (podle id události). */
export function useMeetingPanel(eventId: string | null) {
  const [data, setData] = useState<MeetingPanelData | null | undefined>(undefined)
  const reload = useCallback(() => {
    if (!eventId) return
    getMeetingPanel(eventId)
      .then(setData)
      .catch(() => setData(null))
  }, [eventId])
  useEffect(() => {
    setData(undefined)
    reload()
  }, [reload])
  return { data, reload }
}

/**
 * Panel v detailu události (kalendář). Dokud se načítá, nebo když událost není
 * schůzka s hosty (databáze bez migrace 162), ukáže `fallback` — starý detail.
 */
export function MeetingPanel({
  eventId,
  onChanged,
  onClosed,
  fallback = null,
  showJoin = true,
  showWhen = true,
}: {
  eventId: string
  onChanged: () => void
  onClosed: () => void
  fallback?: React.ReactNode
  showJoin?: boolean
  showWhen?: boolean
}) {
  const { data, reload } = useMeetingPanel(eventId)
  if (data === undefined) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-quiet">
        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
        Načítám schůzku…
      </p>
    )
  }
  if (data === null) return <>{fallback}</>
  return (
    <MeetingPanelBody
      data={data}
      showJoin={showJoin}
      showWhen={showWhen}
      onChanged={() => {
        reload()
        onChanged()
      }}
      onClosed={onClosed}
    />
  )
}

/** Detail schůzky v okně: Schůzky, Hovory, Kontakt, AI asistent. */
export function MeetingPanelDialog({
  eventId,
  title,
  open,
  onOpenChange,
  onChanged,
}: {
  eventId: string
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md overflow-hidden p-0">
        <div className="h-1.5" style={{ backgroundColor: MEETING_ACCENT }} />
        <div className="max-h-[85vh] overflow-y-auto p-5">
          <DialogHeader className="mb-4">
            <DialogTitle className="text-base leading-tight">{title}</DialogTitle>
            <DialogDescription className="sr-only">Detail schůzky s Google Meet</DialogDescription>
          </DialogHeader>
          {open && (
            <MeetingPanel
              eventId={eventId}
              onChanged={() => onChanged?.()}
              onClosed={() => {
                onOpenChange(false)
                onChanged?.()
              }}
              fallback={<p className="text-sm text-quiet">Schůzka nenalezena. Možná ji mezitím někdo zrušil.</p>}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Tlačítko, které otevře detail schůzky. */
export function MeetingPanelButton({
  eventId,
  title,
  label = 'Detail schůzky',
  className,
  onChanged,
}: {
  eventId: string
  title: string
  label?: string
  className?: string
  /** Po změně; bez něj se obrazovka načte znovu (`router.refresh`). */
  onChanged?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex min-h-11 items-center gap-1.5 rounded-full border border-input px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50',
          className,
        )}
      >
        <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </button>
      <MeetingPanelDialog eventId={eventId} title={title} open={open} onOpenChange={setOpen} onChanged={onChanged ?? (() => router.refresh())} />
    </>
  )
}
