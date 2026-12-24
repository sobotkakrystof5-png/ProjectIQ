'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarPlus, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { cancelMeetingAction, createMeetingAction, disconnectGoogleAction, moveMeetingAction } from '@/app/tym/schuzky/actions'
import { MEETING_LENGTHS, type TeamMeeting } from '@/lib/team/meetings-model'
import { addDays, pragueParts } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Schůzky s klientem z Google účtu člověka z týmu (R-214, TM08, D-T7):
 * Nová schůzka (Meet z jeho účtu, pozvánku klientovi pošle Google), seznam
 * nadcházejících s Připojit se, Posunout a Zrušit, propojení Googlu v Profilu.
 */

const WHEN = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })
const areaClass = cn(inputClass, 'h-auto min-h-20 py-2.5 leading-relaxed')

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

function nextHalfHour(): string {
  const m = pragueParts(new Date()).minutes
  return clock(Math.min(Math.ceil((m + 30) / 30) * 30, 23 * 60 + 30))
}

type Project = { id: string; name: string; clientEmail: string | null }

export function MeetingButton({
  today,
  projects,
  projectId,
  label = 'Nová schůzka',
  variant = 'primary',
}: {
  today: string
  projects: Project[]
  projectId?: string
  label?: string
  variant?: 'primary' | 'outline'
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant={variant} onClick={() => setOpen(true)}>
        <CalendarPlus size={16} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </Button>
      <DialogContent className="max-w-xl">
        {open && <MeetingForm today={today} projects={projects} fixed={projectId} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function MeetingForm({ today, projects, fixed, onClose }: { today: string; projects: Project[]; fixed?: string; onClose: () => void }) {
  const router = useRouter()
  const first = fixed ?? (projects.length === 1 ? projects[0].id : '')
  const [projectId, setProjectId] = useState(first)
  const [title, setTitle] = useState('')
  const [day, setDay] = useState(today)
  const [time, setTime] = useState(nextHalfHour)
  const [minutes, setMinutes] = useState('30')
  const [guest, setGuest] = useState(projects.find((p) => p.id === first)?.clientEmail ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  const pick = (id: string) => {
    setProjectId(id)
    setGuest(projects.find((p) => p.id === id)?.clientEmail ?? '')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending) return
    setError(null)
    setSending(true)
    const res = await createMeetingAction({ id: crypto.randomUUID(), projectId, title, day, time, minutes, note, guest })
    setSending(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    onClose()
    router.refresh()
    if (res.guest && !res.invited) toast.error('Schůzka je v kalendáři, ale pozvánka klientovi neodešla. Pošlete mu odkaz na Meet.')
    else toast.success(res.guest ? 'Schůzka je naplánovaná, klientovi přišla pozvánka od Googlu' : 'Schůzka je naplánovaná')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Nová schůzka</DialogTitle>
        <DialogDescription>Odkaz na Google Meet vznikne ve vašem Google účtu. Kryštof schůzku uvidí ve svém kalendáři.</DialogDescription>
      </DialogHeader>
      {!fixed && (
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Zakázka
          <select className={inputClass} value={projectId} onChange={(e) => pick(e.target.value)}>
            <option value="">Vyberte zakázku</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        O čem
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Třeba: Projdeme návrh webu" />
      </label>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Den
          <input type="date" className={inputClass} value={day} min={today} max={addDays(today, 366)} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Čas
          <input type="time" className={cn(inputClass, 'font-num')} value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label className="col-span-2 flex flex-col gap-1.5 text-sm font-medium text-ink sm:col-span-1">
          Délka
          <select className={inputClass} value={minutes} onChange={(e) => setMinutes(e.target.value)}>
            {MEETING_LENGTHS.map((m) => (
              <option key={m} value={m}>
                {m < 60 ? `${m} min` : m === 60 ? '1 hodina' : `${m / 60} h`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        E-mail klienta
        <input type="email" className={inputClass} value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Bez e-mailu pozvánka neodejde" />
        <span className="text-xs font-normal text-quiet">Pozvánku s odkazem pošle Google z vašeho účtu.</span>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        Poznámka pro klienta (nepovinné)
        <textarea className={areaClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onClose}>
          Zavřít
        </Button>
        <Button type="submit" disabled={sending}>
          {sending ? 'Zakládám…' : 'Naplánovat schůzku'}
        </Button>
      </div>
    </form>
  )
}

export function TeamMeetingList({ meetings, today }: { meetings: TeamMeeting[]; today: string }) {
  if (meetings.length === 0) return null
  return (
    <ul className="-mx-2 divide-y divide-navy-100">
      {meetings.map((m) => (
        <MeetingRow key={m.id} meeting={m} today={today} />
      ))}
    </ul>
  )
}

function MeetingRow({ meeting: m, today }: { meeting: TeamMeeting; today: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [mode, setMode] = useState<'idle' | 'move' | 'cancel'>('idle')
  const start = pragueParts(m.startsAt)
  const [day, setDay] = useState(start.date)
  const [time, setTime] = useState(clock(start.minutes))
  const length = Math.round((new Date(m.endsAt).getTime() - new Date(m.startsAt).getTime()) / 60_000)

  const move = () =>
    startTransition(async () => {
      const res = await moveMeetingAction({ id: m.id, day, time, minutes: length })
      if (!res.ok) return void toast.error(res.error)
      setMode('idle')
      router.refresh()
      toast.success('Schůzka je posunutá, klientovi přišla změna od Googlu')
    })

  const cancel = () =>
    startTransition(async () => {
      const res = await cancelMeetingAction(m.id)
      if (!res.ok) return void toast.error(res.error)
      router.refresh()
      if (res.googleFailed) toast.error('Schůzka je zrušená tady, v Google Kalendáři ji prosím smažte ručně.')
      else toast.success('Schůzka je zrušená, klientovi přišlo zrušení od Googlu')
    })

  return (
    <li className="px-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-num text-xs text-quiet first-letter:uppercase">{WHEN.format(new Date(m.startsAt))} · {length} min</p>
          <p className="mt-0.5 break-words text-[15px] font-medium text-ink">{m.title}</p>
          <p className="text-sm text-quiet">
            {[m.projectName, m.guest].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {m.meetUrl && (
            <a
              href={m.meetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800"
            >
              <Video size={16} strokeWidth={1.5} aria-hidden="true" />
              Připojit se
            </a>
          )}
          {mode === 'idle' && (
            <>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setMode('move')}>
                Posunout
              </Button>
              <Button type="button" variant="ghost" disabled={pending} onClick={() => setMode('cancel')}>
                Zrušit
              </Button>
            </>
          )}
        </div>
      </div>
      {mode === 'move' && (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-chip border border-navy-100 p-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Den
            <input type="date" className={inputClass} value={day} min={today} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Čas
            <input type="time" className={cn(inputClass, 'font-num')} value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <Button type="button" disabled={pending} onClick={move}>
            Posunout schůzku
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setMode('idle')}>
            Nechat
          </Button>
        </div>
      )}
      {mode === 'cancel' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-chip border border-danger/40 p-3 text-sm">
          <span className="flex-1 text-ink">Klientovi přijde zrušení od Googlu. Vrátit to nepůjde.</span>
          <Button type="button" variant="danger" disabled={pending} onClick={cancel}>
            Zrušit schůzku
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setMode('idle')}>
            Nechat
          </Button>
        </div>
      )}
    </li>
  )
}

export function GoogleDisconnectButton() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await disconnectGoogleAction()
          if (!res.ok) return void toast.error(res.error)
          router.refresh()
          toast.success('Google účet je odpojený')
        })
      }
    >
      Odpojit Google
    </Button>
  )
}
