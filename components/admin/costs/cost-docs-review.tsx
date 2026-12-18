'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { FileText, Paperclip } from 'lucide-react'
import {
  attachCostDocAction,
  confirmCostDocAction,
  rejectCostDocAction,
  undoCostDocAction,
} from '@/app/cost-docs-actions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { cn } from '@/lib/ws/utils'
import { COST_CATEGORY_LABELS, type CostCategory } from '@/lib/types'
import { COST_DOC_CATEGORIES, costNameFor } from '@/lib/admin/cost-docs/model'
import type { CostDocDuplicate, FixedCostOption, PendingCostDoc } from '@/lib/admin/cost-docs/documents'
import { formatMoney } from '@/lib/money-currency'
import { CostDocsDropZone } from './cost-docs-upload'

/**
 * Doklady Ke kontrole (R-202, NA01). Každý doklad má vedle sebe soubor
 * a předvyplněný formulář; náklad vznikne až po „Uložit náklad" (D-NA1).
 * Pole, která AI nenašla, jsou zvýrazněná.
 */

const fileHref = (id: string) => `/api/costs/documents/${id}`

const selectClass =
  'h-11 w-full rounded-chip border border-input bg-surface px-3.5 text-[15px] text-ink focus-visible:border-navy-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30'

const missingClass = 'border-signal-line bg-signal-bg'

function Field({ label, missing, hint, children }: { label: string; missing?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium text-ink">
        {label}
        {missing && <span className="ml-1.5 font-normal text-signal-ink">· AI nenašla</span>}
      </span>
      {children}
      {hint && <span className="text-xs text-quiet">{hint}</span>}
    </label>
  )
}

function formatDay(iso: string | null): string {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${Number(d)}. ${Number(m)}. ${y}`
}

function DuplicateNote({ duplicate }: { duplicate: CostDocDuplicate }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Badge variant="signal">Tohle už máte</Badge>
      <span className="text-quiet">
        {duplicate.reason === 'number' ? 'Stejné IČO a číslo dokladu' : 'Stejný dodavatel, částka a datum'}:{' '}
        {duplicate.name}
        {duplicate.issuedOn ? `, ${formatDay(duplicate.issuedOn)}` : ''}
        {duplicate.status === 'pending' ? ' (taky čeká na kontrolu)' : ''}.
      </span>
      <a href={fileHref(duplicate.id)} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-medium text-navy-700 underline-offset-2 hover:underline">
        Otevřít dřívější doklad
      </a>
    </div>
  )
}

function Preview({ doc }: { doc: PendingCostDoc }) {
  if (doc.mime.startsWith('image/') && doc.mime !== 'image/heic') {
    return (
      <a href={fileHref(doc.id)} target="_blank" rel="noopener" className="block overflow-hidden rounded-chip border border-navy-100 bg-navy-50">
        {/* eslint-disable-next-line @next/next/no-img-element -- soubor z vlastní admin routy, bez optimalizace */}
        <img src={fileHref(doc.id)} alt={`Doklad ${doc.originalName ?? ''}`} className="max-h-72 w-full object-contain" loading="lazy" />
      </a>
    )
  }
  return (
    <a
      href={fileHref(doc.id)}
      target="_blank"
      rel="noopener"
      className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-chip border border-navy-100 bg-navy-50 p-4 text-center text-sm text-navy-700 hover:bg-navy-100"
    >
      <FileText size={24} strokeWidth={1.5} aria-hidden="true" />
      <span className="w-full truncate" title={doc.originalName ?? undefined}>{doc.originalName ?? 'Doklad'}</span>
      <span className="text-xs text-quiet">Otevřít doklad</span>
    </a>
  )
}

type FormState = {
  name: string
  supplierName: string
  supplierIco: string
  documentNumber: string
  issuedOn: string
  dueOn: string
  amount: string
  currency: 'CZK' | 'EUR'
  category: CostCategory
  note: string
}

const initialForm = (doc: PendingCostDoc): FormState => {
  const ledgerCurrency = doc.currency === 'EUR' ? 'EUR' : 'CZK'
  // Částka v jiné měně než CZK/EUR se do formuláře nepřebírá: náklad se zapíše tím, co strhla banka.
  const keepAmount = doc.amount !== null && (doc.currency === null || doc.currency === 'CZK' || doc.currency === 'EUR')
  return {
    name: costNameFor({ supplier_name: doc.supplierName, document_number: doc.documentNumber, original_name: doc.originalName }),
    supplierName: doc.supplierName ?? '',
    supplierIco: doc.supplierIco ?? '',
    documentNumber: doc.documentNumber ?? '',
    issuedOn: doc.issuedOn ?? '',
    dueOn: doc.dueOn ?? '',
    amount: keepAmount ? String(doc.amount) : '',
    currency: ledgerCurrency,
    category: doc.category,
    note: '',
  }
}

const orNull = (v: string) => (v.trim() ? v.trim() : null)

function CostDocCard({ doc, fixedCosts }: { doc: PendingCostDoc; fixedCosts: FixedCostOption[] }) {
  const router = useRouter()
  const [form, setForm] = useState<FormState>(() => initialForm(doc))
  const [duplicate, setDuplicate] = useState<CostDocDuplicate | null>(doc.duplicate)
  const [attachTo, setAttachTo] = useState<string>('')
  const [showAttach, setShowAttach] = useState(false)
  const [pending, start] = useTransition()
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((prev) => ({ ...prev, [key]: value }))

  const foreign = doc.currency && doc.currency !== 'CZK' && doc.currency !== 'EUR' ? doc.currency : null
  const ai = !doc.extractError
  const undo = () =>
    start(async () => {
      const res = await undoCostDocAction(doc.id)
      if (!res.ok) toast.error(res.error)
      router.refresh()
    })

  const save = () =>
    start(async () => {
      const amount = Number(form.amount.replace(',', '.').replace(/\s/g, ''))
      const res = await confirmCostDocAction({
        id: doc.id,
        name: form.name,
        supplierName: orNull(form.supplierName),
        supplierIco: orNull(form.supplierIco.replace(/\s/g, '')),
        documentNumber: orNull(form.documentNumber),
        issuedOn: orNull(form.issuedOn),
        dueOn: orNull(form.dueOn),
        amount: Number.isFinite(amount) && form.amount.trim() ? amount : undefined,
        currency: form.currency,
        category: form.category,
        note: orNull(form.note),
        allowDuplicate: duplicate !== null,
      })
      if (!res.ok) {
        if (res.duplicate) setDuplicate(res.duplicate)
        toast.error(res.error, res.duplicate ? { description: 'Když to opravdu je jiný doklad, klepněte na Uložit i tak.' } : undefined)
        return
      }
      toast.success('Náklad uložený', { description: form.name, undo, duration: 10_000 })
      router.refresh()
    })

  const attach = () =>
    start(async () => {
      const res = await attachCostDocAction({ id: doc.id, costId: attachTo })
      if (!res.ok) return void toast.error(res.error)
      const cost = fixedCosts.find((c) => c.id === attachTo)
      toast.success('Doklad přiložený', { description: cost?.name, undo, duration: 10_000 })
      router.refresh()
    })

  const reject = () =>
    start(async () => {
      const res = await rejectCostDocAction(doc.id)
      if (!res.ok) return void toast.error(res.error)
      toast.message('Doklad zahozený', { undo, duration: 10_000 })
      router.refresh()
    })

  const idPrefix = `doc-${doc.id.slice(0, 8)}`
  return (
    <li className="grid gap-4 border-t border-navy-100 pt-5 first:border-t-0 first:pt-0 lg:grid-cols-[220px_1fr]">
      <div className="space-y-2">
        <Preview doc={doc} />
        {doc.source === 'email' && <p className="text-xs text-quiet">Přišlo e-mailem</p>}
      </div>

      <div className="min-w-0 space-y-4">
        {doc.extractError && <p className="rounded-chip bg-navy-50 px-3 py-2 text-sm text-quiet">{doc.extractError}</p>}
        {duplicate && <DuplicateNote duplicate={duplicate} />}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Za co">
              <Input id={`${idPrefix}-name`} value={form.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
          </div>
          <Field
            label="Dodavatel"
            missing={ai && !doc.supplierName}
            hint={doc.aiSupplierName && doc.aiSupplierName !== doc.supplierName ? `Podle rejstříku. Na dokladu: ${doc.aiSupplierName}` : undefined}
          >
            <Input
              value={form.supplierName}
              onChange={(e) => set('supplierName', e.target.value)}
              className={cn(ai && !doc.supplierName && missingClass)}
            />
          </Field>
          <Field label="IČO dodavatele">
            <Input inputMode="numeric" className="font-num" value={form.supplierIco} onChange={(e) => set('supplierIco', e.target.value)} />
          </Field>
          <Field label="Číslo dokladu">
            <Input value={form.documentNumber} onChange={(e) => set('documentNumber', e.target.value)} />
          </Field>
          <Field label="Vystaveno" missing={ai && !doc.issuedOn}>
            <Input type="date" value={form.issuedOn} onChange={(e) => set('issuedOn', e.target.value)} className={cn(ai && !doc.issuedOn && missingClass)} />
          </Field>
          <Field
            label="Částka"
            missing={ai && doc.amount === null}
            hint={foreign && doc.amount !== null ? `Doklad je v ${foreign} (${formatMoney(doc.amount, foreign)}). Napište, kolik vám strhli z účtu.` : undefined}
          >
            <Input
              inputMode="decimal"
              className={cn('font-num', ((ai && doc.amount === null) || foreign) && !form.amount && missingClass)}
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
            />
          </Field>
          <Field label="Měna">
            <select className={selectClass} value={form.currency} onChange={(e) => set('currency', e.target.value as 'CZK' | 'EUR')}>
              <option value="CZK">Koruny (CZK)</option>
              <option value="EUR">Eura (EUR)</option>
            </select>
          </Field>
          <Field label="Splatnost">
            <Input type="date" value={form.dueOn} onChange={(e) => set('dueOn', e.target.value)} />
          </Field>
          <Field label="Kam patří">
            <select className={selectClass} value={form.category} onChange={(e) => set('category', e.target.value as CostCategory)}>
              {COST_DOC_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {COST_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Poznámka">
              <Input value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="Volitelné" />
            </Field>
          </div>
        </div>

        {showAttach && (
          <div className="flex flex-col gap-2 rounded-chip bg-navy-50 p-3 sm:flex-row sm:items-end">
            <Field label="Fixní náklad, ke kterému doklad patří">
              <select className={selectClass} value={attachTo} onChange={(e) => setAttachTo(e.target.value)}>
                <option value="">Vyberte…</option>
                {fixedCosts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {formatMoney(c.amount, c.currency)}
                  </option>
                ))}
              </select>
            </Field>
            <Button variant="outline" onClick={attach} disabled={pending || !attachTo}>
              <Paperclip size={16} strokeWidth={1.5} />
              Přiložit
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={save} disabled={pending || !form.name.trim() || !form.amount.trim()}>
            {duplicate ? 'Uložit i tak' : 'Uložit náklad'}
          </Button>
          {fixedCosts.length > 0 && !showAttach && (
            <Button variant="outline" onClick={() => setShowAttach(true)} disabled={pending}>
              Patří k fixnímu nákladu
            </Button>
          )}
          <Button variant="ghost" onClick={reject} disabled={pending}>
            Zahodit
          </Button>
        </div>
      </div>
    </li>
  )
}

export function CostDocsReview({ docs, fixedCosts }: { docs: PendingCostDoc[]; fixedCosts: FixedCostOption[] }) {
  return (
    <Card>
      <h2 className={SECTION_LABEL}>Ke kontrole ({docs.length})</h2>
      <p className="mt-1 text-sm text-quiet">Zkontrolujte, co AI z dokladů vyčetla, a uložte. Nic se neuloží samo.</p>
      <ul className="mt-5 space-y-5">
        {docs.map((doc) => (
          <CostDocCard key={doc.id} doc={doc} fixedCosts={fixedCosts} />
        ))}
      </ul>
      <div className="mt-5">
        <CostDocsDropZone compact />
      </div>
    </Card>
  )
}
