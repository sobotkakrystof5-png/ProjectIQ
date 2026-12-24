'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import {
  approveTeamTaskAction,
  cancelTeamTaskAction,
  returnTeamTaskAction,
  undoTeamTaskChangeAction,
} from '@/app/team-actions'
import type { TaskStatus } from '@/lib/team/tasks-model'
import { cn } from '@/lib/utils'

/**
 * Kontrola úkolu v adminu (R-214, TM04): Schválit, nebo Vrátit s důvodem;
 * otevřený úkol jde Zrušit. Bez potvrzování, Zpět v toastu vrátí předchozí
 * stav a upozornění člověku pak neodejde.
 */
export function TeamTaskReview({ taskId, status, memberName }: { taskId: string; status: TaskStatus; memberName: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [returning, setReturning] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState<string | null>(null)

  type Outcome = Awaited<ReturnType<typeof approveTeamTaskAction>>
  const act = (run: () => Promise<Outcome>, done: string) =>
    startTransition(async () => {
      setError(null)
      const res = await run()
      if (!res.ok) {
        setError(res.error)
        return
      }
      setReturning(false)
      setFeedback('')
      router.refresh()
      toast.success(done, {
        description: `${memberName} dostane upozornění za pár vteřin.`,
        duration: 10_000,
        undo: async () => {
          const back = await undoTeamTaskChangeAction(taskId, res.eventId, res.previous)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })

  const canReview = status === 'submitted'
  const canCancel = ['assigned', 'accepted', 'in_progress', 'submitted', 'returned'].includes(status)
  if (!canReview && !canCancel) return null

  return (
    <div className="flex flex-col gap-3">
      {!returning && (
        <div className="flex flex-wrap gap-2">
          {canReview && (
            <>
              <Button disabled={pending} onClick={() => act(() => approveTeamTaskAction(taskId), 'Úkol je schválený')}>
                Schválit
              </Button>
              <Button variant="outline" disabled={pending} onClick={() => setReturning(true)}>
                Vrátit k opravě
              </Button>
            </>
          )}
          {canCancel && !canReview && (
            <Button variant="ghost" disabled={pending} onClick={() => act(() => cancelTeamTaskAction(taskId), 'Úkol je zrušený')}>
              Zrušit úkol
            </Button>
          )}
        </div>
      )}
      {returning && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!feedback.trim()) {
              setError('Napište, co je potřeba opravit.')
              return
            }
            act(() => returnTeamTaskAction(taskId, feedback), 'Úkol je vrácený k opravě')
          }}
          noValidate
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Co je potřeba opravit
            <textarea
              className={cn(inputClass, 'h-auto min-h-24 py-2.5 leading-relaxed')}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              maxLength={2000}
              autoFocus
              aria-invalid={error !== null && !feedback.trim()}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              Vrátit k opravě
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setReturning(false)}>
              Zpět
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
