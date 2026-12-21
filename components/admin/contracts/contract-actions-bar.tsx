'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Download, FilePlus2, Trash2 } from 'lucide-react'
import { createContractAction, deleteContractDraftAction } from '@/app/contract-actions'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import type { TemplateKind } from '@/lib/admin/contracts/model'

/**
 * Akce v hlavičce detailu smlouvy (R-205): stažení v pěti formátech,
 * smazání konceptu (se Zpět: maže se až po 8 s) a dodatek k podepsané smlouvě.
 */

const FORMATS = [
  { format: 'pdf', label: 'PDF' },
  { format: 'docx', label: 'Word (.docx)' },
  { format: 'md', label: 'Markdown' },
  { format: 'html', label: 'HTML' },
  { format: 'txt', label: 'Prostý text' },
] as const

const DELETE_DELAY_MS = 8000

export function ContractActionsBar({
  contractId,
  status,
  kind,
}: {
  contractId: string
  status: string
  kind: TemplateKind
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const isDraft = status === 'draft'
  const canAmend = status === 'signed' || status === 'active'

  const remove = () => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      void deleteContractDraftAction(contractId).then((r) => {
        if (!r.ok) toast.error(r.error)
      })
    }, DELETE_DELAY_MS)
    router.push('/dashboard/smlouvy')
    toast.message('Koncept smlouvy smažu.', {
      undo: () => {
        cancelled = true
        window.clearTimeout(timer)
        router.push(`/dashboard/smlouvy/${contractId}`)
      },
      duration: DELETE_DELAY_MS - 500,
    })
  }

  const amend = () =>
    start(async () => {
      const res = await createContractAction({ kind, parentId: contractId })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success('Dodatek je založený. Popište v něm změnu.')
      router.push(`/dashboard/smlouvy/${res.id}`)
    })

  return (
    <div className="flex flex-wrap items-center gap-2">
      <details className="group relative">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-navy-200 px-4 text-sm font-medium text-ink hover:bg-navy-50 [&::-webkit-details-marker]:hidden">
          <Download size={16} strokeWidth={1.5} aria-hidden />
          Stáhnout
          <ChevronDown size={14} strokeWidth={1.5} aria-hidden className="transition-transform group-open:rotate-180" />
        </summary>
        <ul className="absolute right-0 z-20 mt-2 w-52 rounded-chip border border-navy-100 bg-surface p-1.5 shadow-lg shadow-navy-950/10">
          {FORMATS.map((f) => (
            <li key={f.format}>
              <a
                href={`/api/contracts/${contractId}/export?format=${f.format}`}
                className="flex min-h-11 items-center rounded-tiny px-3 text-sm text-ink hover:bg-navy-50"
              >
                {f.label}
              </a>
            </li>
          ))}
          <li>
            <a
              href={`/api/contracts/${contractId}/export?format=pdf&zobrazit=1`}
              target="_blank"
              rel="noopener"
              className="flex min-h-11 items-center rounded-tiny px-3 text-sm text-ink hover:bg-navy-50"
            >
              Otevřít PDF v novém okně
            </a>
          </li>
        </ul>
      </details>
      {canAmend && (
        <Button variant="outline" disabled={pending} onClick={amend}>
          <FilePlus2 size={16} strokeWidth={1.5} aria-hidden />
          Dodatek
        </Button>
      )}
      {isDraft && (
        <Button variant="ghost" onClick={remove} aria-label="Smazat koncept smlouvy">
          <Trash2 size={16} strokeWidth={1.5} aria-hidden />
          Smazat koncept
        </Button>
      )}
    </div>
  )
}
