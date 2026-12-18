'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { setDiaryPlannedAction } from '@/app/diary-actions'
import { useMoveToDay } from '@/components/admin/diary/item-list'
import { formatClock } from '@/lib/ws/time'
import { plural } from '@/lib/ws/plural'

/** „Všechno na zítra" nad sloupcem nesplněných (R-189). */
export function MoveAllButton({ ids, toDay }: { ids: string[]; toDay: string }) {
  const moveToDay = useMoveToDay()
  const [pending, startTransition] = useTransition()
  if (ids.length < 2) return null
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await moveToDay(ids, toDay, `Na zítřek přesunuto: ${plural(ids.length, ['úkol', 'úkoly', 'úkolů'])}`)
        })
      }
    >
      Všechno na zítra
      <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
    </Button>
  )
}

/** Jedna hlavní akce večera: „Zítřek je naplánovaný" (se Zpět). */
export function PlannedButton({ day, plannedAt, count }: { day: string; plannedAt: string | null; count: number }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  if (plannedAt) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm text-quiet">
        <CheckCircle2 size={18} strokeWidth={1.5} className="text-navy-700 dark:text-navy-200" aria-hidden />
        Zítřek je naplánovaný ({formatClock(plannedAt)}). Úkoly jde dál doplňovat.
      </p>
    )
  }

  return (
    <Button
      type="button"
      size="lg"
      disabled={pending || count === 0}
      onClick={() =>
        startTransition(async () => {
          const res = await setDiaryPlannedAction(day, true)
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          router.refresh()
          toast.success('Zítřek je naplánovaný. Dobrou noc.', {
            undo: async () => {
              const back = await setDiaryPlannedAction(day, false)
              if (!back.ok) toast.error(back.error)
              router.refresh()
            },
          })
        })
      }
    >
      Zítřek je naplánovaný
    </Button>
  )
}
