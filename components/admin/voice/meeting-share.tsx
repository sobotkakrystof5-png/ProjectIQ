'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Download, Mail, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { whatsappHref } from '@/lib/contacts/href'
import { whatsappText, type MeetingShare } from '@/lib/admin/voice/meeting-share'
import { formatDateTime } from '@/lib/utils'
import { MeetingCopyButton } from './meeting-controls'

/**
 * Poslat shrnutí schůzky klientovi (R-151): e-mailem s PDF, nebo zkopírovat
 * zprávu a poslat ji přes WhatsApp. Text je návrh, který Kryštof před
 * odesláním vidí a upraví; přepis ani „Jen pro mě" v něm nejsou.
 */

const FIELD = 'min-h-11 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-sm text-ink'

export function MeetingShareCard({
  meetingId,
  contactName,
  defaultTo,
  phone,
  defaultSubject,
  defaultBody,
  shares,
}: {
  meetingId: string
  contactName: string | null
  defaultTo: string
  phone: string | null
  defaultSubject: string
  defaultBody: string
  shares: MeetingShare[]
}) {
  const [to, setTo] = useState(defaultTo)
  const [subject, setSubject] = useState(defaultSubject)
  const [body, setBody] = useState(defaultBody)
  const [withPdf, setWithPdf] = useState(true)
  const [sending, setSending] = useState(false)
  const router = useRouter()

  const waLink = whatsappHref(phone, whatsappText(body))
  const canSend = to.trim().length > 3 && subject.trim().length > 0 && body.trim().length > 0

  async function send() {
    setSending(true)
    try {
      const res = await fetch(`/api/voice/meetings/${meetingId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: to.trim(), subject: subject.trim(), text: body.trim(), pdf: withPdf }),
      })
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null
      if (!res.ok || !json?.ok) {
        toast.error(json?.error ?? 'Odeslání se nepovedlo. Zkuste to prosím znovu.')
        return
      }
      toast.success(`Odesláno na ${to.trim()}`)
      router.refresh()
    } catch {
      toast.error('Odeslání se nepovedlo. Zkontrolujte připojení a zkuste to znovu.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-quiet">
        Zpráva pro klienta: shrnutí, dohody a kdo co udělá. Poznámky „Jen pro mě“ ani přepis v ní nejsou. Text můžete
        před odesláním upravit.
      </p>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`komu-${meetingId}`} className="text-sm font-medium text-ink">
          Komu
        </label>
        <input
          id={`komu-${meetingId}`}
          type="email"
          inputMode="email"
          autoComplete="off"
          maxLength={254}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className={FIELD}
          placeholder="klient@firma.cz"
        />
        {!defaultTo && (
          <p className="text-xs text-quiet">
            {contactName
              ? `U kontaktu ${contactName} chybí e-mail. Vyplňte ho tady, po odeslání se uloží do kontaktu.`
              : 'Schůzka není přiřazená ke klientovi. Přiřaďte ji nahoře, nebo sem napište e-mail.'}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`predmet-${meetingId}`} className="text-sm font-medium text-ink">
          Předmět
        </label>
        <input
          id={`predmet-${meetingId}`}
          maxLength={200}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className={FIELD}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`zprava-${meetingId}`} className="text-sm font-medium text-ink">
          Zpráva
        </label>
        <textarea
          id={`zprava-${meetingId}`}
          rows={14}
          maxLength={8000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className={`${FIELD} py-2 leading-relaxed`}
        />
      </div>

      <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
        <input
          type="checkbox"
          checked={withPdf}
          onChange={(e) => setWithPdf(e.target.checked)}
          className="size-5 accent-navy-700"
        />
        Přiložit PDF se shrnutím schůzky
      </label>

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!canSend || sending} onClick={send}>
          <Mail size={16} strokeWidth={1.5} aria-hidden="true" />
          {sending ? 'Odesílám…' : 'Poslat e-mailem'}
        </Button>
        <MeetingCopyButton text={whatsappText(body)} label="Zkopírovat pro WhatsApp" />
        {waLink && (
          <a
            href={waLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-input px-5 text-[15px] font-semibold text-navy-700 hover:bg-navy-50"
          >
            <MessageCircle size={16} strokeWidth={1.5} aria-hidden="true" />
            Otevřít WhatsApp
          </a>
        )}
        {/* POST s `target="_blank"` otevře PDF v nové záložce; shodný Origin drží ochranu. */}
        <form method="post" action={`/api/voice/meetings/${meetingId}/pdf`} target="_blank">
          <Button type="submit" variant="outline">
            <Download size={16} strokeWidth={1.5} aria-hidden="true" />
            Stáhnout PDF
          </Button>
        </form>
      </div>

      {shares.length > 0 && (
        <ul className="flex flex-col gap-1 border-t border-navy-100 pt-3 text-sm text-quiet" aria-label="Odeslané shrnutí">
          {shares.map((s, i) => (
            <li key={`${s.at}-${i}`} className="flex items-start gap-2">
              <CircleCheck size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-navy-700" />
              <span>
                Odesláno {formatDateTime(s.at)} na {s.to}
                {s.pdf ? ' s PDF' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
