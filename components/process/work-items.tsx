'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Loader2, MessageSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  ADMIN_ACTION_LABEL,
  adminNextStatuses,
  adminOnTurn,
  clientOnTurn,
  eventActor,
  eventLabel,
  groupItems,
  isAgreement,
  needsReason,
  shortDay,
  statusLabel,
  type WorkItem,
  type WorkItemSide,
  type WorkItemStatus,
} from '@/lib/process/model'
import { dayLabel } from '@/lib/process/time'
import { PinCrop, type PinPreview } from '@/components/process/pin-crop'

/**
 * Položky Procesu (KP19, R-162) — stejné pro klientský prostor i detail
 * zakázky v adminu. Po skupinách podle stavu, u každé text (neměnný snímek
 * zprávy), kdo ji navrhl a potvrdil, časová osa a tlačítka toho, kdo je na
 * tahu. Text klienta je jen text.
 */

type Result = { success: boolean; error?: string }

export type WorkItemsProps = {
  viewer: WorkItemSide
  items: WorkItem[]
  /** U víc zakázek naráz ukázat název zakázky. */
  showProject?: boolean
  /** Odkaz na zprávu, ze které položka vznikla: `${chatHref}/${projectId}`. */
  chatHref?: string
  onConfirm?: (itemId: string) => Promise<Result>
  onReview?: (itemId: string, raw: { decision: 'ok' | 'changes'; note: string }) => Promise<Result>
  onSetStatus?: (itemId: string, raw: { status: WorkItemStatus; reason: string }) => Promise<Result>
  /** Admin: pod položkou stopky a záznamy práce (KP20), vykreslené na serveru. */
  itemExtras?: Record<string, React.ReactNode>
  /** Komentáře do obrázku (KP24): výřez se špendlíkem podle id položky. */
  pins?: Record<string, PinPreview>
  empty: React.ReactNode
}

export function WorkItems(props: WorkItemsProps) {
  const groups = groupItems(props.items)
  if (groups.length === 0) return <div className="rounded-box border border-navy-100 bg-surface p-5 text-sm text-quiet">{props.empty}</div>
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`proces-${g.key}`}>
          <h2 id={`proces-${g.key}`} className="mb-2 text-sm font-semibold text-ink">
            {g.title} <span className="font-normal text-quiet">· {g.items.length}</span>
          </h2>
          <ul className="space-y-3">
            {g.items.map((item) => (
              <WorkItemCard key={item.id} item={item} {...props} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function WorkItemCard({ item, viewer, showProject, chatHref, onConfirm, onReview, onSetStatus, itemExtras, pins }: WorkItemsProps & { item: WorkItem }) {
  const turn = viewer === 'client' ? clientOnTurn(item) !== null : adminOnTurn(item)
  const proposer = item.proposedBy === viewer ? 'vy' : item.proposedBy === 'admin' ? 'Kryštof' : item.proposedByName ?? 'klient'
  const confirmer =
    item.confirmedBy === null ? null : item.confirmedBy === viewer ? 'vy' : item.confirmedBy === 'admin' ? 'Kryštof' : item.confirmedByName ?? 'klient'

  return (
    <li className={cn('rounded-box border bg-surface p-4', turn ? 'border-signal-line' : 'border-navy-100')}>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex min-h-7 items-center rounded-full px-2.5 text-xs font-semibold',
            turn ? 'bg-signal text-signal-ink' : item.status === 'done' ? 'bg-navy-700 text-white' : 'bg-navy-50 text-ink',
          )}
        >
          {statusLabel(item, viewer)}
        </span>
        {isAgreement(item) && <span className="text-xs text-quiet">Dohodnuto</span>}
        {showProject && <span className="min-w-0 truncate text-xs text-quiet">· {item.projectName}</span>}
      </div>

      <p className="mt-2 whitespace-pre-line break-words text-sm text-ink">{item.body}</p>
      {pins?.[item.id] && <PinCrop pin={pins[item.id]} label={viewer === 'client' ? 'Místo v obrázku, ke kterému jste psali' : undefined} />}
      {item.reason && (item.status === 'postponed' || item.status === 'declined') && (
        <p className="mt-1 text-sm text-quiet">Důvod: {item.reason}</p>
      )}

      <p className="mt-2 text-xs text-quiet">
        Navrženo {shortDay(item.proposedAt)} ({proposer})
        {confirmer && item.confirmedAt ? ` · potvrzeno ${shortDay(item.confirmedAt)} (${confirmer})` : ''}
        {item.sourceMessageId && chatHref && (
          <>
            {' · '}
            <Link href={`${chatHref}/${item.projectId}`} className="-my-3.5 inline-flex min-h-11 items-center gap-1 underline-offset-2 hover:underline">
              <MessageSquare size={12} strokeWidth={1.5} aria-hidden="true" />
              ze zprávy
            </Link>
          </>
        )}
      </p>

      {item.events.length > 1 && (
        <ol className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-xs text-quiet" aria-label="Průběh">
          {item.events.map((e, i) => (
            <li key={e.id} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true">·</span>}
              <span>
                {shortDay(e.createdAt)} {eventLabel(e)}
                {e.kind === 'review_changes' && e.note ? `: „${e.note}"` : ''}
                {viewer === 'admin' && e.actor === 'client' && e.kind !== 'created' ? ` (${eventActor(e, viewer)})` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}

      {item.notes && item.notes.length > 0 && (
        <div className="mt-3 border-t border-navy-100 pt-3">
          <p className="text-xs font-semibold text-ink">Co se udělalo</p>
          <ul className="mt-1 space-y-1">
            {item.notes.map((n) => (
              <li key={n.id} className="flex gap-2 text-sm text-ink">
                <span className="shrink-0 pt-0.5 font-num text-xs text-quiet">{dayLabel(n.day)}</span>
                <span className="min-w-0 whitespace-pre-line break-words">{n.note}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {itemExtras?.[item.id]}

      {viewer === 'client' && clientOnTurn(item) === 'confirm' && onConfirm && <ConfirmButton itemId={item.id} onConfirm={onConfirm} />}
      {viewer === 'client' && clientOnTurn(item) === 'review' && onReview && <ReviewButtons itemId={item.id} onReview={onReview} />}
      {viewer === 'admin' && onSetStatus && <AdminControls item={item} onSetStatus={onSetStatus} />}
    </li>
  )
}

const primary =
  'inline-flex min-h-11 items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60'
const secondary =
  'inline-flex min-h-11 items-center rounded-chip border border-navy-100 px-4 text-sm text-ink hover:border-navy-300 disabled:opacity-60'

function useAction() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<Result>, done?: () => void) =>
    start(async () => {
      const res = await fn()
      if (!res.success) setError(res.error ?? 'Nepodařilo se to uložit.')
      else {
        setError(null)
        done?.()
        router.refresh()
      }
    })
  return { pending, error, run }
}

function ConfirmButton({ itemId, onConfirm }: { itemId: string; onConfirm: NonNullable<WorkItemsProps['onConfirm']> }) {
  const { pending, error, run } = useAction()
  return (
    <div className="mt-3">
      <button type="button" disabled={pending} onClick={() => run(() => onConfirm(itemId))} className={primary}>
        {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
        Ano, chci
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  )
}

function ReviewButtons({ itemId, onReview }: { itemId: string; onReview: NonNullable<WorkItemsProps['onReview']> }) {
  const { pending, error, run } = useAction()
  const [mode, setMode] = useState<'idle' | 'changes'>('idle')
  const [note, setNote] = useState('')
  return (
    <div className="mt-3 space-y-2">
      {mode === 'changes' && (
        <label className="block">
          <span className="text-sm text-ink">Co ještě upravit?</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
            className="mt-1 block w-full rounded-box border border-navy-100 bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {mode === 'idle' ? (
          <>
            <button type="button" disabled={pending} onClick={() => run(() => onReview(itemId, { decision: 'ok', note: '' }))} className={primary}>
              {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              Sedí
            </button>
            <button type="button" disabled={pending} onClick={() => setMode('changes')} className={secondary}>
              Ještě upravit
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => onReview(itemId, { decision: 'changes', note }), () => setMode('idle'))}
              className={primary}
            >
              {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              Poslat
            </button>
            <button type="button" disabled={pending} onClick={() => setMode('idle')} className={secondary}>
              Zpět
            </button>
          </>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  )
}

function AdminControls({ item, onSetStatus }: { item: WorkItem; onSetStatus: NonNullable<WorkItemsProps['onSetStatus']> }) {
  const { pending, error, run } = useAction()
  const [asking, setAsking] = useState<WorkItemStatus | null>(null)
  const [reason, setReason] = useState('')
  const next = adminNextStatuses(item)
  if (next.length === 0) return null
  return (
    <div className="mt-3 space-y-2">
      {asking ? (
        <>
          <label className="block">
            <span className="text-sm text-ink">{asking === 'postponed' ? 'Proč odložit?' : 'Proč to nebude?'} (klient důvod uvidí)</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              className="mt-1 block min-h-11 w-full rounded-box border border-navy-100 bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => onSetStatus(item.id, { status: asking, reason }), () => { setAsking(null); setReason('') })}
              className={primary}
            >
              {pending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
              {ADMIN_ACTION_LABEL[asking]}
            </button>
            <button type="button" disabled={pending} onClick={() => setAsking(null)} className={secondary}>
              Zpět
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {next.map((s) => (
            <button
              key={s}
              type="button"
              disabled={pending}
              onClick={() => (needsReason(s) ? setAsking(s) : run(() => onSetStatus(item.id, { status: s, reason: '' })))}
              className={s === next[0] && !needsReason(s) ? primary : secondary}
            >
              {ADMIN_ACTION_LABEL[s]}
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  )
}
