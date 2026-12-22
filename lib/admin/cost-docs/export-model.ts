import { toCsv, type CsvValue } from '@/lib/ws/csv'
import { COST_CATEGORY_LABELS, COST_TYPE_LABELS, type CostCategory, type CostType } from '@/lib/types'
import { COST_DOC_EXT, type CostDocMime } from './model'

/**
 * Export nákladů za rok (R-202, NA02): přehled v CSV a doklady v ZIP.
 * Jen čisté funkce, databázi a úložiště řeší `export.ts`.
 *
 * Vercel pustí odpověď nanejvýš 4,5 MB, proto doklady chodí po částech
 * (`COST_EXPORT_PART_BYTES`) a přehled je samostatný soubor.
 */

export const COST_EXPORT_PART_BYTES = 4 * 1024 * 1024

export type ExportDoc = {
  id: string
  mime: string
  size_bytes: number
  storage_path: string
  /** Datum vystavení, jinak den uložení. */
  doc_date: string
  supplier_name: string | null
  document_number: string | null
}

export type ExportRow = {
  date: string
  name: string
  supplier_name: string | null
  supplier_ico: string | null
  category: string | null
  cost_type: string
  amount: number
  currency: string
  doc_ids: string[]
}

export type ExportPart = { index: number; docIds: string[]; bytes: number }

/** Bez diakritiky a znaků, které v názvu souboru dělají potíže. */
function slug(text: string | null, max: number): string {
  if (!text) return ''
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '')
}

/** Název dokladu v ZIP: `2026-03-14_Wedos_2026001.pdf`. Stejný název dostane přípona `_2`. */
export function exportDocNames(docs: ExportDoc[]): Map<string, string> {
  const names = new Map<string, string>()
  const used = new Set<string>()
  for (const doc of docs) {
    const ext = COST_DOC_EXT[doc.mime as CostDocMime] ?? 'bin'
    const parts = [doc.doc_date.slice(0, 10), slug(doc.supplier_name, 40) || 'doklad', slug(doc.document_number, 30)].filter(Boolean)
    const base = parts.join('_')
    let name = `${base}.${ext}`
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}_${n}.${ext}`
    used.add(name.toLowerCase())
    names.set(doc.id, name)
  }
  return names
}

/** Rozdělí doklady do částí ZIP; doklad větší než strop jde do vlastní části. */
export function splitExportParts(docs: ExportDoc[], max = COST_EXPORT_PART_BYTES): ExportPart[] {
  const parts: ExportPart[] = []
  let current: ExportPart | null = null
  for (const doc of docs) {
    if (!current || (current.docIds.length > 0 && current.bytes + doc.size_bytes > max)) {
      current = { index: parts.length + 1, docIds: [], bytes: 0 }
      parts.push(current)
    }
    current.docIds.push(doc.id)
    current.bytes += doc.size_bytes
  }
  return parts
}

/** Součty po měnách; měny se nesčítají (D-NA8). */
export function totalsByCurrency(rows: ExportRow[]): { currency: string; amount: number }[] {
  const sums = new Map<string, number>()
  for (const row of rows) sums.set(row.currency, (sums.get(row.currency) ?? 0) + row.amount)
  return [...sums.entries()]
    .sort(([a], [b]) => (a === 'CZK' ? -1 : b === 'CZK' ? 1 : a.localeCompare(b)))
    .map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
}

/** Částka s desetinnou čárkou, jak ji čte český Excel. */
export function csvAmount(amount: number): string {
  return amount.toFixed(2).replace('.', ',')
}

export const COST_EXPORT_HEADER = ['Datum', 'Náklad', 'Dodavatel', 'IČO', 'Kam patří', 'Jak často', 'Částka', 'Měna', 'Doklad v ZIP']

/** Přehled výdajů za rok jako CSV; na konci součet za každou měnu. */
export function costsExportCsv(rows: ExportRow[], names: Map<string, string>): string {
  const body: CsvValue[][] = rows.map((row) => [
    row.date,
    row.name,
    row.supplier_name,
    row.supplier_ico,
    COST_CATEGORY_LABELS[(row.category ?? 'all') as CostCategory] ?? row.category,
    COST_TYPE_LABELS[row.cost_type as CostType] ?? row.cost_type,
    csvAmount(row.amount),
    row.currency,
    row.doc_ids.map((id) => names.get(id)).filter(Boolean).join(', '),
  ])
  const totals: CsvValue[][] = totalsByCurrency(rows).map((t) => [`Celkem ${t.currency}`, '', '', '', '', '', csvAmount(t.amount), t.currency, ''])
  return toCsv(COST_EXPORT_HEADER, totals.length ? [...body, [], ...totals] : body)
}

/** Rok z adresy: jen rozumné roky, jinak null. */
export function parseExportYear(raw: string | null, currentYear: number): number | null {
  if (!raw || !/^\d{4}$/.test(raw)) return null
  const year = Number(raw)
  return year >= 2000 && year <= currentYear + 1 ? year : null
}
