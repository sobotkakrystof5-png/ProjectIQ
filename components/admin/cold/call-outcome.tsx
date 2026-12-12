'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'
import { changeColdCallOutcomeAction } from '@/app/cold-calling-actions'
import { COLD_OUTCOME_LABELS, COLD_OUTCOMES_FIXABLE, COLD_STATUS_LABELS, type ColdOutcome } from '@/lib/admin/cold/model'
import type { ColdLeadStatusSnapshot } from '@/lib/admin/cold/calls'

type Fixable = Exclude<ColdOutcome, 'meeting'>

/**
 * Oprava výsledku minulého hovoru (panel firmy, Historie). Hovor se pak jinak
 * počítá v Přehledu a Výkonu; u posledního hovoru firmy se srovná i její stav
 * (třeba Nezvedl → Nezájem vyřadí firmu z fronty, R-192). Warm a Schůzka
 * stav nemění (ty mají Hovory a kalendář). Uložení se Zpět, který vrátí i stav.
 */
export function CallOutcomeFix({ callId, outcome }: { callId: string; outcome: ColdOutcome }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState<Fixable>(outcome === 'meeting' ? 'warm' : outcome)
  const [pending, startTransition] = useTransition()

  if (outcome === 'meeting') return null

  const change = (next: Fixable, restore: ColdLeadStatusSnapshot | null = null, quiet = false) =>
    startTransition(async () => {
      const res = await changeColdCallOutcomeAction({ callId, outcome: next, restore })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setEditing(false)
      router.refresh()
      if (quiet || res.previous === 'meeting') return
      const previous = res.previous
      const leadBefore = res.leadBefore
      toast.success(`Výsledek opravený na ${COLD_OUTCOME_LABELS[next]}`, {
        description: res.status
          ? `Firma je teď ${COLD_STATUS_LABELS[res.status]}.`
          : 'Stav firmy zůstal, mění se jen čísla v Přehledu.',
        undo: () => change(previous, leadBefore, true),
      })
    })

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="mt-1 min-h-[44px] text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200"
      >
        Opravit výsledek
      </button>
    )
  }

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (value === outcome) setEditing(false)
        else change(value)
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
        Správný výsledek
        <select className={COLD_SELECT_CLASS} value={value} autoFocus onChange={(e) => setValue(e.target.value as Fixable)}>
          {COLD_OUTCOMES_FIXABLE.map((o) => (
            <option key={o} value={o}>
              {COLD_OUTCOME_LABELS[o]}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" disabled={pending}>
        Uložit
      </Button>
      <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
        Zrušit
      </Button>
    </form>
  )
}
