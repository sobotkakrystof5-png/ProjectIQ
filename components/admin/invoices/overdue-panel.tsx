'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Clock, Send } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input, inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { EmailField } from '@/components/admin/email-field'
import type { OverduePanelState } from '@/lib/admin/invoice-reminders/overdue-store'
import { cn } from '@/lib/utils'

/**
 * Faktura po splatnosti (R-223): jak dlouho, co už klient dostal a „Poslat
 * upomínku". Ukazuje se jen u nezaplacené faktury, které splatnost už prošla.
 * Text je předvyplněný podle stavu a jde před odesláním upravit.
 */
export function OverduePanel({ invoiceId, state }: { invoiceId: string; state: OverduePanelState }) {
  const router = useRouter()
  const [draft, setDraft] = useState<OverduePanelState['next']>(null)
  const [busy, setBusy] = useState(false)

  if (!state.ready) {
    return (
      <p className="rounded-chip border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-ink">
        Faktura je po splatnosti. Upomínku půjde poslat po nasazení migrace 216_upominka_po_splatnosti.
      </p>
    )
  }

  const next = state.next
  const buttonLabel = next && next.level > 1 ? `Poslat ${next.level}. upomínku` : 'Poslat upomínku'

  const send = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const response = await fetch(`/api/invoices/${invoiceId}/upominka`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: draft.email.trim(), subject: draft.subject, text: draft.text, level: draft.level }),
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        toast.error(data.error ?? 'Upomínku se nepodařilo odeslat.')
        // Stav se mohl změnit (zaplaceno, odesláno z jiného okna, neúspěšný pokus).
        router.refresh()
        return
      }
      toast.success(`Upomínka odeslaná na ${draft.email.trim()}`)
      setDraft(null)
      router.refresh()
    } catch {
      toast.error('Nevím, jestli upomínka odešla. Zkontrolujte připojení a obnovte stránku.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-labelledby="po-splatnosti"
      className="rounded-box border border-danger/30 bg-danger/5 p-5 text-ink"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 id="po-splatnosti" className="flex items-center gap-2 font-semibold">
            <Clock size={16} strokeWidth={1.75} className="shrink-0 text-danger" aria-hidden="true" />
            {state.daysLabel} po splatnosti
          </h2>
          <p className="mt-1 text-sm text-quiet">
            {state.history.length === 0 ? 'Upomínku klient zatím nedostal.' : null}
            {state.invoiceSentLabel ? ` Faktura naposledy odešla ${state.invoiceSentLabel}.` : null}
          </p>
        </div>
        {next && !draft && (
          <Button type="button" onClick={() => setDraft(next)} disabled={state.sending}>
            <Send size={16} strokeWidth={1.75} aria-hidden="true" />
            {buttonLabel}
          </Button>
        )}
      </div>

      {state.history.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-danger/20 pt-3">
          {state.history.map((item) => (
            <li key={item.label} className="text-sm">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{item.label}</span>
                <span className="text-quiet [overflow-wrap:anywhere]">
                  {item.whenLabel}
                  {item.toEmail ? ` na ${item.toEmail}` : ''}
                </span>
                <Badge variant={item.state.tone}>{item.state.label}</Badge>
              </span>
              {item.hint && <span className="mt-0.5 block text-quiet">{item.hint}</span>}
            </li>
          ))}
        </ul>
      )}

      {state.neverSent && (
        <p className="mt-3 text-sm">Fakturu jste klientovi odsud ještě neposlali. Ověřte, že ji vůbec má.</p>
      )}
      {state.missingAccount && (
        <p className="mt-3 text-sm">
          Na faktuře chybí číslo účtu, klient nemá kam zaplatit. Dopište ho do textu, nebo fakturu nejdřív opravte.
        </p>
      )}
      {state.blocked && <p className="mt-3 text-sm">{state.blocked}</p>}

      {draft && (
        <form
          className="mt-4 space-y-4 border-t border-danger/20 pt-4"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <div>
            <label htmlFor="upominka-komu" className="mb-1.5 block text-sm font-medium">Komu</label>
            <EmailField
              id="upominka-komu"
              value={draft.email}
              onChange={(email) => setDraft({ ...draft, email })}
              className={cn(inputClass, 'max-w-md')}
              required
            />
          </div>
          <div>
            <label htmlFor="upominka-predmet" className="mb-1.5 block text-sm font-medium">Předmět</label>
            <Input
              id="upominka-predmet"
              value={draft.subject}
              onChange={(event) => setDraft({ ...draft, subject: event.target.value })}
              maxLength={200}
              required
            />
          </div>
          <div>
            <label htmlFor="upominka-text" className="mb-1.5 block text-sm font-medium">Text</label>
            <textarea
              id="upominka-text"
              value={draft.text}
              onChange={(event) => setDraft({ ...draft, text: event.target.value })}
              maxLength={4000}
              required
              className={cn(inputClass, 'h-auto min-h-72 resize-y py-3 leading-relaxed')}
            />
            <p className="mt-1.5 text-sm text-quiet">Faktura v PDF jde v příloze.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy || draft.email.trim() === ''}>
              {busy ? 'Posílám…' : 'Odeslat upomínku'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
              Zpět
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
