'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { discardTeamTimer, restoreTeamTimer, startTeamTimer } from '@/app/tym/prace/actions'
import { formatClock } from '@/lib/process/time'
import type { TeamTimer } from '@/lib/team/work-model'
import { WorkLogButton } from './work-log-dialog'

/**
 * Stopky člověka z týmu (R-214, TM05). Pruh nahoře na každé stránce, dokud
 * běží: zakázka, úkol, čas a „Zastavit a zapsat" (otevře zápis práce).
 * „Zahodit" se vrací tlačítkem Zpět. Jedny stopky naráz hlídá databáze.
 */

function Clock({ startedAt }: { startedAt: string }) {
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    setNow(new Date())
    const t = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(t)
  }, [])
  // Čas se ukáže až v prohlížeči (server a klient by se lišily o vteřiny).
  return <span className="font-num tabular-nums">{now ? formatClock(startedAt, now) : '…'}</span>
}

export function TeamTimerBar({ timer, today }: { timer: TeamTimer; today: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const discard = () =>
    startTransition(async () => {
      const res = await discardTeamTimer()
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success('Stopky jsou zahozené', {
        undo: async () => {
          const back = await restoreTeamTimer(res.entryId)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
      router.refresh()
    })
  return (
    <div className="sticky top-0 z-20 border-b border-navy-800 bg-navy-950 text-white" role="status" aria-label="Běžící stopky">
      <div className="mx-auto flex w-full max-w-[1100px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 md:px-8">
        <span className="flex min-w-0 basis-full items-center gap-2 text-sm sm:flex-1 sm:basis-auto">
          <Timer size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-signal" />
          <span className="truncate">
            <span className="font-semibold">{timer.projectName}</span>
            {timer.taskTitle && <span className="text-navy-300"> · {timer.taskTitle}</span>}
          </span>
          <Clock startedAt={timer.startedAt} />
        </span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" className="text-navy-200 hover:bg-navy-800 hover:text-white" disabled={pending} onClick={discard}>
            Zahodit
          </Button>
          <WorkLogButton today={today} timer={timer} label="Zastavit a zapsat" variant="inverse" />
        </div>
      </div>
    </div>
  )
}

export function StartTimerButton({
  projectId,
  taskId = null,
  itemId = null,
  label = 'Spustit stopky',
  variant = 'outline',
}: {
  projectId: string
  taskId?: string | null
  itemId?: string | null
  label?: string
  variant?: 'primary' | 'outline' | 'ghost'
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant={variant}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await startTeamTimer({ projectId, taskId, itemId })
          if (!res.ok) {
            toast.error(res.error)
            return
          }
          toast.success('Stopky běží', { description: 'Až budete hotovi, zastavte je v pruhu nahoře a zapište, co jste udělali.' })
          router.refresh()
        })
      }
    >
      <Timer size={16} strokeWidth={1.5} aria-hidden="true" />
      {label}
    </Button>
  )
}
