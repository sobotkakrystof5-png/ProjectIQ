'use client'

import { useState } from 'react'
import { Loader2, MessageCircle, PenLine } from 'lucide-react'
import { sendMeetingWhatsapp } from '@/app/whatsapp-actions'
import { toast } from '@/components/ui/toast'
import { whatsappHref } from '@/lib/contacts/href'
import {
  suggestedWhatsappKind,
  whatsappApiParams,
  whatsappMessage,
  WHATSAPP_KIND_LABELS,
  WHATSAPP_PANEL_KINDS,
  type WhatsappKind,
  type WhatsappMeeting,
  type WhatsappSent,
} from '@/lib/admin/meetings/whatsapp'
import { cn } from '@/lib/utils'

const PRAGUE = 'Europe/Prague'

function sentLabel(sent: WhatsappSent): string {
  const at = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: PRAGUE,
    day: 'numeric',
    month: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(sent.at))
  const what = WHATSAPP_KIND_LABELS[sent.kind].toLowerCase()
  return sent.ok ? `WhatsApp: ${what} odešla ${at}` : `WhatsApp: ${what} neodešla ${at}`
}

/**
 * Zpráva o schůzce přes WhatsApp u hosta (R-208, R-209).
 *
 * S nastaveným API: náhled hotové zprávy (šablona schválená v Metě)
 * a „Odeslat přes WhatsApp" — odejde až po kliknutí, z čísla firmy.
 * Kdo chce text upravit, přepne na ruční zprávu: „Otevřít WhatsApp"
 * ji předá Kryštofově aplikaci (`wa.me`). Bez API je jen ruční zpráva.
 */
export function WhatsappCompose({
  eventId,
  guestId,
  phone,
  name,
  meeting,
  api,
  lastSent = null,
  initialKind,
  kinds = WHATSAPP_PANEL_KINDS,
  startOpen = false,
  onSent,
  onClose,
}: {
  eventId: string
  guestId: string
  phone: string
  name: string
  meeting: WhatsappMeeting
  /** WhatsApp Business API je nastavené. */
  api: boolean
  lastSent?: WhatsappSent | null
  initialKind?: WhatsappKind
  kinds?: WhatsappKind[]
  /** Otevřené hned (okno na Dnes). */
  startOpen?: boolean
  onSent?: () => void
  /** Zavřít celé okno (Dnes); bez něj se zpráva jen sbalí. */
  onClose?: () => void
}) {
  const pickInitial = () => initialKind ?? suggestedWhatsappKind(meeting.startsAt) ?? 'invite'
  const [open, setOpen] = useState(startOpen)
  const [kind, setKind] = useState<WhatsappKind>(pickInitial)
  const [manual, setManual] = useState(false)
  const [text, setText] = useState(() => whatsappMessage(pickInitial(), meeting))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (whatsappHref(phone) === null) return null

  const apiPossible = api && whatsappApiParams(kind, meeting) !== null
  const preview = whatsappMessage(kind, meeting)
  const manualHref = whatsappHref(phone, text.trim() || null)

  function start() {
    const k = pickInitial()
    setKind(k)
    setText(whatsappMessage(k, meeting))
    setManual(false)
    setError(null)
    setOpen(true)
  }

  function pick(next: WhatsappKind) {
    setKind(next)
    setText(whatsappMessage(next, meeting))
    setError(null)
  }

  async function send() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await sendMeetingWhatsapp({ eventId, guestId, kind })
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(`${WHATSAPP_KIND_LABELS[kind]} odešla přes WhatsApp.`, { description: `Pro ${name}` })
      setOpen(false)
      onSent?.()
    } catch {
      setError('Zprávu se nepodařilo odeslat. Zkuste to prosím znovu.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <div className="mt-1 flex flex-col">
        {lastSent && (
          <span className={cn('text-xs', lastSent.ok ? 'text-quiet' : 'text-danger')}>{sentLabel(lastSent)}</span>
        )}
        <button
          type="button"
          onClick={start}
          className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-navy-700 hover:underline"
        >
          <MessageCircle size={14} strokeWidth={1.5} aria-hidden="true" />
          {api ? 'Poslat přes WhatsApp' : 'Napsat přes WhatsApp'}
        </button>
      </div>
    )
  }

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-chip border border-navy-100 p-3">
      {kinds.length > 1 && (
        <div role="radiogroup" aria-label="Jaká zpráva" className="flex flex-wrap gap-1.5">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => pick(k)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full border border-navy-100 px-3 text-sm font-medium text-ink transition-colors hover:bg-navy-50',
                kind === k && 'border-navy-700 bg-navy-50',
              )}
            >
              {WHATSAPP_KIND_LABELS[k]}
            </button>
          ))}
        </div>
      )}

      {apiPossible && !manual ? (
        <>
          <p className="text-xs text-quiet">Zpráva pro {name}</p>
          <p className="whitespace-pre-line break-words rounded-chip bg-navy-50 px-3 py-2 text-sm leading-relaxed text-ink">
            {preview}
          </p>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={send}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
              Odeslat přes WhatsApp
            </button>
            <button
              type="button"
              onClick={() => {
                setText(preview)
                setManual(true)
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
            >
              <PenLine size={15} strokeWidth={1.5} aria-hidden="true" />
              Upravit a poslat ručně
            </button>
            <button
              type="button"
              onClick={() => (onClose ? onClose() : setOpen(false))}
              className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
            >
              Zavřít
            </button>
          </div>
          <p className="text-xs text-quiet">Odejde hned po kliknutí z čísla firmy. Text je šablona schválená Metou.</p>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-xs text-quiet">
            Zpráva pro {name}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={9}
              maxLength={2000}
              className="w-full rounded-chip border border-navy-100 bg-surface px-3 py-2 text-sm leading-relaxed text-ink focus:border-transparent focus:outline-none focus:ring-2 focus:ring-navy-700"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {manualHref && (
              <a
                href={manualHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
              >
                <MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />
                Otevřít WhatsApp
              </a>
            )}
            {apiPossible && (
              <button
                type="button"
                onClick={() => setManual(false)}
                className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
              >
                Zpět na hotovou zprávu
              </button>
            )}
            <button
              type="button"
              onClick={() => (onClose ? onClose() : setOpen(false))}
              className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
            >
              Zavřít
            </button>
          </div>
          <p className="text-xs text-quiet">
            {api && !apiPossible
              ? 'Tuhle zprávu přes API poslat nejde, chybí v ní odkaz. Odešlete ji ve WhatsAppu ze svého čísla.'
              : 'Zprávu odešlete ve WhatsAppu. Přijde klientovi z vašeho čísla.'}
          </p>
        </>
      )}
    </div>
  )
}
