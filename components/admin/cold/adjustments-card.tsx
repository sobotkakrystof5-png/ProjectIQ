'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { CARD_CLASS } from '@/components/admin/card'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'
import { FIELD_CLASS } from '@/components/admin/cold/lead-fields'
import { addColdAdjustmentAction, deleteColdAdjustmentAction, restoreColdAdjustmentAction } from '@/app/cold-calling-actions'
import {
  COLD_ADJUSTMENT_KINDS,
  COLD_ADJUSTMENT_LABELS,
  COLD_ADJUSTMENT_MAX,
  type ColdAdjustment,
  type ColdAdjustmentKind,
} from '@/lib/admin/cold/adjustments-model'
import type { ColdOption } from '@/lib/admin/cold/queue'
import { cn } from '@/lib/utils'

/**
 * Cold calling › Přehled: ruční úpravy (migrace 173). Přičíst nebo odečíst
 * domluvené schůzky a warm cally za den, třeba z hovoru mimo volací režim.
 * Přehled i Výkon je přičtou, hovory ani firmy se nemění. Smazání se Zpět.
 */

const SHOWN = 8

/** „5. 12. 2026". */
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}. ${iso.slice(0, 4)}`

function choiceClass(on: boolean) {
  return cn(
    'flex min-h-[44px] cursor-pointer items-center rounded-full border px-4 text-[15px] font-semibold transition-colors duration-200 ease-zq has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-navy-500 has-[:focus-visible]:ring-offset-2',
    on ? 'border-navy-700 bg-navy-50 text-ink dark:bg-navy-800' : 'border-navy-100 bg-surface text-quiet hover:border-navy-300',
  )
}

export function ColdAdjustmentsCard({
  adjustments,
  callers,
  callerNames,
  today,
}: {
  adjustments: ColdAdjustment[]
  /** Aktivní volající pro výběr (s jedním se výběr neukáže). */
  callers: ColdOption[]
  /** Všichni volající kvůli popiskům starších úprav. */
  callerNames: ColdOption[]
  today: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [day, setDay] = useState(today)
  const [kind, setKind] = useState<ColdAdjustmentKind>('meeting')
  const [sign, setSign] = useState<1 | -1>(1)
  const [count, setCount] = useState('1')
  const [callerId, setCallerId] = useState<string | null>(callers[0]?.value ?? null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const names = Object.fromEntries(callerNames.map((c) => [c.value, c.label]))
  const shown = all ? adjustments : adjustments.slice(0, SHOWN)

  const reset = () => {
    setDay(today)
    setKind('meeting')
    setSign(1)
    setCount('1')
    setNote('')
    setError(null)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(count)
    if (!Number.isInteger(n) || n < 1 || n > COLD_ADJUSTMENT_MAX) {
      setError(`Napište celé číslo od 1 do ${COLD_ADJUSTMENT_MAX}.`)
      return
    }
    if (!day || day > today) {
      setError('Vyberte den, nejpozději dnešek.')
      return
    }
    startTransition(async () => {
      const res = await addColdAdjustmentAction({ day, kind, delta: sign * n, callerId, note: note.trim() || null })
      if (!res.ok) {
        setError(res.error)
        return
      }
      const a = res.adjustment
      setOpen(false)
      reset()
      router.refresh()
      toast.success(`${a.delta > 0 ? 'Přičteno' : 'Odečteno'}: ${Math.abs(a.delta)} × ${COLD_ADJUSTMENT_LABELS[a.kind].one.toLowerCase()}`, {
        description: dayLabel(a.day),
        undo: async () => {
          const back = await deleteColdAdjustmentAction(a.id)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })
  }

  const remove = (a: ColdAdjustment) =>
    startTransition(async () => {
      const res = await deleteColdAdjustmentAction(a.id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      toast.success('Úprava smazaná', {
        undo: async () => {
          const back = await restoreColdAdjustmentAction(res.adjustment)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })

  return (
    <section className={cn(CARD_CLASS, 'flex flex-col gap-4')} aria-labelledby="cold-adjustments-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id="cold-adjustments-title" className="text-lg font-semibold text-ink">
            Ruční úpravy
          </h2>
          <p className="mt-1 text-sm text-quiet">
            Schůzky a warm cally domluvené mimo volací režim, nebo oprava špatně zapsaného čísla. Přičtou se do Přehledu i Výkonu,
            hovory ani firmy se nemění. Výsledek jednoho hovoru opravíte v panelu firmy.
          </p>
        </div>
        {!open && (
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            <Plus size={16} strokeWidth={1.5} aria-hidden />
            Upravit ručně
          </Button>
        )}
      </div>

      {open && (
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-box border border-navy-100 p-4" noValidate>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold text-ink">Co</legend>
            <div className="flex flex-wrap gap-2">
              {COLD_ADJUSTMENT_KINDS.map((k) => (
                <label key={k} className={choiceClass(kind === k)}>
                  <input type="radio" name="cold-adj-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                  {COLD_ADJUSTMENT_LABELS[k].one}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-end gap-4">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">Přičíst nebo odečíst</legend>
              <div className="flex gap-2">
                {([1, -1] as const).map((s) => (
                  <label key={s} className={choiceClass(sign === s)}>
                    <input type="radio" name="cold-adj-sign" checked={sign === s} onChange={() => setSign(s)} className="sr-only" />
                    {s === 1 ? 'Přičíst' : 'Odečíst'}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Počet
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={COLD_ADJUSTMENT_MAX}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="h-11 w-24 font-num"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Den
              <Input type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} className="h-11 w-44 font-num" />
            </label>
            {callers.length > 1 && (
              <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
                Volající
                <select className={COLD_SELECT_CLASS} value={callerId ?? ''} onChange={(e) => setCallerId(e.target.value || null)}>
                  {callers.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Poznámka (nepovinné)
            <input
              type="text"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Třeba: domluveno z mobilu u Nováka"
              className={FIELD_CLASS}
            />
          </label>

          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? 'Ukládám…' : 'Uložit úpravu'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setOpen(false)
                reset()
              }}
            >
              Zrušit
            </Button>
          </div>
        </form>
      )}

      {adjustments.length > 0 && (
        <ul className="flex flex-col divide-y divide-navy-100 border-t border-navy-100">
          {shown.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className={cn('font-num w-12 text-[15px] font-semibold', a.delta > 0 ? 'text-ink' : 'text-danger')}>
                {a.delta > 0 ? `+${a.delta}` : `−${Math.abs(a.delta)}`}
              </span>
              <span className="text-[15px] text-ink">{COLD_ADJUSTMENT_LABELS[a.kind].many}</span>
              <span className="font-num text-sm text-quiet">
                {dayLabel(a.day)}
                {a.callerId && callerNames.length > 1 && names[a.callerId] ? ` · ${names[a.callerId]}` : ''}
              </span>
              {a.note && <span className="min-w-0 basis-full text-sm text-quiet sm:basis-auto">{a.note}</span>}
              <Button type="button" variant="ghost" className="ml-auto px-3" disabled={pending} onClick={() => remove(a)}>
                Smazat
              </Button>
            </li>
          ))}
        </ul>
      )}
      {adjustments.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="min-h-[44px] self-start text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200"
        >
          {all ? 'Ukázat méně' : `Ukázat všechny (${adjustments.length})`}
        </button>
      )}
    </section>
  )
}
