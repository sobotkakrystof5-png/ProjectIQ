import 'server-only'
import { randomUUID } from 'crypto'
import { adminDb, q, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { decodeBytes, parseTable, type Delimiter } from '@/lib/admin/cold/csv-parse'
import {
  COLD_FIELDS,
  EMPTY_MAPPING,
  guessByContent,
  guessMapping,
  normalizeRow,
  type ColdRow,
  type ColumnMapping,
  type SkipReason,
} from '@/lib/admin/cold/columns'
import { normalizePhone } from '@/lib/contacts/normalize'
import { canonicalIndustry } from '@/lib/admin/cold/industry'
import { loadIndustryAliasMap } from '@/lib/admin/cold/industry-aliases'

/**
 * Import seznamu firem pro cold calling (R-179, plán oddíl 5, CC01).
 *
 * Náhled i zápis dělá stejná funkce nad stejným vstupem: prohlížeč pošle soubor
 * (nebo vložený text) znovu, mezi kroky se na serveru nic neukládá.
 * Duplicity se přeskočí: v souboru, v cold callingu (včetně Nevolat), v Kontaktech,
 * v Hovorech a u AI asistenta (D-C1: známou firmu znovu neobvoláváme).
 */

export const COLD_IMPORT_MAX_BYTES = 2 * 1024 * 1024
export const COLD_IMPORT_MAX_ROWS = 5000
/** Víc sloupců seznam firem nemá; víc znamená špatný oddělovač nebo podvržený soubor. */
export const COLD_IMPORT_MAX_COLUMNS = 50
const SAMPLE_ROWS = 20

export type ImportInput = {
  bytes: Uint8Array
  fileName: string | null
  /** `null` = poznat z prvního řádku. */
  hasHeader: boolean | null
  /** `null` = přiřadit automaticky. */
  mapping: ColumnMapping | null
  listName: string | null
  defaultIndustry: string | null
}

export type ImportPreview = {
  delimiter: Delimiter
  encoding: 'utf-8' | 'windows-1250'
  hasHeader: boolean
  /** Popisky sloupců: hlavička, nebo „Sloupec 1…". */
  columns: string[]
  mapping: ColumnMapping
  totalRows: number
  importable: number
  skipped: Partial<Record<SkipReason, number>>
  sample: { cells: string[]; status: 'ok' | SkipReason }[]
  listName: string
}

export type ImportFail = { ok: false; error: string }

type Classified = { cells: string[]; status: 'ok' | SkipReason; row?: ColdRow }

const lastNine = (phone: string) => phone.replace(/\D/g, '').slice(-9)

/** Telefony, které už známe, a proč (pořadí = přednost důvodu). Sdílí i ruční přidání firmy. */
export async function knownPhones(phones: string[]): Promise<Map<string, SkipReason>> {
  const known = new Map<string, SkipReason>()
  if (phones.length === 0) return known
  const tails = [...new Set(phones.map(lastNine))]
  // Hovory a AI asistent mají telefon tak, jak ho kdo napsal: porovná se posledních
  // devět číslic a shoda se potvrdí normalizací tady.
  const tailMatch = (table: 'client_leads' | 'outreach_leads') =>
    table === 'client_leads'
      ? q`SELECT phone FROM client_leads WHERE phone IS NOT NULL AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = ANY(${tails}::text[])`
      : q`SELECT phone FROM outreach_leads WHERE phone IS NOT NULL AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = ANY(${tails}::text[])`

  const run = async (query: ReturnType<typeof q>): Promise<AdminRow[]> => {
    try {
      return (await adminDb.batch([query]))[0]
    } catch (err) {
      // Tabulka z pozdější migrace (AI asistent, 114) nemusí všude být.
      if (isMissingSchema(err)) return []
      throw err
    }
  }
  const [cold, contacts, calls, assistant] = await Promise.all([
    run(q`SELECT phone, status FROM cold_leads WHERE phone = ANY(${phones}::text[])`),
    run(q`SELECT phone FROM contacts WHERE merged_into IS NULL AND phone = ANY(${phones}::text[])`),
    run(tailMatch('client_leads')),
    run(tailMatch('outreach_leads')),
  ])
  const wanted = new Set(phones)
  const mark = (rows: AdminRow[], reason: SkipReason | ((r: AdminRow) => SkipReason)) => {
    for (const r of rows) {
      const phone = normalizePhone(String(r.phone ?? ''))
      if (!phone || !wanted.has(phone) || known.has(phone)) continue
      known.set(phone, typeof reason === 'function' ? reason(r) : reason)
    }
  }
  mark(cold, (r) => (r.status === 'do_not_call' ? 'do_not_call' : 'cold'))
  mark(calls, 'calls')
  mark(contacts, 'contact')
  mark(assistant, 'assistant')
  return known
}

function defaultListName(fileName: string | null): string {
  const base = fileName?.replace(/\.[a-z0-9]{1,5}$/i, '').trim()
  if (base) return base.slice(0, 120)
  const d = new Date()
  return `Vložený seznam ${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`
}

function sanitizeMapping(mapping: ColumnMapping, width: number): ColumnMapping {
  const out: ColumnMapping = { ...EMPTY_MAPPING }
  for (const field of COLD_FIELDS) {
    const idx = mapping[field]
    out[field] = idx !== null && Number.isInteger(idx) && idx >= 0 && idx < width ? idx : null
  }
  return out
}

/** Rozebere vstup a roztřídí řádky; s databází jen kvůli duplicitám. */
async function analyze(input: ImportInput): Promise<(ImportPreview & { rows: Classified[] }) | ImportFail> {
  const { text, encoding } = decodeBytes(input.bytes)
  const table = parseTable(text)
  if (table.rows.length === 0) return { ok: false, error: 'V souboru nejsou žádné řádky.' }

  const first = table.rows[0]
  const headerGuess = guessMapping(first)
  const firstHasPhone = first.some((c) => normalizePhone(c) !== null && c.replace(/\D/g, '').length >= 9)
  const hasHeader = input.hasHeader ?? (headerGuess.matched >= 1 && !firstHasPhone)
  const body = hasHeader ? table.rows.slice(1) : table.rows
  if (body.length === 0) return { ok: false, error: 'V souboru je jen hlavička, žádné firmy.' }
  if (body.length > COLD_IMPORT_MAX_ROWS) {
    return { ok: false, error: `Seznam má ${body.length} řádků. Najednou jde nahrát nejvýš ${COLD_IMPORT_MAX_ROWS}, rozdělte ho prosím.` }
  }

  const width = table.rows.reduce((w, r) => Math.max(w, r.length), 0)
  if (width > COLD_IMPORT_MAX_COLUMNS) {
    return { ok: false, error: `Tabulka má ${width} sloupců. Nahrát jde nejvýš ${COLD_IMPORT_MAX_COLUMNS}, zkontrolujte prosím oddělovač.` }
  }
  const columns = Array.from({ length: width }, (_, i) => (hasHeader && first[i] ? first[i].slice(0, 60) : `Sloupec ${i + 1}`))
  const mapping = sanitizeMapping(input.mapping ?? (hasHeader ? headerGuess.mapping : guessByContent(body)), width)

  const classified: Classified[] = []
  const seen = new Set<string>()
  for (const cells of body) {
    const res = normalizeRow(cells, mapping, input.defaultIndustry)
    if (!res.ok) {
      classified.push({ cells, status: res.reason })
      continue
    }
    if (seen.has(res.row.phone)) {
      classified.push({ cells, status: 'in_file' })
      continue
    }
    seen.add(res.row.phone)
    classified.push({ cells, status: 'ok', row: res.row })
  }

  const [known, custom] = await Promise.all([knownPhones([...seen]), loadIndustryAliasMap()])
  // Vlastní stejné obory (CC05): klíč oboru rovnou podle Importy › Stejné obory.
  for (const item of classified) if (item.row) item.row.industry_key = canonicalIndustry(item.row.industry_key, custom)
  for (const item of classified) {
    if (item.status === 'ok' && item.row) {
      const reason = known.get(item.row.phone)
      if (reason) item.status = reason
    }
  }

  const skipped: Partial<Record<SkipReason, number>> = {}
  for (const item of classified) if (item.status !== 'ok') skipped[item.status] = (skipped[item.status] ?? 0) + 1

  return {
    delimiter: table.delimiter,
    encoding,
    hasHeader,
    columns,
    mapping,
    totalRows: body.length,
    importable: classified.filter((c) => c.status === 'ok').length,
    skipped,
    sample: classified.slice(0, SAMPLE_ROWS).map((c) => ({ cells: c.cells.slice(0, width).map((x) => x.slice(0, 120)), status: c.status })),
    listName: input.listName?.trim().slice(0, 120) || defaultListName(input.fileName),
    rows: classified,
  }
}

/** Náhled: co se stane, když se seznam nahraje. Nic nezapisuje. */
export async function previewColdImport(input: ImportInput): Promise<{ ok: true; preview: ImportPreview } | ImportFail> {
  const res = await analyze(input)
  if ('ok' in res) return res
  const { rows: _rows, ...preview } = res
  return { ok: true, preview }
}

/** Zápis: seznam a firmy jednou dávkou (jedna transakce na Neonu). */
export async function commitColdImport(
  input: ImportInput,
): Promise<{ ok: true; listId: string; imported: number; skipped: number; listName: string } | ImportFail> {
  const res = await analyze(input)
  if ('ok' in res) return res
  const rows = res.rows.filter((c) => c.status === 'ok' && c.row).map((c) => c.row as ColdRow)
  if (rows.length === 0) return { ok: false, error: 'Není co nahrát: všechny firmy už znáte, nebo nemají telefon.' }

  const listId = randomUUID()
  const industry = input.defaultIndustry?.trim().slice(0, 80) || null
  const fileName = input.fileName?.slice(0, 200) ?? null
  const payload = JSON.stringify(rows)
  const [, inserted] = await adminDb.batch([
    q`INSERT INTO cold_lists (id, name, default_industry, file_name, row_count, caller_id)
      VALUES (${listId}, ${res.listName}, ${industry}, ${fileName}, ${res.totalRows},
              (SELECT id FROM cold_callers WHERE active ORDER BY created_at LIMIT 1))`,
    // `created_at` posunutý o pořadí řádku: fronta volá nové firmy v pořadí ze souboru
    // (plán oddíl 7) a v jedné transakci by jinak měly všechny stejný čas.
    q`INSERT INTO cold_leads (list_id, company, contact_name, phone, email, website, ico, city, industry, industry_key, note, created_at)
      SELECT ${listId}, e.v->>'company', e.v->>'contact_name', e.v->>'phone', e.v->>'email', e.v->>'website',
             e.v->>'ico', e.v->>'city', e.v->>'industry', e.v->>'industry_key', e.v->>'note',
             now() + e.ord * interval '1 microsecond'
      FROM jsonb_array_elements(${payload}::jsonb) WITH ORDINALITY AS e(v, ord)
      ON CONFLICT (phone) DO NOTHING
      RETURNING id`,
    q`UPDATE cold_lists
      SET imported_count = (SELECT count(*) FROM cold_leads WHERE list_id = ${listId}),
          skipped_count = ${res.totalRows} - (SELECT count(*) FROM cold_leads WHERE list_id = ${listId})
      WHERE id = ${listId}`,
  ])
  const imported = inserted.length
  return { ok: true, listId, imported, skipped: res.totalRows - imported, listName: res.listName }
}
