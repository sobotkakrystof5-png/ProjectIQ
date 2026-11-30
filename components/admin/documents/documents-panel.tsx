'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Download, Eye, EyeOff, FilePlus, FileText, ImageIcon, Trash2 } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { deleteDocumentAction, setDocumentVisibleAction } from '@/app/project-documents-actions'
import {
  ADMIN_DOCUMENT_KINDS,
  adminDocumentUrl,
  DOCUMENT_KIND_LABELS,
  DOCUMENT_MAX_BYTES,
  formatSize,
  splitDocuments,
  type AdminDocumentKind,
  DOCUMENT_ACCEPT,
  isImageMime,
} from '@/lib/project-documents/model'
import type { AdminDocument, AdminDocumentsState } from '@/lib/admin/project-documents'

/**
 * Karta Dokumenty a podklady u zakázky (KP24, R-162, N2, N8): smlouvy
 * a dokumenty pro klienta (nahrát, skrýt, smazat) a podklady, které klient
 * nahrál ve svém prostoru. Plochy ≥ 44 px.
 */

const btn =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-chip border border-navy-100 px-3 text-sm font-medium text-ink hover:bg-navy-50 disabled:opacity-50'
const btnPrimary =
  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50'
const field = 'min-h-[44px] rounded-chip border border-navy-100 bg-surface px-3 text-sm text-ink'

const day = (iso: string) =>
  new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Prague' }).format(new Date(iso))

export function DocumentsPanel({ projectId, state }: { projectId: string; state: AdminDocumentsState }) {
  const { documents, uploads } = splitDocuments(state.items)
  return (
    <div className="space-y-6">
      {!state.inPortal && (
        <p className="rounded-chip bg-signal-50 px-3 py-2 text-sm text-ink">
          Zakázka zatím není v klientském prostoru. Dokumenty se klientovi ukážou, až ji do prostoru pozvete.
        </p>
      )}
      {!state.storageConfigured && (
        <p className="rounded-chip bg-signal-50 px-3 py-2 text-sm text-ink">Úložiště souborů není nastavené (SUPABASE_SERVICE_ROLE_KEY).</p>
      )}

      <section aria-labelledby="dokumenty-pro-klienta">
        <h3 id="dokumenty-pro-klienta" className="text-sm font-semibold text-ink">Pro klienta</h3>
        <p className="mt-1 text-sm text-quiet">
          Smlouva nebo jiný dokument v PDF, ve Wordu (DOCX) či jako obrázek. Nabídku, předávací dokument a faktury klient vidí sám. Hesla sem nepatří.
        </p>
        <UploadForm projectId={projectId} disabled={!state.storageConfigured} />
        {documents.length > 0 && (
          <ul className="mt-4 space-y-2">
            {documents.map((d) => (
              <DocumentRow key={d.id} projectId={projectId} doc={d} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="podklady-od-klienta">
        <h3 id="podklady-od-klienta" className="text-sm font-semibold text-ink">Podklady od klienta</h3>
        {uploads.length === 0 ? (
          <p className="mt-1 text-sm text-quiet">Zatím nic. Klient je nahraje ve svém prostoru u zakázky, přijde vám zvonek.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {uploads.map((d) => (
              <DocumentRow key={d.id} projectId={projectId} doc={d} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function DocumentRow({ projectId, doc }: { projectId: string; doc: AdminDocument }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [confirm, setConfirm] = useState(false)
  const run = (fn: () => Promise<{ success: boolean; error?: string }>, ok?: string) =>
    startTransition(async () => {
      const res = await fn()
      if (res.success) {
        if (ok) toast.success(ok)
        router.refresh()
      } else toast.error(res.error ?? 'Nepovedlo se.')
    })
  const Icon = isImageMime(doc.mime) ? ImageIcon : FileText
  const fromClient = doc.kind === 'podklad'

  return (
    <li className={`flex flex-col gap-2 rounded-box border border-navy-100 p-3 sm:flex-row sm:items-center ${doc.visible ? '' : 'bg-navy-50'}`}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon size={20} strokeWidth={1.5} className="mt-0.5 shrink-0 text-navy-600" aria-hidden="true" />
        <div className="min-w-0">
          <p className="break-words text-sm font-medium text-ink">{doc.title}</p>
          <p className="text-xs text-quiet">
            {DOCUMENT_KIND_LABELS[doc.kind]} · {formatSize(doc.sizeBytes)} · {day(doc.createdAt)}
            {fromClient && doc.memberName ? ` · nahrál(a) ${doc.memberName}` : ''}
            {!doc.visible ? ' · klient ho nevidí' : ''}
          </p>
          {doc.note && <p className="mt-1 whitespace-pre-line break-words text-sm text-ink">„{doc.note}“</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={adminDocumentUrl(projectId, doc.id)} className={btn} aria-label={`Stáhnout ${doc.title}`}>
          <Download size={14} strokeWidth={1.5} aria-hidden="true" />
          Stáhnout
        </a>
        {!fromClient && (
          <button type="button" className={btn} disabled={pending} onClick={() => run(() => setDocumentVisibleAction(doc.id, !doc.visible))}>
            {doc.visible ? <EyeOff size={14} strokeWidth={1.5} aria-hidden="true" /> : <Eye size={14} strokeWidth={1.5} aria-hidden="true" />}
            {doc.visible ? 'Skrýt před klientem' : 'Ukázat klientovi'}
          </button>
        )}
        {confirm ? (
          <span className="inline-flex items-center gap-2">
            <button type="button" className={`${btn} border-danger text-danger`} disabled={pending} onClick={() => run(() => deleteDocumentAction(doc.id), 'Soubor je smazaný.')}>
              Smazat navždy
            </button>
            <button type="button" className={btn} onClick={() => setConfirm(false)}>Nechat</button>
          </span>
        ) : (
          <button type="button" className={btn} onClick={() => setConfirm(true)} aria-label={`Smazat ${doc.title}`}>
            <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
            Smazat
          </button>
        )}
      </div>
    </li>
  )
}

function UploadForm({ projectId, disabled }: { projectId: string; disabled: boolean }) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<AdminDocumentKind>('smlouva')
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const file = fileRef.current?.files?.[0]
    if (!file) return setError('Vyberte soubor.')
    if (file.size > DOCUMENT_MAX_BYTES) return setError('Soubor je moc velký. Největší může mít 4 MB.')
    const body = new FormData()
    body.set('file', file)
    body.set('kind', kind)
    body.set('title', title)
    setUploading(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/documents`, { method: 'POST', body })
      const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null
      if (!res.ok || !json?.success) return setError(json?.error ?? 'Soubor se nepodařilo nahrát.')
      setTitle('')
      if (fileRef.current) fileRef.current.value = ''
      toast.success('Dokument je nahraný.')
      router.refresh()
    } catch {
      setError('Soubor se nepodařilo nahrát. Zkontrolujte připojení.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
      <div className="flex min-w-0 flex-wrap gap-3">
        <input ref={fileRef} type="file" accept={DOCUMENT_ACCEPT} className={`${field} w-full min-w-0 py-2.5 sm:w-auto`} aria-label="Soubor" disabled={disabled || uploading} />
        <select value={kind} onChange={(e) => setKind(e.target.value as AdminDocumentKind)} className={field} aria-label="Druh dokumentu" disabled={disabled || uploading}>
          {ADMIN_DOCUMENT_KINDS.map((k) => (
            <option key={k} value={k}>{DOCUMENT_KIND_LABELS[k]}</option>
          ))}
        </select>
        <input
          type="text"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Název (jinak podle souboru)"
          aria-label="Název"
          className={`${field} min-w-0 flex-1 basis-48`}
          disabled={disabled || uploading}
        />
      </div>
      <button type="submit" className={btnPrimary} disabled={disabled || uploading}>
        <FilePlus size={16} strokeWidth={1.5} aria-hidden="true" />
        {uploading ? 'Nahrávám…' : 'Nahrát'}
      </button>
      {error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}
    </form>
  )
}
