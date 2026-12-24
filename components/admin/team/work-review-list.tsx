'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, Paperclip } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { approveTeamWorkAction, returnTeamWorkAction, undoTeamWorkAction } from '@/app/team-actions'
import type { WorkReview } from '@/lib/admin/team/work'
import { formatMinutes } from '@/lib/process/time'
import { cn } from '@/lib/utils'

/**
 * Hotová práce ke schválení (R-214, TM05, D-T3): položky Procesu, které člověk
 * z týmu poslal klientovi. „Schválit a poslat" je ukáže klientovi na Ke
 * kontrole, „Vrátit" je nechá rozpracované s poznámkou. Zpět v toastu.
 */

const WHEN = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' })

export function WorkReviewList({ reviews, showProject = true }: { reviews: WorkReview[]; showProject?: boolean }) {
  if (reviews.length === 0) return null
  return (
    <ul className="flex flex-col gap-3">
      {reviews.map((r) => (
        <WorkReviewRow key={r.itemId} review={r} showProject={showProject} />
      ))}
    </ul>
  )
}

function WorkReviewRow({ review: r, showProject }: { review: WorkReview; showProject: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [returning, setReturning] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const act = (kind: 'approve' | 'return') =>
    startTransition(async () => {
      setError(null)
      const res = kind === 'approve' ? await approveTeamWorkAction(r.itemId) : await returnTeamWorkAction(r.itemId, note)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setReturning(false)
      setNote('')
      router.refresh()
      toast.success(kind === 'approve' ? 'Posláno klientovi' : `Vráceno, ${r.memberName} uvidí poznámku`, {
        description: kind === 'approve' ? 'Klient potvrdí, jestli to sedí.' : undefined,
        duration: 10_000,
        undo: async () => {
          const back = await undoTeamWorkAction(r.itemId, kind, res.snapshot)
          if (!back.ok) toast.error(back.error)
          router.refresh()
        },
      })
    })

  const l = r.log
  return (
    <li className="rounded-chip border border-navy-100 bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 font-medium text-ink">{r.body}</p>
        <span className="shrink-0 font-num text-xs text-quiet">{WHEN.format(new Date(r.requestedAt))}</span>
      </div>
      <p className="mt-1 text-sm text-quiet">
        {r.memberName}
        {showProject && (
          <>
            {' · '}
            <Link href={`/dashboard/${r.projectId}?tab=proces`} className="text-navy-700 underline underline-offset-2">
              {r.projectName}
            </Link>
          </>
        )}
      </p>
      {l && (
        <div className="mt-2 rounded-chip bg-navy-50/60 p-3 text-sm">
          <p className="text-ink">{l.what}</p>
          {l.how && <p className="mt-1 whitespace-pre-line text-quiet">{l.how}</p>}
          <p className="mt-1 text-xs text-quiet">
            {[l.place, l.minutes ? formatMinutes(l.minutes) : null].filter(Boolean).join(' · ')}
          </p>
          {(l.link || l.files.length > 0) && (
            <div className="mt-1 flex flex-wrap gap-x-3">
              {l.link && (
                <a
                  href={l.link}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex min-h-11 items-center gap-1.5 text-navy-700 underline underline-offset-2"
                >
                  <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                  Otevřít na webu
                </a>
              )}
              {l.files.map((f) => (
                <a
                  key={f.id}
                  href={`/api/tym-prace/soubory/${f.id}`}
                  className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-navy-700 underline underline-offset-2"
                >
                  <Paperclip size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span className="truncate">{f.filename}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {!returning ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={pending} onClick={() => act('approve')}>
            Schválit a poslat klientovi
          </Button>
          <Button variant="outline" disabled={pending} onClick={() => setReturning(true)}>
            Vrátit
          </Button>
        </div>
      ) : (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            act('return')
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Co upravit
            <textarea
              className={cn(inputClass, 'h-auto min-h-20 py-2.5 leading-relaxed')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              required
              autoFocus
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending || note.trim().length < 3}>
              Vrátit s poznámkou
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setReturning(false)}>
              Zpět
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  )
}
