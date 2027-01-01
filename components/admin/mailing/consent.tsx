'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MailCheck } from 'lucide-react'
import {
  consentStateAction,
  recordConsentAction,
  revokeConsentAction,
  undoConsentAction,
  undoRevokeAction,
  type ConsentFormInput,
} from '@/app/mailing-consent-actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { CONSENT_QUESTION, CONSENT_SOURCES, CONSENT_SOURCE_KEYS, consentLabel, type ConsentBasis, type ConsentSource } from '@/lib/admin/mailing/consent-model'
import type { ConsentState } from '@/lib/admin/mailing/consents'
import { BLOCK_LABEL } from '@/lib/admin/mailing/model'
import { isoToPragueDateAndTime } from '@/lib/prague-time'

const FAILED = { ok: false as const, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
const LABEL = 'text-sm font-medium text-ink'
const FIELD =
  'w-full rounded-chip border border-input bg-surface px-3 text-[15px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/**
 * Souhlas s obchodními e-maily u jedné adresy (R-220). V Hovorech se stav dohledá
 * až v prohlížeči, karta kontaktu ho dá rovnou v `initial` a s `detail` ukáže i znění.
 */
export function EmailConsent({ email, name, initial, detail = false }: { email: string; name: string | null; initial?: ConsentState; detail?: boolean }) {
  const router = useRouter()
  const [state, setState] = useState<ConsentState | null>(initial ?? null)
  const [pending, start] = useTransition()

  const reload = async () => {
    setState(await consentStateAction(email).catch(() => null))
    router.refresh()
  }
  useEffect(() => {
    if (initial) return
    let alive = true
    void consentStateAction(email).then((s) => alive && setState(s), () => {})
    return () => {
      alive = false
    }
  }, [email, initial])

  if (!state) return null
  if (state.blocked) return <p className="text-sm text-quiet">E-maily s nabídkou neposílat: {BLOCK_LABEL[state.blocked].toLocaleLowerCase('cs-CZ')}</p>
  const c = state.consent
  if (!c) return <RecordConsentButton email={email} name={name} client={state.client} onChange={reload} />

  const revoke = () =>
    start(async () => {
      const res = await revokeConsentAction(c.id).catch(() => FAILED)
      if (!res.ok) return void toast.error(res.error)
      await reload()
      toast.success('Souhlas je odvolaný', {
        undo: () =>
          start(async () => {
            const back = await undoRevokeAction(c.id).catch(() => FAILED)
            if (!back.ok) toast.error(back.error)
            await reload()
          }),
      })
    })

  return (
    <div className={detail ? 'flex flex-col items-start gap-2 rounded-box border border-navy-100 bg-surface px-4 py-3' : 'flex flex-wrap items-center gap-x-3'}>
      <p className="inline-flex items-center gap-2 text-sm font-medium text-ink">
        <MailCheck size={15} strokeWidth={1.5} aria-hidden className="shrink-0 text-navy-700" />
        {c.basis === 'client' ? 'E-maily jde posílat' : 'Souhlasí s e-maily'} ({consentLabel(c)})
      </p>
      {detail && (
        <dl className="flex w-full flex-col gap-1 text-sm break-words">
          {c.question && (
            <>
              <dt className="text-quiet">Otázka</dt>
              <dd className="text-ink">{c.question}</dd>
            </>
          )}
          <dt className="text-quiet">{c.basis === 'client' ? 'Jak šlo odmítnout' : 'Odpověď'}</dt>
          <dd className="whitespace-pre-wrap text-ink">{c.answer}</dd>
        </dl>
      )}
      <Button variant="ghost" disabled={pending} onClick={revoke}>Odvolat souhlas</Button>
    </div>
  )
}

/** Tlačítko a formulář. Bez `client` se při otevření zjistí, jestli jde o klienta. */
export function RecordConsentButton({ email, name, client, onChange }: { email: string; name: string | null; client?: boolean; onChange?: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <MailCheck size={16} strokeWidth={1.5} aria-hidden />
        Souhlasí s e-maily
      </Button>
      {open && <ConsentDialog email={email} name={name} client={client} onChange={onChange} onClose={() => setOpen(false)} />}
    </>
  )
}

function nowLocal(): string {
  const { date, time } = isoToPragueDateAndTime(new Date().toISOString())
  // Pole ve formuláři i server počítají s minutami, vteřiny pryč.
  return `${date}T${time.slice(0, 5)}`
}

function ConsentDialog({ email, name, client, onChange, onClose }: { email: string; name: string | null; client?: boolean; onChange?: () => Promise<void>; onClose: () => void }) {
  const router = useRouter()
  const [isClient, setIsClient] = useState(client ?? false)
  const [form, setForm] = useState<ConsentFormInput>(() => ({ email, basis: 'consent', source: 'call', at: nowLocal(), question: CONSENT_QUESTION, answer: '' }))
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const byClient = form.basis === 'client'
  const set = (patch: Partial<ConsentFormInput>) => setForm((f) => ({ ...f, ...patch }))

  useEffect(() => {
    if (client !== undefined) return
    let alive = true
    void consentStateAction(email).then((s) => alive && setIsClient(s?.client === true), () => {})
    return () => {
      alive = false
    }
  }, [client, email])

  const done = async () => {
    if (onChange) await onChange()
    else router.refresh()
  }
  const submit = () => {
    setError(null)
    start(async () => {
      const res = await recordConsentAction(form).catch(() => FAILED)
      if (!res.ok) return setError(res.error)
      onClose()
      await done()
      toast.success('Zapsáno, e-maily může dostávat', {
        description: email,
        undo: async () => {
          const back = await undoConsentAction(res.id).catch(() => FAILED)
          if (!back.ok) toast.error(back.error)
          await done()
        },
      })
    })
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Souhlas s e-maily{name ? `: ${name}` : ''}</DialogTitle>
          <DialogDescription>Zapište jen to, co opravdu zaznělo. Je to váš doklad, kdyby se na něj někdo ptal. Platí pro {email}.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            // Dialog je v Hovorech uvnitř řádku tabulky, událost tam nesmí doputovat.
            e.stopPropagation()
            if (!pending) submit()
          }}
        >
          {isClient && (
            <fieldset className="flex flex-col">
              <legend className={LABEL}>Proč mu smíte psát</legend>
              {([['consent', 'Řekl, že s e-maily souhlasí'], ['client', 'Je klient a nabídky mohl odmítnout, když mi e-mail dával']] as [ConsentBasis, string][]).map(([key, label]) => (
                <label key={key} className="flex min-h-11 items-center gap-3 text-sm text-ink">
                  <input type="radio" name="consent-basis" checked={form.basis === key} onChange={() => set({ basis: key, answer: '' })} className="size-4 shrink-0 accent-navy-700" />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>{byClient ? 'Kde mi e-mail dal' : 'Kde souhlasil'}</span>
              <select value={form.source} onChange={(e) => set({ source: e.target.value as ConsentSource })} className={`${FIELD} h-11`}>
                {CONSENT_SOURCE_KEYS.map((key) => <option key={key} value={key}>{CONSENT_SOURCES[key]}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>Kdy</span>
              <Input type="datetime-local" value={form.at} onChange={(e) => set({ at: e.target.value })} required />
            </label>
          </div>
          {!byClient && (
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>Na co jste se ptali</span>
              <textarea rows={2} maxLength={1000} value={form.question} onChange={(e) => set({ question: e.target.value })} className={`${FIELD} py-2`} />
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>{byClient ? 'Jak mohl nabídky odmítnout' : 'Co přesně odpověděl'}</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={form.answer}
              onChange={(e) => set({ answer: e.target.value })}
              placeholder={byClient ? 'Třeba: ve smlouvě bylo políčko, že nabídky nechce, a nezaškrtl ho' : 'Třeba: Jo, klidně něco pošlete'}
              className={`${FIELD} py-2`}
            />
            {byClient && <span className="text-sm text-quiet">Když tu možnost neměl, výjimka pro klienty neplatí a potřebujete jeho souhlas.</span>}
          </label>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>Zrušit</Button>
            <Button type="submit" disabled={pending || form.answer.trim() === ''}>{pending ? 'Ukládám…' : 'Uložit souhlas'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
