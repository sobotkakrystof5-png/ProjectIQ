'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { inputClass } from '@/components/ui/input'
import { cn } from '@/lib/ws/utils'
import {
  ARTICLES_MAX,
  ARTICLE_BODY_MAX,
  ARTICLE_TITLE_MAX,
  PLACEHOLDER,
  articleKeyFrom,
  countPlaceholders,
  fieldKeysIn,
  type ContractArticle,
  type ContractFieldDef,
} from '@/lib/admin/contracts/model'

/**
 * Články smlouvy (R-205, D-SM4): rozbalit, přepsat nadpis i text, posunout,
 * přidat, odebrat. `{{kolonka}}` se v náhledu nahradí hodnotou; článek
 * se zbylým `[DOPLNIT]` nebo prázdnou kolonkou má teplou značku.
 */

export function ArticlesEditor({
  articles,
  onChange,
  defs,
  values,
  disabled,
  onFocusArticle,
}: {
  articles: ContractArticle[]
  onChange: (next: ContractArticle[]) => void
  defs: readonly ContractFieldDef[]
  values: Record<string, string>
  disabled?: boolean
  onFocusArticle?: (key: string | null) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const labels = new Map(defs.map((d) => [d.key, d.label]))

  const update = (i: number, patch: Partial<ContractArticle>) => onChange(articles.map((a, j) => (j === i ? { ...a, ...patch } : a)))
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= articles.length) return
    const next = [...articles]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  const remove = (i: number) => onChange(articles.filter((_, j) => j !== i))
  const add = () => {
    const key = articleKeyFrom('Nový článek', articles.map((a) => a.key))
    const zaver = articles.findIndex((a) => a.key === 'zaver')
    const next = [...articles]
    const at = zaver === -1 ? next.length : zaver
    next.splice(at, 0, { key, title: 'Nový článek', body: '' })
    onChange(next)
    setOpen(key)
  }

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-2">
        {articles.map((a, i) => {
          const expanded = open === a.key
          const emptyFields = fieldKeysIn(`${a.title}\n${a.body}`).filter((k) => !(values[k] ?? '').trim() && labels.has(k))
          const gaps = countPlaceholders(a.body) + countPlaceholders(a.title) + emptyFields.length
          return (
            <li key={a.key} className="rounded-chip border border-navy-100">
              <div className="flex items-center gap-1 pr-1">
                <button
                  type="button"
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left"
                  aria-expanded={expanded}
                  onClick={() => {
                    const next = expanded ? null : a.key
                    setOpen(next)
                    onFocusArticle?.(next)
                  }}
                >
                  <ChevronDown size={16} strokeWidth={1.5} className={cn('shrink-0 text-quiet transition-transform', expanded && 'rotate-180')} aria-hidden />
                  <span className="font-num text-xs text-quiet">{i + 1}.</span>
                  <span className="truncate text-[15px] font-medium text-ink">{a.title || 'Bez nadpisu'}</span>
                  {gaps > 0 && (
                    <span className="ml-auto shrink-0 rounded-full border border-dashed border-signal-line bg-signal-bg px-2 py-0.5 text-xs font-semibold text-signal-ink">
                      doplnit {gaps}
                    </span>
                  )}
                </button>
                <Button variant="ghost" size="icon" onClick={() => move(i, -1)} disabled={disabled || i === 0} aria-label={`Posunout článek ${i + 1} výš`}>
                  <ArrowUp size={16} strokeWidth={1.5} aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => move(i, 1)}
                  disabled={disabled || i === articles.length - 1}
                  aria-label={`Posunout článek ${i + 1} níž`}
                >
                  <ArrowDown size={16} strokeWidth={1.5} aria-hidden />
                </Button>
              </div>
              {expanded && (
                <div className="flex flex-col gap-3 border-t border-navy-100 p-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-ink">Nadpis</span>
                    <input
                      value={a.title}
                      disabled={disabled}
                      maxLength={ARTICLE_TITLE_MAX}
                      onChange={(e) => update(i, { title: e.target.value })}
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-ink">Text</span>
                    <textarea
                      value={a.body}
                      disabled={disabled}
                      maxLength={ARTICLE_BODY_MAX}
                      rows={Math.min(16, Math.max(4, a.body.split('\n').length + 2))}
                      onChange={(e) => update(i, { body: e.target.value })}
                      className={cn(inputClass, 'h-auto py-2.5 leading-relaxed')}
                    />
                  </label>
                  <p className="text-xs text-quiet">
                    Kolonku vložíte jako {'{{nazev}}'}. Co nevíte, napište jako {PLACEHOLDER} a smlouva nepůjde podepsat, dokud to nedoplníte.
                    {emptyFields.length > 0 && ` Prázdné kolonky: ${emptyFields.map((k) => labels.get(k)).join(', ')}.`}
                  </p>
                  <div className="flex justify-end">
                    <Button variant="ghost" onClick={() => remove(i)} disabled={disabled} className="text-danger">
                      <Trash2 size={16} strokeWidth={1.5} aria-hidden />
                      Odebrat článek
                    </Button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <Button variant="outline" onClick={add} disabled={disabled || articles.length >= ARTICLES_MAX} className="self-start">
        <Plus size={16} strokeWidth={1.5} aria-hidden />
        Přidat článek
      </Button>
    </div>
  )
}
