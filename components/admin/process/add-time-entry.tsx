'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Loader2, Play, Plus } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { addTimeEntry, startProjectTimer, startTimer } from '@/app/work-time-actions'
import { pragueDay, type RunningTimer } from '@/lib/process/time'
import { StopTimerForm, TimerClock } from './item-time'

const field =
  'mt-1 block w-full rounded-box border border-navy-100 bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/**
 * Ruční zápis práce (KP20): den, délka, věta, nepovinně položka. V detailu
 * zakázky je zakázka pevná (`projectId`); v Práce › Proces se vybírá
 * (`projects`) a jde odsud spustit i stopky.
 */
export function AddTimeEntryForm({
  projectId: fixedProjectId,
  projects,
  items,
  running,
  onDone,
}: {
  projectId?: string
  projects?: { id: string; name: string }[]
  /** Položky, na kterých jde pracovat; `projectId` u nich jen při výběru zakázky. */
  items: { id: string; body: string; projectId?: string }[]
  /** Běžící stopky (jen kvůli tlačítku Spustit stopky). */
  running?: RunningTimer | null
  onDone?: () => void
}) {
  const router = useRouter()
  const [chosenProject, setChosenProject] = useState(fixedProjectId ?? '')
  const [itemId, setItemId] = useState('')
  const [day, setDay] = useState(() => pragueDay())
  const [duration, setDuration] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [starting, startTimerTransition] = useTransition()
  const hintId = useId()
  const projectId = fixedProjectId ?? chosenProject
  const shownItems = fixedProjectId ? items : items.filter((i) => i.projectId === projectId)

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!projectId) return setError('Vyberte zakázku.')
        start(async () => {
          const res = await addTimeEntry({ projectId, workItemId: itemId || null, day, duration, note })
          if (!res.success) return setError(res.error ?? 'Nepodařilo se to uložit.')
          setError(null)
          setDuration('')
          setNote('')
          toast.success('Práce zapsaná', { description: itemId ? 'Klient u položky uvidí vaši větu, délku ne.' : undefined })
          onDone?.()
          router.refresh()
        })
      }}
      className="space-y-3"
    >
      {projects && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className="text-sm text-ink">Zakázka</span>
            <select
              value={chosenProject}
              onChange={(e) => {
                setChosenProject(e.target.value)
                setItemId('')
              }}
              className={`${field} min-h-11`}
            >
              <option value="">Vyberte zakázku</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <ItemSelect items={shownItems} value={itemId} onChange={setItemId} disabled={!projectId} />
        </div>
      )}

      {projects && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-box bg-navy-50 px-3 py-2">
          <button
            type="button"
            disabled={!projectId || starting || Boolean(running)}
            onClick={() =>
              startTimerTransition(async () => {
                const res = itemId ? await startTimer(itemId) : await startProjectTimer(projectId)
                if (!res.success) return setError(res.error ?? 'Stopky se nespustily.')
                setError(null)
                toast.success('Stopky běží', { description: 'Zastavíte je nahoře tlačítkem Hotovo.' })
                onDone?.()
                router.refresh()
              })
            }
            className="inline-flex min-h-11 items-center gap-1.5 rounded-chip border border-navy-100 bg-surface px-4 text-sm text-ink hover:border-navy-300 disabled:opacity-60"
          >
            {starting ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} strokeWidth={1.75} aria-hidden="true" />}
            Spustit stopky
          </button>
          <span className="text-xs text-quiet">
            {running ? `Už běží stopky u zakázky ${running.projectName}.` : 'Měří od teď. Nebo níž zapište práci, kterou už máte za sebou.'}
          </span>
        </div>
      )}

      <div className={projects ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_8rem]'}>
        {!projects && <ItemSelect items={shownItems} value={itemId} onChange={setItemId} />}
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
            aria-describedby={hintId}
            className={`${field} min-h-11 font-num`}
          />
        </label>
      </div>
      <p id={hintId} className="-mt-1 text-xs text-quiet">Délka třeba 1:30, 90 nebo 1,5 h.</p>
      <label className="block">
        <span className="text-sm text-ink">Co jste udělali{itemId ? ' (klient to uvidí)' : ''}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className={`${field} py-2`} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || !projectId || note.trim().length < 3 || !duration.trim()}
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

function ItemSelect({
  items,
  value,
  onChange,
  disabled,
}: {
  items: { id: string; body: string }[]
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <label className="block min-w-0">
      <span className="text-sm text-ink">Položka</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={`${field} min-h-11 disabled:opacity-60`}>
        <option value="">Bez položky (jen pro výkaz)</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.body.length > 70 ? `${i.body.slice(0, 70)}…` : i.body}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Tlačítko v hlavičce Práce › Proces: zápis práce nebo stopky u libovolné zakázky. */
export function LogWorkButton({
  projects,
  items,
  running,
}: {
  projects: { id: string; name: string }[]
  items: { id: string; body: string; projectId: string }[]
  running: RunningTimer | null
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-navy-700 px-5 text-sm font-semibold text-white hover:bg-navy-800"
      >
        <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
        Zapsat práci
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Zapsat práci</DialogTitle>
            <DialogDescription>Délku vidíte jen vy. Klient u položky uvidí jen vaši větu a den.</DialogDescription>
          </DialogHeader>
          {projects.length === 0 ? (
            <p className="text-sm text-quiet">Zatím tu není otevřená zakázka. Práci zapíšete, až nějakou založíte.</p>
          ) : (
            <AddTimeEntryForm projects={projects} items={items} running={running} onDone={() => setOpen(false)} />
          )}
        </DialogContent>
      </Dialog>
    </>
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
        <Link
          href={`/dashboard/${timer.projectId}?zalozka=proces`}
          className="-my-2 inline-flex min-h-11 min-w-0 max-w-full items-center text-sm text-navy-700 underline-offset-2 hover:underline"
        >
          <span className="truncate">
          {timer.projectName}
            {timer.itemBody ? ` · ${timer.itemBody.length > 60 ? `${timer.itemBody.slice(0, 60)}…` : timer.itemBody}` : ''}
          </span>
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
