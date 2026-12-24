'use client'

import { useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDownLeft, ArrowUpRight, Check, Phone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { setTeamCallStep, undoTeamCall } from '@/app/tym/hovory/actions'
import { telHref } from '@/lib/contacts/href'
import { canUndoCall, type TeamCall } from '@/lib/team/calls-model'
import { formatRelativeDay } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Hovory člověka z týmu (R-214, TM07): kdy, kdo volal, co se domluvilo, další
 * krok s termínem (Hotovo se Zpět), Zavolat a Zpět u čerstvého zápisu.
 */

const WHEN = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })

export function TeamCallList({ calls, today, showProject = true }: { calls: TeamCall[]; today: string; showProject?: boolean }) {
  if (calls.length === 0) return null
  return (
    <ul className="-mx-2 divide-y divide-navy-100">
      {calls.map((c) => (
        <CallRow key={c.id} call={c} today={today} showProject={showProject} />
      ))}
    </ul>
  )
}

function CallRow({ call: c, today, showProject }: { call: TeamCall; today: string; showProject: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const tel = telHref(c.clientPhone)
  const overdue = c.nextOn !== null && !c.nextDoneAt && c.nextOn < today

  const step = (done: boolean) =>
    startTransition(async () => {
      const res = await setTeamCallStep(c.id, done)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      if (done)
        toast.success('Krok je hotový', {
          duration: 10_000,
          undo: async () => {
            const back = await setTeamCallStep(c.id, false)
            if (!back.ok) toast.error(back.error)
            router.refresh()
          },
        })
    })

  const undo = () =>
    startTransition(async () => {
      const res = await undoTeamCall(c.id)
      if (!res.ok) toast.error(res.error)
      else toast.success('Hovor je vrácený')
      router.refresh()
    })

  return (
    <li className="px-2 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-1 text-quiet">
          {c.direction === 'out' ? (
            <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <ArrowDownLeft size={14} strokeWidth={1.5} aria-hidden="true" />
          )}
          {c.direction === 'out' ? 'Volal(a) jsem' : 'Volal klient'}
        </span>
        <time dateTime={c.calledAt} className="font-num text-xs text-quiet">
          {WHEN.format(new Date(c.calledAt))}
        </time>
        {c.minutes != null && c.minutes > 0 && <span className="text-xs text-quiet">{c.minutes} min</span>}
        {showProject && (
          <Link href={`/tym/zakazky/${c.projectId}`} className="min-w-0 truncate font-medium text-navy-700 underline-offset-2 hover:underline">
            {c.projectName}
          </Link>
        )}
        {!c.mine && <span className="text-xs text-quiet">zapsal(a) {c.author}</span>}
      </div>
      <p className="mt-1 whitespace-pre-line break-words text-[15px] text-ink">{c.summary}</p>

      {c.nextStep && (
        <div
          className={cn(
            'mt-2 flex flex-wrap items-center justify-between gap-2 rounded-chip border px-3 py-2',
            c.nextDoneAt ? 'border-navy-100 text-quiet' : overdue ? 'border-danger/40' : 'border-navy-200',
          )}
        >
          <p className={cn('min-w-0 text-sm', c.nextDoneAt && 'line-through')}>
            <span className={cn('font-medium', overdue && !c.nextDoneAt ? 'text-danger' : 'text-ink')}>
              Další krok {c.nextOn ? formatRelativeDay(c.nextOn, today) : ''}:
            </span>{' '}
            {c.nextStep}
          </p>
          {c.nextDoneAt ? (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => step(false)}>
              Vrátit
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={pending} onClick={() => step(true)}>
              <Check size={16} strokeWidth={1.5} aria-hidden="true" />
              Hotovo
            </Button>
          )}
        </div>
      )}

      {(tel || canUndoCall(c)) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {tel && (
            <a
              href={tel}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-chip border border-navy-200 px-3 text-sm font-medium text-navy-700 hover:bg-navy-50"
            >
              <Phone size={16} strokeWidth={1.5} aria-hidden="true" />
              Zavolat
            </a>
          )}
          {canUndoCall(c) && (
            <Button type="button" variant="ghost" disabled={pending} onClick={undo}>
              Zpět
            </Button>
          )}
        </div>
      )}
    </li>
  )
}
