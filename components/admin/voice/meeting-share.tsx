'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, CircleCheck, Download, Loader2, MessageCircle, Send, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { whatsappHref } from '@/lib/contacts/href'
import { cleanList, normalizeContent, SUMMARY_SEND_DELAY_MS, type SummaryContent } from '@/lib/admin/client-summary/model'
import { whatsappText, type MeetingShare } from '@/lib/admin/voice/meeting-share'
import { saveVoiceMeetingClientDraft } from '@/app/voice-actions'
import { formatDateTime } from '@/lib/utils'
import { MeetingCopyButton } from './meeting-controls'

/**
 * Shrnutí pro klienta (R-167 + KP21): jedna karta, jeden text a jedno „Poslat
 * klientovi". Cesty: e-mail s PDF (adresa z kontaktu) a zpráva v chatu zakázky
 * v klientském prostoru s položkami Procesu. Navíc WhatsApp a stažení PDF.
 * Odeslání čeká 15 s na „Zpět", teprve pak cokoli odejde.
 * Přepis ani poznámky „Jen pro mě" klientovi nejdou nikdy.
 */

const FIELD =
  'mt-1 block w-full min-w-0 rounded-md border border-input bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

const lines = (items: string[]) => items.join('\n')

function ListField({ id, label, value, onChange, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <span className="ml-2 text-xs text-quiet">jeden bod na řádek</span>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        rows={Math.min(8, Math.max(2, value.split('\n').length + 1))}
        className={FIELD}
      />
    </div>
  )
}

export interface MeetingShareProps {
  meetingId: string
  initial: SummaryContent
  contactName: string | null
  defaultTo: string
  phone: string | null
  projects: { id: string; name: string }[]
  portalDone: { at: string | null; projectName: string | null; itemCount: number; hasMessage: boolean } | null
  lockedProjectId: string | null
  shares: MeetingShare[]
}

export function MeetingShareCard(props: MeetingShareProps) {
  const { meetingId, initial, contactName, defaultTo, phone, projects, portalDone, lockedProjectId, shares } = props
  const router = useRouter()
  const [subject, setSubject] = useState(initial.subject)
  const [intro, setIntro] = useState(initial.intro)
  const [agreements, setAgreements] = useState(lines(initial.agreements))
  const [mySteps, setMySteps] = useState(lines(initial.mySteps))
  const [clientSteps, setClientSteps] = useState(lines(initial.clientSteps))
  const [openQuestions, setOpenQuestions] = useState(lines(initial.openQuestions))
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initial.itemPicks.map((i) => initial.mySteps[i]).filter(Boolean)))

  const portalAvailable = projects.length > 0 && portalDone === null
  const [useEmail, setUseEmail] = useState(Boolean(defaultTo) || !portalAvailable)
  const [to, setTo] = useState(defaultTo)
  const [withPdf, setWithPdf] = useState(true)
  const [usePortal, setUsePortal] = useState(portalAvailable)
  const [projectId, setProjectId] = useState(lockedProjectId ?? projects[0]?.id ?? '')

  const [sendAt, setSendAt] = useState<number | null>(null)
  const [left, setLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<number | null>(null)

  const mine = cleanList(mySteps.split('\n'))
  const content = (): SummaryContent =>
    normalizeContent({
      subject,
      intro,
      agreements: agreements.split('\n'),
      mySteps: mine,
      clientSteps: clientSteps.split('\n'),
      openQuestions: openQuestions.split('\n'),
      // „Jen pro mě" se v kartě neupravuje, jen se drží s textem; klientovi nejde.
      internalNotes: initial.internalNotes,
      itemPicks: mine.map((m, i) => (picked.has(m) ? i : -1)).filter((i) => i >= 0),
    })

  const current = content()
  const waLink = whatsappHref(phone, whatsappText(current))
  const locked = sendAt !== null || busy
  const canSend = (useEmail && to.trim().length > 3) || (usePortal && portalAvailable && Boolean(projectId))

  // Odpočet „Zpět"; po něm se teprve odesílá.
  useEffect(() => {
    if (sendAt === null) return
    const tick = () => setLeft(Math.max(0, Math.ceil((sendAt - Date.now()) / 1000)))
    tick()
    const id = window.setInterval(tick, 500)
    return () => window.clearInterval(id)
  }, [sendAt])
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current)
  }, [])

  async function deliver(payload: { content: SummaryContent; email: { to: string; pdf: boolean } | null; portal: { projectId: string } | null }) {
    setBusy(true)
    try {
      const res = await fetch(`/api/voice/meetings/${meetingId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; warning?: string | null } | null
      if (!res.ok || !json?.ok) {
        setError(json?.error ?? 'Odeslání se nepovedlo. Zkuste to prosím znovu.')
        return
      }
      if (json.warning) toast.error(json.warning)
      else toast.success('Shrnutí je u klienta')
      router.refresh()
    } catch {
      setError('Odeslání se nepovedlo. Zkontrolujte připojení a zkuste to znovu.')
    } finally {
      setBusy(false)
      setSendAt(null)
    }
  }

  function startSend() {
    setError(null)
    const payload = {
      content: current,
      email: useEmail ? { to: to.trim(), pdf: withPdf } : null,
      portal: usePortal && portalAvailable && projectId ? { projectId } : null,
    }
    if (!payload.email && !payload.portal) return setError('Vyberte, kam shrnutí poslat.')
    if (!payload.content.subject) return setError('Doplňte předmět.')
    setSendAt(Date.now() + SUMMARY_SEND_DELAY_MS)
    timer.current = window.setTimeout(() => void deliver(payload), SUMMARY_SEND_DELAY_MS)
  }

  function undo() {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setSendAt(null)
  }

  async function saveDraft() {
    setError(null)
    setBusy(true)
    const res = await saveVoiceMeetingClientDraft(meetingId, current)
    setBusy(false)
    if (!res.ok) return setError(res.error)
    toast.success('Koncept je uložený')
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-quiet">
        Co klient dostane. Text je ze shrnutí schůzky a můžete ho upravit. Poznámky „Jen pro mě“ ani přepis v něm nejsou.
      </p>

      <div>
        <label htmlFor={`predmet-${meetingId}`} className="text-sm font-medium text-ink">
          Předmět
        </label>
        <input
          id={`predmet-${meetingId}`}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          disabled={locked}
          maxLength={160}
          className={`${FIELD} min-h-11`}
        />
      </div>
      <div>
        <label htmlFor={`uvod-${meetingId}`} className="text-sm font-medium text-ink">
          O čem jsme mluvili
        </label>
        <textarea id={`uvod-${meetingId}`} value={intro} onChange={(e) => setIntro(e.target.value)} disabled={locked} rows={4} maxLength={2000} className={FIELD} />
      </div>
      <ListField id={`dohody-${meetingId}`} label="Na čem jsme se domluvili" value={agreements} onChange={setAgreements} disabled={locked} />
      <ListField id={`ja-${meetingId}`} label="Co udělám já" value={mySteps} onChange={setMySteps} disabled={locked} />
      <ListField id={`klient-${meetingId}`} label="Co od vás potřebuji" value={clientSteps} onChange={setClientSteps} disabled={locked} />
      <ListField id={`otevrene-${meetingId}`} label="Co zůstalo otevřené" value={openQuestions} onChange={setOpenQuestions} disabled={locked} />

      <fieldset className="flex flex-col gap-3 rounded-box border border-navy-100 p-3" disabled={locked}>
        <legend className="px-1 text-sm font-medium text-ink">Kam poslat</legend>

        <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={useEmail} onChange={(e) => setUseEmail(e.target.checked)} className="size-5 shrink-0 accent-navy-700" />
          E-mailem z krystof@vizeon.cz
        </label>
        {useEmail && (
          <div className="flex flex-col gap-2 pl-8">
            <label htmlFor={`komu-${meetingId}`} className="sr-only">
              E-mail klienta
            </label>
            <input
              id={`komu-${meetingId}`}
              type="email"
              inputMode="email"
              autoComplete="off"
              maxLength={254}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={`${FIELD} mt-0 min-h-11`}
              placeholder="klient@firma.cz"
            />
            {!defaultTo && (
              <p className="text-xs text-quiet">
                {contactName
                  ? `U kontaktu ${contactName} chybí e-mail. Po odeslání se sem zadaný uloží do kontaktu.`
                  : 'Schůzka není přiřazená ke klientovi. Přiřaďte ji nahoře, nebo sem napište e-mail.'}
              </p>
            )}
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input type="checkbox" checked={withPdf} onChange={(e) => setWithPdf(e.target.checked)} className="size-5 shrink-0 accent-navy-700" />
              Přiložit PDF se shrnutím
            </label>
          </div>
        )}

        {portalDone ? (
          <p className="flex items-start gap-2 text-sm text-quiet">
            <CircleCheck size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-navy-700" />
            Do klientského prostoru odesláno {portalDone.at ? formatDateTime(portalDone.at) : ''}
            {portalDone.projectName ? ` (${portalDone.projectName})` : ''}
            {portalDone.itemCount > 0 ? ` · v Procesu ${portalDone.itemCount}` : ''}
          </p>
        ) : projects.length > 0 ? (
          <>
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input type="checkbox" checked={usePortal} onChange={(e) => setUsePortal(e.target.checked)} className="size-5 shrink-0 accent-navy-700" />
              Do klientského prostoru (zpráva v chatu zakázky)
            </label>
            {usePortal && (
              <div className="flex flex-col gap-2 pl-8">
                {projects.length > 1 && (
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    disabled={lockedProjectId !== null}
                    aria-label="Zakázka v klientském prostoru"
                    className={`${FIELD} mt-0 min-h-11`}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
                {!useEmail && <p className="text-xs text-quiet">Členové prostoru dostanou i upozornění e-mailem.</p>}
                {mine.length > 0 && (
                  <div>
                    <p className="text-xs text-quiet">Založit v Procesu (klient potvrdí „Ano, chci“):</p>
                    <ul>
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
                              className="size-5 shrink-0 accent-navy-700"
                            />
                            <span className="min-w-0">{m}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {sendAt !== null ? (
        <div className="flex flex-wrap items-center gap-3 rounded-box bg-navy-50 px-3 py-2">
          <p role="status" className="text-sm text-ink">
            {busy || left === 0 ? 'Odesílám…' : `Odešle se za ${left} s. Nechte stránku otevřenou.`}
          </p>
          {!busy && left > 0 && (
            <Button type="button" variant="outline" onClick={undo}>
              <Undo2 size={16} strokeWidth={1.5} aria-hidden="true" />
              Zpět
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={!canSend || busy} onClick={startSend}>
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} strokeWidth={1.5} aria-hidden="true" />}
            Poslat klientovi
          </Button>
          <MeetingCopyButton text={whatsappText(current)} label="Zkopírovat pro WhatsApp" />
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
          {/* POST s `target="_blank"` otevře PDF v nové záložce, s aktuálním textem z karty. */}
          <form method="post" action={`/api/voice/meetings/${meetingId}/pdf`} target="_blank">
            <input type="hidden" name="content" value={JSON.stringify(current)} />
            <Button type="submit" variant="outline">
              <Download size={16} strokeWidth={1.5} aria-hidden="true" />
              Stáhnout PDF
            </Button>
          </form>
          <Button type="button" variant="ghost" disabled={busy} onClick={saveDraft}>
            Uložit koncept
          </Button>
        </div>
      )}

      {shares.length > 0 && (
        <ul className="flex flex-col gap-1 border-t border-navy-100 pt-3 text-sm text-quiet" aria-label="Odesláno e-mailem">
          {shares.map((s, i) => (
            <li key={`${s.at}-${i}`} className="flex items-start gap-2">
              <Check size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-navy-700" />
              <span>
                E-mailem {formatDateTime(s.at)} na {s.to}
                {s.pdf ? ' s PDF' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
