'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { addTimeEntry } from '@/app/work-time-actions'
import { pragueDay, type RunningTimer } from '@/lib/process/time'
import { StopTimerForm, TimerClock } from './item-time'

const field =
  'mt-1 block w-full rounded-box border border-navy-100 bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** Ruční zápis práce (KP20): den, délka, věta, nepovinně položka. */
export function AddTimeEntryForm({ projectId, items }: { projectId: string; items: { id: string; body: string }[] }) {
  const router = useRouter()
  const [itemId, setItemId] = useState('')
  const [day, setDay] = useState(() => pragueDay())
  const [duration, setDuration] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const res = await addTimeEntry({ projectId, workItemId: itemId || null, day, duration, note })
          if (!res.success) return setError(res.error ?? 'Nepodařilo se to uložit.')
          setError(null)
          setDuration('')
          setNote('')
          toast.success('Práce zapsaná', { description: itemId ? 'Klient u položky uvidí vaši větu, délku ne.' : undefined })
          router.refresh()
        })
      }}
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_8rem]">
        <label className="block min-w-0">
          <span className="text-sm text-ink">Položka</span>
          <select value={itemId} onChange={(e) => setItemId(e.target.value)} className={`${field} min-h-11`}>
            <option value="">Bez položky (jen pro výkaz)</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.body.length > 70 ? `${i.body.slice(0, 70)}…` : i.body}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm text-ink">Den</span>
          <input type="date" value={day} max={pragueDay()} onChange={(e) => setDay(e.target.value)} className={`${field} min-h-11`} />
        </label>
        <label className="block">
          <span className="text-sm text-ink">Délka</span>
          <input
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            placeholder="1:30"
            maxLength={20}
            className={`${field} min-h-11 font-num`}
          />
        </label>
      </div>
      <label className="block">
        <span className="text-sm text-ink">Co jste udělali{itemId ? ' (klient to uvidí)' : ''}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className={`${field} py-2`} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || note.trim().length < 3 || !duration.trim()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
        >
          {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          Zapsat práci
        </button>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </form>
  )
}

/** Pruh nahoře: běžící stopky odkudkoli s Hotovo. */
export function RunningTimerBar({ timer }: { timer: RunningTimer }) {
  const [stopping, setStopping] = useState(false)
  return (
    <div className="rounded-box border border-signal-line bg-signal-bg p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="h-2 w-2 rounded-full bg-signal" aria-hidden="true" />
        <span className="text-sm text-ink">Běží stopky</span>
        <TimerClock startedAt={timer.startedAt} />
        <Link href={`/dashboard/${timer.projectId}?zalozka=proces`} className="min-w-0 truncate text-sm text-navy-700 underline-offset-2 hover:underline">
          {timer.projectName}
          {timer.itemBody ? ` · ${timer.itemBody.length > 60 ? `${timer.itemBody.slice(0, 60)}…` : timer.itemBody}` : ''}
        </Link>
        {!stopping && (
          <button
            type="button"
            onClick={() => setStopping(true)}
            className="ml-auto inline-flex min-h-11 items-center rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800"
          >
            Hotovo
          </button>
        )}
      </div>
      {stopping && <StopTimerForm timer={timer} onDone={() => setStopping(false)} />}
    </div>
  )
}
