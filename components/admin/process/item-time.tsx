'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, Loader2, Play, Square, Trash2 } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { deleteTimeEntry, discardTimer, startTimer, stopTimer, undoDeleteTimeEntry } from '@/app/work-time-actions'
import {
  dayLabel,
  elapsedMinutes,
  formatClock,
  formatMinutes,
  isForgotten,
  SOURCE_LABEL,
  sumMinutes,
  type RunningTimer,
  type WorkTimeEntry,
} from '@/lib/process/time'

/**
 * Záznam práce u položky Procesu v adminu (KP20, R-162). Stopky Začít / Hotovo,
 * součet a záznamy s délkou. Klient z toho vidí jen větu a den (D-K23).
 */

const primary =
  'inline-flex min-h-11 items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60'
const secondary =
  'inline-flex min-h-11 items-center gap-1.5 rounded-chip border border-navy-100 px-4 text-sm text-ink hover:border-navy-300 disabled:opacity-60'
const field =
  'mt-1 block w-full rounded-box border border-navy-100 bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** Stopky se tikají každou sekundu jen tam, kde běží. */
function useNow(active: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

/** „1:05" z minut — předvyplněná délka při zastavení. */
function hm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/** Hotovo u běžících stopek: věta a (opravitelná) délka. */
export function StopTimerForm({ timer, onDone }: { timer: RunningTimer; onDone?: () => void }) {
  const router = useRouter()
  const now = useNow(true)
  const [note, setNote] = useState('')
  const [duration, setDuration] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const forgotten = isForgotten(timer.startedAt, now)
  const shownDuration = duration ?? hm(elapsedMinutes(timer.startedAt, now))

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          // Bez úpravy délky spočítá server čas od začátku sám.
          const res = await stopTimer(timer.id, { note, duration: duration ?? '' })
          if (!res.success) return setError(res.error ?? 'Nepodařilo se to uložit.')
          setError(null)
          onDone?.()
          toast.success('Uloženo', { description: timer.workItemId ? 'Klient u položky uvidí vaši větu, délku ne.' : 'Jen do výkazu, klient nic nevidí.' })
          router.refresh()
        })
      }}
      className="mt-3 space-y-2"
    >
      {forgotten && (
        <p className="rounded-box bg-signal-bg px-3 py-2 text-sm text-ink">
          Stopky běží přes 4 hodiny. Jestli jste od práce odešli, opravte délku.
        </p>
      )}
      <label className="block">
        <span className="text-sm text-ink">Co jste udělali{timer.workItemId ? ' (klient to uvidí)' : ''}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className={`${field} py-2`} />
      </label>
      <label className="block max-w-40">
        <span className="text-sm text-ink">Délka</span>
        <input
          value={shownDuration}
          onChange={(e) => setDuration(e.target.value)}
          inputMode="numeric"
          maxLength={20}
          aria-describedby={`delka-${timer.id}`}
          className={`${field} min-h-11 font-num`}
        />
      </label>
      <p id={`delka-${timer.id}`} className="text-xs text-quiet">Třeba 1:30, 90 nebo 1,5 h.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending || note.trim().length < 3} className={primary}>
          {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          Uložit práci
        </button>
        <DiscardButton timerId={timer.id} disabled={pending} />
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </form>
  )
}

function DiscardButton({ timerId, disabled }: { timerId: string; disabled: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const res = await discardTimer(timerId)
          if (!res.success) return void toast.error(res.error ?? 'Nepodařilo se to.')
          toast.message('Stopky zahozené', {
            undo: () => void undoDeleteTimeEntry(timerId).then((r) => (r.success ? router.refresh() : toast.error(r.error ?? 'Vrátit to nejde.'))),
          })
          router.refresh()
        })
      }
      className={secondary}
    >
      Zahodit
    </button>
  )
}

/** Hodiny u běžících stopek. */
export function TimerClock({ startedAt }: { startedAt: string }) {
  const now = useNow(true)
  return (
    // Server a prohlížeč vykreslí jinou sekundu; hodiny se hned přepíšou, takže rozdíl nevadí.
    <span suppressHydrationWarning className="font-num text-sm font-semibold text-ink" aria-label={`Běží ${formatMinutes(elapsedMinutes(startedAt, now))}`}>
      {formatClock(startedAt, now)}
    </span>
  )
}

export function ItemTime({
  itemId,
  canStart,
  entries,
  running,
}: {
  itemId: string
  /** Položka je přijatá (accepted, in_progress, review). */
  canStart: boolean
  entries: WorkTimeEntry[]
  running: RunningTimer | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [stopping, setStopping] = useState(false)
  const mine = running?.workItemId === itemId ? running : null
  const total = sumMinutes(entries)
  const done = entries.filter((e) => !(e.source === 'timer' && e.endedAt === null))

  return (
    <div className="mt-3 border-t border-navy-100 pt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {mine ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-sm text-ink">
              <span className="h-2 w-2 rounded-full bg-signal" aria-hidden="true" />
              Pracujete <TimerClock startedAt={mine.startedAt} />
            </span>
            {!stopping && (
              <button type="button" onClick={() => setStopping(true)} className={primary}>
                <Square size={14} strokeWidth={1.75} aria-hidden="true" />
                Hotovo
              </button>
            )}
          </>
        ) : (
          canStart && (
            <button
              type="button"
              disabled={pending}
              title={running ? `Běží stopky u zakázky ${running.projectName}` : undefined}
              onClick={() =>
                start(async () => {
                  const res = await startTimer(itemId)
                  if (!res.success) return void toast.error(res.error ?? 'Stopky se nespustily.')
                  router.refresh()
                })
              }
              className={secondary}
            >
              {pending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} strokeWidth={1.75} aria-hidden="true" />}
              Začít
            </button>
          )
        )}
        <span className="text-xs text-quiet">
          {total > 0 ? `Odpracováno ${formatMinutes(total)}` : done.length > 0 ? 'Bez změřené délky' : 'Zatím bez záznamu práce'}
          {done.length > 0 ? ` · ${done.length} ${done.length === 1 ? 'záznam' : done.length < 5 ? 'záznamy' : 'záznamů'}` : ''}
        </span>
        <CopyId itemId={itemId} />
      </div>

      {mine && stopping && <StopTimerForm timer={mine} onDone={() => setStopping(false)} />}

      {done.length > 0 && (
        <details className="mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-navy-700">Záznamy práce</summary>
          <EntryList entries={done} />
        </details>
      )}
    </div>
  )
}

/** Záznamy práce s délkou a Smazat (se Zpět). */
export function EntryList({ entries }: { entries: WorkTimeEntry[] }) {
  return (
    <ul className="mt-1 divide-y divide-navy-100">
      {entries.map((e) => (
        <EntryRow key={e.id} entry={e} />
      ))}
    </ul>
  )
}

function EntryRow({ entry }: { entry: WorkTimeEntry }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <li className="flex items-start gap-3 py-2 text-sm">
      <span className="w-12 shrink-0 pt-0.5 font-num text-xs text-quiet">{dayLabel(entry.day)}</span>
      <span className="min-w-0 flex-1 break-words text-ink">
        {entry.note}
        <span className="block text-xs text-quiet">
          {entry.minutes === null ? 'bez délky' : formatMinutes(entry.minutes)} · {SOURCE_LABEL[entry.source]}
        </span>
      </span>
      <button
        type="button"
        disabled={pending}
        aria-label="Smazat záznam"
        onClick={() =>
          start(async () => {
            const res = await deleteTimeEntry(entry.id)
            if (!res.success) return void toast.error(res.error ?? 'Smazat se nepovedlo.')
            toast.message('Záznam smazaný', {
              undo: () => void undoDeleteTimeEntry(entry.id).then((r) => (r.success ? router.refresh() : toast.error(r.error ?? 'Vrátit to nejde.'))),
            })
            router.refresh()
          })
        }
        className="-my-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-chip text-quiet hover:bg-navy-50 hover:text-ink disabled:opacity-60"
      >
        <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </li>
  )
}

/** Číslo položky pro hlášení z Claude Code (`--polozka`). */
function CopyId({ itemId }: { itemId: string }) {
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(itemId).then(
          () => toast.success('Zkopírováno', { description: 'Do hlášení z Claude Code jako --polozka.' }),
          () => toast.error('Zkopírovat se nepovedlo'),
        )
      }
      className="-my-2 inline-flex min-h-11 items-center gap-1 text-xs text-quiet hover:text-ink"
    >
      <Copy size={12} strokeWidth={1.5} aria-hidden="true" />
      Číslo pro Claude Code
    </button>
  )
}

/** Samotné Začít (obrazovka Práce › Proces). `strong` = hlavní akce karty. */
export function StartTimerButton({ itemId, otherRunning, strong = false }: { itemId: string; otherRunning: boolean; strong?: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      title={otherRunning ? 'Už běží jiné stopky' : undefined}
      onClick={() =>
        start(async () => {
          const res = await startTimer(itemId)
          if (!res.success) return void toast.error(res.error ?? 'Stopky se nespustily.')
          router.refresh()
        })
      }
      className={
        strong
          ? primary
          : 'inline-flex min-h-11 items-center gap-1.5 rounded-chip px-3 text-sm text-navy-700 hover:bg-navy-50 disabled:opacity-60'
      }
    >
      {pending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} strokeWidth={1.75} aria-hidden="true" />}
      Začít
    </button>
  )
}
