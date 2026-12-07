'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Ban, Mail, PenLine, RotateCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { formatDateTime } from '@/lib/utils'
import { cancelIssuedInvoice, deleteIssuedInvoice } from '@/app/dashboard/finance/invoice-actions'

/**
 * Akce u faktury vystavené v adminu (AD12).
 *
 * Co tu schválně **není**: Upravit na místě. Vystavený doklad je neměnný
 * (trigger v migraci 107). „Opravit" otevře formulář nové faktury s jejími
 * údaji a po vystavení ji sám stornuje (R-148) — jen dokud není zaplacená;
 * zaplacenou opraví „Zrušit fakturu" (storno) a nová faktura.
 *
 * „Smazat fakturu" jen u nezaplacené (R-178, migrace 161): doklad zmizí celý,
 * poslední neodeslané číslo se vrátí do řady.
 *
 * E-mail odchází jen na kliknutí a přes vlastní route, protože se k němu
 * vyrábí PDF — Chromium patří jen tam, kde pro něj build stopuje binárku.
 *
 * „Odeslat znovu" pošle PDF na e-mail uložený u faktury (nebo u zakázky)
 * po jednom potvrzení, bez psaní adresy. „Poslat e-mailem" zůstává pro jinou
 * adresu a pro přiložení předávacího dokumentu.
 */
export function IssuedInvoiceActions({
  id,
  number,
  defaultEmail,
  cancelled,
  sentAt,
  paid = false,
  handoverReady = false,
}: {
  id: string
  number: string
  defaultEmail: string | null
  cancelled: boolean
  sentAt: string | null
  /** Zaplacenou fakturu „Opravit" nenabízí — storno by vrátilo příjem. */
  paid?: boolean
  /** Zakázka má vyplněný předávací dokument (AD16) — jde přiložit k faktuře. */
  handoverReady?: boolean
}) {
  const router = useRouter()
  const [email, setEmail] = useState(defaultEmail ?? '')
  const [predani, setPredani] = useState(false)
  const [composing, setComposing] = useState(false)
  const [confirming, setConfirming] = useState<null | 'cancel' | 'delete' | 'resend'>(null)
  const [sending, setSending] = useState(false)
  const [pending, start] = useTransition()

  const savedEmail = defaultEmail?.trim() || null

  const send = async (to: string, withHandover: boolean) => {
    setSending(true)
    try {
      const response = await fetch(`/api/invoices/${id}/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to, predani: withHandover }),
      })
      const data = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        toast.error(data.error ?? 'E-mail se nepodařilo odeslat.')
        return
      }
      toast.success(withHandover ? `Faktura a předávací dokument odeslané na ${to}` : `Faktura odeslaná na ${to}`)
      setComposing(false)
      setConfirming(null)
      router.refresh()
    } catch {
      toast.error('E-mail se nepodařilo odeslat. Zkontrolujte připojení.')
    } finally {
      setSending(false)
    }
  }

  const cancel = () => {
    start(async () => {
      const result = await cancelIssuedInvoice(id)
      if (result.error) {
        toast.error(result.error)
        return
      }
      toast.success(`Faktura ${number} zrušená`)
      setConfirming(null)
      router.refresh()
    })
  }

  const remove = () => {
    start(async () => {
      const result = await deleteIssuedInvoice(id)
      if (result.error) {
        toast.error(result.error)
        return
      }
      toast.success(
        result.numberFreed
          ? `Faktura ${number} smazaná. Číslo dostane další faktura.`
          : `Faktura ${number} smazaná. Číslo ${number} v řadě zůstane vynechané.`,
      )
      router.push('/dashboard/faktury')
      router.refresh()
    })
  }

  const deleteConfirm = confirming === 'delete' && (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-ink">
        {sentAt ? 'Faktura už klientovi odešla. Opravdu ji smazat?' : 'Opravdu smazat? Vrátit to nejde.'}
      </span>
      <Button type="button" variant="danger" onClick={remove} disabled={pending}>
        {pending ? 'Mažu…' : 'Ano, smazat'}
      </Button>
      <Button type="button" variant="ghost" onClick={() => setConfirming(null)}>
        Zpět
      </Button>
    </div>
  )

  const deleteButton = !paid && confirming === null && (
    <Button type="button" variant="ghost" onClick={() => setConfirming('delete')}>
      <Trash2 size={16} strokeWidth={1.75} />
      Smazat fakturu
    </Button>
  )

  if (cancelled) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {confirming === null && (
          <span className="text-sm text-quiet">Zrušená — opravu vystavte jako novou fakturu.</span>
        )}
        {deleteConfirm}
        {deleteButton}
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {composing ? (
        <div className="flex flex-wrap items-center gap-2">
          {handoverReady && (
            <label className="flex w-full items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={predani}
                onChange={e => setPredani(e.target.checked)}
                className="h-4 w-4 accent-navy-700"
              />
              Přiložit předávací dokument
            </label>
          )}
          <Input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="adresa@klient.cz"
            className="w-56"
            aria-label="E-mail odběratele"
          />
          <Button type="button" onClick={() => void send(email.trim(), predani)} disabled={sending || email.trim() === ''}>
            {sending ? 'Posílám…' : 'Odeslat s PDF'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setComposing(false)}>
            Zpět
          </Button>
          <Link
            href="/dashboard/faktury/dodavatel"
            className="inline-flex h-11 items-center text-sm text-quiet underline-offset-4 hover:text-ink hover:underline"
          >
            Upravit text e-mailu
          </Link>
        </div>
      ) : confirming === 'resend' && savedEmail ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink">Odeslat fakturu znovu na {savedEmail}?</span>
          <Button type="button" onClick={() => void send(savedEmail, false)} disabled={sending}>
            {sending ? 'Posílám…' : 'Ano, odeslat'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setConfirming(null)} disabled={sending}>
            Zpět
          </Button>
        </div>
      ) : (
        confirming === null && (
          <>
            {savedEmail && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirming('resend')}
                title={sentAt ? `Naposledy odesláno ${formatSent(sentAt)}` : `Poslat na ${savedEmail}`}
              >
                <RotateCw size={16} strokeWidth={1.75} />
                Odeslat znovu
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setComposing(true)}>
              <Mail size={16} strokeWidth={1.75} />
              Poslat e-mailem
            </Button>
          </>
        )
      )}

      {!paid && !composing && confirming === null && (
        <Button asChild variant="outline">
          <Link href={`/dashboard/faktury/nova?oprava=${id}`}>
            <PenLine size={16} strokeWidth={1.75} />
            Opravit fakturu
          </Link>
        </Button>
      )}

      {confirming === 'cancel' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink">Zrušit fakturu? Zůstane v evidenci jako stornovaná.</span>
          <Button type="button" variant="danger" onClick={cancel} disabled={pending}>
            {pending ? 'Ruším…' : 'Ano, zrušit'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setConfirming(null)}>
            Zpět
          </Button>
        </div>
      ) : (
        confirming === null && (
          <Button type="button" variant="ghost" onClick={() => setConfirming('cancel')}>
            <Ban size={16} strokeWidth={1.75} />
            Zrušit fakturu
          </Button>
        )
      )}

      {deleteConfirm}
      {deleteButton}
    </div>
  )
}

/**
 * Čas odeslání pro nápovědu u tlačítka. `sent_at::text` z Postgresu má tvar
 * „2026-11-26 17:04:01.985+00", který Safari jako datum nepřečte.
 */
function formatSent(value: string): string {
  const iso = value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')
  return Number.isNaN(new Date(iso).getTime()) ? value : formatDateTime(iso)
}
