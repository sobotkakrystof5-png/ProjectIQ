import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { downloadFile } from '@/lib/chat/storage'
import { createZip, type ZipEntry } from '@/lib/ws/zip'
import {
  costsExportCsv,
  exportDocNames,
  splitExportParts,
  totalsByCurrency,
  type ExportDoc,
  type ExportPart,
  type ExportRow,
} from './export-model'

/**
 * Export nákladů za rok (R-202, NA02). Přehled = výdaje z nákladů v Penězích
 * s datem v roce (fixní náklad tedy tolikrát, kolikrát se zapsal); doklady =
 * uložené doklady vystavené v roce. Bez migrace 179 vrací `ready: false`.
 */

const TOLERATED = new Set(['42P01', '42703'])
const pgCode = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : undefined

export type CostsExportData = {
  ready: boolean
  year: number
  rows: ExportRow[]
  docs: ExportDoc[]
  names: Map<string, string>
  parts: ExportPart[]
}

export type CostsExportSummary = {
  ready: boolean
  year: number
  years: number[]
  rows: number
  totals: { currency: string; amount: number }[]
  docs: number
  parts: { index: number; docs: number; bytes: number }[]
}

export async function loadCostsExport(year: number): Promise<CostsExportData> {
  const from = `${year}-01-01`
  const to = `${year + 1}-01-01`
  try {
    const [rows, docs] = await adminDb.batch([
      q`SELECT t.date::text AS date, coalesce(c.name, t.note, 'Náklad') AS name, c.supplier_ico, c.category, c.cost_type,
               t.amount::float AS amount, t.currency,
               (SELECT d.supplier_name FROM cost_documents d WHERE d.cost_id = c.id AND d.status = 'confirmed'
                 ORDER BY d.confirmed_at DESC LIMIT 1) AS supplier_name,
               ARRAY(SELECT d.id::text FROM cost_documents d
                     WHERE d.status = 'confirmed' AND d.cost_id = c.id
                       AND (d.id = c.document_id
                            OR date_trunc('month', coalesce(d.issued_on, d.confirmed_at::date)) = date_trunc('month', t.date))
                     ORDER BY d.issued_on NULLS LAST, d.id) AS doc_ids
        FROM finance_transactions t
        JOIN costs c ON c.id = t.source_cost_id
        WHERE t.type = 'expense' AND t.date >= ${from}::date AND t.date < ${to}::date
        ORDER BY t.date, c.name, t.id`,
      q`SELECT id::text, mime, size_bytes, storage_path, coalesce(issued_on, confirmed_at::date)::text AS doc_date,
               supplier_name, document_number
        FROM cost_documents
        WHERE status = 'confirmed' AND coalesce(issued_on, confirmed_at::date) >= ${from}::date
          AND coalesce(issued_on, confirmed_at::date) < ${to}::date
        ORDER BY coalesce(issued_on, confirmed_at::date), id`,
    ])
    const exportRows = (rows as unknown as ExportRow[]).map((r) => ({ ...r, amount: Number(r.amount), doc_ids: r.doc_ids ?? [] }))
    const exportDocs = (docs as unknown as ExportDoc[]).map((d) => ({ ...d, size_bytes: Number(d.size_bytes) }))
    return {
      ready: true,
      year,
      rows: exportRows,
      docs: exportDocs,
      names: exportDocNames(exportDocs),
      parts: splitExportParts(exportDocs),
    }
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return { ready: false, year, rows: [], docs: [], names: new Map(), parts: [] }
    throw err
  }
}

/** Roky, za které je co exportovat, od nejnovějšího. */
export async function costExportYears(): Promise<number[]> {
  try {
    const rows = await adminDb<{ year: number }>`
      SELECT DISTINCT extract(year FROM t.date)::int AS year FROM finance_transactions t
      WHERE t.type = 'expense' AND t.source_cost_id IS NOT NULL
      UNION
      SELECT DISTINCT extract(year FROM coalesce(issued_on, confirmed_at::date))::int FROM cost_documents WHERE status = 'confirmed'
      ORDER BY 1 DESC
    `
    return rows.map((r) => Number(r.year)).filter((y) => Number.isInteger(y))
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return []
    throw err
  }
}

export function summarizeExport(data: CostsExportData, years: number[]): CostsExportSummary {
  return {
    ready: data.ready,
    year: data.year,
    years,
    rows: data.rows.length,
    totals: totalsByCurrency(data.rows),
    docs: data.docs.length,
    parts: data.parts.map((p) => ({ index: p.index, docs: p.docIds.length, bytes: p.bytes })),
  }
}

export function exportCsv(data: CostsExportData): string {
  return costsExportCsv(data.rows, data.names)
}

/**
 * Jedna část ZIP s doklady. Soubor, který v úložišti chybí, se nevynechá
 * potichu: vypíše se do `chybi.txt`.
 */
export async function exportZipPart(
  data: CostsExportData,
  index: number,
  download: (path: string) => Promise<Uint8Array | null> = downloadFile,
): Promise<Uint8Array | null> {
  const part = data.parts.find((p) => p.index === index)
  if (!part) return null
  const byId = new Map(data.docs.map((d) => [d.id, d]))
  const entries: ZipEntry[] = []
  const missing: string[] = []
  for (const id of part.docIds) {
    const doc = byId.get(id)
    const name = data.names.get(id)
    if (!doc || !name) continue
    const bytes = await download(doc.storage_path)
    if (bytes) entries.push({ name, data: bytes })
    else missing.push(name)
  }
  if (missing.length) {
    entries.push({ name: 'chybi.txt', data: `Tyto doklady se nepodařilo načíst z úložiště:\r\n${missing.join('\r\n')}\r\n` })
  }
  return createZip(entries)
}
