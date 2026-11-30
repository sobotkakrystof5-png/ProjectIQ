'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Loader2, MessageSquarePlus } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { clientMediaUrl, KIND_LABELS, splitGallery, type MediaItem } from '@/lib/project-media/model'
import { pinFromClick, type ImagePin } from '@/lib/project-documents/model'
import { PinnedImage } from '@/components/project-media/pinned-image'
import { commentOnImage } from '@/app/klient/proces/actions'

/**
 * Galerie zakázky v prostoru klienta (KP23, R-162): návrhy a hotové obrázky
 * s lupou a posuvník Před / Po, když existuje „Před" i „Hotové". Obrázky
 * vydává naše routa po kontrole členství (CSP `img-src 'self'` se nemění).
 */

function Thumb({ item, comments, onOpen }: { item: MediaItem; comments: number; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="group block w-full text-left"
        aria-label={`Zvětšit: ${item.caption ?? KIND_LABELS[item.kind]}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={clientMediaUrl(item.id)}
          alt={item.caption ?? KIND_LABELS[item.kind]}
          width={item.width ?? undefined}
          height={item.height ?? undefined}
          loading="lazy"
          className="aspect-[4/3] w-full rounded-box border border-navy-100 object-cover transition-colors group-hover:border-navy-300"
        />
        <span className="mt-1 flex items-start justify-between gap-2 text-sm">
          <span className="min-w-0 break-words text-ink">{item.caption ?? KIND_LABELS[item.kind]}</span>
          <span className="shrink-0 rounded-full bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-700">
            {KIND_LABELS[item.kind]}
            {comments > 0 ? ` · ${comments} ${comments === 1 ? 'komentář' : comments < 5 ? 'komentáře' : 'komentářů'}` : ''}
          </span>
        </span>
      </button>
    </li>
  )
}

/** Posuvník Před / Po: dva obrázky přes sebe, tažením se odkrývá „Před". */
function BeforeAfter({ before, after }: { before: MediaItem; after: MediaItem }) {
  const [pos, setPos] = useState(50)
  const ratio = after.width && after.height ? `${after.width} / ${after.height}` : '4 / 3'
  return (
    <li className="rounded-box border border-navy-100 bg-surface p-3">
      <div className="relative overflow-hidden rounded-chip" style={{ aspectRatio: ratio }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={clientMediaUrl(after.id)} alt={after.caption ?? 'Po'} className="absolute inset-0 h-full w-full object-cover" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={clientMediaUrl(before.id)}
          alt={before.caption ?? 'Před'}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
        />
        <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-surface shadow" style={{ left: `${pos}%` }} />
        <span className="absolute left-2 top-2 rounded-full bg-navy-900/80 px-2.5 py-0.5 text-xs font-semibold text-white">Před</span>
        <span className="absolute right-2 top-2 rounded-full bg-navy-900/80 px-2.5 py-0.5 text-xs font-semibold text-white">Po</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={pos}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label="Posuvník mezi stavem Před a Po"
        className="mt-3 h-11 w-full cursor-ew-resize accent-navy-700"
      />
      {(before.caption || after.caption) && <p className="text-sm text-quiet">{after.caption ?? before.caption}</p>}
    </li>
  )
}

export function Gallery({ items, pins = [] }: { items: MediaItem[]; pins?: ImagePin[] }) {
  const [open, setOpen] = useState<MediaItem | null>(null)
  const { pairs, rest } = splitGallery(items)
  if (pairs.length === 0 && rest.length === 0) return null
  return (
    <section className="mt-5 rounded-box border border-navy-100 bg-surface p-5" aria-labelledby="galerie">
      <h2 id="galerie" className="mb-1 text-base font-semibold text-ink">Návrhy a obrázky</h2>
      {rest.some((i) => i.kind === 'navrh' || i.kind === 'hotove') && (
        <p className="mb-3 text-sm text-quiet">Chcete něco změnit? Otevřete obrázek a klikněte na místo, kterého se to týká.</p>
      )}
      {pairs.length > 0 && (
        <ul className={`mb-4 grid gap-4 ${pairs.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {pairs.map((p) => (
            <BeforeAfter key={p.after.id} before={p.before} after={p.after} />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {rest.map((item) => (
            <Thumb key={item.id} item={item} comments={pins.filter((p) => p.mediaId === item.id).length} onOpen={() => setOpen(item)} />
          ))}
        </ul>
      )}

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[95dvh] max-w-4xl overflow-y-auto">
          <DialogTitle className="pr-10">{open?.caption ?? (open ? KIND_LABELS[open.kind] : '')}</DialogTitle>
          <DialogDescription className="sr-only">Zvětšený obrázek zakázky. Kliknutím do obrázku napíšete, co v tom místě změnit.</DialogDescription>
          {open && <ImageWithComments key={open.id} item={open} pins={pins.filter((p) => p.mediaId === open.id)} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}

/** Lupa s komentářem do obrázku (KP24, N5): klik do návrhu, text, položka v Procesu. */
function ImageWithComments({ item, pins }: { item: MediaItem; pins: ImagePin[] }) {
  const router = useRouter()
  const commentable = item.kind === 'navrh' || item.kind === 'hotove'
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null)
  const [body, setBody] = useState('')
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const alt = item.caption ?? KIND_LABELS[item.kind]

  const marks = [
    ...pins.map((p, i) => ({ key: p.workItemId, x: p.x, y: p.y, title: `Váš komentář ${i + 1}` })),
    ...(draft ? [{ key: 'draft', x: draft.x, y: draft.y, title: 'Nový komentář', draft: true }] : []),
  ]

  function place(e: React.MouseEvent<HTMLButtonElement>) {
    const point = pinFromClick(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect())
    if (point) {
      setDraft(point)
      setMessage(null)
    }
  }

  /** Klávesnice: šipky posouvají špendlík po 5 %, Enter ho položí doprostřed. */
  function keys(e: React.KeyboardEvent<HTMLButtonElement>) {
    const step = 0.05
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const d = move[e.key]
    if (!d) return
    e.preventDefault()
    setDraft((cur) => {
      const base = cur ?? { x: 0.5, y: 0.5 }
      const clamp = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000))
      return { x: clamp(base.x + d[0]), y: clamp(base.y + d[1]) }
    })
  }

  function send(e: React.FormEvent) {
    e.preventDefault()
    if (!draft) return setMessage({ tone: 'error', text: 'Nejdřív klikněte do obrázku na místo, kterého se to týká.' })
    if (body.trim().length < 3) return setMessage({ tone: 'error', text: 'Napište prosím, co změnit.' })
    startTransition(async () => {
      const res = await commentOnImage({ mediaId: item.id, x: draft.x, y: draft.y, body })
      if (!res.success) return setMessage({ tone: 'error', text: res.error ?? 'Nepodařilo se to odeslat.' })
      setDraft(null)
      setBody('')
      setMessage({ tone: 'ok', text: 'Komentář je v Procesu. Kryštof ho uvidí přímo v obrázku.' })
      router.refresh()
    })
  }

  if (!commentable) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={clientMediaUrl(item.id)} alt={alt} width={item.width ?? undefined} height={item.height ?? undefined} className="h-auto max-h-[75dvh] w-full rounded-chip object-contain" />
    )
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={place}
        onKeyDown={keys}
        className="block w-full cursor-crosshair rounded-chip focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-700"
        aria-label="Kliknutím vyberete místo v obrázku. Šipkami ho posunete."
      >
        <PinnedImage src={clientMediaUrl(item.id)} alt={alt} width={item.width} height={item.height} pins={marks} imgClassName="rounded-chip" />
      </button>
      <form onSubmit={send} className="space-y-2">
        <label htmlFor={`komentar-${item.id}`} className="block text-sm font-medium text-ink">
          {draft ? 'Co v tomhle místě změnit?' : 'Klikněte do obrázku na místo, kterého se to týká'}
        </label>
        <textarea
          id={`komentar-${item.id}`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={2000}
          rows={2}
          placeholder="Třeba „tohle menší“ nebo „jinou fotku“"
          className="w-full resize-none rounded-chip border border-navy-100 bg-surface px-3 py-2 text-sm text-ink placeholder:text-quiet focus:outline-none focus:ring-2 focus:ring-navy-700"
          disabled={pending}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending || !draft}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
          >
            {pending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <MessageSquarePlus size={16} strokeWidth={1.5} aria-hidden="true" />}
            Poslat komentář
          </button>
          {draft && !pending && (
            <button type="button" onClick={() => setDraft(null)} className="inline-flex min-h-[44px] items-center px-2 text-sm text-quiet hover:text-ink">
              Zrušit
            </button>
          )}
          {pins.length > 0 && (
            <Link href={`/klient/proces?zakazka=${item.projectId}`} className="inline-flex min-h-[44px] items-center text-sm font-medium text-navy-700 hover:underline">
              Vaše komentáře v Procesu ({pins.length})
            </Link>
          )}
        </div>
        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'text-sm text-danger' : 'text-sm text-ink'}>
            {message.text}
          </p>
        )}
      </form>
    </div>
  )
}
