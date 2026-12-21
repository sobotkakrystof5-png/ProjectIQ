'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Bot, GitCompare, RotateCcw, Upload, UserRound } from 'lucide-react'
import { loadContractVersionAction, restoreContractVersionAction, undoContractVersionAction } from '@/app/contract-actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import { cn } from '@/lib/ws/utils'
import { diffArticles, diffValues, lineDiff, type ArticleDiff, type ContractArticle, type ContractFieldDef, type FieldValues } from '@/lib/admin/contracts/model'
import type { ContractVersionInfo } from '@/lib/admin/contracts/store'

/** Panel Verze (R-205, D-SM4): kdo, kdy, co a proč; porovnání s aktuální a obnovení starší verze. */

const when = (isoValue: string) =>
  new Date(isoValue).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })

const AUTHOR = { krystof: { label: 'Vy', icon: UserRound }, ai: { label: 'AI', icon: Bot }, import: { label: 'Nahráno', icon: Upload } } as const

export function VersionsPanel({
  contractId,
  versions,
  currentId,
  currentArticles,
  currentValues,
  defs,
  editable,
  dirty,
}: {
  contractId: string
  versions: ContractVersionInfo[]
  currentId: string | null
  currentArticles: ContractArticle[]
  currentValues: FieldValues
  defs: readonly ContractFieldDef[]
  editable: boolean
  dirty: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [compare, setCompare] = useState<{ n: number; diffs: ArticleDiff[]; values: [string, string, string][] } | null>(null)
  const labels = new Map(defs.map((d) => [d.key, d.label]))

  const openCompare = (v: ContractVersionInfo) =>
    start(async () => {
      const res = await loadContractVersionAction(contractId, v.id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      setCompare({ n: res.version.n, diffs: diffArticles(res.version.articles, currentArticles), values: diffValues(res.version.values, currentValues) })
    })

  const restore = (v: ContractVersionInfo) =>
    start(async () => {
      if (dirty) {
        toast.warning('Nejdřív uložte nebo zahoďte rozepsané změny.')
        return
      }
      const res = await restoreContractVersionAction(contractId, v.id, currentId)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      router.refresh()
      toast.success(`Verze ${v.n} je zase aktuální`, {
        undo: () =>
          start(async () => {
            const undo = await undoContractVersionAction(contractId, res.versionId, res.previousVersionId)
            if (undo.ok) router.refresh()
            else toast.error(undo.error)
          }),
      })
    })

  return (
    <>
      <ul className="flex flex-col divide-y divide-navy-100">
        {versions.map((v) => {
          const A = AUTHOR[v.author]
          const isCurrent = v.id === currentId
          return (
            <li key={v.id} className="flex items-center gap-2 py-2.5">
              <A.icon size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate text-ink">
                  <span className="font-num text-xs text-quiet">v{v.n}</span> {v.summary ?? 'Úprava'}
                  {isCurrent && <span className="ml-1 text-xs font-medium text-navy-700">· aktuální</span>}
                  {v.contentSha256 && <span className="ml-1 text-xs font-medium text-ink">· podepsaná</span>}
                </p>
                <p className="truncate text-xs text-quiet">
                  {A.label} · {when(v.createdAt)}
                  {v.instruction ? ` · „${v.instruction}“` : ''}
                </p>
              </div>
              {!isCurrent && (
                <>
                  <Button variant="ghost" size="icon" onClick={() => openCompare(v)} disabled={pending} aria-label={`Porovnat verzi ${v.n} s aktuální`}>
                    <GitCompare size={16} strokeWidth={1.5} aria-hidden />
                  </Button>
                  {editable && (
                    <Button variant="ghost" size="icon" onClick={() => restore(v)} disabled={pending} aria-label={`Obnovit verzi ${v.n}`}>
                      <RotateCcw size={16} strokeWidth={1.5} aria-hidden />
                    </Button>
                  )}
                </>
              )}
            </li>
          )
        })}
      </ul>

      <Dialog open={compare !== null} onOpenChange={(o) => !o && setCompare(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Verze {compare?.n} proti aktuální</DialogTitle>
            <DialogDescription>Zeleně, co v aktuální přibylo, přeškrtnutě, co z ní zmizelo.</DialogDescription>
          </DialogHeader>
          {compare && compare.diffs.length === 0 && compare.values.length === 0 && <p className="text-sm text-quiet">Obsah je stejný.</p>}
          {compare?.values.length ? (
            <section className="flex flex-col gap-1 text-sm">
              <h3 className="font-semibold text-ink">Kolonky</h3>
              {compare.values.map(([k, a, b]) => (
                <p key={k} className="break-words">
                  <span className="text-quiet">{labels.get(k) ?? k}:</span> <del className="text-quiet">{a || '—'}</del> → <ins className="no-underline text-navy-900">{b || '—'}</ins>
                </p>
              ))}
            </section>
          ) : null}
          {compare?.diffs.map((d) => (
            <section key={`${d.kind}-${d.key}`} className="flex flex-col gap-1 text-sm">
              <h3 className="font-semibold text-ink">
                {d.title}{' '}
                <span className="font-normal text-quiet">
                  {d.kind === 'added' ? '(nový článek)' : d.kind === 'removed' ? '(odebraný článek)' : d.kind === 'moved' ? '(přesunutý)' : '(změněný)'}
                </span>
              </h3>
              {d.kind === 'changed' && (
                <pre className="whitespace-pre-wrap break-words rounded-chip bg-navy-50 p-2 font-sans text-[13px] leading-relaxed">
                  {lineDiff(d.before, d.after).map((l, i) => (
                    <span key={i} className={cn('block', l.type === 'add' && 'bg-navy-100 text-navy-900', l.type === 'del' && 'text-quiet line-through')}>
                      {l.type === 'add' ? '+ ' : l.type === 'del' ? '− ' : '  '}
                      {l.text || ' '}
                    </span>
                  ))}
                </pre>
              )}
            </section>
          ))}
        </DialogContent>
      </Dialog>
    </>
  )
}
