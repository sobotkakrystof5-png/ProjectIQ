'use client'

import { useState } from 'react'
import { CircleCheck, Loader2, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import type { MeetingRecording } from '@/lib/admin/meetings'
import { formatDateTime } from '@/lib/utils'

/**
 * Poslat shrnutí schůzky klientovi jedním kliknutím přímo u schůzky (R-196).
 *
 * Odejde e-mailem s PDF zpráva ze shrnutí, přesně ta, kterou ukazuje editor
 * v přepisu (předmět i text skládá server z uloženého shrnutí). Hostům schůzky
 * s e-mailem, každému zvlášť; bez hostů kontaktu nahrávky. Kdo chce text
 * upravit nebo poslat přes WhatsApp, otevře přepis a shrnutí.
 */

export function meetingSummaryRecipients(guestEmails: (string | null)[], contactEmail: string | null): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of [...guestEmails, ...(guestEmails.some(Boolean) ? [] : [contactEmail])]) {
    const email = raw?.trim()
    if (!email || seen.has(email.toLowerCase())) continue
    seen.add(email.toLowerCase())
    out.push(email)
  }
  return out
}

async function sendOne(voiceId: string, to: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/voice/meetings/${voiceId}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, pdf: true }),
    })
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null
    return res.ok && json?.ok ? null : (json?.error ?? 'Odeslání se nepovedlo.')
  } catch {
    return 'Odeslání se nepovedlo. Zkontrolujte připojení.'
  }
}

export function RecordingSend({
  recording,
  recipients,
  onSent,
}: {
  recording: MeetingRecording
  recipients: string[]
  onSent: () => void
}) {
  const [busy, setBusy] = useState(false)

  if (!recording.hasSummary) {
    return <p className="text-sm text-quiet">Shrnutí se připraví samo po konci schůzky. Pak ho odsud pošlete klientovi.</p>
  }

  async function send() {
    setBusy(true)
    try {
      const failed: string[] = []
      for (const to of recipients) {
        const error = await sendOne(recording.id, to)
        if (error) failed.push(`${to}: ${error}`)
      }
      const sent = recipients.length - failed.length
      if (failed.length === 0) toast.success(`Shrnutí odešlo na ${recipients.join(', ')}.`)
      else if (sent > 0) toast.error(`Část neodešla. ${failed.join(' ')}`)
      else toast.error(failed.length === 1 ? failed[0].slice(failed[0].indexOf(': ') + 2) : failed.join(' '))
      if (sent > 0) onSent()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {recording.summaryLead && <p className="line-clamp-4 text-sm leading-relaxed text-ink">{recording.summaryLead}</p>}
      {recording.lastShare && (
        <p className="flex items-start gap-1.5 text-sm text-quiet">
          <CircleCheck size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-navy-700" />
          Odesláno {formatDateTime(recording.lastShare.at)} na {recording.lastShare.to}
        </p>
      )}
      {recording.lastShare ? (
        // Stejný text na stejnou adresu by e-mailová služba do 24 h znovu neposlala (pojistka proti dvojkliku).
        <p className="text-xs text-quiet">Upravit text nebo poslat jinam jde v přepisu a shrnutí.</p>
      ) : recipients.length === 0 ? (
        <p className="text-sm text-quiet">U klienta chybí e-mail. Doplňte ho v přepisu a shrnutí, kde ho i pošlete.</p>
      ) : (
        <div className="flex flex-col gap-1">
          <Button type="button" onClick={send} disabled={busy} className="self-start">
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Mail size={16} strokeWidth={1.5} aria-hidden="true" />}
            {busy ? 'Odesílám…' : 'Poslat shrnutí klientovi'}
          </Button>
          <p className="text-xs text-quiet">E-mailem s PDF na {recipients.join(', ')}</p>
        </div>
      )}
    </div>
  )
}
