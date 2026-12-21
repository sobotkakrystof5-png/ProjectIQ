'use client'

import { useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ClipboardPaste, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import {
  decideAdsRecommendationAction,
  deleteAdsReviewAction,
  pasteAdsReviewAction,
  restoreAdsReviewAction,
  saveAdsAiContextAction,
  undoAdsDecisionAction,
} from '@/app/ads-analysis-actions'
import type { AdsRecStatus } from '@/lib/admin/ads/analysis-format'

/** Ovládání Rozborů reklam (R-206, RK04): podklady pro Claude, vložení rozboru, rozhodnutí se Zpět. */

const FIELD =
  'w-full rounded-chip border border-navy-100 bg-surface px-3 py-2.5 text-sm text-ink focus:border-navy-400 focus:outline-none focus:ring-2 focus:ring-navy-100'

export function CopyAdsContext({ text }: { text: string }) {
  return (
    <Button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          toast.success('Podklady jsou ve schránce.', {
            description: 'Vložte je do Claude Code. Hotový rozbor pak vložte sem tlačítkem Vložit rozbor.',
          })
        } catch {
          toast.error('Schránka teď nejde použít. Zkuste to znovu.')
        }
      }}
    >
      <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
      Zkopírovat podklady pro Claude
    </Button>
  )
}

export function PasteReviewForm({
  accountId,
  from,
  to,
  contextHash,
}: {
  accountId: string
  from: string
  to: string
  contextHash: string | null
}) {
  const router = useRouter()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  const [pending, start] = useTransition()

  if (!open) {
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <ClipboardPaste size={16} strokeWidth={1.5} aria-hidden="true" />
        Vložit rozbor
      </Button>
    )
  }

  const submit = () =>
    start(async () => {
      const r = await pasteAdsReviewAction({ accountId, from, to, contextHash, text })
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      setText('')
      setOpen(false)
      setNotes(r.notes)
      router.refresh()
      toast.success(r.recommendations > 0 ? `Rozbor je uložený, doporučení: ${r.recommendations}` : 'Rozbor je uložený', {
        description: r.notes[0],
        undo: () =>
          start(async () => {
            const u = await deleteAdsReviewAction(r.id)
            if (u.ok) router.refresh()
            else toast.error(u.error)
          }),
      })
    })

  return (
    <form
      className="w-full space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (text.trim()) submit()
      }}
    >
      <label htmlFor={id} className="text-sm font-medium text-ink">
        Rozbor od Claude
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
        maxLength={60_000}
        placeholder="Vložte celou odpověď včetně bloku s doporučeními na konci."
        className={FIELD}
        autoFocus
      />
      {notes.length > 0 && (
        <ul className="space-y-1 text-sm text-quiet">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || !text.trim()}>
          {pending ? 'Ukládám…' : 'Uložit rozbor'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
          Zrušit
        </Button>
      </div>
    </form>
  )
}

export function AiContextForm({ initial }: { initial: string }) {
  const router = useRouter()
  const id = useId()
  const [text, setText] = useState(initial)
  const [pending, start] = useTransition()
  const changed = text !== initial

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const r = await saveAdsAiContextAction(text)
          if (!r.ok) {
            toast.error(r.error)
            return
          }
          router.refresh()
          toast.success('Uloženo. Další podklady pro Claude to už budou obsahovat.')
        })
      }}
    >
      <label htmlFor={id} className="sr-only">
        Co má AI vědět o vašem podnikání
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        maxLength={4000}
        placeholder="Co prodáváte, komu, za kolik, čím se lišíte od konkurence a co v reklamách nechcete."
        className={FIELD}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-num text-xs text-quiet">{text.length} / 4 000 znaků</p>
        <Button type="submit" variant="outline" disabled={pending || !changed}>
          {pending ? 'Ukládám…' : 'Uložit'}
        </Button>
      </div>
    </form>
  )
}

type Action = 'accept' | 'reject' | 'later' | 'done' | 'reopen'

const DONE_TOAST: Record<Action, string> = {
  accept: 'Doporučení je mezi úkoly',
  reject: 'Doporučení je zamítnuté',
  later: 'Doporučení je odložené',
  done: 'Doporučení je hotové',
  reopen: 'Doporučení zase čeká na rozhodnutí',
}

export function RecommendationActions({ id, title, status }: { id: string; title: string; status: AdsRecStatus }) {
  const router = useRouter()
  const reasonId = useId()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [pending, start] = useTransition()

  const decide = (action: Action, why?: string) =>
    start(async () => {
      const r = await decideAdsRecommendationAction({ id, action, reason: why })
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      setRejecting(false)
      setReason('')
      router.refresh()
      toast.success(DONE_TOAST[action], {
        description: title,
        undo: () =>
          start(async () => {
            const u = await undoAdsDecisionAction(r.snapshot)
            if (u.ok) router.refresh()
            else toast.error(u.error)
          }),
      })
    })

  if (rejecting) {
    return (
      <form
        className="w-full space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          decide('reject', reason)
        }}
      >
        <label htmlFor={reasonId} className="text-sm text-ink">
          Proč ne? Příští rozbor to bude vědět.
        </label>
        <input
          id={reasonId}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          placeholder="Třeba: na tohle nemám rozpočet"
          className={`${FIELD} min-h-11`}
          autoFocus
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" disabled={pending}>
            Zamítnout
          </Button>
          <Button type="button" variant="ghost" onClick={() => setRejecting(false)} disabled={pending}>
            Zpět
          </Button>
        </div>
      </form>
    )
  }

  if (status === 'open' || status === 'later') {
    return (
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => decide('accept')} disabled={pending}>
          Udělám to
        </Button>
        {status === 'open' && (
          <Button type="button" variant="ghost" onClick={() => decide('later')} disabled={pending}>
            Později
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => setRejecting(true)} disabled={pending}>
          Zamítnout
        </Button>
      </div>
    )
  }

  if (status === 'accepted') {
    return (
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => decide('done')} disabled={pending}>
          Hotovo
        </Button>
        <Button type="button" variant="ghost" onClick={() => decide('reopen')} disabled={pending}>
          Vrátit mezi návrhy
        </Button>
      </div>
    )
  }

  // Provedené (i poznané z deníku) a zamítnuté jde vrátit mezi návrhy.
  return (
    <Button type="button" variant="ghost" onClick={() => decide('reopen')} disabled={pending}>
      Vrátit mezi návrhy
    </Button>
  )
}

export function DeleteReviewButton({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      type="button"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await deleteAdsReviewAction(id)
          if (!r.ok) {
            toast.error(r.error)
            return
          }
          router.refresh()
          toast.success('Rozbor je smazaný', {
            undo: () =>
              start(async () => {
                const u = await restoreAdsReviewAction(r.snapshot)
                if (u.ok) router.refresh()
                else toast.error(u.error)
              }),
          })
        })
      }
    >
      Smazat
    </Button>
  )
}
