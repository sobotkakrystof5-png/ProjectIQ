'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Download, FileSignature, Send } from 'lucide-react'
import { cancelContractSendAction, sendContractAction, signContractAction } from '@/app/contract-sign-actions'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'

/**
 * Podpis a odeslání smlouvy (R-205, D-SM6, D-SM7). Koncept: co ještě chybí,
 * potvrzení „podepisuji tuto verzi“ a Podepsat (případně rovnou poslat).
 * Podepsaná: číslo, datum, otisk, PDF a odeslání klientovi se Zpět 15 s.
 */

type Props = {
  contractId: string
  status: string
  versionId: string | null
  /** Jsou v okně neuložené změny? Pak podepsat nejde. */
  dirty: boolean
  blockers: string[]
  clientEmail: string
  signed: { number: string | null; signedAt: string | null; sha256: string | null } | null
  sentTo: string | null
  sentAt: string | null
}

const fmt = (iso: string) =>
  new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  )

export function SignCard(props: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [confirmed, setConfirmed] = useState(false)
  const [sendNow, setSendNow] = useState(Boolean(props.clientEmail))
  const [email, setEmail] = useState(props.clientEmail)

  const undoSend = (id: string) => {
    void cancelContractSendAction(id).then((r) => {
      if (r.ok && r.stopped) toast.message('Odeslání zrušené, smlouva klientovi nejde.')
      else toast.warning('Smlouva už odešla, vrátit ji nejde.')
      router.refresh()
    })
  }

  if (props.status === 'draft') {
    const blocked = props.blockers.length > 0 || props.dirty || !props.versionId
    const sign = () =>
      start(async () => {
        const res = await signContractAction({
          contractId: props.contractId,
          versionId: props.versionId,
          confirmed,
          sendTo: sendNow ? email : null,
        })
        if (!res.ok) {
          toast.error(res.error)
          return
        }
        if (res.queued) {
          toast.success(`Podepsáno jako ${res.number}. Smlouva odejde klientovi za 15 s.`, {
            undo: () => undoSend(props.contractId),
            undoLabel: 'Neposílat',
            duration: 14000,
          })
        } else toast.success(`Podepsáno jako ${res.number}.`)
        router.refresh()
      })

    return (
      <Card>
        <CardHead title="Podpis" hint="Podepisujete přesně verzi, kterou vidíte v náhledu. Pak už se nedá měnit, jen dodatkem." />
        {props.dirty ? (
          <p className="text-sm text-quiet">Nejdřív uložte změny, podepsat jde jen uložená verze.</p>
        ) : props.blockers.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-ink">Ještě chybí:</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-quiet">
              {props.blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
            {props.blockers.some((b) => b.includes('Profilu')) && (
              <Link href="/dashboard/profil#podpis" className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
                Nahrát podpis v Profilu
              </Link>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-navy-700" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>Rozumím, že podepisuji tuto verzi smlouvy.</span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-ink">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-navy-700" checked={sendNow} onChange={(e) => setSendNow(e.target.checked)} />
              <span>Rovnou poslat klientovi e-mailem s PDF</span>
            </label>
            {sendNow && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="sign-send-email" className="text-sm font-medium text-ink">
                  E-mail klienta
                </label>
                <input id="sign-send-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
              </div>
            )}
          </div>
        )}
        <Button className="mt-5 w-full" disabled={blocked || !confirmed || pending || (sendNow && !email.trim())} onClick={sign}>
          <FileSignature size={18} strokeWidth={1.5} aria-hidden />
          {pending ? 'Podepisuji…' : sendNow && !blocked ? 'Podepsat a poslat' : 'Podepsat'}
        </Button>
      </Card>
    )
  }

  // ---------------------------------------------------------------- Podepsaná
  const send = () =>
    start(async () => {
      const res = await sendContractAction({ contractId: props.contractId, to: email })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success('Smlouva odejde klientovi za 15 s.', { undo: () => undoSend(props.contractId), undoLabel: 'Neposílat', duration: 14000 })
      router.refresh()
    })

  return (
    <Card>
      <CardHead title="Podepsáno" />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {props.signed?.number && (
          <>
            <dt className="text-quiet">Číslo</dt>
            <dd className="font-num text-ink">{props.signed.number}</dd>
          </>
        )}
        {props.signed?.signedAt && (
          <>
            <dt className="text-quiet">Podepsáno</dt>
            <dd className="font-num text-ink">{fmt(props.signed.signedAt)}</dd>
          </>
        )}
        {props.signed?.sha256 && (
          <>
            <dt className="text-quiet">Otisk</dt>
            <dd className="break-all font-num text-xs text-ink" title="SHA-256 obsahu podepsané verze">
              {props.signed.sha256}
            </dd>
          </>
        )}
      </dl>
      <a
        href={`/api/contracts/${props.contractId}/export?format=pdf`}
        className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-navy-700 underline-offset-4 hover:underline"
      >
        <Download size={16} strokeWidth={1.5} aria-hidden />
        Stáhnout podepsané PDF
      </a>

      <div className="mt-4 border-t border-navy-100 pt-4">
        {props.sentAt ? (
          <p className="text-sm text-quiet">
            Odesláno {fmt(props.sentAt)} na {props.sentTo}.
          </p>
        ) : props.sentTo ? (
          <p className="text-sm text-quiet">Čeká na odeslání na {props.sentTo}.</p>
        ) : null}
        {!props.sentTo || props.sentAt ? (
          <div className="mt-3 flex flex-col gap-2">
            <label htmlFor="send-email" className="text-sm font-medium text-ink">
              {props.sentAt ? 'Poslat znovu na' : 'Poslat klientovi na'}
            </label>
            <input id="send-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
            <Button variant="outline" disabled={pending || !email.trim()} onClick={send}>
              <Send size={16} strokeWidth={1.5} aria-hidden />
              Poslat e-mailem s PDF
            </Button>
          </div>
        ) : null}
      </div>
    </Card>
  )
}
