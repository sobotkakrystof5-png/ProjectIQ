'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { COLD_SELECT_CLASS } from '@/components/admin/cold/filters'
import { changeColdCallOutcomeAction } from '@/app/cold-calling-actions'
import { COLD_OUTCOME_LABELS, COLD_OUTCOMES_DIRECT, type ColdOutcome } from '@/lib/admin/cold/model'

type Fixable = Exclude<ColdOutcome, 'meeting'>

/**
 * Oprava výsledku minulého hovoru (panel firmy, Historie). Mění jen, jak se
 * hovor počítá v Přehledu a Výkonu; stav firmy a Hovory zůstávají. Uložení se Zpět.
 */
export function CallOutcomeFix({ callId, outcome }: { callId: string; outcome: ColdOutcome }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState<Fixable>(outcome === 'meeting' ? 'warm' : outcome)
  const [pending, startTransition] = useTransition()

  if (outcome === 'meeting') return null

  const change = (next: Fixable, quiet = false) =>
    startTransition(async () => {
      const res = await changeColdCallOutcomeAction({ callId, outcome: next })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setEditing(false)
      router.refresh()
      if (quiet || res.previous === 'meeting') return
      const previous = res.previous
      toast.success(`Výsledek opravený na ${COLD_OUTCOME_LABELS[next]}`, {
        description: 'Stav firmy zůstal, mění se jen čísla v Přehledu.',
        undo: () => change(previous, true),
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
          {COLD_OUTCOMES_DIRECT.map((o) => (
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
