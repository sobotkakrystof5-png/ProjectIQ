'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Phone, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { EmptyState } from '@/components/ws/brand'
import { CARD_CLASS, SECTION_LABEL } from '@/components/admin/card'
import { CallHistory } from '@/components/admin/cold/call-history'
import { ColdWhenPicker } from '@/components/admin/cold/call-result'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'
import { QuickMeeting } from '@/components/admin/cold/quick-meeting'
import { MeetingDialog } from '@/components/admin/meetings/meeting-dialog-lazy'
import type { MeetingFormInitial } from '@/components/admin/meetings/meeting-form'
import { WarmOutcomeButtons } from '@/components/admin/warm/outcome-buttons'
import { WarmPersonPanel } from '@/components/admin/warm/person-panel'
import { WARM_TEXTAREA } from '@/components/admin/warm/person-fields'
import type { WarmListOption } from '@/components/admin/warm/list-picker'
import { recordWarmCallAction, undoWarmCallAction } from '@/app/warm-calls-actions'
import { COLD_BUTTON_LABELS, formatColdWhen } from '@/lib/admin/cold/model'
import type { ColdOption } from '@/lib/admin/cold/queue'
import { WARM_PATH } from '@/lib/admin/warm/links'
import { WARM_PICKED_UP, warmRecordedText, type WarmButton } from '@/lib/admin/warm/model'
import type { WarmPerson } from '@/lib/admin/warm/people'
import { formatPhone } from '@/lib/contacts/href'
import { plural } from '@/lib/ws/plural'
import { cn } from '@/lib/utils'

/**
 * Volací režim Warm Calls (R-219): stejný postup i zkratky jako v cold callingu,
 * tedy Zavolat, Zvedl / Nezvedl, po Zvedl výsledek. Fronta jsou lidé, kterým
 * nastal termín z Hovorů, a ti, kdo termín nemají. Zpět je v upozornění
 * i v „O krok zpět".
 */

/** Stejný klíč jako v cold callingu: volající platí pro obě sekce. */
const CALLER_KEY = 'zakaziq.cold.caller'
const UNDO_MS = 10_000
const MAX_STEPS = 20
/** Delší „hovor" je karta nechaná otevřená, ne hovor; délka se nezapíše. */
const MAX_TALK_S = 30 * 60

type Step = { kind: 'skip'; person: WarmPerson } | { kind: 'call'; person: WarmPerson; callId: string }

function typingTarget(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
}
const without = <T,>(set: ReadonlySet<T>, v: T): ReadonlySet<T> => new Set([...set].filter((x) => x !== v))

export function WarmCallMode({
  queue,
  remaining,
  callers,
  lists,
  filters,
  nowIso,
  pinned = null,
}: {
  queue: WarmPerson[]
  remaining: number
  callers: ColdOption[]
  lists: WarmListOption[]
  /** Výběr seznamu (vykreslí ho stránka). */
  filters: React.ReactNode
  nowIso: string
  /** „Zavolat" z panelu člověka (`?clovek=`): jde na řadu první. */
  pinned?: WarmPerson | null
}) {
  const router = useRouter()
  const [, startTransition] = useTransition()
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router])

  // Hotoví podle počtu hovorů: až přijde z fronty s novým hovorem a nastane mu termín, ukáže se znovu.
  const [done, setDone] = useState<ReadonlyMap<string, number>>(new Map())
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const [front, setFront] = useState<WarmPerson | null>(pinned)
  const [steps, setSteps] = useState<Step[]>([])
  const [stepping, setStepping] = useState(false)

  // Parametr `clovek` z adresy pryč, ať po výsledku nepřijde na řadu znovu.
  useEffect(() => {
    if (!pinned) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has('clovek')) return
    url.searchParams.delete('clovek')
    window.history.replaceState(window.history.state, '', url.toString())
  }, [pinned])

  const hidden = useCallback((p: WarmPerson) => skipped.has(p.id) || p.attempts <= (done.get(p.id) ?? -1), [skipped, done])
  const visible = useMemo(() => {
    const fromServer = queue.filter((p) => !hidden(p))
    if (!front || hidden(front)) return fromServer
    return [fromServer.find((p) => p.id === front.id) ?? front, ...fromServer.filter((p) => p.id !== front.id)]
  }, [queue, hidden, front])
  const person = visible[0] ?? null
  const left = Math.max(visible.length, remaining - queue.filter(hidden).length)

  const [callerId, setCallerId] = useState<string | null>(callers[0]?.value ?? null)
  useEffect(() => {
    const saved = window.localStorage.getItem(CALLER_KEY)
    if (saved && callers.some((c) => c.value === saved)) setCallerId(saved)
  }, [callers])

  const [note, setNote] = useState('')
  const [answered, setAnswered] = useState(false)
  const [picking, setPicking] = useState<null | 'callback' | 'meeting'>(null)
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState(false)
  const [meetingInitial, setMeetingInitial] = useState<MeetingFormInitial | null>(null)
  const startedAt = useRef<number | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  // Nový člověk = čistý formulář, čas hovoru od teď a focus na jeho jméno.
  const personId = person?.id ?? null
  useEffect(() => {
    setNote('')
    setAnswered(false)
    setPicking(null)
    startedAt.current = personId ? Date.now() : null
    headingRef.current?.focus({ preventScroll: false })
  }, [personId])

  const talkSeconds = useCallback(() => {
    if (!startedAt.current) return null
    const s = Math.round((Date.now() - startedAt.current) / 1000)
    return s > MAX_TALK_S ? null : s
  }, [])

  const finish = useCallback((p: WarmPerson) => {
    setDone((m) => new Map(m).set(p.id, p.attempts))
    setFront((f) => (f?.id === p.id ? null : f))
  }, [])
  /** Člověk vrácený přes Zpět jde zase na řadu, i když server ještě neposlal novou frontu. */
  const bringBack = useCallback(
    (p: WarmPerson) => {
      setDone((m) => new Map([...m].filter(([id]) => id !== p.id)))
      setSkipped((s) => without(s, p.id))
      setFront(p)
      refresh()
    },
    [refresh],
  )

  /** `at`: `undefined` = zeptat se na termín, `null` = bez termínu. */
  const record = useCallback(
    async (button: WarmButton, at?: Date | null) => {
      if (!person || busy) return
      if (button === 'meeting' || (button === 'callback' && at === undefined)) {
        setPicking(button)
        return
      }
      setBusy(true)
      const res = await recordWarmCallAction({
        leadId: person.id,
        outcome: button,
        note: note.trim() || null,
        callbackAt: at ? at.toISOString() : null,
        callerId,
        // Nezvedl nemá délku hovoru, jen vyzvánění.
        durationS: button === 'no_answer' ? null : talkSeconds(),
      })
      setBusy(false)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const current = person
      finish(current)
      setSteps((st) => [...st.slice(1 - MAX_STEPS), { kind: 'call', person: current, callId: res.callId }])
      toast.success(`${current.company}: ${COLD_BUTTON_LABELS[button]}`, {
        description: res.status === 'meeting' && button === 'no_answer' ? 'Domluvená schůzka platí dál.' : warmRecordedText(button, at ?? null, new Date()),
        duration: UNDO_MS,
        undo: async () => {
          const back = await undoWarmCallAction(res.callId)
          if (!back.ok) {
            toast.error(back.error)
            return
          }
          setSteps((st) => st.filter((x) => !(x.kind === 'call' && x.callId === res.callId)))
          bringBack(current)
        },
      })
      refresh()
    },
    [person, busy, note, callerId, talkSeconds, finish, bringBack, refresh],
  )

  const skip = useCallback(() => {
    if (!person) return
    setSkipped((s) => new Set(s).add(person.id))
    setFront((f) => (f?.id === person.id ? null : f))
    setSteps((st) => [...st.slice(1 - MAX_STEPS), { kind: 'skip', person }])
  }, [person])

  const stepBack = useCallback(async () => {
    const last = steps[steps.length - 1]
    if (!last || stepping) return
    if (last.kind === 'call') {
      setStepping(true)
      const back = await undoWarmCallAction(last.callId)
      setStepping(false)
      setSteps((st) => st.slice(0, -1))
      if (!back.ok) {
        toast.error(`${last.person.company}: ${back.error}`)
        return
      }
      toast.success(`${last.person.company}: výsledek hovoru smazaný`)
    } else {
      setSteps((st) => st.slice(0, -1))
    }
    bringBack(last.person)
  }, [steps, stepping, bringBack])

  const dial = useCallback(() => {
    startedAt.current = Date.now()
  }, [])

  // Zkratky jako v cold callingu: 1 Zvedl, 2 Nezvedl, po Zvedl 1–6 výsledek a Esc zpět;
  // Z zavolat, P přeskočit, Backspace krok zpět, U údaje. Ne při psaní a ne s otevřeným oknem.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (panel || meetingInitial || e.metaKey || e.ctrlKey || e.altKey || typingTarget(e.target)) return
      if (picking) {
        if (e.key === 'Escape') setPicking(null)
        return
      }
      const n = Number(e.key)
      const key = e.key.toLowerCase()
      const run: (() => void) | null =
        key === 'backspace'
          ? () => void stepBack()
          : !person
            ? null
            : key === 'z'
              ? () => {
                  dial()
                  window.location.href = `tel:${person.phone}`
                }
              : key === 'p'
                ? skip
                : key === 'u'
                  ? () => setPanel(true)
                  : answered
                    ? key === 'escape'
                      ? () => setAnswered(false)
                      : WARM_PICKED_UP[n - 1]
                        ? () => void record(WARM_PICKED_UP[n - 1])
                        : null
                    : n === 1
                      ? () => setAnswered(true)
                      : n === 2
                        ? () => void record('no_answer')
                        : null
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [person, panel, meetingInitial, picking, answered, record, dial, skip, stepBack])

  const top = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-end gap-3">
        {callers.length > 1 && (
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
        )}
        {filters}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {steps.length > 0 && (
          <Button type="button" variant="outline" disabled={stepping} onClick={() => void stepBack()} title={`Zpět na: ${steps[steps.length - 1].person.company} (Backspace)`}>
            <Undo2 size={16} strokeWidth={1.5} aria-hidden />
            O krok zpět
          </Button>
        )}
        <p className="text-sm text-quiet" aria-live="polite">
          Na řadě <span className="font-num text-ink">{plural(left, ['člověk', 'lidé', 'lidí'])}</span>
        </p>
        {skipped.size > 0 && (
          <button
            type="button"
            className="min-h-11 text-sm font-semibold text-navy-700 underline-offset-4 hover:underline"
            onClick={() => {
              setSkipped(new Set())
              setSteps((st) => st.filter((x) => x.kind !== 'skip'))
            }}
          >
            Vrátit přeskočené ({skipped.size})
          </button>
        )}
      </div>
    </div>
  )

  if (!person) {
    return (
      <div className="flex flex-col gap-5">
        {top}
        <EmptyState
          title="Pro teď je zavoláno"
          description="Další lidé přijdou na řadu v čase, který jste s nimi domluvili."
          action={
            <Button asChild variant="outline">
              <Link href={WARM_PATH}>Zobrazit všechny lidi</Link>
            </Button>
          }
        />
      </div>
    )
  }

  const now = new Date(nowIso)
  const details = [person.contactName, person.email, person.listName].filter(Boolean).join(' · ')

  return (
    <div className="flex flex-col gap-5">
      {top}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={cn(CARD_CLASS, 'flex min-w-0 flex-col gap-5')} aria-labelledby="warm-person-name">
          <div>
            <p className={SECTION_LABEL}>
              {person.lastTalkAt ? `Naposledy jste mluvili ${formatColdWhen(person.lastTalkAt, now)}` : 'Zatím jste spolu nemluvili'}
            </p>
            <h2
              id="warm-person-name"
              ref={headingRef}
              tabIndex={-1}
              className="mt-1 break-words text-2xl font-semibold tracking-[-0.02em] text-ink focus:outline-none sm:text-[28px]"
            >
              {person.company}
            </h2>
            {details && <p className="mt-1 break-words text-[15px] text-quiet">{details}</p>}
            {person.dueAt && <p className="mt-2 text-sm font-semibold text-navy-700">Domluveno zavolat {formatColdWhen(person.dueAt, now)}</p>}
          </div>

          <Button asChild size="lg" className="h-14 w-full text-lg sm:w-fit">
            <a href={`tel:${person.phone}`} onClick={dial}>
              <Phone size={20} strokeWidth={1.5} aria-hidden />
              Zavolat
              <span className="font-num">{formatPhone(person.phone) ?? person.phone}</span>
            </a>
          </Button>

          {person.note && <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-chip bg-navy-50 px-3 py-2.5 text-sm text-ink">{person.note}</p>}

          <div>
            <label htmlFor="warm-call-note" className="text-sm font-semibold text-ink">
              Poznámka k hovoru
            </label>
            <textarea
              id="warm-call-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
              rows={2}
              placeholder="Třeba: rozhodne se po Novém roce"
              className={cn(WARM_TEXTAREA, 'mt-1.5')}
            />
          </div>

          {picking === 'meeting' ? (
            <QuickMeeting
              key={person.id}
              kind="warm"
              lead={{ id: person.id, company: person.company, contactName: person.contactName, email: person.email, phone: person.phone ?? '' }}
              callerId={callerId}
              note={note}
              durationS={talkSeconds}
              nowIso={nowIso}
              onDone={() => {
                finish(person)
                refresh()
              }}
              onReload={() => bringBack(person)}
              onMore={setMeetingInitial}
              onCancel={() => setPicking(null)}
            />
          ) : picking === 'callback' ? (
            <ColdWhenPicker
              title="Zavolat jindy: kdy?"
              hint="S termínem se vrátí na řadu sám a uvidíte ho i v Hovorech a v kalendáři."
              busy={busy}
              submitLabel="Uložit termín"
              noneLabel="Bez termínu"
              onPick={(at) => void record('callback', at)}
              onCancel={() => setPicking(null)}
            />
          ) : answered ? (
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className={SECTION_LABEL}>Zvedl · jak to dopadlo?</p>
                <button type="button" className="min-h-11 text-sm font-semibold text-navy-700 underline-offset-4 hover:underline" onClick={() => setAnswered(false)}>
                  Nezvedl? Vrátit (Esc)
                </button>
              </div>
              <WarmOutcomeButtons buttons={WARM_PICKED_UP} busy={busy} onPick={(o) => void record(o)} shortcuts className="mt-2 grid-cols-1 sm:grid-cols-3" />
            </div>
          ) : (
            <div>
              <p className={SECTION_LABEL}>Zvedli to?</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button type="button" size="lg" disabled={busy} onClick={() => setAnswered(true)} className="h-auto min-h-14 justify-between whitespace-normal py-3 text-left">
                  <span className="flex flex-col">
                    <span>Zvedl</span>
                    <span className="text-xs font-normal opacity-80">Pak vyberete výsledek</span>
                  </span>
                  <kbd className="hidden font-num text-xs opacity-80 sm:inline" aria-hidden>
                    1
                  </kbd>
                </Button>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void record('no_answer')}
                  className="h-auto min-h-14 justify-between whitespace-normal py-3 text-left"
                >
                  <span className="flex flex-col">
                    <span>Nezvedl</span>
                    <span className="text-xs font-normal text-quiet">Znovu za 2 pracovní dny</span>
                  </span>
                  <kbd className="hidden font-num text-xs text-quiet sm:inline" aria-hidden>
                    2
                  </kbd>
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 border-t border-navy-100 pt-4">
            <Button type="button" variant="ghost" onClick={skip}>
              Přeskočit
            </Button>
            <Button type="button" variant="ghost" onClick={() => setPanel(true)}>
              Údaje a seznam
            </Button>
            <p className="ml-auto hidden self-center text-xs text-quiet md:block">
              Zkratky: {answered ? <><kbd className="font-num">1–{WARM_PICKED_UP.length}</kbd> výsledek</> : <><kbd className="font-num">1</kbd> zvedl · <kbd className="font-num">2</kbd> nezvedl</>}{' '}
              · <kbd className="font-num">Z</kbd> zavolat · <kbd className="font-num">P</kbd> přeskočit · <kbd className="font-num">⌫</kbd> krok zpět · <kbd className="font-num">U</kbd> údaje
            </p>
          </div>
        </section>

        <aside className={cn(CARD_CLASS, 'h-fit min-w-0')} aria-label="Minulé hovory">
          <p className={SECTION_LABEL}>Minulé hovory</p>
          <CallHistory calls={person.calls} nowIso={nowIso} className="mt-3" />
          {visible[1] && (
            <p className="mt-5 border-t border-navy-100 pt-4 text-sm text-quiet">
              Další na řadě: <span className="font-semibold text-ink">{visible[1].company}</span>
            </p>
          )}
        </aside>
      </div>

      <MeetingDialog
        open={meetingInitial !== null}
        onOpenChange={(open) => !open && setMeetingInitial(null)}
        description="Odkaz na Google Meet a pozvánka. Schůzka se ukáže v kalendáři i v Hovorech."
        context={{ kind: 'warm', leadId: person.id, callerId, callNote: note.trim() || null, durationS: talkSeconds() }}
        initial={meetingInitial ?? undefined}
        onDone={() => {
          finish(person)
          refresh()
        }}
        onReload={() => bringBack(person)}
      />

      <WarmPersonPanel
        key={person.id}
        person={person}
        lists={lists}
        nowIso={nowIso}
        open={panel}
        onClose={() => setPanel(false)}
        inCallMode
        onRemoved={() => finish(person)}
        onRestored={() => bringBack(person)}
      />
    </div>
  )
}
