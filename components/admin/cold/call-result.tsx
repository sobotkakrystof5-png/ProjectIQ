'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { SECTION_LABEL } from '@/components/admin/card'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'
import { WarmListPicker } from '@/components/admin/warm/list-picker'
import { MeetingDialog } from '@/components/admin/meetings/meeting-form'
import { recordColdCallAction, undoColdCallAction } from '@/app/cold-calling-actions'
import {
  COLD_BUTTON_LABELS,
  COLD_OUTCOME_BUTTONS,
  COLD_OUTCOME_HINTS,
  callbackPresets,
  formatColdWhen,
  type ColdButtonOutcome,
} from '@/lib/admin/cold/model'
import type { ColdLeadCore } from '@/lib/admin/cold/queue'
import { pragueToUtc } from '@/lib/ws/time'

const UNDO_MS = 10_000
/** Stejný klíč jako ve volacím režimu (`call-mode.tsx`): volající, kterého jste tam vybrali. */
const COLD_CALLER_KEY = 'zakaziq.cold.caller'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NOTE_CLASS =
  'mt-1.5 w-full rounded-chip border border-input bg-surface px-3 py-2.5 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

/** Volající vybraný ve volacím režimu; bez něj server vezme prvního aktivního. */
function savedCallerId(): string | null {
  const saved = window.localStorage.getItem(COLD_CALLER_KEY)
  return saved && UUID_RE.test(saved) ? saved : null
}

/**
 * Výběr termínu jedním klikem (Za hodinu, Zítra v 9:00, Za týden) nebo vlastní
 * den a čas. `noneLabel` přidá volbu bez termínu (Warm call).
 */
export function ColdWhenPicker({
  title,
  hint,
  busy,
  submitLabel,
  noneLabel,
  minDate,
  onPick,
  onCancel,
  children,
}: {
  title: string
  hint?: string
  busy: boolean
  submitLabel: string
  noneLabel?: string
  minDate?: string
  onPick: (at: Date | null) => void
  onCancel: () => void
  /** Další volba nad termínem (seznam ve Warm Calls). */
  children?: React.ReactNode
}) {
  const [day, setDay] = useState('')
  const [time, setTime] = useState('09:00')
  return (
    <div
      className="flex flex-col gap-3 rounded-chip border border-navy-100 p-4"
      role="group"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
    >
      <div>
        <p className="text-sm font-semibold text-ink">{title}</p>
        {hint && <p className="mt-0.5 text-sm text-quiet">{hint}</p>}
      </div>
      {children}
      <div className="flex flex-wrap gap-2">
        {callbackPresets(new Date()).map((p, i) => (
          // Focus na první volbu: Escape a klávesnice hned pracují ve výběru.
          <Button key={p.key} type="button" variant="outline" disabled={busy} onClick={() => onPick(p.at)} autoFocus={i === 0}>
            {p.label}
          </Button>
        ))}
        {noneLabel && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onPick(null)}>
            {noneLabel}
          </Button>
        )}
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!day) {
            toast.error('Vyberte prosím den.')
            return
          }
          const [h, m] = time.split(':').map(Number)
          onPick(pragueToUtc(day, (h || 0) * 60 + (m || 0)))
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Den
          <Input type="date" value={day} min={minDate} onChange={(e) => setDay(e.target.value)} className={FIELD_CLASS} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          Čas
          <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={FIELD_CLASS} />
        </label>
        <Button type="submit" variant="outline" disabled={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Zrušit
        </Button>
      </form>
    </div>
  )
}

/**
 * Výsledek hovoru v panelu firmy (Firmy, Historie; R-192): hovor z tlačítka
 * s telefonem nebo z mobilu se zapíše jako hovor volacího režimu
 * (`recordColdCallAction`), takže se počítá do Přehledu, Výkonu i denního cíle.
 * Tlačítka jsou ta z volacího režimu. Zavolat jindy a Warm call se zeptají na
 * termín, Schůzka otevře formulář schůzky. Zpět v upozornění hovor smaže.
 */
export function ColdCallResult({
  lead,
  nowIso,
  onRecorded,
}: {
  lead: ColdLeadCore
  nowIso: string
  /** Po zapsaném výsledku (panel se zavře, firma má nový stav). */
  onRecorded: () => void
}) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [picking, setPicking] = useState<'warm' | 'callback' | null>(null)
  const [warmList, setWarmList] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [meeting, setMeeting] = useState(false)

  const noteOrNull = () => (note.trim() === '' ? null : note.trim())

  /** `at`: `undefined` = zeptat se na termín, `null` = bez termínu (Warm do Hovorů, Zavolat jindy čeká mimo frontu). */
  async function record(outcome: ColdButtonOutcome, at?: Date | null) {
    if (busy) return
    if (outcome === 'meeting') {
      setMeeting(true)
      return
    }
    if ((outcome === 'warm' || outcome === 'callback') && at === undefined) {
      setPicking(outcome)
      return
    }
    setBusy(true)
    const res = await recordColdCallAction({
      leadId: lead.id,
      outcome,
      note: noteOrNull(),
      warmAt: outcome === 'warm' && at ? at.toISOString() : null,
      warmListId: outcome === 'warm' ? warmList : null,
      callbackAt: outcome === 'callback' && at ? at.toISOString() : null,
      callerId: savedCallerId(),
      // Délka hovoru se v panelu neměří (hovor bývá z mobilu).
      durationS: null,
    })
    setBusy(false)
    if (!res.ok) {
      toast.error(res.error)
      return
    }
    const when = at ? formatColdWhen(at.toISOString(), new Date()) : null
    const detail =
      outcome === 'warm'
        ? when
          ? `Je ve Warm Calls, v Hovorech a v kalendáři: zavolat ${when}.`
          : 'Je ve Warm Calls a v Hovorech, zatím bez termínu.'
        : outcome === 'callback'
          ? when
            ? `Další hovor ${when}.`
            : 'Čeká v Zavolat jindy, do fronty ji vrátíte sami.'
          : outcome === 'no_answer'
            ? 'Znovu na řadě za 2 pracovní dny.'
            : outcome === 'meeting_existing'
              ? 'Počítá se jako domluvená schůzka.'
              : null
    toast.success(`${lead.company}: ${COLD_BUTTON_LABELS[outcome]}`, {
      description: [detail, 'Počítá se do dnešních čísel.'].filter(Boolean).join(' '),
      duration: UNDO_MS,
      undo: async () => {
        const back = await undoColdCallAction(res.callId)
        if (!back.ok) {
          toast.error(back.error)
          return
        }
        router.refresh()
      },
    })
    setNote('')
    setPicking(null)
    router.refresh()
    onRecorded()
  }

  return (
    <div className="mt-6">
      <p className={SECTION_LABEL}>Výsledek hovoru</p>
      <p className="mt-1 text-sm text-quiet">
        Volali jste téhle firmě? Vyberte, jak hovor dopadl. Počítá se do dnešních čísel stejně jako ve volacím režimu.
      </p>

      <label htmlFor={`cold-panel-note-${lead.id}`} className="mt-3 block text-sm font-semibold text-ink">
        Poznámka k hovoru
      </label>
      <textarea
        id={`cold-panel-note-${lead.id}`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={2000}
        rows={2}
        placeholder="Třeba: majitelka je zpět v pondělí"
        className={NOTE_CLASS}
      />

      <div className="mt-3">
        {picking === 'warm' ? (
          <ColdWhenPicker
            title="Warm call: kdy zavolat?"
            hint="Firma půjde do Warm Calls i do Hovorů a s termínem se objeví v kalendáři."
            busy={busy}
            submitLabel="Uložit termín"
            noneLabel="Bez termínu"
            minDate={nowIso.slice(0, 10)}
            onPick={(at) => void record('warm', at)}
            onCancel={() => setPicking(null)}
          >
            <WarmListPicker value={warmList} onChange={setWarmList} disabled={busy} />
          </ColdWhenPicker>
        ) : picking === 'callback' ? (
          <ColdWhenPicker
            title="Zavolat jindy: kdy?"
            hint="S termínem se firma vrátí do fronty sama. Bez termínu počká v Zavolat jindy."
            busy={busy}
            submitLabel="Uložit termín"
            noneLabel="Bez termínu"
            minDate={nowIso.slice(0, 10)}
            onPick={(at) => void record('callback', at)}
            onCancel={() => setPicking(null)}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {COLD_OUTCOME_BUTTONS.map((o) => (
              <Button
                key={o}
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void record(o)}
                className="h-auto min-h-11 justify-start py-2 text-left"
              >
                <span className="flex flex-col">
                  <span className="inline-flex items-center gap-2">
                    {o === 'meeting' && <Video size={16} strokeWidth={1.5} aria-hidden />}
                    {COLD_BUTTON_LABELS[o]}
                  </span>
                  {COLD_OUTCOME_HINTS[o] && <span className="text-xs font-normal text-quiet">{COLD_OUTCOME_HINTS[o]}</span>}
                </span>
              </Button>
            ))}
          </div>
        )}
      </div>

      <MeetingDialog
        open={meeting}
        onOpenChange={setMeeting}
        description="Odkaz na Google Meet a pozvánka. Firma se objeví v Kontaktech i v Hovorech."
        context={{ kind: 'cold', leadId: lead.id, callerId: meeting ? savedCallerId() : null, callNote: noteOrNull(), durationS: null }}
        initial={{
          title: `Schůzka: ${lead.company}`,
          guests: [{ contactId: null, name: lead.contactName ?? lead.company, email: lead.email ?? '', phone: lead.phone }],
        }}
        onDone={() => {
          router.refresh()
          onRecorded()
        }}
        onReload={() => router.refresh()}
      />
    </div>
  )
}
