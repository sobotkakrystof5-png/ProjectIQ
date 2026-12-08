'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Phone, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { EmptyState } from '@/components/ws/brand'
import { CARD_CLASS, SECTION_LABEL } from '@/components/admin/card'
import { CallHistory } from '@/components/admin/cold/call-history'
import { ColdLeadPanel, FIELD_CLASS } from '@/components/admin/cold/lead-panel'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'
import { MeetingDialog } from '@/components/admin/meetings/meeting-form'
import { recordColdCallAction, undoColdCallAction } from '@/app/cold-calling-actions'
import {
  COLD_OUTCOMES,
  COLD_OUTCOME_LABELS,
  callbackPresets,
  formatColdWhen,
  suggestGiveUp,
  type ColdOutcome,
} from '@/lib/admin/cold/model'
import { pragueToUtc } from '@/lib/ws/time'
import type { ColdOption, ColdQueueLead } from '@/lib/admin/cold/queue'
import { celebrationFor, type ColdCelebration, type ColdProgressSnapshot, type ColdSnapshots } from '@/lib/admin/cold/progress'
import { TodayStrip } from '@/components/admin/cold/progress/today-strip'
import { cn } from '@/lib/utils'
import { formatPhone } from '@/lib/contacts/href'

/**
 * Volací režim (R-179, plán oddíl 7, CC02): jedna firma na obrazovce, Zavolat,
 * výsledek jedním klikem (zkratky 1–7), Zpět v upozornění a hned další firma.
 * Schůzka (7) otevře formulář schůzky s kontextem `cold` (CC03): Meet, kontakt
 * v Kontaktech i v Hovorech a hovor u firmy vzniknou najednou, Zpět je vrátí.
 * Fronta přijde ze serveru po dávkách; hotové firmy se schovají hned a server
 * po každém výsledku pošle čerstvou frontu (`router.refresh`).
 */

const CALLER_KEY = 'zakaziq.cold.caller'
const UNDO_MS = 10_000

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

  const record = useCallback(
    async (outcome: ColdOutcome, callbackAt: Date | null = null) => {
      if (!lead || busy) return
      if (outcome === 'meeting') {
        setMeeting(true)
        return
      }
      if (outcome === 'callback' && !callbackAt) {
        setPicking(true)
        return
      }
      setBusy(true)
      const durationS = startedAt.current ? Math.min(86_400, Math.round((Date.now() - startedAt.current) / 1000)) : null
      const res = await recordColdCallAction({
        leadId: lead.id,
        outcome,
        note: note.trim() === '' ? null : note,
        callbackAt: callbackAt ? callbackAt.toISOString() : null,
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
      const description =
        outcome === 'callback' && res.nextCallAt
          ? `Zavolat ${formatColdWhen(res.nextCallAt, new Date())}.`
          : outcome === 'warm'
            ? 'Je v Hovorech a v Kontaktech, příští akce Zavolat.'
            : res.suggestGiveUp
              ? `Nezvedá už ${res.attempts}×. Až se objeví znovu, můžete ho vzdát.`
              : undefined
      toast.success(`${current.company}: ${COLD_OUTCOME_LABELS[outcome]}`, {
        description,
        duration: UNDO_MS,
        undo: async () => {
          const back = await undoColdCallAction(res.callId)
          if (!back.ok) {
            toast.error(back.error)
            return
          }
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
    setSkipped((s) => new Set(s).add(lead.id))
    if (front?.id === lead.id) setFront(null)
  }, [lead, front])

  const dial = useCallback(() => {
    if (!lead) return
    startedAt.current = Date.now()
  }, [lead])

  // Zkratky: 1–7 výsledek, Z zavolat, P přeskočit, U upravit údaje. Ne při psaní a ne s otevřeným panelem či formulářem.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!lead || panel || meeting || e.metaKey || e.ctrlKey || e.altKey || typingTarget(e.target)) return
      if (picking) {
        if (e.key === 'Escape') setPicking(false)
        return
      }
      const n = Number(e.key)
      if (Number.isInteger(n) && n >= 1 && n <= COLD_OUTCOMES.length) {
        e.preventDefault()
        void record(COLD_OUTCOMES[n - 1])
        return
      }
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        dial()
        window.location.href = `tel:${lead.phone}`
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
  }, [lead, panel, meeting, picking, record, dial, skip])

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
      <p className="text-sm text-quiet" aria-live="polite">
        Ve frontě <span className="font-num text-ink">{left}</span> {plural(left, 'firma', 'firmy', 'firem')}
        {skipped.size > 0 && (
          <>
            {' · '}
            <button type="button" className="font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200" onClick={() => setSkipped(new Set())}>
              Vrátit přeskočené ({skipped.size})
            </button>
          </>
        )}
      </p>
    </div>
  )

  if (!lead) {
    return (
      <div className="flex flex-col gap-5">
        {top}
        {strip}
        <EmptyState
          title="Pro teď je obvoláno"
          description="Nedovolané firmy se vrátí za dva pracovní dny v 9:00, domluvené hovory v čase, který jste vybrali."
          action={
            <Button asChild variant="outline">
              <Link href="/dashboard/cold-calling?pohled=firmy">Projít firmy</Link>
            </Button>
          }
        />
      </div>
    )
  }

  const details = [lead.industry, lead.city, lead.listName].filter(Boolean).join(' · ')
  const due = lead.status === 'callback' && lead.nextCallAt ? `Domluveno zavolat ${formatColdWhen(lead.nextCallAt, now)}` : null
  const presets = callbackPresets(new Date())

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
            <div className="flex flex-col gap-3 rounded-chip border border-navy-100 p-4" role="group" aria-label="Kdy zavolat znovu">
              <p className="text-sm font-semibold text-ink">Kdy zavolat znovu?</p>
              <div className="flex flex-wrap gap-2">
                {presets.map((p) => (
                  <Button key={p.key} type="button" variant="outline" disabled={busy} onClick={() => void record('callback', p.at)}>
                    {p.label}
                  </Button>
                ))}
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
                  void record('callback', pragueToUtc(customDate, (h || 0) * 60 + (m || 0)))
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
                  Uložit termín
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
                {COLD_OUTCOMES.map((o, i) => (
                  <Button
                    key={o}
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void record(o)}
                    className={cn('justify-between', o === 'meeting' && 'sm:col-span-2')}
                  >
                    <span className="inline-flex items-center gap-2">
                      {o === 'meeting' && <Video size={16} strokeWidth={1.5} aria-hidden />}
                      {COLD_OUTCOME_LABELS[o]}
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
            <p className="ml-auto hidden self-center text-xs text-quiet md:block">
              Zkratky: <kbd className="font-num">1–{COLD_OUTCOMES.length}</kbd> výsledek · <kbd className="font-num">Z</kbd> zavolat ·{' '}
              <kbd className="font-num">P</kbd> přeskočit · <kbd className="font-num">U</kbd> údaje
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
