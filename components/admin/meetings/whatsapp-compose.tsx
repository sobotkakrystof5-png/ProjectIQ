'use client'

import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { whatsappHref } from '@/lib/contacts/href'
import {
  suggestedWhatsappKind,
  whatsappMessage,
  WHATSAPP_KIND_LABELS,
  WHATSAPP_PANEL_KINDS,
  type WhatsappKind,
  type WhatsappMeeting,
} from '@/lib/admin/meetings/whatsapp'
import { cn } from '@/lib/utils'

/**
 * „WhatsApp" u hosta v panelu schůzky (R-208): připravená zpráva podle toho,
 * kolik zbývá do začátku, jde upravit a „Otevřít WhatsApp" ji předá
 * Kryštofově aplikaci s číslem hosta. Odeslání je ruční, nic se neukládá.
 */
export function WhatsappCompose({
  phone,
  name,
  meeting,
}: {
  phone: string
  name: string
  meeting: WhatsappMeeting
}) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<WhatsappKind>('invite')
  const [text, setText] = useState('')

  const href = whatsappHref(phone, text.trim() || null)
  if (whatsappHref(phone) === null) return null

  function start() {
    const suggested = suggestedWhatsappKind(meeting.startsAt) ?? 'invite'
    setKind(suggested)
    setText(whatsappMessage(suggested, meeting))
    setOpen(true)
  }

  function pick(next: WhatsappKind) {
    setKind(next)
    setText(whatsappMessage(next, meeting))
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={start}
        className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-navy-700 hover:underline"
      >
        <MessageCircle size={14} strokeWidth={1.5} aria-hidden="true" />
        Napsat přes WhatsApp
      </button>
    )
  }

  return (
    <div className="mt-2 flex flex-col gap-2 rounded-chip border border-navy-100 p-3">
      <div role="radiogroup" aria-label="Jaká zpráva" className="flex flex-wrap gap-1.5">
        {WHATSAPP_PANEL_KINDS.map((k) => (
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
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-navy-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
          >
            <MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />
            Otevřít WhatsApp
          </a>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-ink transition-colors hover:bg-navy-50"
        >
          Zavřít
        </button>
      </div>
      <p className="text-xs text-quiet">Zprávu odešlete ve WhatsAppu. Přijde klientovi z vašeho čísla.</p>
    </div>
  )
}
