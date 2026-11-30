'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Loader2, Send, Trash2, Undo2 } from 'lucide-react'
import { deleteSummaryDraft, saveSummary, sendSummary, undoSendSummary } from '@/app/client-summary-actions'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { cleanList, OUTLINE_HINTS, type SummaryContent } from '@/lib/admin/client-summary/model'
import type { ClientSummary } from '@/lib/admin/client-summary/store'
import { formatDateTime } from '@/lib/utils'

/**
 * Shrnutí pro klienta (KP21): úprava návrhu, Poslat klientovi a „Zpět" 15 s.
 * Co klient dostane, je vidět celé: úvod, čtyři seznamy. Poznámky jen pro
 * Kryštofa jsou zvlášť a klientovi nikdy nejdou. Odeslané shrnutí je jen ke čtení.
 */

const FIELD =
  'mt-1 block w-full rounded-box border border-navy-100 bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

const lines = (items: string[]) => items.join('\n')

function ListField({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string
  hint: string
  value: string
  onChange: (v: string) => void
  disabled: boolean
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink">{label}</span>
      <span className="ml-2 text-xs text-quiet">jeden bod na řádek</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        rows={Math.min(8, Math.max(2, value.split('\n').length + 1))}
        placeholder={hint}
        className={FIELD}
      />
    </label>
  )
}

export function SummaryEditor({ summary, recipients }: { summary: ClientSummary; recipients: number | null }) {
  const router = useRouter()
  const c = summary.content
  const [subject, setSubject] = useState(c.subject)
  const [intro, setIntro] = useState(c.intro)
  const [agreements, setAgreements] = useState(lines(c.agreements))
  const [mySteps, setMySteps] = useState(lines(c.mySteps))
  const [clientSteps, setClientSteps] = useState(lines(c.clientSteps))
  const [openQuestions, setOpenQuestions] = useState(lines(c.openQuestions))
  const [internalNotes, setInternalNotes] = useState(lines(c.internalNotes))
  const [picked, setPicked] = useState<Set<string>>(() => new Set(c.itemPicks.map((i) => c.mySteps[i]).filter(Boolean)))
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, start] = useTransition()
  const [sendAt, setSendAt] = useState<number | null>(summary.status === 'sending' && summary.sendAt ? Date.parse(summary.sendAt) : null)
  const [left, setLeft] = useState(0)

  const sent = summary.status === 'sent'
  const locked = sent || sendAt !== null

  // Odpočet 15 s; po skončení stránku obnovíme, ať se ukáže odeslané shrnutí.
  useEffect(() => {
    if (sendAt === null) return
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((sendAt - Date.now()) / 1000))
      setLeft(remaining)
      if (remaining === 0) {
        window.clearInterval(id)
        window.setTimeout(() => router.refresh(), 2500)
      }
    }
    const id = window.setInterval(tick, 500)
    tick()
    return () => window.clearInterval(id)
  }, [sendAt, router])

  const parse = (text: string) => cleanList(text.split('\n'))
  const mine = parse(mySteps)

  function payload(): SummaryContent {
    return {
      subject,
      intro,
      agreements: parse(agreements),
      mySteps: mine,
      clientSteps: parse(clientSteps),
      openQuestions: parse(openQuestions),
      internalNotes: parse(internalNotes),
      itemPicks: mine.map((m, i) => (picked.has(m) ? i : -1)).filter((i) => i >= 0),
    }
  }

  const clientCount = recipients ?? summary.recipients

  if (sent) {
    return (
      <div className="space-y-4">
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-ink">
          <Check size={16} strokeWidth={1.5} className="text-navy-700" aria-hidden="true" />
          Odesláno {summary.sentAt ? formatDateTime(summary.sentAt) : ''}
          {summary.hasMessage ? ' · zpráva v chatu' : ' · zpráva v chatu se nepovedla'}
          {summary.emailsSent !== null && ` · e-mail ${summary.emailsSent} z ${summary.recipients ?? 0}`}
          {summary.itemCount > 0 && ` · v Procesu ${summary.itemCount}`}
        </p>
        <ReadOnly content={c} />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {summary.dropped > 0 && (
        <p className="rounded-box bg-navy-50 px-3 py-2 text-sm text-ink" role="note">
          {summary.dropped === 1
            ? 'Jeden bod z návrhu jsem vynechal, protože v přepisu nemá oporu.'
            : `${summary.dropped} ${summary.dropped < 5 ? 'body' : 'bodů'} z návrhu jsem vynechal, protože v přepisu nemají oporu.`}
        </p>
      )}
      {summary.sendError && (
        <p role="alert" className="text-sm text-danger">
          {summary.sendError}
        </p>
      )}

      <label className="block">
        <span className="text-sm font-medium text-ink">Předmět e-mailu</span>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={locked} maxLength={160} className={`${FIELD} min-h-11`} />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-ink">Úvod</span>
        <textarea
          value={intro}
          onChange={(e) => setIntro(e.target.value)}
          disabled={locked}
          rows={4}
          maxLength={2000}
          placeholder={OUTLINE_HINTS.intro}
          className={FIELD}
        />
      </label>
      <ListField label="Na čem jsme se domluvili" hint={OUTLINE_HINTS.agreements} value={agreements} onChange={setAgreements} disabled={locked} />
      <ListField label="Co udělám já" hint={OUTLINE_HINTS.mySteps} value={mySteps} onChange={setMySteps} disabled={locked} />
      {mine.length > 0 && (
        <fieldset className="rounded-box border border-navy-100 px-3 py-2" disabled={locked}>
          <legend className="px-1 text-xs text-quiet">Založit v Procesu (klient potvrdí „Ano, chci")</legend>
          <ul className="space-y-1">
            {mine.map((m) => (
              <li key={m}>
                <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={picked.has(m)}
                    onChange={(e) =>
                      setPicked((prev) => {
                        const next = new Set(prev)
                        if (e.target.checked) next.add(m)
                        else next.delete(m)
                        return next
                      })
                    }
                    className="h-5 w-5 shrink-0"
                  />
                  <span className="min-w-0">{m}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <ListField label="Co od klienta potřebuji" hint={OUTLINE_HINTS.clientSteps} value={clientSteps} onChange={setClientSteps} disabled={locked} />
      <ListField label="Co zůstalo otevřené" hint={OUTLINE_HINTS.openQuestions} value={openQuestions} onChange={setOpenQuestions} disabled={locked} />
      <ListField
        label="Jen pro mě"
        hint="Poznámky, které klient neuvidí. Do e-mailu ani do chatu nejdou."
        value={internalNotes}
        onChange={setInternalNotes}
        disabled={locked}
      />

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {saved && !error && (
        <p role="status" className="text-sm text-quiet">
          Koncept je uložený.
        </p>
      )}

      {sendAt !== null ? (
        <div className="flex flex-wrap items-center gap-3 rounded-box bg-navy-50 px-3 py-2">
          <p role="status" className="text-sm text-ink">
            {left > 0 ? `Odešle se za ${left} s.` : 'Odesílám…'}
          </p>
          {left > 0 && (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await undoSendSummary(summary.id)
                  if (!res.success) {
                    setError(res.error)
                    return
                  }
                  setSendAt(null)
                  router.refresh()
                })
              }
            >
              <Undo2 size={15} strokeWidth={1.5} aria-hidden="true" />
              Zpět
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null)
                const res = await sendSummary({ id: summary.id, content: payload() })
                if (!res.success) {
                  setError(res.error)
                  return
                }
                setSendAt(Date.parse(res.sendAt))
                toast.success('Shrnutí se odešle za 15 sekund. Do té doby ho jde vzít zpět.')
              })
            }
          >
            {pending ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Send size={15} strokeWidth={1.5} aria-hidden="true" />}
            Poslat klientovi
          </Button>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null)
                const res = await saveSummary({ id: summary.id, content: payload() })
                if (!res.success) {
                  setError(res.error)
                  setSaved(false)
                  return
                }
                setSaved(true)
              })
            }
          >
            Uložit koncept
          </Button>
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await deleteSummaryDraft(summary.id)
                if (!res.success) {
                  setError(res.error)
                  return
                }
                router.refresh()
              })
            }
          >
            <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
            Zahodit
          </Button>
          <p className="text-xs text-quiet">
            {clientCount === 0
              ? 'Klient zatím nemá v prostoru žádný e-mail, shrnutí uvidí jen v chatu.'
              : 'Odejde e-mailem, zprávou v chatu zakázky a podle zaškrtnutí položkami v Procesu.'}
          </p>
        </div>
      )}
    </div>
  )
}

function ReadOnly({ content: c }: { content: SummaryContent }) {
  const list = (title: string, items: string[]) =>
    items.length > 0 && (
      <div>
        <p className="text-sm font-medium text-ink">{title}</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    )
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-ink">{c.subject}</p>
      {c.intro && <p className="whitespace-pre-line text-sm text-ink">{c.intro}</p>}
      {list('Na čem jsme se domluvili', c.agreements)}
      {list('Co udělám já', c.mySteps)}
      {list('Co od klienta potřebuji', c.clientSteps)}
      {list('Co zůstalo otevřené', c.openQuestions)}
      {list('Jen pro mě', c.internalNotes)}
    </div>
  )
}
