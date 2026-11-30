'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Download, ExternalLink, FileText, ImageIcon, Loader2, Paperclip, Receipt, Trash2, Upload } from 'lucide-react'
import { deleteUpload } from '@/app/klient/projekt/[id]/actions'
import { shrinkImage } from '@/lib/client-files/shrink-image'
import {
  clientDocumentUrl,
  clientHandoverUrl,
  DOCUMENT_KIND_LABELS,
  DOCUMENT_MAX_BYTES,
  formatSize,
  splitDocuments,
  UPLOAD_MAX_FILES,
  type DocumentItem,
  DOCUMENT_ACCEPT,
  isImageMime,
} from '@/lib/project-documents/model'

/**
 * Dokumenty a podklady zakázky v prostoru klienta (KP24, R-162, N2, N8).
 * Na jednom místě smlouva, nabídka, předávací dokument, faktury a soubory
 * od Kryštofa; pod tím podklady od klienta s nahráním z telefonu. Soubory
 * vydává naše routa po kontrole členství.
 */

export interface DocumentsProps {
  projectId: string
  memberId: string
  items: DocumentItem[]
  offerToken: string | null
  handoverIssuedAt: string | null
  hasInvoices: boolean
  uploadEnabled: boolean
}

const day = (iso: string) =>
  new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Prague' }).format(new Date(iso))

const row = 'flex min-h-[56px] items-center gap-3 rounded-chip border border-navy-100 px-3 py-2 hover:border-navy-300'
const btn =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-chip border border-navy-100 px-3 text-sm font-medium text-ink hover:border-navy-300 disabled:opacity-50'

export function ProjectDocuments(props: DocumentsProps) {
  const { documents, uploads } = splitDocuments(props.items)
  const hasDocs = documents.length > 0 || props.offerToken || props.handoverIssuedAt || props.hasInvoices

  return (
    <>
      <section id="dokumenty" className="mt-5 scroll-mt-4 rounded-box border border-navy-100 bg-surface p-5" aria-labelledby="dokumenty-nadpis">
        <h2 id="dokumenty-nadpis" className="text-base font-semibold text-ink">Dokumenty</h2>
        {hasDocs ? (
          <ul className="mt-3 space-y-2">
            {documents
              .filter((d) => d.kind === 'smlouva')
              .map((d) => (
                <FileRow key={d.id} doc={d} />
              ))}
            {props.offerToken && (
              <li>
                <a href={`/nabidka/${props.offerToken}`} target="_blank" rel="noopener noreferrer" className={row}>
                  <ExternalLink size={20} strokeWidth={1.5} className="shrink-0 text-navy-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">Nabídka</span>
                    <span className="block text-xs text-quiet">Otevře se na nové stránce</span>
                  </span>
                </a>
              </li>
            )}
            {props.handoverIssuedAt && (
              <li>
                <a href={clientHandoverUrl(props.projectId)} className={row}>
                  <FileText size={20} strokeWidth={1.5} className="shrink-0 text-navy-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">Předávací dokument</span>
                    <span className="block text-xs text-quiet">
                      Co jsme dodali, kde najdete přístupy a co je v ceně správy · {day(props.handoverIssuedAt)}
                    </span>
                  </span>
                  <Download size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
                </a>
              </li>
            )}
            {props.hasInvoices && (
              <li>
                <Link href={`/klient/faktury?zakazka=${props.projectId}`} className={row}>
                  <Receipt size={20} strokeWidth={1.5} className="shrink-0 text-navy-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">Faktury</span>
                    <span className="block text-xs text-quiet">Stažení PDF a platba QR kódem</span>
                  </span>
                </Link>
              </li>
            )}
            {documents
              .filter((d) => d.kind !== 'smlouva')
              .map((d) => (
                <FileRow key={d.id} doc={d} />
              ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-quiet">Zatím tu nic není. Smlouvu, nabídku a předávací dokument sem Kryštof dá, jakmile budou.</p>
        )}
        {props.handoverIssuedAt && (
          <p className="mt-3 text-xs text-quiet">Kde najdete přístupy, je v předávacím dokumentu. Hesla sem nepatří, dostanete je zvlášť.</p>
        )}
      </section>

      <section id="podklady" className="mt-5 scroll-mt-4 rounded-box border border-navy-100 bg-surface p-5" aria-labelledby="podklady-nadpis">
        <h2 id="podklady-nadpis" className="text-base font-semibold text-ink">Podklady od vás</h2>
        <p className="mt-1 text-sm text-quiet">Texty, logo, fotky. Word, PDF, prostý text nebo obrázek, najednou do 4 MB. Kryštofovi přijde upozornění.</p>
        {props.uploadEnabled ? (
          <UploadForm projectId={props.projectId} />
        ) : (
          <p className="mt-3 text-sm text-quiet">Nahrávání teď nejde. Pošlete prosím soubory do zpráv.</p>
        )}
        {uploads.length > 0 && (
          <ul className="mt-4 space-y-2">
            {uploads.map((d) => (
              <FileRow key={d.id} doc={d} canDelete={d.memberId === props.memberId} />
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

function FileRow({ doc, canDelete = false }: { doc: DocumentItem; canDelete?: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const Icon = isImageMime(doc.mime) ? ImageIcon : FileText
  const who = doc.uploadedBy === 'client' ? doc.memberName : null

  return (
    <li>
      <div className="flex flex-wrap items-center gap-2">
        <a href={clientDocumentUrl(doc.id)} className={`${row} min-w-0 flex-1`}>
          <Icon size={20} strokeWidth={1.5} className="shrink-0 text-navy-600" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-medium text-ink">{doc.title}</span>
            <span className="block text-xs text-quiet">
              {doc.kind !== 'podklad' ? `${DOCUMENT_KIND_LABELS[doc.kind]} · ` : ''}
              {formatSize(doc.sizeBytes)} · {day(doc.createdAt)}
              {who ? ` · ${who}` : ''}
            </span>
            {doc.note && <span className="mt-0.5 block whitespace-pre-line break-words text-xs text-ink">{doc.note}</span>}
          </span>
          <Download size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
        </a>
        {canDelete &&
          (confirm ? (
            <span className="inline-flex items-center gap-2">
              <button
                type="button"
                className={`${btn} border-danger text-danger`}
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await deleteUpload(doc.id)
                    if (res.success) router.refresh()
                    else setError(res.error ?? 'Nepodařilo se to smazat.')
                  })
                }
              >
                Smazat
              </button>
              <button type="button" className={btn} onClick={() => setConfirm(false)}>Nechat</button>
            </span>
          ) : (
            <button type="button" className={btn} onClick={() => setConfirm(true)} aria-label={`Smazat ${doc.title}`}>
              <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          ))}
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
    </li>
  )
}

function UploadForm({ projectId }: { projectId: string }) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  async function pick(list: FileList | null) {
    setMessage(null)
    const picked = Array.from(list ?? []).slice(0, UPLOAD_MAX_FILES)
    if ((list?.length ?? 0) > UPLOAD_MAX_FILES) setMessage({ tone: 'error', text: `Najednou jde nahrát nejvýš ${UPLOAD_MAX_FILES} souborů.` })
    setFiles(await Promise.all(picked.map(shrinkImage)))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setMessage(null)
    if (files.length === 0) return setMessage({ tone: 'error', text: 'Vyberte prosím soubor.' })
    const total = files.reduce((sum, f) => sum + f.size, 0)
    if (total > DOCUMENT_MAX_BYTES) {
      return setMessage({ tone: 'error', text: 'Soubory jsou dohromady moc velké. Pošlete je prosím po menších částech (do 4 MB).' })
    }
    const body = new FormData()
    body.set('projectId', projectId)
    body.set('note', note)
    for (const f of files) body.append('files', f)
    setBusy(true)
    try {
      const res = await fetch('/api/klient/podklady', { method: 'POST', body })
      const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string; count?: number } | null
      if (!res.ok || !json?.success) return setMessage({ tone: 'error', text: json?.error ?? 'Nahrání se nepovedlo. Zkuste to prosím znovu.' })
      setFiles([])
      setNote('')
      if (fileRef.current) fileRef.current.value = ''
      setMessage({ tone: 'ok', text: json.count === 1 ? 'Hotovo, soubor je nahraný.' : 'Hotovo, soubory jsou nahrané.' })
      router.refresh()
    } catch {
      setMessage({ tone: 'error', text: 'Nahrání se nepovedlo. Zkontrolujte prosím připojení.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3">
      <label className="flex min-h-[56px] cursor-pointer items-center gap-3 rounded-chip border border-dashed border-navy-300 px-4 py-3 text-sm text-ink hover:bg-navy-50 focus-within:ring-2 focus-within:ring-navy-700">
        <Paperclip size={18} strokeWidth={1.5} className="shrink-0 text-navy-600" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          {files.length === 0 ? 'Vybrat soubory nebo vyfotit' : files.map((f) => f.name).join(', ')}
        </span>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept={DOCUMENT_ACCEPT}
          className="sr-only"
          onChange={(e) => void pick(e.target.files)}
          disabled={busy}
        />
      </label>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        rows={2}
        placeholder="K čemu to je (nepovinné), třeba „logo do hlavičky“"
        aria-label="Poznámka k podkladům"
        className="w-full resize-none rounded-chip border border-navy-100 bg-surface px-3 py-2 text-sm text-ink placeholder:text-quiet focus:outline-none focus:ring-2 focus:ring-navy-700"
        disabled={busy}
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy || files.length === 0}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-chip bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
        >
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} strokeWidth={1.5} aria-hidden="true" />}
          {busy ? 'Nahrávám…' : 'Nahrát podklady'}
        </button>
        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'text-sm text-danger' : 'text-sm text-ink'}>
            {message.text}
          </p>
        )}
      </div>
    </form>
  )
}
