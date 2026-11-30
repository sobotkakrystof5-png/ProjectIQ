'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, CircleCheck, Download, Loader2, Mail, MessageCircle, Send, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { saveMeetingSummary, sendMeetingToPortal } from '@/app/meeting-summary-actions'
import { undoSendSummary } from '@/app/client-summary-actions'
import { cleanList, OUTLINE_HINTS } from '@/lib/admin/client-summary/model'
import { whatsappHref } from '@/lib/contacts/href'
import { shareMessage, whatsappText, type MeetingShare } from '@/lib/admin/voice/meeting-share'
import type { MeetingSummary } from '@/lib/admin/voice/meeting-summary'
import { formatDateTime } from '@/lib/utils'
import { MeetingCopyButton } from './meeting-controls'

/**
 * Jedno shrnutí schůzky (R-170): Kryštof ho tady upraví a pošle, kam chce.
 * E-mail s PDF a zpráva do WhatsAppu se skládají z polí níž, klientský prostor
 * dostane totéž (chat, e-mail členům, zaškrtnuté položky Procesu). Poznámky
 * „Jen pro mě" ani přepis klientovi nejdou nikdy. Text je jen text, ne HTML.
 */

const FIELD =
  'mt-1 block w-full min-w-0 rounded-box border border-navy-100 bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

const lines = (items: string[]) => items.join('\n')
const parse = (text: string) => cleanList(text.split('\n'))

export interface PortalState {
  projects: { id: string; name: string }[]
  /** Shrnutí v prostoru k téhle schůzce (KP21), když už nějaké je. */
  existing: {
    id: string
    projectId: string
    projectName: string | null
    status: 'draft' | 'sending' | 'sent'
    sendAt: string | null
    sentAt: string | null
    hasMessage: boolean
    emailsSent: number | null
    recipients: number | null
    itemCount: number
    sendError: string | null
  } | null
}

function ListField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink">{label}</span>
      <span className="ml-2 text-xs text-quiet">jeden bod na řádek</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={Math.min(8, Math.max(2, value.split('\n').length + 1))}
        placeholder={hint}
        className={FIELD}
      />
    </label>
  )
}

export function MeetingSummaryEditor({
  meetingId,
  summary,
  defaultSubject,
  contactName,
  contactEmail,
  contactPhone,
  shares,
  portal,
}: {
  meetingId: string
  summary: MeetingSummary
  defaultSubject: string
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  shares: MeetingShare[]
  /** `null` = schůzka nemá kontakt, nebo kontakt nemá zakázku v prostoru. */
  portal: PortalState | null
}) {
  const router = useRouter()
  const [subject, setSubject] = useState(summary.subject || defaultSubject)
  const [intro, setIntro] = useState(summary.summary)
  const [agreements, setAgreements] = useState(lines(summary.agreements))
  const [mySteps, setMySteps] = useState(lines(summary.mySteps))
  const [clientSteps, setClientSteps] = useState(lines(summary.clientSteps))
  const [openQuestions, setOpenQuestions] = useState(lines(summary.openQuestions))
  const [internalNotes, setInternalNotes] = useState(lines(summary.internalNotes))
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setDirty(true)
  }

  const fields = () => ({
    subject,
    intro,
    agreements: parse(agreements),
    mySteps: parse(mySteps),
    clientSteps: parse(clientSteps),
    openQuestions: parse(openQuestions),
    internalNotes: parse(internalNotes),
  })

  // Zpráva pro e-mail a WhatsApp se skládá z polí, takže je vždy stejná jako shrnutí.
  const message = useMemo(
    () =>
      shareMessage({
        title: summary.title,
        summary: intro,
        agreements: parse(agreements),
        mySteps: parse(mySteps),
        clientSteps: parse(clientSteps),
        openQuestions: parse(openQuestions),
        internalNotes: [],
      }),
    [summary.title, intro, agreements, mySteps, clientSteps, openQuestions],
  )

  /** Uloží rozepsané úpravy; `false` = nepovedlo se (hláška je vidět). */
  async function saveIfDirty(): Promise<boolean> {
    if (!dirty) return true
    const res = await saveMeetingSummary({ meetingId, fields: fields() })
    if (!res.success) {
      setError(res.error)
      return false
    }
    setDirty(false)
    return true
  }

  // E-mail
  const [to, setTo] = useState(contactEmail ?? '')
  const [withPdf, setWithPdf] = useState(true)
  const [sending, setSending] = useState(false)
  const canEmail = to.trim().length > 3 && subject.trim().length > 0 && message.trim().length > 0

  async function sendEmail() {
    setError(null)
    setSending(true)
    try {
      // PDF se vyrábí z uloženého shrnutí, proto nejdřív uložit.
      if (!(await saveIfDirty())) return
      const res = await fetch(`/api/voice/meetings/${meetingId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: to.trim(), subject: subject.trim(), text: message.trim(), pdf: withPdf }),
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

  const waLink = whatsappHref(contactPhone, whatsappText(message))

  return (
    <div className="flex flex-col gap-4">
      {summary.dropped ? (
        <p className="rounded-box bg-navy-50 px-3 py-2 text-sm text-ink" role="note">
          {summary.dropped === 1
            ? 'Jeden bod jsem vynechal, protože v přepisu nemá oporu.'
            : `${summary.dropped} ${summary.dropped < 5 ? 'body' : 'bodů'} jsem vynechal, protože v přepisu nemají oporu.`}
        </p>
      ) : null}

      <label className="block">
        <span className="text-sm font-medium text-ink">Předmět</span>
        <input value={subject} onChange={(e) => edit(setSubject)(e.target.value)} maxLength={160} className={`${FIELD} min-h-11`} />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-ink">Úvod</span>
        <textarea
          value={intro}
          onChange={(e) => edit(setIntro)(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder={OUTLINE_HINTS.intro}
          className={FIELD}
        />
      </label>
      <ListField label="Na čem jsme se domluvili" hint={OUTLINE_HINTS.agreements} value={agreements} onChange={edit(setAgreements)} />
      <ListField label="Co udělám já" hint={OUTLINE_HINTS.mySteps} value={mySteps} onChange={edit(setMySteps)} />
      <ListField label="Co od klienta potřebuji" hint={OUTLINE_HINTS.clientSteps} value={clientSteps} onChange={edit(setClientSteps)} />
      <ListField label="Co zůstalo otevřené" hint={OUTLINE_HINTS.openQuestions} value={openQuestions} onChange={edit(setOpenQuestions)} />
      <ListField
        label="Jen pro mě"
        hint="Poznámky, které klient neuvidí. Do e-mailu, WhatsAppu ani do prostoru nejdou."
        value={internalNotes}
        onChange={edit(setInternalNotes)}
      />

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          disabled={!dirty || pending}
          onClick={() =>
            start(async () => {
              setError(null)
              if (await saveIfDirty()) {
                toast.success('Shrnutí je uložené')
                router.refresh()
              }
            })
          }
        >
          {dirty ? 'Uložit úpravy' : 'Uloženo'}
        </Button>
        <p className="text-xs text-quiet">Stejný text jde e-mailem, do WhatsAppu i do klientského prostoru.</p>
      </div>

      <section className="flex flex-col gap-3 border-t border-navy-100 pt-4" aria-labelledby={`email-${meetingId}`}>
        <h3 id={`email-${meetingId}`} className="text-sm font-semibold text-ink">
          E-mailem nebo přes WhatsApp
        </h3>
        <label className="block">
          <span className="text-sm font-medium text-ink">Komu</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="off"
            maxLength={254}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={`${FIELD} min-h-11`}
            placeholder="klient@firma.cz"
          />
        </label>
        {!contactEmail && (
          <p className="text-xs text-quiet">
            {contactName
              ? `U kontaktu ${contactName} chybí e-mail. Vyplňte ho tady, po odeslání se uloží do kontaktu.`
              : 'Schůzka není přiřazená ke klientovi. Přiřaďte ji nahoře, nebo sem napište e-mail.'}
          </p>
        )}
        <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={withPdf} onChange={(e) => setWithPdf(e.target.checked)} className="size-5 accent-navy-700" />
          Přiložit PDF se shrnutím schůzky
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={!canEmail || sending} onClick={sendEmail}>
            <Mail size={16} strokeWidth={1.5} aria-hidden="true" />
            {sending ? 'Odesílám…' : 'Poslat e-mailem'}
          </Button>
          <MeetingCopyButton text={whatsappText(message)} label="Zkopírovat pro WhatsApp" />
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
            <Button type="submit" variant="outline" disabled={dirty} title={dirty ? 'Nejdřív uložte úpravy' : undefined}>
              <Download size={16} strokeWidth={1.5} aria-hidden="true" />
              Stáhnout PDF
            </Button>
          </form>
        </div>
        {shares.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-quiet" aria-label="Odeslané shrnutí">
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
      </section>

      {portal && (
        <PortalSection
          meetingId={meetingId}
          portal={portal}
          mySteps={parse(mySteps)}
          fields={fields}
          onSaved={() => setDirty(false)}
        />
      )}
    </div>
  )
}

function PortalSection({
  meetingId,
  portal,
  mySteps,
  fields,
  onSaved,
}: {
  meetingId: string
  portal: PortalState
  mySteps: string[]
  fields: () => {
    subject: string
    intro: string
    agreements: string[]
    mySteps: string[]
    clientSteps: string[]
    openQuestions: string[]
    internalNotes: string[]
  }
  onSaved: () => void
}) {
  const router = useRouter()
  const ex = portal.existing
  const [projectId, setProjectId] = useState(ex?.projectId ?? portal.projects[0]?.id ?? '')
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [summaryId, setSummaryId] = useState<string | null>(ex?.status === 'sending' ? ex.id : null)
  const [sendAt, setSendAt] = useState<number | null>(ex?.status === 'sending' && ex.sendAt ? Date.parse(ex.sendAt) : null)
  const [left, setLeft] = useState(0)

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

  if (ex?.status === 'sent') {
    return (
      <section className="flex flex-col gap-2 border-t border-navy-100 pt-4">
        <h3 className="text-sm font-semibold text-ink">Do klientského prostoru</h3>
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-ink">
          <Check size={16} strokeWidth={1.5} className="text-navy-700" aria-hidden="true" />
          Odesláno {ex.sentAt ? formatDateTime(ex.sentAt) : ''}
          {ex.projectName ? ` · ${ex.projectName}` : ''}
          {ex.hasMessage ? ' · zpráva v chatu' : ' · zpráva v chatu se nepovedla'}
          {ex.emailsSent !== null && ` · e-mail ${ex.emailsSent} z ${ex.recipients ?? 0}`}
          {ex.itemCount > 0 && ` · v Procesu ${ex.itemCount}`}
        </p>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-3 border-t border-navy-100 pt-4" aria-labelledby={`prostor-${meetingId}`}>
      <h3 id={`prostor-${meetingId}`} className="text-sm font-semibold text-ink">
        Do klientského prostoru
      </h3>
      <p className="text-xs text-quiet">Odejde zprávou v chatu zakázky, e-mailem členům prostoru a zaškrtnuté body jako položky Procesu.</p>
      {ex?.sendError && (
        <p role="alert" className="text-sm text-danger">
          {ex.sendError}
        </p>
      )}
      {portal.projects.length > 1 && (
        <label className="block">
          <span className="text-sm text-ink">Pro kterou zakázku</span>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            disabled={sendAt !== null}
            className={`${FIELD} min-h-11`}
          >
            {portal.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {mySteps.length > 0 && (
        <fieldset className="rounded-box border border-navy-100 px-3 py-2" disabled={sendAt !== null}>
          <legend className="px-1 text-xs text-quiet">Založit v Procesu (klient potvrdí „Ano, chci")</legend>
          <ul className="space-y-1">
            {mySteps.map((m) => (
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
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {sendAt !== null ? (
        <div className="flex flex-wrap items-center gap-3 rounded-box bg-navy-50 px-3 py-2">
          <p role="status" className="text-sm text-ink">
            {left > 0 ? `Odešle se za ${left} s.` : 'Odesílám…'}
          </p>
          {left > 0 && summaryId && (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await undoSendSummary(summaryId)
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
        <div>
          <Button
            disabled={pending || !projectId}
            onClick={() =>
              start(async () => {
                setError(null)
                const res = await sendMeetingToPortal({
                  meetingId,
                  projectId,
                  fields: fields(),
                  itemPicks: mySteps.map((m, i) => (picked.has(m) ? i : -1)).filter((i) => i >= 0),
                })
                if (!res.success) {
                  setError(res.error)
                  return
                }
                onSaved()
                setSummaryId(res.summaryId)
                setSendAt(Date.parse(res.sendAt))
                toast.success('Shrnutí se do prostoru odešle za 15 sekund. Do té doby ho jde vzít zpět.')
              })
            }
          >
            {pending ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Send size={15} strokeWidth={1.5} aria-hidden="true" />}
            Poslat do klientského prostoru
          </Button>
        </div>
      )}
    </section>
  )
}
