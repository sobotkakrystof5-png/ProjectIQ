'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Phone, PhoneForwarded, UserMinus } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { SECTION_LABEL } from '@/components/admin/card'
import { CallHistory } from '@/components/admin/cold/call-history'
import { ColdWhenPicker } from '@/components/admin/cold/call-result'
import { MeetingDialog } from '@/components/admin/meetings/meeting-form'
import { WarmListPicker, type WarmListOption } from '@/components/admin/warm/list-picker'
import { WarmOutcomeButtons } from '@/components/admin/warm/outcome-buttons'
import { WARM_TEXTAREA, WarmPersonFields, type WarmForm } from '@/components/admin/warm/person-fields'
import {
  recordWarmCallAction,
  removeWarmLeadAction,
  returnWarmLeadAction,
  saveWarmPersonAction,
  setWarmLeadListAction,
  undoRemoveWarmLeadAction,
  undoWarmCallAction,
} from '@/app/warm-calls-actions'
import { COLD_BUTTON_LABELS, formatColdWhen } from '@/lib/admin/cold/model'
import { warmCallHref } from '@/lib/admin/warm/links'
import { isWarmActive, WARM_BUTTONS, WARM_STATUS_LABELS, warmRecordedText, type WarmButton } from '@/lib/admin/warm/model'
import type { WarmPerson } from '@/lib/admin/warm/people'
import { formatPhone } from '@/lib/contacts/href'
import { cn } from '@/lib/utils'

const UNDO_MS = 10_000
const CALLER_KEY = 'zakaziq.cold.caller'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const savedCaller = (): string | null => {
  const v = window.localStorage.getItem(CALLER_KEY)
  return v && UUID_RE.test(v) ? v : null
}

/**
 * Člověk z Warm Calls v pravém panelu (R-219): kdy jste spolu mluvili, výsledek
 * hovoru z mobilu, seznam, údaje a hovory z obou sekcí. Údaje jsou údaje
 * řádku v Hovorech, takže se nikde nerozejdou.
 */
export function WarmPersonPanel({
  person,
  lists,
  nowIso,
  open,
  onClose,
  inCallMode = false,
  onRemoved,
  onRestored,
}: {
  person: WarmPerson
  lists: WarmListOption[]
  nowIso: string
  open: boolean
  onClose: () => void
  /** Volací režim má výsledky na hlavní obrazovce. */
  inCallMode?: boolean
  onRemoved?: () => void
  onRestored?: () => void
}) {
  const router = useRouter()
  const now = new Date(nowIso)
  const [form, setForm] = useState<WarmForm>({
    company: person.company,
    contactName: person.contactName ?? '',
    phone: person.phone ?? '',
    email: person.email ?? '',
    note: person.note ?? '',
  })
  const [busy, setBusy] = useState(false)
  const active = isWarmActive(person.status)
  const meetingAhead = person.status === 'meeting' && person.meetingAt !== null && new Date(person.meetingAt) > now
  const returnable = !active && !meetingAhead && person.status !== 'won' && person.status !== 'do_not_call'

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    const res = await saveWarmPersonAction({ id: person.id, ...form })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success('Uloženo', { description: 'Platí i v Hovorech.' })
    router.refresh()
  }

  async function changeList(listId: string | null) {
    const res = await setWarmLeadListAction({ leadId: person.id, listId })
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    router.refresh()
    toast.success(listId ? 'Přesunuto do seznamu' : 'Je bez seznamu', {
      duration: UNDO_MS,
      undo: async () => {
        const back = await setWarmLeadListAction({ leadId: person.id, listId: res.previous })
        if (!back.ok) toast.error(back.error)
        router.refresh()
      },
    })
  }

  async function remove() {
    setBusy(true)
    const res = await removeWarmLeadAction(person.id)
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    onRemoved?.()
    onClose()
    router.refresh()
    toast.success(`${person.company}: odebráno z Warm Calls`, {
      description: 'V Hovorech zůstává a hovory taky.',
      duration: UNDO_MS,
      undo: async () => {
        const back = await undoRemoveWarmLeadAction({ id: person.id, status: res.previous })
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        onRestored?.()
        router.refresh()
      },
    })
  }

  async function returnToQueue() {
    setBusy(true)
    const res = await returnWarmLeadAction(person.id)
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success(`${person.company} je zase mezi lidmi k zavolání`)
    router.refresh()
  }

  const statusLine = [
    WARM_STATUS_LABELS[person.status],
    person.lastTalkAt ? `mluvili jste ${formatColdWhen(person.lastTalkAt, now)}` : 'ještě jste spolu nemluvili',
    meetingAhead ? `schůzka ${formatColdWhen(person.meetingAt!, now)}` : active && person.dueAt ? `zavolat ${formatColdWhen(person.dueAt, now)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        className="overflow-y-auto focus:outline-none sm:max-w-[480px]"
        // Focus na panel, ne do poznámky: na telefonu by se hned otevřela klávesnice.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement | null)?.focus()
        }}
      >
        <SheetHeader>
          <SheetTitle>{person.company}</SheetTitle>
          <SheetDescription>{statusLine}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 flex flex-wrap gap-2">
          {!inCallMode && active && (
            <Button asChild>
              <Link href={warmCallHref(person.id)}>
                <PhoneForwarded size={16} strokeWidth={1.5} aria-hidden />
                Volat teď
              </Link>
            </Button>
          )}
          {!inCallMode && returnable && (
            <Button type="button" disabled={busy} onClick={() => void returnToQueue()}>
              Vrátit mezi lidi k zavolání
            </Button>
          )}
          {person.phone && person.status !== 'do_not_call' && (
            <Button asChild variant="outline">
              <a href={`tel:${person.phone}`}>
                <Phone size={16} strokeWidth={1.5} aria-hidden />
                <span className="font-num">{formatPhone(person.phone) ?? person.phone}</span>
              </a>
            </Button>
          )}
          {person.contactId && (
            <Button asChild variant="ghost">
              <Link href={`/dashboard/kontakty/${person.contactId}`}>Karta kontaktu</Link>
            </Button>
          )}
        </div>

        {!inCallMode && active && <WarmCallResult person={person} nowIso={nowIso} onRecorded={onClose} />}

        <div className="mt-8">
          <WarmListPicker value={person.listId} onChange={(id) => void changeList(id)} lists={lists} label="Seznam" disabled={busy} />
        </div>

        <div className="mt-8">
          <p className={SECTION_LABEL}>Hovory</p>
          <CallHistory calls={person.calls} nowIso={nowIso} className="mt-3" />
        </div>

        <form onSubmit={save} className="mt-8 flex flex-col gap-4">
          <p className={SECTION_LABEL}>Údaje</p>
          <WarmPersonFields form={form} setForm={setForm} noteLabel="Poznámka" noteMax={4000} />
          <div>
            <Button type="submit" variant={inCallMode ? 'primary' : 'outline'} disabled={busy}>
              Uložit údaje
            </Button>
          </div>
        </form>

        {person.status !== 'gave_up' && (
          <div className="mt-10 border-t border-navy-100 pt-6">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void remove()}>
              <UserMinus size={16} strokeWidth={1.5} aria-hidden />
              Odebrat z Warm Calls
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

/** Výsledek hovoru z mobilu: počítá se do Přehledu stejně jako z volacího režimu. */
function WarmCallResult({ person, nowIso, onRecorded }: { person: WarmPerson; nowIso: string; onRecorded: () => void }) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [picking, setPicking] = useState(false)
  const [meeting, setMeeting] = useState(false)
  const [busy, setBusy] = useState(false)

  async function record(button: WarmButton, at?: Date | null) {
    if (busy) return
    if (button === 'meeting') {
      setMeeting(true)
      return
    }
    if (button === 'callback' && at === undefined) {
      setPicking(true)
      return
    }
    setBusy(true)
    const res = await recordWarmCallAction({
      leadId: person.id,
      outcome: button,
      note: note.trim() || null,
      callbackAt: at ? at.toISOString() : null,
      callerId: savedCaller(),
      durationS: null,
    })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    toast.success(`${person.company}: ${COLD_BUTTON_LABELS[button]}`, {
      description: warmRecordedText(button, at ?? null, new Date()),
      duration: UNDO_MS,
      undo: async () => {
        const back = await undoWarmCallAction(res.callId)
        if (!back.ok) toast.error(back.error)
        router.refresh()
      },
    })
    router.refresh()
    onRecorded()
  }

  const id = `warm-panel-note-${person.id}`
  return (
    <div className="mt-6">
      <p className={SECTION_LABEL}>Výsledek hovoru</p>
      <p className="mt-1 text-sm text-quiet">Volali jste? Vyberte, jak hovor dopadl.</p>
      <label htmlFor={id} className="mt-3 block text-sm font-semibold text-ink">
        Poznámka k hovoru
      </label>
      <textarea
        id={id}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Třeba: rozhodne se po Novém roce"
        className={cn(WARM_TEXTAREA, 'mt-1.5')}
      />
      <div className="mt-3">
        {picking ? (
          <ColdWhenPicker
            title="Zavolat jindy: kdy?"
            hint="Termín uvidíte i v Hovorech a v kalendáři."
            busy={busy}
            submitLabel="Uložit termín"
            noneLabel="Bez termínu"
            minDate={nowIso.slice(0, 10)}
            onPick={(at) => void record('callback', at)}
            onCancel={() => setPicking(false)}
          />
        ) : (
          <WarmOutcomeButtons buttons={WARM_BUTTONS} busy={busy} onPick={(o) => void record(o)} className="grid-cols-2" />
        )}
      </div>
      <MeetingDialog
        open={meeting}
        onOpenChange={setMeeting}
        description="Odkaz na Google Meet a pozvánka. Schůzka se ukáže v kalendáři i v Hovorech."
        context={{ kind: 'warm', leadId: person.id, callerId: meeting ? savedCaller() : null, callNote: note.trim() || null, durationS: null }}
        initial={{
          title: `Schůzka: ${person.company}`,
          guests: [{ contactId: null, name: person.contactName ?? person.company, email: person.email ?? '', phone: person.phone ?? '' }],
        }}
        onDone={() => {
          router.refresh()
          onRecorded()
        }}
        onReload={() => router.refresh()}
      />
    </div>
  )
}

/** Panel otevřený z adresy (`?clovek=`); zavření parametr odebere. */
export function WarmPersonRoute({ person, lists, nowIso, closeHref }: { person: WarmPerson; lists: WarmListOption[]; nowIso: string; closeHref: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(true)
  return (
    <WarmPersonPanel
      person={person}
      lists={lists}
      nowIso={nowIso}
      open={open}
      onClose={() => {
        setOpen(false)
        router.push(closeHref, { scroll: false })
      }}
    />
  )
}
