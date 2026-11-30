'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Camera, Eye, EyeOff, ImagePlus, Trash2 } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import {
  deleteMediaAction,
  moveMediaAction,
  setSnapshotAutoAction,
  takeLiveSnapshot,
  updateMediaAction,
} from '@/app/project-media-actions'
import { adminMediaUrl, GALLERY_KINDS, KIND_LABELS, MEDIA_MAX_BYTES, type GalleryKind } from '@/lib/project-media/model'
import { safeHttpUrl } from '@/lib/security/html'
import type { AdminMedia, AdminMediaState } from '@/lib/admin/project-media'
import type { AdminPin } from '@/lib/admin/project-documents'
import { PinnedImage } from '@/components/project-media/pinned-image'

/**
 * Karta Obrázky u zakázky (KP23, R-162, D-K24): vyfotit živou verzi, nahrát
 * návrhy a hotové obrázky, popisek, pořadí, skrýt před klientem. Plochy ≥ 44 px.
 */

const btn =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-chip border border-navy-100 px-3 text-sm font-medium text-ink hover:bg-navy-50 disabled:opacity-50'
const btnPrimary =
  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50'
const field = 'min-h-[44px] rounded-chip border border-navy-100 bg-surface px-3 text-sm text-ink'

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Prague' }).format(new Date(iso))

function newest(items: AdminMedia[], kind: AdminMedia['kind']): AdminMedia | null {
  return items.filter((i) => i.kind === kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
}

export function MediaPanel({ projectId, state, pins = [] }: { projectId: string; state: AdminMediaState; pins?: AdminPin[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [busy, setBusy] = useState<'snapshot' | 'upload' | null>(null)

  const liveUrl = safeHttpUrl(state.projectUrl, { httpsOnly: true })
  const pc = newest(state.items, 'snimek_pc')
  const tel = newest(state.items, 'snimek_tel')
  const gallery = state.items.filter((i) => (GALLERY_KINDS as readonly string[]).includes(i.kind))
  // Snímky, které obnova nesmazala, protože do nich klient napsal komentář (migrace 155).
  const olderShots = state.items
    .filter((i) => (i.kind === 'snimek_pc' || i.kind === 'snimek_tel') && i.id !== pc?.id && i.id !== tel?.id && pins.some((p) => p.mediaId === i.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  async function snapshot() {
    setBusy('snapshot')
    try {
      const res = await takeLiveSnapshot(projectId)
      if (res.success) {
        toast.success('Živá verze je vyfocená.')
        router.refresh()
      } else toast.error(res.error)
    } catch {
      toast.error('Snímek se nepodařilo udělat. Zkuste to prosím znovu.')
    } finally {
      setBusy(null)
    }
  }

  function toggleAuto(on: boolean) {
    startTransition(async () => {
      const res = await setSnapshotAutoAction(projectId, on)
      if (res.success) router.refresh()
      else toast.error(res.error)
    })
  }

  return (
    <div className="space-y-6">
      {!state.inPortal && (
        <p className="rounded-chip bg-signal-50 px-3 py-2 text-sm text-ink">
          Zakázka zatím není v klientském prostoru. Obrázky se klientovi ukážou, až ji do prostoru pozvete.
        </p>
      )}

      <section aria-labelledby="zive-verze">
        <h3 id="zive-verze" className="text-sm font-semibold text-ink">Živá verze</h3>
        <p className="mt-1 text-sm text-quiet">
          {liveUrl ? (
            <>
              Vyfotím <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-ink underline">{liveUrl}</a> na počítači i na telefonu a klient ji uvidí na Přehledu.
            </>
          ) : (
            'Doplňte odkaz na živou verzi (https) ve formuláři zakázky, pak ji půjde vyfotit.'
          )}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} onClick={snapshot} disabled={busy !== null || !liveUrl || !state.storageConfigured}>
            <Camera size={16} strokeWidth={1.5} aria-hidden="true" />
            {busy === 'snapshot' ? 'Fotím, chvíli to trvá…' : 'Vyfotit živou verzi'}
          </button>
          {(pc || tel) && <span className="text-sm text-quiet">Naposledy {dateTime((pc ?? tel)!.createdAt)}</span>}
        </div>
        {!state.storageConfigured && <p className="mt-2 text-sm text-danger">Úložiště obrázků není nastavené (SUPABASE_SERVICE_ROLE_KEY).</p>}

        {(pc || tel) && (
          <div className="mt-4 grid items-start gap-4 sm:grid-cols-[2fr_1fr]">
            {pc && <Snapshot projectId={projectId} media={pc} label="Počítač" pins={pins.filter((p) => p.mediaId === pc.id)} />}
            {tel && <Snapshot projectId={projectId} media={tel} label="Telefon" pins={pins.filter((p) => p.mediaId === tel.id)} />}
          </div>
        )}

        {olderShots.length > 0 && (
          <div className="mt-5">
            <h4 className="text-sm font-semibold text-ink">Starší snímky s komentáři klienta</h4>
            <p className="mt-1 text-sm text-quiet">Klient je komentoval dřív, než se snímek obnovil. Zůstávají, ať komentáře ukazují na správné místo.</p>
            <div className="mt-3 grid items-start gap-4 sm:grid-cols-2">
              {olderShots.map((m) => (
                <Snapshot
                  key={m.id}
                  projectId={projectId}
                  media={m}
                  label={m.kind === 'snimek_pc' ? 'Počítač' : 'Telefon'}
                  pins={pins.filter((p) => p.mediaId === m.id)}
                />
              ))}
            </div>
          </div>
        )}

        <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-ink">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-navy-700"
            checked={state.snapshotAuto}
            disabled={pending}
            onChange={(e) => toggleAuto(e.target.checked)}
          />
          Po schváleném hlášení z Claude Code obnovit snímek sám
        </label>
      </section>

      <section aria-labelledby="galerie">
        <h3 id="galerie" className="text-sm font-semibold text-ink">Galerie</h3>
        <p className="mt-1 text-sm text-quiet">
          Návrhy, hotové obrázky a obrázky „Před" (s „Hotové" se klientovi ukážou jako posuvník Před / Po). PNG, JPG nebo WebP do 4 MB.
        </p>
        <UploadForm projectId={projectId} disabled={busy !== null || !state.storageConfigured} onBusy={(b) => setBusy(b ? 'upload' : null)} />

        {gallery.length === 0 ? (
          <p className="mt-4 text-sm text-quiet">Galerie je zatím prázdná.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {GALLERY_KINDS.flatMap((kind) => {
              const group = gallery.filter((g) => g.kind === kind).sort((a, b) => a.sortOrder - b.sortOrder)
              return group.map((item, index) => (
                <GalleryRow key={item.id} projectId={projectId} item={item} first={index === 0} last={index === group.length - 1} pins={pins.filter((p) => p.mediaId === item.id)} />
              ))
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

function Snapshot({ projectId, media, label, pins = [] }: { projectId: string; media: AdminMedia; label: string; pins?: AdminPin[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return (
    <figure>
      {pins.length > 0 ? (
        <PinnedImage
          src={adminMediaUrl(projectId, media.id)}
          alt={`Snímek živé verze, ${label.toLowerCase()}`}
          width={media.width}
          height={media.height}
          imgClassName={`rounded-box border border-navy-100 ${media.visible ? '' : 'opacity-50'}`}
          pins={pins.map((p) => ({ key: p.workItemId, x: p.x, y: p.y, title: p.body }))}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={adminMediaUrl(projectId, media.id)}
          alt={`Snímek živé verze, ${label.toLowerCase()}`}
          width={media.width ?? undefined}
          height={media.height ?? undefined}
          loading="lazy"
          className={`h-auto w-full rounded-box border border-navy-100 ${media.visible ? '' : 'opacity-50'}`}
        />
      )}
      <figcaption className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-quiet">
        <span>{label} · {dateTime(media.createdAt)}</span>
        <button
          type="button"
          className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-sm font-medium text-ink hover:underline disabled:opacity-50"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const res = await updateMediaAction(media.id, { visible: !media.visible })
              if (res.success) router.refresh()
              else toast.error(res.error)
            })
          }
        >
          {media.visible ? <EyeOff size={14} strokeWidth={1.5} aria-hidden="true" /> : <Eye size={14} strokeWidth={1.5} aria-hidden="true" />}
          {media.visible ? 'Skrýt před klientem' : 'Ukázat klientovi'}
        </button>
      </figcaption>
      {pins.length > 0 && (
        <div className="mt-2">
          <PinComments pins={pins} />
        </div>
      )}
    </figure>
  )
}

function UploadForm({ projectId, disabled, onBusy }: { projectId: string; disabled: boolean; onBusy: (busy: boolean) => void }) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<GalleryKind>('navrh')
  const [caption, setCaption] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const file = fileRef.current?.files?.[0]
    if (!file) return setError('Vyberte obrázek.')
    if (file.size > MEDIA_MAX_BYTES) return setError('Obrázek je moc velký. Největší může mít 4 MB.')
    const body = new FormData()
    body.set('file', file)
    body.set('kind', kind)
    body.set('caption', caption)
    setUploading(true)
    onBusy(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/media`, { method: 'POST', body })
      const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null
      if (!res.ok || !json?.success) return setError(json?.error ?? 'Obrázek se nepodařilo nahrát.')
      setCaption('')
      if (fileRef.current) fileRef.current.value = ''
      toast.success('Obrázek je v galerii.')
      router.refresh()
    } catch {
      setError('Obrázek se nepodařilo nahrát. Zkontrolujte připojení.')
    } finally {
      setUploading(false)
      onBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
      <div className="flex flex-wrap gap-3">
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className={`${field} max-w-full py-2.5`} aria-label="Obrázek" disabled={disabled || uploading} />
        <select value={kind} onChange={(e) => setKind(e.target.value as GalleryKind)} className={field} aria-label="Druh obrázku" disabled={disabled || uploading}>
          {GALLERY_KINDS.map((k) => (
            <option key={k} value={k}>{KIND_LABELS[k]}</option>
          ))}
        </select>
        <input
          type="text"
          value={caption}
          maxLength={200}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Popisek (nepovinný)"
          aria-label="Popisek"
          className={`${field} min-w-0 flex-1 basis-48`}
          disabled={disabled || uploading}
        />
      </div>
      <button type="submit" className={btnPrimary} disabled={disabled || uploading}>
        <ImagePlus size={16} strokeWidth={1.5} aria-hidden="true" />
        {uploading ? 'Nahrávám…' : 'Nahrát'}
      </button>
      {error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}
    </form>
  )
}

function GalleryRow({ projectId, item, first, last, pins }: { projectId: string; item: AdminMedia; first: boolean; last: boolean; pins: AdminPin[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [caption, setCaption] = useState(item.caption ?? '')
  const [confirm, setConfirm] = useState(false)

  const run = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    startTransition(async () => {
      const res = await fn()
      if (res.success) router.refresh()
      else toast.error(res.error ?? 'Nepovedlo se.')
    })

  return (
    <li className={`flex flex-col gap-3 rounded-box border border-navy-100 p-3 sm:flex-row ${item.visible ? '' : 'bg-navy-50'}`}>
      {pins.length > 0 ? (
        <a href={adminMediaUrl(projectId, item.id)} target="_blank" rel="noopener noreferrer" className="block w-full shrink-0 sm:w-56" aria-label="Otevřít obrázek v plné velikosti">
          <PinnedImage
            src={adminMediaUrl(projectId, item.id)}
            alt={item.caption ?? KIND_LABELS[item.kind]}
            width={item.width}
            height={item.height}
            imgClassName="rounded-chip border border-navy-100"
            pins={pins.map((p) => ({ key: p.workItemId, x: p.x, y: p.y, title: p.body }))}
          />
        </a>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={adminMediaUrl(projectId, item.id)}
          alt={item.caption ?? KIND_LABELS[item.kind]}
          width={item.width ?? undefined}
          height={item.height ?? undefined}
          loading="lazy"
          className="h-28 w-full rounded-chip border border-navy-100 object-cover sm:w-44"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <PinComments pins={pins} />
        <div className="flex flex-wrap gap-2">
          <select
            value={item.kind}
            onChange={(e) => run(() => updateMediaAction(item.id, { kind: e.target.value as GalleryKind }))}
            className={field}
            aria-label="Druh obrázku"
            disabled={pending}
          >
            {GALLERY_KINDS.map((k) => (
              <option key={k} value={k}>{KIND_LABELS[k]}</option>
            ))}
          </select>
          <input
            type="text"
            value={caption}
            maxLength={200}
            onChange={(e) => setCaption(e.target.value)}
            onBlur={() => caption.trim() !== (item.caption ?? '') && run(() => updateMediaAction(item.id, { caption }))}
            placeholder="Popisek"
            aria-label="Popisek"
            className={`${field} min-w-0 flex-1 basis-40`}
            disabled={pending}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} disabled={pending || first} onClick={() => run(() => moveMediaAction(item.id, -1))} aria-label="Posunout výš">
            <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button type="button" className={btn} disabled={pending || last} onClick={() => run(() => moveMediaAction(item.id, 1))} aria-label="Posunout níž">
            <ArrowDown size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button type="button" className={btn} disabled={pending} onClick={() => run(() => updateMediaAction(item.id, { visible: !item.visible }))}>
            {item.visible ? <EyeOff size={14} strokeWidth={1.5} aria-hidden="true" /> : <Eye size={14} strokeWidth={1.5} aria-hidden="true" />}
            {item.visible ? 'Skrýt před klientem' : 'Ukázat klientovi'}
          </button>
          {confirm ? (
            <span className="inline-flex items-center gap-2">
              <button type="button" className={`${btn} border-danger text-danger`} disabled={pending} onClick={() => run(() => deleteMediaAction(item.id))}>
                Smazat navždy
              </button>
              <button type="button" className={btn} onClick={() => setConfirm(false)}>Nechat</button>
            </span>
          ) : (
            <button type="button" className={btn} onClick={() => setConfirm(true)} aria-label="Smazat obrázek">
              <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
              Smazat
            </button>
          )}
        </div>
      </div>
    </li>
  )
}

/** Očíslované komentáře klienta k obrázku (KP24, N5) s odkazem do Procesu. */
function PinComments({ pins }: { pins: AdminPin[] }) {
  if (pins.length === 0) return null
  return (
    <div>
      <p className="text-xs font-semibold text-ink">Komentáře klienta ({pins.length})</p>
      <ol className="mt-1 space-y-1">
        {pins.map((p, i) => (
          <li key={p.workItemId} className="flex gap-2 text-sm text-ink">
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-signal px-1 text-xs font-semibold text-signal-ink">{i + 1}</span>
            <span className="min-w-0 break-words">
              {p.body}
              {(p.status === 'done' || p.status === 'declined') && (
                <span className="text-quiet"> · {p.status === 'done' ? 'hotovo' : 'nebude'}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <a href="?zalozka=proces" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-navy-700 hover:underline">Otevřít v Procesu</a>
    </div>
  )
}
