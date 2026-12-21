'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileText, Upload, X } from 'lucide-react'
import { convertToEditableAction, deleteClientSignedFileAction, terminateContractAction, undoTerminateContractAction } from '@/app/contract-life-actions'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { Card, CardHead } from '@/components/admin/card'
import { cn } from '@/lib/ws/utils'

/**
 * Soubory a stav podepsané smlouvy (R-205, SM05): originál nahrané smlouvy,
 * kopie podepsaná klientem, ukončení (výpověď, dohoda) se Zpět a nová
 * upravitelná verze. Koncept tuhle kartu nemá.
 */

type FileItem = { id: string; kind: 'original' | 'client_signed' | 'signed_pdf' | 'export'; name: string | null; size: number; createdAt: string }

const KIND_LABEL: Record<FileItem['kind'], string> = {
  original: 'Nahraný originál',
  client_signed: 'Podepsaná klientem',
  signed_pdf: 'Podepsané PDF',
  export: 'Export',
}

const DELETE_DELAY_MS = 8000

const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} kB`)

export function ContractFilesCard({
  contractId,
  status,
  files,
  replacedById,
  replacementSigned,
}: {
  contractId: string
  status: string
  files: FileItem[]
  replacedById: string | null
  replacementSigned: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [uploading, setUploading] = useState(false)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [endDay, setEndDay] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const live = status === 'signed' || status === 'active'

  const upload = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 4 * 1024 * 1024) {
      toast.error('Soubor je větší než 4 MB.')
      return
    }
    setUploading(true)
    const form = new FormData()
    form.set('file', file)
    try {
      const res = await fetch(`/api/contracts/${contractId}/soubory`, { method: 'POST', body: form })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) toast.error(data.error ?? 'Soubor se nepodařilo nahrát.')
      else {
        toast.success('Kopie od klienta je uložená.')
        router.refresh()
      }
    } catch {
      toast.error('Spojení se přerušilo. Zkuste to znovu.')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const remove = (id: string) => {
    let cancelled = false
    setHidden((h) => new Set(h).add(id))
    const timer = window.setTimeout(() => {
      if (cancelled) return
      void deleteClientSignedFileAction(contractId, id).then((r) => {
        if (!r.ok) toast.error(r.error)
        router.refresh()
      })
    }, DELETE_DELAY_MS)
    toast.message('Soubor smažu.', {
      undo: () => {
        cancelled = true
        window.clearTimeout(timer)
        setHidden((h) => {
          const n = new Set(h)
          n.delete(id)
          return n
        })
      },
      duration: DELETE_DELAY_MS - 500,
    })
  }

  const terminate = () =>
    start(async () => {
      const res = await terminateContractAction(contractId, endDay || null)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const prev = res.previousStatus
      toast.success('Smlouva je ukončená.', {
        undo: () => void undoTerminateContractAction(contractId, prev).then(() => router.refresh()),
      })
      router.refresh()
    })

  const convert = () =>
    start(async () => {
      const res = await convertToEditableAction(contractId)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.push(`/dashboard/smlouvy/${res.id}`)
    })

  const visible = files.filter((f) => !hidden.has(f.id) && f.kind !== 'export')

  return (
    <Card>
      <CardHead title="Soubory a stav" />
      {visible.length > 0 && (
        <ul className="-mx-2 mb-4 divide-y divide-navy-100">
          {visible.map((f) => (
            <li key={f.id} className="flex items-center gap-2">
              <a
                href={`/api/contracts/${contractId}/soubory/${f.id}?zobrazit=1`}
                target="_blank"
                rel="noopener"
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-tiny px-2 py-2 hover:bg-navy-50"
              >
                <FileText size={18} strokeWidth={1.5} aria-hidden className="shrink-0 text-quiet" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">{KIND_LABEL[f.kind]}</span>
                  <span className="block truncate text-xs text-quiet">
                    {f.name ?? 'soubor'} · <span className="font-num">{size(f.size)}</span>
                  </span>
                </span>
              </a>
              {f.kind === 'client_signed' && (
                <Button variant="ghost" size="icon" aria-label="Smazat kopii od klienta" onClick={() => remove(f.id)}>
                  <X size={16} strokeWidth={1.5} aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {status !== 'draft' && (
        <label className={cn('inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-navy-700', uploading && 'pointer-events-none opacity-60')}>
          <Upload size={16} strokeWidth={1.5} aria-hidden />
          {uploading ? 'Nahrávám…' : 'Nahrát kopii podepsanou klientem'}
          <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
        </label>
      )}

      {status !== 'draft' && (
        <div className="mt-4 flex flex-col gap-3 border-t border-navy-100 pt-4">
          {replacedById ? (
            <Link href={`/dashboard/smlouvy/${replacedById}`} className="inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
              {replacementSigned ? 'Nahrazena novou smlouvou' : 'Otevřít rozpracovanou novou verzi'}
            </Link>
          ) : (
            <Button variant="outline" onClick={convert} disabled={pending} className="self-start">
              Udělat novou upravitelnou verzi
            </Button>
          )}
          {live && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="contract-end-day" className="text-sm font-medium text-ink">
                Smlouva skončila výpovědí nebo dohodou
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input id="contract-end-day" type="date" className={cn(inputClass, 'w-auto')} value={endDay} onChange={(e) => setEndDay(e.target.value)} />
                <Button variant="ghost" onClick={terminate} disabled={pending}>
                  Ukončit smlouvu
                </Button>
              </div>
              <p className="text-xs text-quiet">Bez data se ukončí dnešním dnem.</p>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
