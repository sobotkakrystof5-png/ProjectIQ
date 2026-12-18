'use client'

import { useCallback, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileUp, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/ws/utils'
import { COST_DOC_IMAGE_MAX_SIDE, COST_DOC_MAX_BYTES, COST_DOC_MAX_FILES } from '@/lib/admin/cost-docs/model'
import { plural } from '@/lib/ws/plural'

/**
 * Nahrání dokladů k nákladům (R-202, NA01). Soubory jdou po jednom, aby se
 * každý vešel do limitu těla požadavku. Fotky se před odesláním zmenší
 * v prohlížeči (canvas, bez nového balíčku); Safari tím převede i HEIC na JPG.
 */

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'

/** Zmenší fotku na delší stranu 2000 px jako JPG. Co prohlížeč neumí otevřít, pošle beze změny. */
async function shrinkImage(file: File): Promise<File> {
  const isImage = file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)
  if (!isImage || (file.size < 1_500_000 && !/hei[cf]/i.test(file.type + file.name))) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, COST_DOC_IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) return file
    return new File([blob], file.name.replace(/\.[A-Za-z0-9]{1,5}$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

async function sendOne(file: File): Promise<{ ok: true; sameFile: boolean } | { ok: false; error: string }> {
  const prepared = await shrinkImage(file)
  if (prepared.size > COST_DOC_MAX_BYTES) return { ok: false, error: 'Soubor je moc velký. Největší může mít 4 MB.' }
  const form = new FormData()
  form.append('file', prepared)
  try {
    const res = await fetch('/api/costs/documents', { method: 'POST', body: form })
    const body = (await res.json().catch(() => null)) as { error?: string; sameFile?: boolean } | null
    if (!res.ok) return { ok: false, error: body?.error ?? 'Soubor se nepodařilo nahrát.' }
    return { ok: true, sameFile: Boolean(body?.sameFile) }
  } catch {
    return { ok: false, error: 'Nejde se připojit. Zkontrolujte internet a zkuste to znovu.' }
  }
}

export function useCostDocUpload() {
  const router = useRouter()
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)

  const upload = useCallback(
    async (list: FileList | File[]) => {
      const files = Array.from(list).slice(0, COST_DOC_MAX_FILES)
      if (files.length === 0) return
      if (list.length > COST_DOC_MAX_FILES) toast.warning(`Najednou jde nahrát ${COST_DOC_MAX_FILES} souborů, zbytek přidejte potom.`)
      let added = 0
      let same = 0
      for (let i = 0; i < files.length; i++) {
        setBusy({ done: i, total: files.length })
        const result = await sendOne(files[i])
        if (result.ok) {
          if (result.sameFile) same++
          else added++
        } else {
          toast.error(files[i].name, { description: result.error })
        }
      }
      setBusy(null)
      if (added > 0) toast.success(`${plural(added, ['doklad nahraný', 'doklady nahrané', 'dokladů nahraných'])}`, { description: 'Čekají níž Ke kontrole.' })
      if (same > 0) toast.message(`${plural(same, ['soubor už tu je', 'soubory už tu jsou', 'souborů už tu je'])}`, { description: 'Stejný soubor se nenahrává dvakrát.' })
      router.refresh()
    },
    [router],
  )

  return { upload, busy }
}

function busyLabel(busy: { done: number; total: number }): string {
  return busy.total > 1 ? `Čtu doklad ${busy.done + 1} z ${busy.total}…` : 'Čtu doklad…'
}

/** Hlavní akce stránky Náklady. */
export function UploadCostDocsButton({ disabled }: { disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const { upload, busy } = useCostDocUpload()
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          if (e.target.files) void upload(e.target.files)
          e.target.value = ''
        }}
      />
      <Button onClick={() => input.current?.click()} disabled={disabled || busy !== null}>
        {busy ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none" /> : <FileUp size={16} strokeWidth={1.5} />}
        {busy ? busyLabel(busy) : 'Nahrát doklady'}
      </Button>
    </>
  )
}

/** Plocha, kam jde doklady přetáhnout (nebo klepnout a vybrat z telefonu). */
export function CostDocsDropZone({ compact = false }: { compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const { upload, busy } = useCostDocUpload()
  const [over, setOver] = useState(false)
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (e.dataTransfer.files.length) void upload(e.dataTransfer.files)
      }}
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          if (e.target.files) void upload(e.target.files)
          e.target.value = ''
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy !== null}
        className={cn(
          'flex w-full min-h-11 items-center justify-center gap-2 rounded-box border border-dashed border-navy-200 px-4 text-sm text-quiet transition-colors hover:bg-navy-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          compact ? 'py-3' : 'py-6',
          over && 'border-navy-500 bg-navy-50 text-ink',
        )}
      >
        {busy ? (
          <Loader2 size={16} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none" />
        ) : (
          <FileUp size={16} strokeWidth={1.5} />
        )}
        {busy ? busyLabel(busy) : 'Přetáhněte sem PDF nebo fotky dokladů, nebo klepněte a vyberte'}
      </button>
    </div>
  )
}
