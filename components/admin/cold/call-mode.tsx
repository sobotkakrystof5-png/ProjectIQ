'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Mail, Phone, Undo2, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { EmptyState } from '@/components/ws/brand'
import { CARD_CLASS, SECTION_LABEL } from '@/components/admin/card'
import { CallHistory } from '@/components/admin/cold/call-history'
import { ColdLeadPanel, FIELD_CLASS } from '@/components/admin/cold/lead-panel'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'
import { MeetingDialog } from '@/components/admin/meetings/meeting-form'
import { ColdPortfolioDialog } from '@/components/admin/cold/portfolio-dialog'
import { recordColdCallAction, undoColdCallAction } from '@/app/cold-calling-actions'
import {
  COLD_OUTCOME_BUTTONS,
  COLD_BUTTON_LABELS,
  COLD_OUTCOME_HINTS,
  callbackPresets,
  formatColdWhen,
  suggestGiveUp,
  type ColdButtonOutcome,
} from '@/lib/admin/cold/model'
import { pragueToUtc } from '@/lib/ws/time'
import type { ColdOption, ColdQueueLead } from '@/lib/admin/cold/queue'
import { celebrationFor, type ColdCelebration, type ColdProgressSnapshot, type ColdSnapshots } from '@/lib/admin/cold/progress'
import { TodayStrip } from '@/components/admin/cold/progress/today-strip'
import { cn } from '@/lib/utils'
import { formatPhone } from '@/lib/contacts/href'

/**
 * Volací režim (R-179, plán oddíl 7, CC02): jedna firma na obrazovce, Zavolat,
 * výsledek jedním klikem (zkratky 1–6, R-187), Zpět v upozornění a hned další firma.
 * Warm call se zeptá na termín hovoru v Hovorech, Zavolat jindy odloží firmu
 * mimo frontu (vrací ji Kryštof sám) a Poslat portfolio (E) je nepovinný e-mail.
 * Schůzka (3) otevře formulář schůzky s kontextem `cold` (CC03): Meet, kontakt
 * v Kontaktech i v Hovorech a hovor u firmy vzniknou najednou, Zpět je vrátí.
 * Fronta přijde ze serveru po dávkách; hotové firmy se schovají hned a server
 * po každém výsledku pošle čerstvou frontu (`router.refresh`).
 */

const CALLER_KEY = 'zakaziq.cold.caller'
const UNDO_MS = 10_000
const MAX_STEPS = 20

type Step = { kind: 'skip'; lead: ColdQueueLead } | { kind: 'call'; lead: ColdQueueLead; callId: string }

const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many)

function typingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)
}

export function CallMode({
  queue,
  remaining,
  callers,
  filters,
  nowIso,
  snapshots,
  pinned = null,
}: {
  queue: ColdQueueLead[]
  remaining: number
  callers: ColdOption[]
  /** Výběry obor a seznam (vykreslí je stránka). */
  filters: React.ReactNode
  nowIso: string
  /** Dnešní skóre a cíl (R-184); po každém výsledku přijde čerstvé s frontou. */
  snapshots: ColdSnapshots | null
  /** „Zavolat znovu" z Historie nebo Firem (`?firma=`): tahle firma jde na řadu první. */
  pinned?: ColdQueueLead | null
}) {
  const router = useRouter()
  const [, startTransition] = useTransition()
  const now = useMemo(() => new Date(nowIso), [nowIso])

  // Hotové v tomhle sezení (čekají na čerstvou frontu) a přeskočené (jen tady, do obnovení stránky).
  const [done, setDone] = useState<ReadonlySet<string>>(new Set())
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  // Firma vrácená přes Zpět jde zase na řadu, i když server ještě neposlal novou frontu.
  const [front, setFront] = useState<ColdQueueLead | null>(pinned)
  // Kroky tohohle sezení pro „O krok zpět": přeskočená firma, nebo zapsaný hovor (server ho vrátí do 15 minut).
  const [steps, setSteps] = useState<Step[]>([])
  const [stepping, setStepping] = useState(false)
  // Parametr `firma` z adresy pryč, ať po výsledku a obnovení fronty nepřijde na řadu znovu.
  useEffect(() => {
    if (!pinned) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has('firma')) return
    url.searchParams.delete('firma')
    window.history.replaceState(window.history.state, '', url.toString())
  }, [pinned])

  const visible = useMemo(() => {
    const fromServer = queue.filter((l) => !done.has(l.id) && !skipped.has(l.id))
    if (!front || done.has(front.id)) return fromServer
    const fresh = fromServer.find((l) => l.id === front.id) ?? front
    return [fresh, ...fromServer.filter((l) => l.id !== front.id)]
  }, [queue, done, skipped, front])
  const lead = visible[0] ?? null
  const hiddenInQueue = queue.filter((l) => done.has(l.id) || skipped.has(l.id)).length
  const left = Math.max(visible.length, remaining - hiddenInQueue)

  const [callerId, setCallerId] = useState<string | null>(callers[0]?.value ?? null)
  useEffect(() => {
    const saved = window.localStorage.getItem(CALLER_KEY)
    if (saved && callers.some((c) => c.value === saved)) setCallerId(saved)
  }, [callers])

  // Dnešní skóre volajícího; oslava, když po obnovení čísla vyrostla (R-184).
  const snapshot = snapshots ? (callerId ? snapshots.byCaller[callerId] : undefined) ?? snapshots.all : null
  const previous = useRef<{ callerId: string | null; snap: ColdProgressSnapshot } | null>(null)
  const [celebration, setCelebration] = useState<ColdCelebration | null>(null)
  useEffect(() => {
    const before = previous.current
    previous.current = snapshot ? { callerId, snap: snapshot } : null
    if (!before || !snapshot || before.callerId !== callerId) return
    const next = celebrationFor(before.snap, snapshot)
    if (next) setCelebration(next)
  }, [snapshot, callerId])
  useEffect(() => {
    if (!celebration) return
    const t = window.setTimeout(() => setCelebration(null), 8000)
    return () => window.clearTimeout(t)
  }, [celebration])
  const strip = snapshot ? (
    <section aria-label="Dnešní cíl" className={cn(CARD_CLASS, 'py-4')}>
      <TodayStrip snapshot={snapshot} celebration={celebration} />
    </section>
  ) : null

  const [note, setNote] = useState('')
  const [picking, setPicking] = useState(false)
  const [customDate, setCustomDate] = useState('')
  const [customTime, setCustomTime] = useState('09:00')
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState(false)
  const [meeting, setMeeting] = useState(false)
  const [portfolio, setPortfolio] = useState(false)
  // Odeslané portfolio v tomhle sezení (server ho pošle až s čerstvou frontou).
  const [sentNow, setSentNow] = useState<Record<string, string>>({})
  const startedAt = useRef<number | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  // Nová firma = čistý formulář a focus na její název (klávesnice i čtečka pokračují).
  const leadId = lead?.id ?? null
  useEffect(() => {
    setNote('')
    setPicking(false)
    setCustomDate('')
    startedAt.current = null
    headingRef.current?.focus({ preventScroll: false })
  }, [leadId])

  const refresh = useCallback(() => startTransition(() => router.refresh()), [router])

  /** `warmAt`: `undefined` = zeptat se na termín, `null` = Warm call bez termínu. */
  const record = useCallback(
    async (outcome: ColdButtonOutcome, warmAt?: Date | null) => {
      if (!lead || busy) return
      if (outcome === 'meeting') {
        setMeeting(true)
        return
      }
      if (outcome === 'warm' && warmAt === undefined) {
        setPicking(true)
        return
      }
      setBusy(true)
      const durationS = startedAt.current ? Math.min(86_400, Math.round((Date.now() - startedAt.current) / 1000)) : null
      const res = await recordColdCallAction({
        leadId: lead.id,
        outcome,
        note: note.trim() === '' ? null : note,
        warmAt: outcome === 'warm' && warmAt ? warmAt.toISOString() : null,
        callerId,
        durationS,
      })
      setBusy(false)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const current = lead
      setDone((s) => new Set(s).add(current.id))
      if (front?.id === current.id) setFront(null)
      setSteps((st) => [...st.slice(-(MAX_STEPS - 1)), { kind: 'call', lead: current, callId: res.callId }])
      const description =
        outcome === 'warm'
          ? warmAt
            ? `Je v Hovorech a v kalendáři: zavolat ${formatColdWhen(warmAt.toISOString(), new Date())}.`
            : 'Je v Hovorech a v Kontaktech, termín doplníte v Hovorech.'
          : outcome === 'later'
            ? 'Čeká v Zavolat jindy, do fronty ji vrátíte sami.'
            : outcome === 'meeting_existing'
              ? 'Počítá se jako domluvená schůzka, z fronty zmizela.'
              : undefined
      toast.success(`${current.company}: ${COLD_BUTTON_LABELS[outcome]}`, {
        description,
        duration: UNDO_MS,
        undo: async () => {
          const back = await undoColdCallAction(res.callId)
          if (!back.ok) {
            toast.error(back.error)
            return
          }
          setSteps((st) => st.filter((x) => !(x.kind === 'call' && x.callId === res.callId)))
          setDone((s) => {
            const next = new Set(s)
            next.delete(current.id)
            return next
          })
          setFront(current)
          refresh()
        },
      })
      refresh()
    },
    [lead, busy, note, callerId, front, refresh],
  )

  const skip = useCallback(() => {
    if (!lead) return
    const current = lead
    setSkipped((s) => new Set(s).add(current.id))
    if (front?.id === current.id) setFront(null)
    setSteps((st) => [...st.slice(-(MAX_STEPS - 1)), { kind: 'skip', lead: current }])
  }, [lead, front])

  /** O krok zpět: předchozí firma znovu na řadě; u zapsaného hovoru se výsledek smaže. */
  const stepBack = useCallback(async () => {
    const last = steps[steps.length - 1]
    if (!last || stepping) return
    if (last.kind === 'call') {
      setStepping(true)
      const back = await undoColdCallAction(last.callId)
      setStepping(false)
      setSteps((st) => st.slice(0, -1))
      if (!back.ok) {
        toast.error(`${last.lead.company}: ${back.error}`)
        return
      }
      setDone((s) => {
        const next = new Set(s)
        next.delete(last.lead.id)
        return next
      })
      toast.success(`${last.lead.company}: výsledek hovoru smazaný`)
      refresh()
    } else {
      setSteps((st) => st.slice(0, -1))
      setSkipped((s) => {
        const next = new Set(s)
        next.delete(last.lead.id)
        return next
      })
    }
    setFront(last.lead)
  }, [steps, stepping, refresh])

  const dial = useCallback(() => {
    if (!lead) return
    startedAt.current = Date.now()
  }, [lead])

  // Zkratky: 1–6 výsledek, Z zavolat, E portfolio, P přeskočit, Backspace krok zpět, U upravit údaje. Ne při psaní a ne s otevřeným panelem či formulářem.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (panel || meeting || portfolio || e.metaKey || e.ctrlKey || e.altKey || typingTarget(e.target)) return
      if (picking) {
        if (e.key === 'Escape') setPicking(false)
        return
      }
      if (e.key === 'Backspace') {
        e.preventDefault()
        void stepBack()
        return
      }
      if (!lead) return
      const n = Number(e.key)
      if (Number.isInteger(n) && n >= 1 && n <= COLD_OUTCOME_BUTTONS.length) {
        e.preventDefault()
        void record(COLD_OUTCOME_BUTTONS[n - 1])
        return
      }
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        dial()
        window.location.href = `tel:${lead.phone}`
      } else if (key === 'e') {
        e.preventDefault()
        setPortfolio(true)
      } else if (key === 'p') {
        e.preventDefault()
        skip()
      } else if (key === 'u') {
        e.preventDefault()
        setPanel(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lead, panel, meeting, portfolio, picking, record, dial, skip, stepBack])

  const callerPicker =
    callers.length > 1 ? (
      <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
        Volá
        <select
          className={COLD_SELECT_CLASS}
          value={callerId ?? ''}
          onChange={(e) => {
            setCallerId(e.target.value)
            window.localStorage.setItem(CALLER_KEY, e.target.value)
          }}
        >
          {callers.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    ) : null

  const top = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-end gap-3">
        {callerPicker}
        {filters}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {steps.length > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void stepBack()}
            disabled={stepping}
            title={`Zpět na ${steps[steps.length - 1].lead.company} (Backspace)`}
          >
            <Undo2 size={16} strokeWidth={1.5} aria-hidden />
            O krok zpět
          </Button>
        )}
        <p className="text-sm text-quiet" aria-live="polite">
          Ve frontě <span className="font-num text-ink">{left}</span> {plural(left, 'firma', 'firmy', 'firem')}
          {skipped.size > 0 && (
            <>
              {' · '}
              <button
                type="button"
                className="font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200"
                onClick={() => {
                  setSkipped(new Set())
                  setSteps((st) => st.filter((x) => x.kind !== 'skip'))
                }}
              >
                Vrátit přeskočené ({skipped.size})
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  )

  if (!lead) {
    return (
      <div className="flex flex-col gap-5">
        {top}
        {strip}
        <EmptyState
          title="Pro teď je obvoláno"
          description="Domluvené hovory přijdou v čase, který jste vybrali. Firmy ze Zavolat jindy vrátíte do fronty sami."
          action={
            <Button asChild variant="outline">
              <Link href="/dashboard/cold-calling?pohled=jindy">Zavolat jindy</Link>
            </Button>
          }
        />
      </div>
    )
  }

  const details = [lead.industry, lead.city, lead.listName].filter(Boolean).join(' · ')
  const due = lead.status === 'callback' && lead.nextCallAt ? `Domluveno zavolat ${formatColdWhen(lead.nextCallAt, now)}` : null
  const presets = callbackPresets(new Date())
  const portfolioSentAt = sentNow[lead.id] ?? lead.portfolioSentAt

  return (
    <div className="flex flex-col gap-5">
      {top}
      {strip}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={cn(CARD_CLASS, 'flex flex-col gap-5')} aria-labelledby="cold-lead-name">
          <div>
            <p className={SECTION_LABEL}>{lead.attempts > 0 ? `${lead.attempts + 1}. hovor` : 'Nová firma'}</p>
            <h2
              id="cold-lead-name"
              ref={headingRef}
              tabIndex={-1}
              className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-ink focus:outline-none sm:text-[28px]"
            >
              {lead.company}
            </h2>
            {details && <p className="mt-1 text-[15px] text-quiet">{details}</p>}
            {due && <p className="mt-2 text-sm font-semibold text-navy-700 dark:text-navy-200">{due}</p>}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button asChild size="lg" className="h-14 w-full text-lg sm:w-auto">
              <a href={`tel:${lead.phone}`} onClick={dial}>
                <Phone size={20} strokeWidth={1.5} aria-hidden />
                Zavolat
                <span className="font-num">{formatPhone(lead.phone) ?? lead.phone}</span>
              </a>
            </Button>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[15px]">
              {lead.contactName && <span className="text-ink">{lead.contactName}</span>}
              {lead.website && (
                <a href={lead.website} target="_blank" rel="noopener noreferrer" className="font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200">
                  Web
                </a>
              )}
              {lead.email && <span className="text-quiet">{lead.email}</span>}
            </div>
          </div>

          {lead.note && <p className="whitespace-pre-wrap rounded-chip bg-navy-50 px-3 py-2.5 text-sm text-ink dark:bg-navy-900">{lead.note}</p>}

          {suggestGiveUp(lead.status, lead.attempts) && (
            <p className="text-sm text-quiet">
              Nezvedá už {lead.attempts}×. Když to nemá cenu,{' '}
              <button type="button" className="font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200" onClick={() => setPanel(true)}>
                vzdejte firmu v údajích
              </button>
              .
            </p>
          )}

          <div>
            <label htmlFor="cold-call-note" className="text-sm font-semibold text-ink">
              Poznámka k hovoru
            </label>
            <textarea
              id="cold-call-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
              rows={2}
              placeholder="Třeba: majitelka je zpět v pondělí"
              className="mt-1.5 w-full rounded-chip border border-input bg-surface px-3 py-2.5 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>

          {picking ? (
            <div className="flex flex-col gap-3 rounded-chip border border-navy-100 p-4" role="group" aria-label="Warm call: kdy zavolat">
              <div>
                <p className="text-sm font-semibold text-ink">Warm call: kdy zavolat?</p>
                <p className="mt-0.5 text-sm text-quiet">Firma půjde do Hovorů s tímhle termínem a objeví se v kalendáři.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {presets.map((p) => (
                  <Button key={p.key} type="button" variant="outline" disabled={busy} onClick={() => void record('warm', p.at)}>
                    {p.label}
                  </Button>
                ))}
                <Button type="button" variant="ghost" disabled={busy} onClick={() => void record('warm', null)}>
                  Bez termínu
                </Button>
              </div>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!customDate) {
                    toast.error('Vyberte prosím den.')
                    return
                  }
                  const [h, m] = customTime.split(':').map(Number)
                  void record('warm', pragueToUtc(customDate, (h || 0) * 60 + (m || 0)))
                }}
              >
                <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
                  Den
                  <Input type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} className={FIELD_CLASS} />
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
                  Čas
                  <Input type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)} className={FIELD_CLASS} />
                </label>
                <Button type="submit" variant="outline" disabled={busy}>
                  Do Hovorů
                </Button>
                <Button type="button" variant="ghost" onClick={() => setPicking(false)}>
                  Zrušit
                </Button>
              </form>
            </div>
          ) : (
            <div>
              <p className={SECTION_LABEL}>Výsledek hovoru</p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {COLD_OUTCOME_BUTTONS.map((o, i) => (
                  <Button
                    key={o}
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void record(o)}
                    className="h-auto min-h-11 justify-between py-2 text-left"
                  >
                    <span className="flex flex-col">
                      <span className="inline-flex items-center gap-2">
                        {o === 'meeting' && <Video size={16} strokeWidth={1.5} aria-hidden />}
                        {COLD_BUTTON_LABELS[o]}
                      </span>
                      {COLD_OUTCOME_HINTS[o] && <span className="text-xs font-normal text-quiet">{COLD_OUTCOME_HINTS[o]}</span>}
                    </span>
                    <kbd className="hidden font-num text-xs text-quiet sm:inline" aria-hidden>
                      {i + 1}
                    </kbd>
                  </Button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 border-t border-navy-100 pt-4">
            <Button type="button" variant="ghost" onClick={skip}>
              Přeskočit
            </Button>
            <Button type="button" variant="ghost" onClick={() => setPanel(true)}>
              Upravit údaje
            </Button>
            <Button type="button" variant="ghost" onClick={() => setPortfolio(true)}>
              <Mail size={16} strokeWidth={1.5} aria-hidden />
              Poslat portfolio
            </Button>
            {portfolioSentAt && (
              <p className="self-center text-sm text-quiet">Portfolio odešlo {formatColdWhen(portfolioSentAt, new Date())}</p>
            )}
            <p className="ml-auto hidden self-center text-xs text-quiet md:block">
              Zkratky: <kbd className="font-num">1–{COLD_OUTCOME_BUTTONS.length}</kbd> výsledek · <kbd className="font-num">Z</kbd> zavolat ·{' '}
              <kbd className="font-num">E</kbd> portfolio · <kbd className="font-num">P</kbd> přeskočit · <kbd className="font-num">⌫</kbd> krok zpět · <kbd className="font-num">U</kbd> údaje
            </p>
          </div>
        </section>

        <aside className={cn(CARD_CLASS, 'h-fit')} aria-label="Minulé hovory">
          <p className={SECTION_LABEL}>Minulé hovory</p>
          <CallHistory calls={lead.calls} nowIso={nowIso} className="mt-3" />
          {visible[1] && (
            <p className="mt-5 border-t border-navy-100 pt-4 text-sm text-quiet">
              Další na řadě: <span className="font-semibold text-ink">{visible[1].company}</span>
            </p>
          )}
        </aside>
      </div>

      <MeetingDialog
        open={meeting}
        onOpenChange={setMeeting}
        description="Odkaz na Google Meet a pozvánka. Firma se objeví v Kontaktech i v Hovorech."
        context={{
          kind: 'cold',
          leadId: lead.id,
          callerId,
          callNote: note.trim() === '' ? null : note.trim(),
          durationS: startedAt.current ? Math.min(86_400, Math.round((Date.now() - startedAt.current) / 1000)) : null,
        }}
        initial={{
          title: `Schůzka: ${lead.company}`,
          guests: [{ contactId: null, name: lead.contactName ?? lead.company, email: lead.email ?? '', phone: lead.phone }],
        }}
        onDone={() => {
          const id = lead.id
          setDone((s) => new Set(s).add(id))
          if (front?.id === id) setFront(null)
          refresh()
        }}
        onReload={() => {
          // Po Zpět u schůzky: firma se vrátí do fronty podle toho, co pošle server.
          const back = lead
          setDone((s) => {
            const next = new Set(s)
            next.delete(back.id)
            return next
          })
          setFront(back)
          refresh()
        }}
      />

      <ColdPortfolioDialog
        open={portfolio}
        onOpenChange={setPortfolio}
        lead={{ id: lead.id, company: lead.company, email: lead.email }}
        onSent={(at) => {
          const id = lead.id
          setSentNow((m) => ({ ...m, [id]: at }))
          refresh()
        }}
      />

      <ColdLeadPanel
        key={lead.id}
        lead={lead}
        calls={lead.calls}
        nowIso={nowIso}
        open={panel}
        onClose={() => setPanel(false)}
        onGaveUp={(id) => setDone((s) => new Set(s).add(id))}
        onDeleted={(id) => setDone((s) => new Set(s).add(id))}
        onRestored={(id) =>
          setDone((s) => {
            const next = new Set(s)
            next.delete(id)
            return next
          })
        }
      />
    </div>
  )
}
