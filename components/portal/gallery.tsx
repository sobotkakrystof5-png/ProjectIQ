'use client'

import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { clientMediaUrl, KIND_LABELS, splitGallery, type MediaItem } from '@/lib/project-media/model'

/**
 * Galerie zakázky v prostoru klienta (KP23, R-162): návrhy a hotové obrázky
 * s lupou a posuvník Před / Po, když existuje „Před" i „Hotové". Obrázky
 * vydává naše routa po kontrole členství (CSP `img-src 'self'` se nemění).
 */

function Thumb({ item, onOpen }: { item: MediaItem; onOpen: () => void }) {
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
          <span className="shrink-0 rounded-full bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-700">{KIND_LABELS[item.kind]}</span>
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

export function Gallery({ items }: { items: MediaItem[] }) {
  const [open, setOpen] = useState<MediaItem | null>(null)
  const { pairs, rest } = splitGallery(items)
  if (pairs.length === 0 && rest.length === 0) return null
  return (
    <section className="mt-5 rounded-box border border-navy-100 bg-surface p-5" aria-labelledby="galerie">
      <h2 id="galerie" className="mb-3 text-base font-semibold text-ink">Návrhy a obrázky</h2>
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
            <Thumb key={item.id} item={item} onOpen={() => setOpen(item)} />
          ))}
        </ul>
      )}

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-4xl">
          <DialogTitle className="pr-10">{open?.caption ?? (open ? KIND_LABELS[open.kind] : '')}</DialogTitle>
          <DialogDescription className="sr-only">Zvětšený obrázek zakázky.</DialogDescription>
          {open && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={clientMediaUrl(open.id)}
              alt={open.caption ?? KIND_LABELS[open.kind]}
              width={open.width ?? undefined}
              height={open.height ?? undefined}
              className="h-auto max-h-[75dvh] w-full rounded-chip object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
