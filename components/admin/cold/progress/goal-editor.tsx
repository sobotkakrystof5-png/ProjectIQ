'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { setColdDailyGoalAction } from '@/app/cold-calling-actions'
import { COLD_GOAL_MAX, COLD_GOAL_MIN } from '@/lib/admin/cold/progress'

/** Denní cíl hovorů (R-184): „Denní cíl 30 hovorů · Změnit", uložení se Zpět. */
export function GoalEditor({ callerId, goal, callerName }: { callerId: string; goal: number; callerName: string | null }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(String(goal))
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const save = (next: number, quiet = false) =>
    startTransition(async () => {
      const res = await setColdDailyGoalAction({ callerId, goal: next })
      if (!res.ok) {
        if (quiet) toast.error(res.error)
        else setError(res.error)
        return
      }
      setEditing(false)
      setError(null)
      router.refresh()
      if (quiet) return
      const previous = res.previous
      toast.success(`Denní cíl je ${next} hovorů.`, { undo: () => save(previous, true) })
    })

  if (!editing) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-quiet">
        Denní cíl{callerName ? ` (${callerName})` : ''}: <span className="font-num font-semibold text-ink">{goal} hovorů</span>
        <Button
          type="button"
          variant="ghost"
          className="px-3"
          onClick={() => {
            setValue(String(goal))
            setEditing(true)
          }}
        >
          Změnit
        </Button>
      </p>
    )
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const n = Number(value)
        if (!Number.isInteger(n) || n < COLD_GOAL_MIN || n > COLD_GOAL_MAX) {
          setError(`Napište celé číslo od ${COLD_GOAL_MIN} do ${COLD_GOAL_MAX}.`)
          return
        }
        save(n)
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
        Hovorů denně
        <Input
          type="number"
          inputMode="numeric"
          min={COLD_GOAL_MIN}
          max={COLD_GOAL_MAX}
          value={value}
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(false)
          }}
          className="h-11 w-28 font-num"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'cold-goal-error' : undefined}
        />
      </label>
      <Button type="submit" disabled={pending}>
        Uložit
      </Button>
      <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
        Zrušit
      </Button>
      {error && (
        <p id="cold-goal-error" className="w-full text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  )
}
