'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { SECTION_LABEL } from '@/components/admin/card'
import { cn } from '@/lib/utils'
import { COLD_FIELDS, COLD_FIELD_LABELS, SKIP_LABELS, type ColumnMapping, type SkipReason } from '@/lib/admin/cold/columns'
import type { ImportPreview } from '@/lib/admin/cold/import'

/**
 * Průvodce importem seznamu pro cold calling (R-179, CC01): 1) soubor CSV nebo
 * tabulka vložená z Excelu či Sheets, 2) přiřazení sloupců s náhledem a počty,
 * 3) nahrát. Prohlížeč posílá vstup při každém kroku znovu; server mezi kroky nic nedrží.
 */

const FIELD_CLASS =
  'h-11 w-full rounded-chip border border-input bg-surface px-3 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

const plural = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many)
const firms = (n: number) => `${n} ${plural(n, 'firma', 'firmy', 'firem')}`

type Step = 'input' | 'preview'

const ENDPOINT = '/api/cold-calling/import'

export function ImportWizard({ industries }: { industries: string[] }) {
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('input')
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [listName, setListName] = useState('')
  const [industry, setIndustry] = useState('')
  const [mapping, setMapping] = useState<ColumnMapping | null>(null)
  const [hasHeader, setHasHeader] = useState<boolean | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(nahled: boolean, next: { mapping?: ColumnMapping | null; hasHeader?: boolean | null } = {}) {
    const form = new FormData()
    if (file) form.set('file', file)
    else form.set('text', text)
    form.set('listName', listName)
    form.set('defaultIndustry', industry)
    const m = next.mapping !== undefined ? next.mapping : mapping
    const h = next.hasHeader !== undefined ? next.hasHeader : hasHeader
    if (m) form.set('mapping', JSON.stringify(m))
    if (h !== null) form.set('hasHeader', h ? '1' : '0')
    const res = await fetch(`${ENDPOINT}${nahled ? '?nahled=1' : ''}`, { method: 'POST', body: form })
    const data = (await res.json().catch(() => null)) as
      | { success: true; preview?: ImportPreview; imported?: number; skipped?: number; listName?: string }
      | { success: false; error: string }
      | null
    if (!data) return { ok: false as const, error: 'Server neodpověděl. Zkuste to prosím znovu.' }
    if (!data.success) return { ok: false as const, error: data.error }
    return { ok: true as const, data }
  }

  async function loadPreview(next: { mapping?: ColumnMapping | null; hasHeader?: boolean | null } = {}) {
    setBusy(true)
    setError(null)
    const res = await send(true, next)
    setBusy(false)
    if (!res.ok || !res.data.preview) {
      setError(res.ok ? 'Náhled se nepodařilo připravit.' : res.error)
      return
    }
    setPreview(res.data.preview)
    setMapping(res.data.preview.mapping)
    setHasHeader(res.data.preview.hasHeader)
    if (!listName) setListName(res.data.preview.listName)
    setStep('preview')
  }

  async function commit() {
    setBusy(true)
    setError(null)
    const res = await send(false)
    setBusy(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    const imported = res.data.imported ?? 0
    const skipped = res.data.skipped ?? 0
    toast.success(`Přidáno: ${firms(imported)}`, {
      description: skipped > 0 ? `${skipped} ${plural(skipped, 'řádek', 'řádky', 'řádků')} přeskočeno.` : undefined,
    })
    router.push('/dashboard/cold-calling?pohled=importy')
    router.refresh()
  }

  const canContinue = (file !== null || text.trim() !== '') && !busy

  if (step === 'input' || !preview) {
    return (
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (canContinue) void loadPreview({ mapping: null, hasHeader: null })
        }}
      >
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className={SECTION_LABEL}>Soubor CSV</span>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,.tsv,text/csv,text/plain"
              className="sr-only"
              id="cold-import-file"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                setError(null)
              }}
            />
            <label
              htmlFor="cold-import-file"
              className="flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded-box border border-dashed border-navy-200 px-4 py-6 text-center transition-colors hover:bg-navy-50 focus-within:ring-2 focus-within:ring-ring dark:hover:bg-navy-900"
            >
              <FileUp size={22} strokeWidth={1.5} aria-hidden className="text-quiet" />
              <span className="text-[15px] font-semibold text-ink">{file ? file.name : 'Vybrat soubor'}</span>
              <span className="text-sm text-quiet">Z Excelu: Soubor › Uložit jako › CSV. Nejvýš 2 MB a 5 000 řádků.</span>
            </label>
            {file && (
              <button
                type="button"
                className="self-start text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200"
                onClick={() => {
                  setFile(null)
                  if (fileRef.current) fileRef.current.value = ''
                }}
              >
                Odebrat soubor
              </button>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="cold-import-text" className={SECTION_LABEL}>
              Nebo vložte tabulku
            </label>
            <textarea
              id="cold-import-text"
              value={text}
              disabled={file !== null}
              onChange={(e) => setText(e.target.value)}
              placeholder={'V Excelu nebo Google Sheets označte tabulku i s hlavičkou, zkopírujte a vložte sem.'}
              rows={5}
              className={cn(FIELD_CLASS, 'h-auto min-h-[120px] py-2.5 font-num text-sm disabled:opacity-50')}
            />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label htmlFor="cold-import-industry" className={SECTION_LABEL}>
              Obor celého seznamu (nepovinné)
            </label>
            <Input
              id="cold-import-industry"
              value={industry}
              maxLength={80}
              list="cold-import-industries"
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="Použije se, když seznam nemá sloupec Obor"
            />
            <datalist id="cold-import-industries">
              {industries.map((i) => (
                <option key={i} value={i} />
              ))}
            </datalist>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="cold-import-name" className={SECTION_LABEL}>
              Název seznamu (nepovinné)
            </label>
            <Input
              id="cold-import-name"
              value={listName}
              maxLength={120}
              onChange={(e) => setListName(e.target.value)}
              placeholder="Jinak podle názvu souboru"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!canContinue}>
            {busy ? 'Čtu seznam…' : 'Pokračovat'}
          </Button>
        </div>
      </form>
    )
  }

  const skippedEntries = Object.entries(preview.skipped) as [SkipReason, number][]
  const used = new Map<number, string>()
  if (mapping) for (const f of COLD_FIELDS) if (mapping[f] !== null) used.set(mapping[f] as number, COLD_FIELD_LABELS[f])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold text-ink">
          Přibude {firms(preview.importable)}
          <span className="font-normal text-quiet"> z {preview.totalRows} {plural(preview.totalRows, 'řádku', 'řádků', 'řádků')}</span>
        </p>
        {skippedEntries.length > 0 ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-quiet">
            {skippedEntries.map(([reason, n]) => (
              <li key={reason}>
                <span className="font-num text-ink">{n}</span> {SKIP_LABELS[reason]}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-quiet">Nic se nepřeskočí.</p>
        )}
      </div>

      <fieldset className="flex flex-col gap-3" disabled={busy}>
        <legend className={cn(SECTION_LABEL, 'mb-2')}>Který sloupec je co</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COLD_FIELDS.map((f) => (
            <label key={f} className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
              {COLD_FIELD_LABELS[f]}
              {f === 'phone' && <span className="sr-only"> (povinné)</span>}
              <select
                className={FIELD_CLASS}
                value={mapping?.[f] ?? ''}
                onChange={(e) => {
                  const value = e.target.value === '' ? null : Number(e.target.value)
                  const next = { ...(mapping as ColumnMapping), [f]: value }
                  setMapping(next)
                  void loadPreview({ mapping: next })
                }}
              >
                <option value="">Nepoužít</option>
                {preview.columns.map((c, i) => (
                  <option key={i} value={i}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
          <input
            type="checkbox"
            className="h-5 w-5 accent-navy-700"
            checked={hasHeader ?? false}
            onChange={(e) => {
              setHasHeader(e.target.checked)
              void loadPreview({ hasHeader: e.target.checked, mapping: null })
            }}
          />
          První řádek je hlavička
        </label>
      </fieldset>

      <div className="flex flex-col gap-2">
        <span className={SECTION_LABEL}>Prvních {preview.sample.length} řádků</span>
        <div className="max-w-full overflow-x-auto rounded-box border border-navy-100">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-navy-100 text-left">
                {preview.columns.map((c, i) => (
                  <th key={i} scope="col" className="px-3 py-2 align-bottom font-semibold text-ink">
                    <span className="block text-xs uppercase tracking-wide text-quiet">{used.get(i) ?? 'Nepoužito'}</span>
                    {c}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-quiet">
                  Stav
                </th>
              </tr>
            </thead>
            <tbody>
              {preview.sample.map((r, ri) => (
                <tr key={ri} className="border-b border-navy-100 last:border-b-0">
                  {preview.columns.map((_, ci) => (
                    <td key={ci} className={cn('max-w-[220px] truncate px-3 py-2', !used.has(ci) && 'text-quiet')}>
                      {r.cells[ci] ?? ''}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.status === 'ok' ? <span className="font-semibold text-ink">Přibude</span> : <span className="text-quiet">{SKIP_LABELS[r.status]}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-quiet">
          Čteno jako {preview.encoding === 'utf-8' ? 'UTF-8' : 'Windows-1250'}, oddělovač{' '}
          {preview.delimiter === '\t' ? 'tabulátor' : preview.delimiter === ';' ? 'středník' : 'čárka'}.
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:max-w-md">
        <label htmlFor="cold-import-name-2" className={SECTION_LABEL}>
          Název seznamu
        </label>
        <Input id="cold-import-name-2" value={listName} maxLength={120} onChange={(e) => setListName(e.target.value)} />
      </div>

      {mapping && mapping.industry === null && (
        <div className="flex flex-col gap-2 sm:max-w-md">
          <label htmlFor="cold-import-industry-2" className={SECTION_LABEL}>
            Obor celého seznamu
          </label>
          <Input
            id="cold-import-industry-2"
            value={industry}
            maxLength={80}
            list="cold-import-industries-2"
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="Třeba Kadeřnictví"
          />
          <datalist id="cold-import-industries-2">
            {industries.map((i) => (
              <option key={i} value={i} />
            ))}
          </datalist>
          <p className="text-sm text-quiet">
            {industry.trim()
              ? 'Všechny firmy ze seznamu dostanou tenhle obor.'
              : 'Seznam nemá sloupec Obor. Bez oboru firmy v Přehledu podle oborů neuvidíte; doplnit ho jde i později v Importech.'}
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void commit()} disabled={busy || preview.importable === 0}>
          {busy ? 'Pracuji…' : `Nahrát ${firms(preview.importable)}`}
        </Button>
        <Button variant="ghost" onClick={() => setStep('input')} disabled={busy}>
          Zpět
        </Button>
      </div>
    </div>
  )
}
