'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Loader2, MoreHorizontal } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'
import { setWorkItemStatus } from '@/app/process-actions'
import { ADMIN_ACTION_LABEL, adminNextStatuses, needsReason, type WorkItemStatus } from '@/lib/process/model'
import { agoLabel, LONG_WAIT_DAYS, waitLabel, type BoardColumnKey, type BoardEntry } from '@/lib/process/board'
import { formatMinutes, type RunningTimer } from '@/lib/process/time'
import { StartTimerButton } from './item-time'

/**
 * Karta položky na tabuli Práce › Proces (KP20, R-162). Hlavní krok jde
 * udělat přímo tady (Přijmout, Začít, Poslat ke kontrole), méně časté
 * (Odložit, Nebude, Vrátit do práce) jsou pod „Další". Co smí admin,
 * hlídá `adminNextStatuses` i databáze (migrace 150).
 */

const primary =
  'inline-flex min-h-11 items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60'
const secondary =
  'inline-flex min-h-11 items-center gap-1.5 rounded-chip border border-navy-100 bg-surface px-4 text-sm text-ink hover:border-navy-300 disabled:opacity-60'

const DONE_TOAST: Partial<Record<WorkItemStatus, [string, string | undefined]>> = {
  accepted: ['Přijato', 'Klient to uvidí v Procesu.'],
  in_progress: ['Pracujete na tom', undefined],
  review: ['Posláno ke kontrole', 'Klient potvrdí tlačítkem Sedí.'],
  postponed: ['Odloženo', 'Klient uvidí i důvod.'],
  declined: ['Nebude', 'Klient uvidí i důvod.'],
}

type Place = BoardColumnKey | 'on_me'

function actionLabel(status: WorkItemStatus, from: WorkItemStatus): string {
  if (status === 'in_progress' && from === 'review') return 'Vrátit do práce'
  if (status === 'in_progress' && from === 'accepted') return 'Pracuji na tom bez stopek'
  return ADMIN_ACTION_LABEL[status]
}

function meta(item: BoardEntry, place: Place, days: number, runningHere: boolean): React.ReactNode {
  const worked = item.minutes > 0 ? ` · ${formatMinutes(item.minutes)}` : ''
  switch (place) {
    case 'on_me':
      return (
        <>
          Čeká na vás <span className={cn(days >= LONG_WAIT_DAYS && 'font-semibold text-ink')}>{waitLabel(days)}</span>
        </>
      )
    case 'accepted':
      return `Přijato ${agoLabel(days)}${worked}`
    case 'in_progress':
      if (runningHere) {
        return (
          <span className="inline-flex items-center gap-1.5 text-ink">
            <span className="h-2 w-2 rounded-full bg-signal" aria-hidden="true" />
            Stopky běží{worked}
          </span>
        )
      }
      return item.minutes > 0 ? `Odpracováno ${formatMinutes(item.minutes)}` : 'Bez záznamu práce'
    case 'with_client':
      return item.status === 'review' ? `Ke kontrole ${agoLabel(days)}` : `Navrženo ${agoLabel(days)}, čeká na potvrzení`
    case 'done':
      return `Hotovo ${agoLabel(days)}${worked}`
  }
}

export function BoardItemCard({
  item,
  place,
  days,
  running,
  showClient,
}: {
  item: BoardEntry
  place: Place
  /** Kolik dní je položka ve stavu (spočítané na serveru, ať se neliší po načtení). */
  days: number
  running: RunningTimer | null
  showClient: boolean
}) {
  const router = useRouter()
  const reasonId = useId()
  const [pending, start] = useTransition()
  const [more, setMore] = useState(false)
  const [asking, setAsking] = useState<WorkItemStatus | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const runningHere = running?.workItemId === item.id
  const next = adminNextStatuses(item)

  const set = (status: WorkItemStatus, why = '') =>
    start(async () => {
      const res = await setWorkItemStatus(item.id, { status, reason: why })
      if (!res.success) return setError(res.error ?? 'Nepodařilo se to uložit.')
      setError(null)
      setAsking(null)
      setReason('')
      setMore(false)
      const [title, description] = DONE_TOAST[status] ?? ['Uloženo', undefined]
      toast.success(title, { description })
      router.refresh()
    })
  const choose = (status: WorkItemStatus) => (needsReason(status) ? setAsking(status) : set(status))

  // Hlavní krok podle místa na tabuli; zbytek pod „Další".
  const main: WorkItemStatus | null = place === 'on_me' ? 'accepted' : place === 'in_progress' && next.includes('review') ? 'review' : null
  const rest = next.filter((s) => s !== main)
  const showStart = (place === 'accepted' || place === 'in_progress') && !runningHere
  // Přijmout požadavek klienta: všechno na očích, je to jediná věc, která tu čeká na Kryštofa.
  const inline = place === 'on_me'
  // Řádek s tlačítky jen když je co ukázat; samotné „…" se vejde k větě o stavu.
  const hasRow = Boolean(main) || showStart || (inline && rest.length > 0)
  const moreButton =
    !inline && rest.length > 0 ? (
      <button
        type="button"
        aria-expanded={more}
        aria-label="Další možnosti"
        title="Další možnosti"
        onClick={() => setMore((v) => !v)}
        className={cn(
          'ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-chip text-quiet hover:bg-navy-50 hover:text-ink',
          !hasRow && '-my-3',
        )}
      >
        <MoreHorizontal size={18} strokeWidth={1.5} aria-hidden="true" />
      </button>
    ) : null

  return (
    <li
      className={cn(
        'rounded-box border bg-surface p-3',
        place === 'on_me' ? 'border-dashed border-signal-line bg-signal-bg' : 'border-navy-100',
        place === 'done' && 'bg-transparent',
      )}
    >
      <Link
        href={`/dashboard/${item.projectId}?zalozka=proces`}
        className="block min-h-11 rounded-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="block truncate text-xs text-quiet">
          {item.projectName}
          {showClient && !item.projectName.toLocaleLowerCase('cs').includes(item.clientName.toLocaleLowerCase('cs')) ? ` · ${item.clientName}` : ''}
        </span>
        <span className={cn('mt-1 line-clamp-3 block break-words text-sm', place === 'done' ? 'text-quiet' : 'text-ink')}>{item.body}</span>
      </Link>
      <div className="mt-2 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-xs text-quiet">{meta(item, place, days, runningHere)}</p>
        {!asking && !hasRow && moreButton}
      </div>

      {asking ? (
        <div className="mt-3 space-y-2">
          <label className="block" htmlFor={reasonId}>
            <span className="text-sm text-ink">{asking === 'postponed' ? 'Proč odložit?' : 'Proč to nebude?'} Klient důvod uvidí.</span>
          </label>
          <input
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            autoFocus
            className="block min-h-11 w-full rounded-box border border-navy-100 bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending || reason.trim().length < 3} onClick={() => set(asking, reason)} className={primary}>
              {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              {ADMIN_ACTION_LABEL[asking]}
            </button>
            <button type="button" disabled={pending} onClick={() => setAsking(null)} className={secondary}>
              Zpět
            </button>
          </div>
        </div>
      ) : (
        hasRow && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {main && (
              <button type="button" disabled={pending} onClick={() => set(main)} className={primary}>
                {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                {ADMIN_ACTION_LABEL[main]}
              </button>
            )}
            {showStart && <StartTimerButton itemId={item.id} otherRunning={running !== null} strong={place === 'accepted'} />}
            {inline
              ? rest.map((s) => (
                  <button key={s} type="button" disabled={pending} onClick={() => choose(s)} className={secondary}>
                    {actionLabel(s, item.status)}
                  </button>
                ))
              : moreButton}
          </div>
        )
      )}

      {!inline && more && !asking && (
        <div className="mt-2 flex flex-wrap gap-2 border-t border-navy-100 pt-2">
          {rest.map((s) => (
            <button key={s} type="button" disabled={pending} onClick={() => choose(s)} className={secondary}>
              {actionLabel(s, item.status)}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}
    </li>
  )
}
