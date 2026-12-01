'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { Mail, Phone, Calendar, Briefcase, MessageSquare, CheckCircle, Trash2, Loader2, PhoneCall, Video } from 'lucide-react'
import { confirmWebLead, deleteWebLead, type WebLeadConfirmResult } from '@/app/actions'
import { finishWebLeadMeetingAction, moveWebLeadToCallsAction } from '@/app/web-lead-actions'
import { AdminEventModal, type EditableEvent, type EventPrefill } from '@/components/AdminEventModal'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { addIsoDays, getPragueNow, getPragueTodayISO, isoToPragueDateAndTime, pragueDateTimeToISO } from '@/lib/prague-time'
import { LEAD_ORIGINS, toLeadOrigin } from '@/lib/lead-origins'
import { ContactActions } from '@/components/admin/contact-actions'
import { formatPhone, mailtoHref, telHref } from '@/lib/contacts/href'
import { withPeriod } from '@/lib/ws/sentence'

export interface WebLead {
  id: string
  client_name: string
  client_email: string | null
  client_phone: string | null
  service_type: string | null
  description: string | null
  created_at: string
  consultation_at: string | null
  /** Konec termínu z objednávky a jeho id (schůzka z poptávky ho upraví, nezakládá druhý). */
  consultation_end_at?: string | null
  event_id?: string | null
  /** Odkud poptávka přišla — po sloučení inboxů (AD02) štítek na kartě. */
  lead_origin: string | null
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—'
  return new Date(dateStr).toLocaleString('cs-CZ', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Prague',
  })
}

function formatCreated(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('cs-CZ', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Prague',
  })
}

/**
 * Potvrzení a odmítnutí se ukáže hned (AD08). `useOptimistic` drží stav jen
 * po dobu akce: dojde-li potvrzení do konce, server poptávku z inboxu vyřadí
 * a karta zmizí; selže-li, stav se sám vrátí a tlačítko je zase aktivní —
 * není potřeba ho ručně přepínat zpátky.
 */
type Pending = 'idle' | 'confirming' | 'deleting'

/** Nejbližší celá hodina v pracovní době (pražský čas); večer zítra v 9:00. */
function nextSlot(): { date: string; time: string } {
  const now = getPragueNow()
  const today = getPragueTodayISO()
  if (now.hour >= 17) return { date: addIsoDays(today, 1), time: '09:00' }
  return { date: today, time: `${String(Math.max(now.hour + 1, 8)).padStart(2, '0')}:00` }
}

/** Termín z objednávky, jinak nejbližší celá hodina. */
function defaultCallTime(lead: WebLead): { date: string; time: string } {
  if (lead.consultation_at && Date.parse(lead.consultation_at) > Date.now()) {
    const { date, time } = isoToPragueDateAndTime(lead.consultation_at)
    return { date, time: time.slice(0, 5) }
  }
  return nextSlot()
}

/** Co se po potvrzení stalo s klientským prostorem (R-161). */
function announcePortal(res: WebLeadConfirmResult) {
  switch (res.portal) {
    case 'invited':
      toast.success('Poptávka potvrzená. Klientovi jde e-mail s pozvánkou do prostoru.')
      break
    case 'linked':
      toast.success('Poptávka potvrzená. Zakázka přibyla do prostoru klienta.')
      break
    case 'known':
      toast.info('Poptávka potvrzená', {
        description: `${withPeriod(res.clientName ? `Tenhle e-mail už má prostor firmy ${res.clientName}` : 'Tenhle e-mail už má klientský prostor')} Zakázku tam připojíte v detailu zakázky tlačítkem Pozvat do prostoru.`,
        duration: 10_000,
      })
      break
    case 'no_email':
      toast.info('Poptávka potvrzená', { description: 'Poptávka nemá e-mail, pozvánku do prostoru nejde poslat.' })
      break
    case 'unavailable':
      toast.error('Poptávka potvrzená, pozvánku do prostoru se ale nepodařilo připravit', {
        description: 'Pošlete ji z detailu zakázky tlačítkem Pozvat do prostoru.',
        duration: 10_000,
      })
      break
  }
}

export function LeadCard({ lead }: { lead: WebLead }) {
  const [pending, setPending] = useOptimistic<Pending, Pending>('idle', (_, next) => next)
  const [, startTransition] = useTransition()
  const confirming = pending === 'confirming'
  const deleting = pending === 'deleting'
  const cfg = LEAD_ORIGINS[toLeadOrigin(lead.lead_origin)]
  const [mode, setMode] = useState<'idle' | 'calls' | 'meeting'>('idle')
  const [callAt, setCallAt] = useState(() => defaultCallTime(lead))
  const [callError, setCallError] = useState<string | null>(null)
  const [moving, startMoving] = useTransition()
  const busy = pending !== 'idle' || moving

  function handleMoveToCalls(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setCallError(null)
    startMoving(async () => {
      try {
        const res = await moveWebLeadToCallsAction({ projectId: lead.id, ...callAt })
        if (!res.ok) { setCallError(res.error); return }
        toast.success('Poptávka je v Hovorech', { description: 'Hovor uvidíte i v kalendáři.' })
      } catch {
        setCallError('Poptávku se nepodařilo přesunout do Hovorů, zkuste to prosím znovu.')
      }
    })
  }

  async function handleMeetingSaved(eventId: string) {
    try {
      const res = await finishWebLeadMeetingAction({ projectId: lead.id, eventId })
      if (!res.ok) toast.error('Schůzka je v kalendáři, poptávka ale zůstala v Poptávkách', { description: res.error })
    } catch {
      toast.error('Schůzka je v kalendáři, poptávka ale zůstala v Poptávkách', { description: 'Smažte ji ručně, ať není dvakrát.' })
    }
  }

  // Poptávka s termínem z objednávky už událost má: okno ji upraví na schůzku,
  // jinak by nový termín narazil na ten svůj a hlídání kolize by ho odmítlo.
  const meetingTitle = lead.client_name.slice(0, 120)
  const meetingNote = (lead.service_type ?? '').slice(0, 500) || null
  const editingEvent: EditableEvent | undefined =
    lead.event_id && lead.consultation_at
      ? {
          id: lead.event_id,
          type: 'manual',
          title: meetingTitle,
          description: meetingNote,
          startsAt: lead.consultation_at,
          endsAt: lead.consultation_end_at ?? new Date(Date.parse(lead.consultation_at) + 3_600_000).toISOString(),
          contactName: lead.client_name,
          phone: lead.client_phone,
          email: lead.client_email,
          startAsMeeting: true,
        }
      : undefined
  const slot = nextSlot()
  const slotStart = pragueDateTimeToISO(slot.date, slot.time)
  const meetingPrefill: EventPrefill = {
    title: meetingTitle,
    description: meetingNote,
    contactName: lead.client_name,
    phone: lead.client_phone,
    email: lead.client_email,
    startsAt: slotStart ?? undefined,
    endsAt: slotStart ? new Date(Date.parse(slotStart) + 3_600_000).toISOString() : undefined,
    meeting: true,
  }

  function handleConfirm() {
    if (pending !== 'idle') return
    startTransition(async () => {
      setPending('confirming')
      try {
        announcePortal(await confirmWebLead(lead.id))
      } catch {
        // `err.message` se tu schválně neukazuje: u síťové chyby je to
        // anglické „Failed to fetch" a u serverové ji produkční build Nextu
        // stejně zahodí (ověřeno v prohlížeči, AD08). Stav se sám vrátí
        // na výchozí, uživateli stačí česky říct, že se to nepovedlo.
        toast.error('Poptávku se nepodařilo potvrdit, zkuste to prosím znovu')
      }
    })
  }

  function handleDelete() {
    if (pending !== 'idle') return
    if (!confirm(`Opravdu smazat poptávku od ${lead.client_name}?`)) return
    startTransition(async () => {
      setPending('deleting')
      try {
        await deleteWebLead(lead.id)
      } catch {
        toast.error('Poptávku se nepodařilo smazat')
      }
    })
  }

  const iconCls = 'shrink-0 text-navy-400'
  const linkCls = 'hover:text-navy-800 transition-colors'

  return (
    <div className="bg-surface border border-navy-100 rounded-chip p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-ink text-base">{lead.client_name}</h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-navy-50 text-navy-700 border border-navy-100">
              {cfg.domain ?? cfg.name}
            </span>
          </div>
          <p className="text-xs text-quiet mt-0.5">Poptávka přijata {formatCreated(lead.created_at)}</p>
        </div>
        <button
          onClick={handleDelete}
          disabled={deleting || confirming}
          className="p-1.5 text-quiet hover:text-danger hover:bg-danger/5 rounded-chip transition-colors disabled:opacity-40"
          title="Smazat poptávku"
        >
          {deleting ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin" /> : <Trash2 size={16} strokeWidth={1.5} />}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
        {lead.client_email && (
          <div className="flex items-center gap-2 text-quiet">
            <Mail size={14} strokeWidth={1.5} className={iconCls} />
            <a href={mailtoHref(lead.client_email) ?? `mailto:${lead.client_email}`} className={`${linkCls} truncate`}>
              {lead.client_email}
            </a>
          </div>
        )}
        {lead.client_phone && (
          <div className="flex items-center gap-2 text-quiet">
            <Phone size={14} strokeWidth={1.5} className={iconCls} />
            <a href={telHref(lead.client_phone) ?? `tel:${lead.client_phone}`} className={linkCls}>
              {formatPhone(lead.client_phone) ?? lead.client_phone}
            </a>
          </div>
        )}
        {lead.service_type && (
          <div className="flex items-center gap-2 text-quiet">
            <Briefcase size={14} strokeWidth={1.5} className={iconCls} />
            <span>{lead.service_type}</span>
          </div>
        )}
        {lead.consultation_at && (
          <div className="flex items-center gap-2 text-quiet">
            <Calendar size={14} strokeWidth={1.5} className={iconCls} />
            <span>Konzultace: {formatDate(lead.consultation_at)}</span>
          </div>
        )}
      </div>

      {lead.description && (
        <div className="flex items-start gap-2 text-sm text-quiet bg-muted/30 rounded-chip p-3">
          <MessageSquare size={14} strokeWidth={1.5} className={`mt-0.5 ${iconCls}`} />
          <p className="leading-relaxed">{lead.description}</p>
        </div>
      )}

      {/* Zavolat nebo napsat ještě před potvrzením poptávky (AD10). */}
      <ContactActions
        phone={lead.client_phone}
        email={lead.client_email}
        context={{ projectName: lead.client_name, at: lead.consultation_at }}
      />

      {/* Rovnou do Hovorů, nebo schůzka. Obojí je pak i v kalendáři. */}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => setMode(mode === 'calls' ? 'idle' : 'calls')}
          disabled={busy}
          aria-expanded={mode === 'calls'}
        >
          <PhoneCall size={16} strokeWidth={1.5} aria-hidden="true" />
          Do Hovorů
        </Button>
        <Button type="button" variant="outline" onClick={() => setMode('meeting')} disabled={busy}>
          <Video size={16} strokeWidth={1.5} aria-hidden="true" />
          Naplánovat schůzku
        </Button>
      </div>

      {mode === 'calls' && (
        <form onSubmit={handleMoveToCalls} className="rounded-chip border border-navy-100 bg-muted/30 p-3 space-y-3">
          <p className="text-sm text-ink">Kdy klientovi zavoláte?</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-quiet">
              Den
              <input
                type="date"
                required
                value={callAt.date}
                onChange={(e) => setCallAt({ ...callAt, date: e.target.value })}
                className="h-11 rounded-chip border border-navy-100 bg-surface px-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-quiet">
              Čas
              <input
                type="time"
                required
                step={300}
                value={callAt.time}
                onChange={(e) => setCallAt({ ...callAt, time: e.target.value })}
                className="h-11 rounded-chip border border-navy-100 bg-surface px-3 text-sm text-ink"
              />
            </label>
            <Button type="submit" disabled={busy}>
              {moving && <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
              Zapsat do Hovorů
            </Button>
          </div>
          {callError && <p role="alert" className="text-sm text-danger">{callError}</p>}
          <p className="text-xs text-quiet">
            Poptávka se přesune do Hovorů i se zprávou od klienta a hovor uvidíte v kalendáři.
          </p>
        </form>
      )}

      {mode === 'meeting' && (
        <AdminEventModal
          onClose={() => setMode('idle')}
          editing={editingEvent}
          prefill={editingEvent ? undefined : meetingPrefill}
          onSaved={handleMeetingSaved}
        />
      )}

      <div className="pt-1">
        <button
          onClick={handleConfirm}
          disabled={confirming || deleting}
          className="bg-navy-700 flex items-center gap-2 text-white text-sm font-medium px-4 py-2.5 rounded-chip shadow-sm hover:bg-navy-800 transition-colors disabled:opacity-60"
        >
          {confirming ? (
            <Loader2 size={15} strokeWidth={1.5} className="animate-spin" />
          ) : (
            <CheckCircle size={15} strokeWidth={1.5} />
          )}
          {confirming ? 'Potvrzeno' : 'Potvrdit jako zakázku'}
        </button>
        <p className="text-xs text-quiet mt-2">
          Odešle klientovi e-mail o zahájení zakázky a přesune ji do zakázek.
        </p>
      </div>
    </div>
  )
}
