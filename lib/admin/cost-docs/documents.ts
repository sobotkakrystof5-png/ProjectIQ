import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { chatStorageConfigured, deleteStoredFiles, putObject } from '@/lib/chat/storage'
import { isAiConfigured } from '@/lib/ai/models'
import { lookupIco, type AresLookup } from '@/lib/ares'
import { getPragueTodayISO } from '@/lib/prague-time'
import type { CostCategory } from '@/lib/types'
import { extractReceivedDocument, type ModelReader } from './extract'
import {
  aiCanRead,
  COST_DOC_AI_DAILY_DEFAULT,
  COST_DOC_EXT,
  COST_DOC_FILE_ERROR,
  COST_DOC_MAX_BYTES,
  COST_DOC_REJECTED_KEEP_DAYS,
  COST_DOC_SIZE_ERROR,
  COST_DOC_UNDO_SECONDS,
  costNameFor,
  retainUntil,
  sniffCostDocMime,
  type ConfirmInput,
  type CostDocMime,
} from './model'

/**
 * Doklady k nákladům (R-202, NA01): nahrání, přečtení AI, ARES, kategorie
 * z historie, duplicity, potvrzení člověkem, zahození a Zpět.
 *
 * Náklad vzniká **jen** v `confirmCostDocument` (D-NA1). Bez migrace 179
 * vrací všechno větu o čekající databázové změně, nic nepadá.
 */

export type DocResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; duplicate?: CostDocDuplicate }

const MIGRATION_ERROR = 'Půjde po nasazení databázové změny (migrace 179).'
const TOLERATED = new Set(['42P01', '42703'])
const pgCode = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : undefined

export type CostDocDeps = {
  upload?: (path: string, mime: string, bytes: Uint8Array) => Promise<void>
  remove?: (paths: string[]) => Promise<void>
  storageReady?: boolean
  reader?: ModelReader
  ares?: (ico: string) => Promise<AresLookup>
  aiReady?: boolean
  dailyLimit?: number
  today?: string
}

/** Denní strop čtení AI (D-NA2). Neplatná hodnota = výchozí 40. */
export function costsAiDailyLimit(): number {
  const raw = Number(process.env.COSTS_AI_DAILY_LIMIT)
  return Number.isInteger(raw) && raw >= 0 && raw <= 1000 ? raw : COST_DOC_AI_DAILY_DEFAULT
}

// ─── Nahrání a přečtení ──────────────────────────────────────────────────────

export type UploadInput = { bytes: Uint8Array; filename: string; source?: 'upload' | 'email' }

/** Uloží soubor, založí doklad „Ke kontrole" a hned ho nechá přečíst. Stejný soubor podruhé vrátí ten první. */
export async function uploadCostDocument(input: UploadInput, deps: CostDocDeps = {}): Promise<DocResult<{ id: string; sameFile: boolean }>> {
  if (!(deps.storageReady ?? chatStorageConfigured())) return { ok: false, error: 'Úložiště souborů není nastavené (SUPABASE_SERVICE_ROLE_KEY).' }
  if (input.bytes.length === 0) return { ok: false, error: 'Soubor je prázdný.' }
  if (input.bytes.length > COST_DOC_MAX_BYTES) return { ok: false, error: COST_DOC_SIZE_ERROR }
  const mime = sniffCostDocMime(input.bytes)
  if (!mime) return { ok: false, error: COST_DOC_FILE_ERROR }

  const sha256 = createHash('sha256').update(input.bytes).digest('hex')
  const today = deps.today ?? getPragueTodayISO()
  const originalName = cleanFilename(input.filename)

  try {
    const existing = await adminDb<{ id: string; status: string }>`SELECT id::text, status FROM cost_documents WHERE sha256 = ${sha256}`
    if (existing[0]) {
      // Zahozený doklad nahraný znovu = člověk si to rozmyslel, vrátí se Ke kontrole.
      if (existing[0].status === 'rejected') {
        await adminDb`UPDATE cost_documents SET status = 'pending', rejected_at = NULL WHERE id = ${existing[0].id}::uuid`
      }
      return { ok: true, id: existing[0].id, sameFile: true }
    }
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return { ok: false, error: MIGRATION_ERROR }
    throw err
  }

  const id = randomUUID()
  const path = `naklady/${today.slice(0, 4)}/${id}.${COST_DOC_EXT[mime]}`
  try {
    await (deps.upload ?? putObject)(path, mime, input.bytes)
  } catch (err) {
    console.error('[naklady] nahrání souboru selhalo:', err instanceof Error ? err.message : 'unknown')
    return { ok: false, error: 'Soubor se nepodařilo nahrát. Zkuste to prosím znovu.' }
  }

  const inserted = await adminDb<{ id: string }>`
    INSERT INTO cost_documents (id, status, source, storage_path, mime, size_bytes, sha256, original_name, retain_until)
    VALUES (${id}::uuid, 'pending', ${input.source ?? 'upload'}, ${path}, ${mime}, ${input.bytes.length}::int, ${sha256},
            ${originalName}, ${retainUntil(null, today)}::date)
    ON CONFLICT (sha256) DO NOTHING
    RETURNING id::text
  `
  if (!inserted[0]) {
    // Souběh: týž soubor právě nahrálo jiné okno. Náš soubor pryč, vrátí se ten první.
    await (deps.remove ?? deleteStoredFiles)([path]).catch(() => {})
    const first = await adminDb<{ id: string }>`SELECT id::text FROM cost_documents WHERE sha256 = ${sha256}`
    return { ok: true, id: first[0]?.id ?? id, sameFile: true }
  }

  await readCostDocument(id, input.bytes, mime, deps)
  return { ok: true, id, sameFile: false }
}

function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  return base.replace(/[\u0000-\u001f\u007f"<>]/g, '').trim().slice(0, 120) || 'doklad'
}

/** Přečte doklad modelem, doplní ARES a kategorii. Selhání se jen zapíše; doklad zůstane Ke kontrole. */
export async function readCostDocument(id: string, bytes: Uint8Array, mime: CostDocMime, deps: CostDocDeps = {}): Promise<void> {
  const today = deps.today ?? getPragueTodayISO()
  const aiReady = deps.aiReady ?? isAiConfigured()

  if (!aiCanRead(mime, bytes.length)) {
    const message = mime === 'image/heic' ? 'Fotku ve formátu HEIC AI nepřečte. Vyplňte údaje ručně.' : 'Fotka je na přečtení moc velká. Vyplňte údaje ručně.'
    await adminDb`UPDATE cost_documents SET extract_error = ${message} WHERE id = ${id}::uuid`
    return
  }
  if (!aiReady) {
    await adminDb`UPDATE cost_documents SET extract_error = 'Čtení dokladů není nastavené. Vyplňte údaje ručně.' WHERE id = ${id}::uuid`
    return
  }

  const limit = deps.dailyLimit ?? costsAiDailyLimit()
  const used = await adminDb<{ n: number }>`
    SELECT count(*)::int AS n FROM cost_documents
    WHERE ai_read_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Prague') AT TIME ZONE 'Europe/Prague')
  `
  if ((used[0]?.n ?? 0) >= limit) {
    const message = `Dnes už AI přečetla ${limit} dokladů, víc nejde. Vyplňte údaje ručně.`
    await adminDb`UPDATE cost_documents SET extract_error = ${message} WHERE id = ${id}::uuid`
    return
  }

  // Pokus se počítá do stropu i když selže: API se zavolalo.
  await adminDb`UPDATE cost_documents SET ai_read_at = now() WHERE id = ${id}::uuid`
  const result = await extractReceivedDocument({ bytes, mime }, deps.reader)
  if ('error' in result) {
    await adminDb`UPDATE cost_documents SET extract_error = ${result.error} WHERE id = ${id}::uuid`
    return
  }

  const data = result.data
  let supplierName = data.supplier_name
  let supplierDic = data.supplier_dic
  let supplierAddress: string | null = null
  // ARES je pravda, AI jen čte (D-NA7). Co přečetla AI, zůstává v `extracted`.
  if (data.supplier_ico) {
    const ares = await (deps.ares ?? lookupIco)(data.supplier_ico).catch((): AresLookup => ({ status: 'unavailable' }))
    if (ares.status === 'ok') {
      supplierName = ares.subject.name
      supplierAddress = ares.subject.address || null
      supplierDic = ares.subject.dic || supplierDic
    }
  }

  const category = (await categoryFromHistory(data.supplier_ico)) ?? data.category ?? 'all'
  await adminDb`
    UPDATE cost_documents SET
      extracted = ${JSON.stringify({ ...data, model: result.model })}::jsonb,
      extract_error = NULL,
      supplier_name = ${supplierName}, supplier_ico = ${data.supplier_ico}, supplier_dic = ${supplierDic},
      supplier_address = ${supplierAddress}, document_number = ${data.document_number},
      issued_on = ${data.issued_on}::date, due_on = ${data.due_on}::date, amount = ${data.amount}::numeric,
      currency = ${data.currency}, variable_symbol = ${data.variable_symbol}, category = ${category},
      retain_until = ${retainUntil(data.issued_on, today)}::date
    WHERE id = ${id}::uuid
  `
}

/** Kategorie posledního nákladu od stejného dodavatele (D-NA3) — zadarmo a přesně. */
export async function categoryFromHistory(ico: string | null): Promise<CostCategory | null> {
  if (!ico) return null
  const rows = await adminDb<{ category: CostCategory | null }>`
    SELECT category FROM costs WHERE supplier_ico = ${ico} AND category IS NOT NULL ORDER BY created_at DESC LIMIT 1
  `
  return rows[0]?.category ?? null
}

// ─── Seznam Ke kontrole ──────────────────────────────────────────────────────

export type CostDocDuplicate = { id: string; status: 'pending' | 'confirmed'; name: string; issuedOn: string | null; reason: 'number' | 'amount' }

export type PendingCostDoc = {
  id: string
  source: 'upload' | 'email'
  mime: CostDocMime
  originalName: string | null
  extractError: string | null
  supplierName: string | null
  supplierIco: string | null
  supplierAddress: string | null
  aiSupplierName: string | null
  documentNumber: string | null
  issuedOn: string | null
  dueOn: string | null
  amount: number | null
  currency: string | null
  variableSymbol: string | null
  category: CostCategory
  createdAt: string
  duplicate: CostDocDuplicate | null
}

export type FixedCostOption = { id: string; name: string; amount: number; currency: string }

export type CostDocsState = { ready: boolean; storage: boolean; pending: PendingCostDoc[]; fixedCosts: FixedCostOption[] }

/**
 * Duplicita (D-NA4): stejné IČO + číslo dokladu, nebo stejný dodavatel +
 * částka + datum. Zahozené doklady se nepočítají. `$1` = id dokladu.
 */
const DUPLICATE_SQL = `
  SELECT o.id::text, o.status, o.supplier_name, o.document_number, o.original_name, o.issued_on::text,
         CASE WHEN o.supplier_ico IS NOT NULL AND o.supplier_ico = d.supplier_ico
                   AND o.document_number IS NOT NULL AND o.document_number = d.document_number
              THEN 'number' ELSE 'amount' END AS reason
  FROM cost_documents d
  JOIN cost_documents o ON o.id <> d.id AND o.status IN ('pending', 'confirmed')
  WHERE d.id = $1
    AND ((o.supplier_ico IS NOT NULL AND o.supplier_ico = d.supplier_ico
          AND o.document_number IS NOT NULL AND o.document_number = d.document_number)
      OR (o.supplier_name IS NOT NULL AND lower(o.supplier_name) = lower(d.supplier_name)
          AND o.amount = d.amount AND o.issued_on = d.issued_on))
  ORDER BY (o.status = 'confirmed') DESC, o.created_at
  LIMIT 1`

type DupRow = { id: string; status: 'pending' | 'confirmed'; supplier_name: string | null; document_number: string | null; original_name: string | null; issued_on: string | null; reason: 'number' | 'amount' }

const toDuplicate = (row: DupRow | undefined): CostDocDuplicate | null =>
  row ? { id: row.id, status: row.status, name: costNameFor(row), issuedOn: row.issued_on, reason: row.reason } : null

export async function findCostDocDuplicate(id: string): Promise<CostDocDuplicate | null> {
  const [rows] = await adminDb.batch([{ text: DUPLICATE_SQL, params: [id] }])
  return toDuplicate(rows[0] as DupRow | undefined)
}

type PendingRow = {
  id: string; source: 'upload' | 'email'; mime: CostDocMime; original_name: string | null; extract_error: string | null
  supplier_name: string | null; supplier_ico: string | null; supplier_address: string | null; ai_supplier_name: string | null
  document_number: string | null; issued_on: string | null; due_on: string | null; amount: number | null; currency: string | null
  variable_symbol: string | null; category: CostCategory | null; created_at: string
}

/** Doklady Ke kontrole (nejstarší nahoře) a fixní náklady, ke kterým jde doklad přiložit. */
export async function loadCostDocsState(): Promise<CostDocsState> {
  const storage = chatStorageConfigured()
  let pending: PendingRow[]
  let fixed: FixedCostOption[]
  try {
    const [p, f] = await adminDb.batch([
      q`SELECT id::text, source, mime, original_name, extract_error, supplier_name, supplier_ico, supplier_address,
               extracted->>'supplier_name' AS ai_supplier_name, document_number, issued_on::text, due_on::text,
               amount::float AS amount, currency, variable_symbol, category, created_at::text
        FROM cost_documents WHERE status = 'pending' ORDER BY created_at LIMIT 50`,
      q`SELECT id::text, name, amount::float AS amount, currency FROM costs
        WHERE cost_type IN ('fixed_monthly', 'fixed_annual') AND archived_at IS NULL ORDER BY name LIMIT 100`,
    ])
    pending = p as unknown as PendingRow[]
    fixed = (f as unknown as FixedCostOption[]).map((c) => ({ ...c, amount: Number(c.amount) }))
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return { ready: false, storage, pending: [], fixedCosts: [] }
    throw err
  }

  const dups = pending.length ? await adminDb.batch(pending.map((d) => ({ text: DUPLICATE_SQL, params: [d.id] }))) : []
  return {
    ready: true,
    storage,
    fixedCosts: fixed,
    pending: pending.map((d, i) => ({
      id: d.id,
      source: d.source,
      mime: d.mime,
      originalName: d.original_name,
      extractError: d.extract_error,
      supplierName: d.supplier_name,
      supplierIco: d.supplier_ico,
      supplierAddress: d.supplier_address,
      aiSupplierName: d.ai_supplier_name,
      documentNumber: d.document_number,
      issuedOn: d.issued_on,
      dueOn: d.due_on,
      amount: d.amount === null ? null : Number(d.amount),
      currency: d.currency,
      variableSymbol: d.variable_symbol,
      category: d.category ?? 'all',
      createdAt: d.created_at,
      duplicate: toDuplicate(dups[i]?.[0] as DupRow | undefined),
    })),
  }
}

/** Kolik dokladů čeká Ke kontrole (řádek na Dnes). Bez migrace 0. */
export async function countPendingCostDocuments(): Promise<number> {
  try {
    const rows = await adminDb<{ n: number }>`SELECT count(*)::int AS n FROM cost_documents WHERE status = 'pending'`
    return rows[0]?.n ?? 0
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return 0
    throw err
  }
}

// ─── Potvrzení, přiložení, zahození, Zpět ────────────────────────────────────

/**
 * Uložit náklad (D-NA1): jednorázový náklad, výdaj ve financích a doklad
 * „hotovo" jednou dávkou. Datum výdaje = datum vystavení dokladu.
 */
export async function confirmCostDocument(input: ConfirmInput, deps: { today?: string } = {}): Promise<DocResult<{ costId: string }>> {
  const docs = await adminDb<{ status: string }>`SELECT status FROM cost_documents WHERE id = ${input.id}::uuid`
  if (!docs[0]) return { ok: false, error: 'Doklad už neexistuje.' }
  if (docs[0].status !== 'pending') return { ok: false, error: 'Doklad už je vyřízený.' }

  if (!input.allowDuplicate) {
    // Duplicita se počítá z údajů, které člověk právě potvrzuje, ne z toho, co přečetla AI.
    const [rows] = await adminDb.batch([
      q`UPDATE cost_documents SET supplier_name = ${input.supplierName}, supplier_ico = ${input.supplierIco},
          document_number = ${input.documentNumber}, issued_on = ${input.issuedOn}::date, amount = ${input.amount}::numeric
        WHERE id = ${input.id}::uuid AND status = 'pending' RETURNING id`,
    ])
    if (rows.length === 0) return { ok: false, error: 'Doklad už je vyřízený.' }
    const duplicate = await findCostDocDuplicate(input.id)
    if (duplicate) return { ok: false, error: 'Tohle už máte.', duplicate }
  }

  const today = deps.today ?? getPragueTodayISO()
  const date = input.issuedOn ?? today
  const costId = randomUUID()
  const queries: AdminQuery[] = [
    q`INSERT INTO costs (id, name, amount, cost_type, category, description, project_id, starts_on, incurred_on, document_id, supplier_ico, currency)
      VALUES (${costId}::uuid, ${input.name}, ${input.amount}::numeric, 'one_time', ${input.category}, ${input.note}, NULL,
              ${date}::date, ${date}::date, ${input.id}::uuid, ${input.supplierIco}, ${input.currency})`,
    q`INSERT INTO finance_transactions (amount, type, category, note, date, user_id, source_cost_id, currency)
      VALUES (${input.amount}::numeric, 'expense', 'náklady', ${input.name}, ${date}::date, NULL, ${costId}::uuid, ${input.currency})`,
    q`UPDATE cost_documents SET status = 'confirmed', confirmed_at = now(), cost_id = ${costId}::uuid,
        supplier_name = ${input.supplierName}, supplier_ico = ${input.supplierIco}, document_number = ${input.documentNumber},
        issued_on = ${input.issuedOn}::date, due_on = ${input.dueOn}::date, amount = ${input.amount}::numeric,
        currency = ${input.currency}, category = ${input.category},
        retain_until = ${retainUntil(input.issuedOn, today)}::date
      WHERE id = ${input.id}::uuid`,
  ]
  await adminDb.batch(queries)
  return { ok: true, costId }
}

/** Doklad k fixnímu nákladu (měsíční faktura za předplatné): výdaj už generuje náklad sám, nic se nepřičte. */
export async function attachCostDocument(id: string, costId: string): Promise<DocResult> {
  const rows = await adminDb`
    UPDATE cost_documents d SET status = 'confirmed', confirmed_at = now(), cost_id = c.id
    FROM costs c
    WHERE d.id = ${id}::uuid AND d.status = 'pending'
      AND c.id = ${costId}::uuid AND c.cost_type IN ('fixed_monthly', 'fixed_annual')
    RETURNING d.id
  `
  return rows.length ? { ok: true } : { ok: false, error: 'Doklad už je vyřízený, nebo náklad neexistuje.' }
}

export async function rejectCostDocument(id: string): Promise<DocResult> {
  const rows = await adminDb`
    UPDATE cost_documents SET status = 'rejected', rejected_at = now() WHERE id = ${id}::uuid AND status = 'pending' RETURNING id
  `
  return rows.length ? { ok: true } : { ok: false, error: 'Doklad už je vyřízený.' }
}

/**
 * Zpět po uložení, přiložení nebo zahození. Náklad, který vznikl z dokladu,
 * zmizí i s výdajem; fixní náklad, ke kterému byl doklad jen přiložený, zůstane.
 */
export async function undoCostDocument(id: string): Promise<DocResult> {
  const rows = await adminDb<{ status: string; cost_id: string | null; own_cost: boolean; recent: boolean }>`
    SELECT d.status, d.cost_id::text,
           EXISTS (SELECT 1 FROM costs c WHERE c.id = d.cost_id AND c.document_id = d.id) AS own_cost,
           coalesce(d.confirmed_at, d.rejected_at) > now() - make_interval(secs => ${COST_DOC_UNDO_SECONDS}::float8) AS recent
    FROM cost_documents d WHERE d.id = ${id}::uuid
  `
  const doc = rows[0]
  if (!doc || doc.status === 'pending') return { ok: false, error: 'Není co vrátit.' }
  if (!doc.recent) return { ok: false, error: 'Na vrácení už je pozdě.' }

  const queries: AdminQuery[] = [
    q`UPDATE cost_documents SET status = 'pending', confirmed_at = NULL, rejected_at = NULL, cost_id = NULL WHERE id = ${id}::uuid`,
  ]
  if (doc.status === 'confirmed' && doc.own_cost && doc.cost_id) {
    queries.push(
      q`DELETE FROM finance_transactions WHERE source_cost_id = ${doc.cost_id}::uuid`,
      q`DELETE FROM costs WHERE id = ${doc.cost_id}::uuid AND document_id = ${id}::uuid`,
    )
  }
  await adminDb.batch(queries)
  return { ok: true }
}

/** Soubor dokladu pro stažení v adminu. */
export async function costDocumentFile(id: string): Promise<{ storage_path: string; mime: string; original_name: string | null } | null> {
  try {
    const rows = await adminDb<{ storage_path: string; mime: string; original_name: string | null }>`
      SELECT storage_path, mime, original_name FROM cost_documents WHERE id = ${id}::uuid
    `
    return rows[0] ?? null
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return null
    throw err
  }
}

// ─── Retence (NA02) ──────────────────────────────────────────────────────────

export type CostDocPurge = { expired: number; rejected: number }

/**
 * Denní úklid v cronu `client-retention`: doklady po `retain_until` (10 let od
 * konce roku vystavení, D-NA6, `[DOPLNIT]` ověření s účetní) a zahozené
 * doklady po `COST_DOC_REJECTED_KEEP_DAYS`. Smaže soubor i řádek; náklad
 * zůstane, jen bez dokladu (`costs.document_id` → NULL přes FK). Bez
 * úložiště nemaže nic, aby v něm nezůstaly soubory bez záznamu.
 */
export async function purgeCostDocuments(deps: Pick<CostDocDeps, 'remove' | 'storageReady' | 'today'> = {}): Promise<CostDocPurge | null> {
  if (!(deps.storageReady ?? chatStorageConfigured())) return null
  const today = deps.today ?? getPragueTodayISO()
  let rows: { id: string; storage_path: string; expired: boolean }[]
  try {
    rows = await adminDb<{ id: string; storage_path: string; expired: boolean }>`
      SELECT id::text, storage_path, (retain_until IS NOT NULL AND retain_until < ${today}::date) AS expired
      FROM cost_documents
      WHERE (retain_until IS NOT NULL AND retain_until < ${today}::date)
         OR (status = 'rejected' AND rejected_at < ${today}::date - ${COST_DOC_REJECTED_KEEP_DAYS}::int)
      ORDER BY created_at
      LIMIT 500
    `
  } catch (err) {
    if (TOLERATED.has(pgCode(err) ?? '')) return null
    throw err
  }
  if (rows.length === 0) return { expired: 0, rejected: 0 }
  await (deps.remove ?? deleteStoredFiles)(rows.map((r) => r.storage_path))
  const ids = rows.map((r) => r.id)
  await adminDb`DELETE FROM cost_documents WHERE id = ANY(${ids}::uuid[])`
  const expired = rows.filter((r) => r.expired).length
  return { expired, rejected: rows.length - expired }
}
