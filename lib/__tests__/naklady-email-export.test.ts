import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Doklady k nákladům (R-202, NA02): příjem z e-mailu přes n8n, export za rok
 * a retence. PGlite se skutečnými migracemi 109 a 179; úložiště, model,
 * přihlášení a limit požadavků jsou podvržené.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite
const stored = new Map<string, Uint8Array>()
const removed: string[] = []
const apiKeyMock = vi.fn((..._a: unknown[]) => true)
const rateLimitedMock = vi.fn(async (..._a: unknown[]) => false)
const sessionMock = vi.fn(async () => ({ email: 'admin@example.com' }) as unknown)

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/chat/storage', () => ({
  chatStorageConfigured: () => true,
  putObject: async (p: string, _mime: string, bytes: Uint8Array) => {
    stored.set(p, bytes)
  },
  deleteStoredFiles: async (paths: string[]) => {
    removed.push(...paths)
    for (const p of paths) stored.delete(p)
  },
  downloadFile: async (p: string) => stored.get(p) ?? null,
}))
vi.mock('@/lib/ai/models', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/models')>()),
  isAiConfigured: () => false,
}))
vi.mock('@/lib/api-auth', () => ({
  verifyBearerApiKey: (...a: unknown[]) => apiKeyMock(...a),
  getClientIp: () => '203.0.113.10',
}))
vi.mock('@/lib/api-rate-limit', () => ({
  isApiRateLimited: (...a: unknown[]) => rateLimitedMock(...a),
  recordApiRequest: async () => undefined,
}))
vi.mock('@/lib/auth', () => ({ getAdminSession: () => sessionMock() }))

import { NextRequest } from 'next/server'
import { setAdminDbForTests } from '@/lib/admin/db'
import { confirmCostDocument, purgeCostDocuments, uploadCostDocument } from '@/lib/admin/cost-docs/documents'
import { COST_DOC_EMAIL_MAX_BYTES } from '@/lib/admin/cost-docs/model'
import {
  costsExportCsv,
  exportDocNames,
  parseExportYear,
  splitExportParts,
  totalsByCurrency,
  type ExportDoc,
} from '@/lib/admin/cost-docs/export-model'
import { exportZipPart, loadCostsExport } from '@/lib/admin/cost-docs/export'
import { POST } from '@/app/api/public/naklady/route'
import { GET as exportGET } from '@/app/api/costs/export/route'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const enc = (text: string) => new TextEncoder().encode(text)
const pdf = (marker: string) => enc(`%PDF-1.7\n${marker}\n%%EOF`)
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

async function rows<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(text, params)).rows
}

const post = (body: unknown): Request =>
  new Request('https://www.zakaziq.cz/api/public/naklady', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const exportReq = (query: string) => new NextRequest(`https://www.zakaziq.cz/api/costs/export?${query}`)

/** Nahraje doklad a uloží z něj náklad, jako by ho člověk potvrdil. */
async function savedDoc(marker: string, over: { issuedOn: string; amount: number; currency?: 'CZK' | 'EUR'; supplier?: string; number?: string }) {
  const up = await uploadCostDocument({ bytes: pdf(marker), filename: `${marker}.pdf` }, { today: '2026-12-10', aiReady: false })
  if (!up.ok) throw new Error(up.error)
  const res = await confirmCostDocument(
    {
      id: up.id,
      name: over.supplier ?? 'Hosting s.r.o.',
      amount: over.amount,
      currency: over.currency ?? 'CZK',
      category: 'all',
      note: null,
      supplierName: over.supplier ?? 'Hosting s.r.o.',
      supplierIco: '27082440',
      documentNumber: over.number ?? null,
      issuedOn: over.issuedOn,
      dueOn: null,
      allowDuplicate: true,
    },
    { today: '2026-12-10' },
  )
  if (!res.ok) throw new Error(res.error)
  return up.id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, created_at timestamptz DEFAULT now());
    CREATE TABLE costs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, amount numeric NOT NULL DEFAULT 0,
      cost_type text NOT NULL, category text, description text,
      project_id uuid REFERENCES projects(id) ON DELETE SET NULL, source_finance_transaction_id uuid,
      created_at timestamptz DEFAULT now()
    );
    CREATE TABLE invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text, currency text NOT NULL DEFAULT 'CZK', amount numeric, paid_on date, finance_transaction_id uuid);
    CREATE TABLE finance_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, amount numeric NOT NULL,
      type text NOT NULL CHECK (type IN ('income', 'expense')), category text NOT NULL, note text, date date NOT NULL,
      declared boolean NOT NULL DEFAULT false, deposit_transaction boolean NOT NULL DEFAULT false,
      source_project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
      source_cost_id uuid REFERENCES costs(id) ON DELETE SET NULL, source_invoice_id uuid, recurring_period text,
      created_at timestamptz DEFAULT now(), UNIQUE (source_cost_id, recurring_period)
    );
  `)
  await db.exec(read('109_finance_meny_a_naklady.sql'))
  await db.exec(read('179_naklady_doklady.sql'))
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM finance_transactions; UPDATE cost_documents SET cost_id = NULL; DELETE FROM costs; DELETE FROM cost_documents;`)
  stored.clear()
  removed.length = 0
  apiKeyMock.mockClear()
  apiKeyMock.mockReturnValue(true)
  rateLimitedMock.mockResolvedValue(false)
  sessionMock.mockResolvedValue({ email: 'admin@example.com' })
})

describe('doklad z e-mailu — routa pro n8n', () => {
  it('bez klíče 401, nic se neuloží', async () => {
    apiKeyMock.mockReturnValue(false)
    const res = await POST(post({ filename: 'a.pdf', file_base64: b64(pdf('a')) }) as never)
    expect(res.status).toBe(401)
    expect(await rows('SELECT id FROM cost_documents')).toHaveLength(0)
  })

  it('nad limit požadavků 429 ještě před klíčem', async () => {
    rateLimitedMock.mockResolvedValue(true)
    apiKeyMock.mockReturnValue(false)
    const res = await POST(post({ filename: 'a.pdf', file_base64: b64(pdf('a')) }) as never)
    expect(res.status).toBe(429)
    expect(apiKeyMock).not.toHaveBeenCalledWith(expect.anything(), 'COSTS_API_KEY')
  })

  it('soubor nad 3 MB 413 s radou nahrát ručně', async () => {
    const big = new Uint8Array(COST_DOC_EMAIL_MAX_BYTES + 1)
    big.set(enc('%PDF-1.7'))
    const res = await POST(post({ filename: 'velky.pdf', file_base64: b64(big) }) as never)
    expect(res.status).toBe(413)
    expect(((await res.json()) as { error: string }).error).toContain('ručně')
  })

  it('HTML místo dokladu 415, neplatný base64 400', async () => {
    const html = await POST(post({ filename: 'x.pdf', mime: 'application/pdf', file_base64: b64(enc('<html><script>')) }) as never)
    expect(html.status).toBe(415)
    const bad = await POST(post({ filename: 'x.pdf', file_base64: '***' }) as never)
    expect(bad.status).toBe(400)
  })

  it('doklad skončí Ke kontrole se zdrojem e-mail; stejný soubor podruhé vrátí ten první', async () => {
    const body = { filename: 'faktura.pdf', mime: 'application/pdf', file_base64: b64(pdf('email-1')) }
    const first = await POST(post(body) as never)
    expect(first.status).toBe(201)
    const one = (await first.json()) as { id: string; duplicate: boolean }
    expect(one.duplicate).toBe(false)

    // base64 zalomený po 76 znacích, jak ho umí poslat n8n
    const wrapped = body.file_base64.replace(/(.{76})/g, '$1\r\n')
    const second = await POST(post({ ...body, file_base64: wrapped }) as never)
    expect(second.status).toBe(200)
    const two = (await second.json()) as { id: string; duplicate: boolean }
    expect(two).toMatchObject({ id: one.id, duplicate: true })

    const docs = await rows<{ status: string; source: string; original_name: string }>('SELECT status, source, original_name FROM cost_documents')
    expect(docs).toEqual([{ status: 'pending', source: 'email', original_name: 'faktura.pdf' }])
    expect(stored.size).toBe(1)
    // Náklad nevzniká bez člověka (D-NA1).
    expect(await rows('SELECT id FROM costs')).toHaveLength(0)
  })
})

describe('export za rok — model', () => {
  const doc = (id: string, over: Partial<ExportDoc> = {}): ExportDoc => ({
    id,
    mime: 'application/pdf',
    size_bytes: 1000,
    storage_path: `naklady/2026/${id}.pdf`,
    doc_date: '2026-03-14',
    supplier_name: 'Wedos Internet, a.s.',
    document_number: '2026/001',
    ...over,
  })

  it('názvy bez diakritiky, jedinečné, s příponou podle typu', () => {
    const names = exportDocNames([
      doc('a'),
      doc('b'),
      doc('c', { supplier_name: 'Česká pošta', document_number: null, mime: 'image/jpeg' }),
      doc('d', { supplier_name: null, document_number: null }),
    ])
    expect(names.get('a')).toBe('2026-03-14_Wedos-Internet-a-s_2026-001.pdf')
    expect(names.get('b')).toBe('2026-03-14_Wedos-Internet-a-s_2026-001_2.pdf')
    expect(names.get('c')).toBe('2026-03-14_Ceska-posta.jpg')
    expect(names.get('d')).toBe('2026-03-14_doklad.pdf')
  })

  it('části ZIP do stropu, velký doklad ve vlastní části', () => {
    const parts = splitExportParts([doc('a', { size_bytes: 3 }), doc('b', { size_bytes: 3 }), doc('c', { size_bytes: 9 }), doc('d', { size_bytes: 1 })], 6)
    expect(parts.map((p) => p.docIds)).toEqual([['a', 'b'], ['c'], ['d']])
    expect(splitExportParts([])).toEqual([])
  })

  it('součty po měnách se nesčítají, koruny první', () => {
    const base = { name: 'x', supplier_name: null, supplier_ico: null, category: 'all', cost_type: 'one_time', date: '2026-01-01', doc_ids: [] }
    expect(
      totalsByCurrency([
        { ...base, amount: 10.1, currency: 'EUR' },
        { ...base, amount: 100, currency: 'CZK' },
        { ...base, amount: 0.2, currency: 'EUR' },
      ]),
    ).toEqual([
      { currency: 'CZK', amount: 100 },
      { currency: 'EUR', amount: 10.3 },
    ])
  })

  it('CSV: středník, BOM, hlavička, desetinná čárka, vzorec znehodnocený, součty na konci', () => {
    const csv = costsExportCsv(
      [
        { date: '2026-01-05', name: '=HYPERLINK("x")', supplier_name: 'A; B', supplier_ico: '1', category: 'client', cost_type: 'one_time', amount: 1210.5, currency: 'CZK', doc_ids: ['a'] },
        { date: '2026-02-05', name: 'Server', supplier_name: null, supplier_ico: null, category: 'all', cost_type: 'fixed_monthly', amount: 20, currency: 'EUR', doc_ids: [] },
      ],
      new Map([['a', 'doklad-a.pdf']]),
    )
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(lines[0]).toBe('Datum;Náklad;Dodavatel;IČO;Kam patří;Jak často;Částka;Měna;Doklad v ZIP')
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`)
    expect(lines[1]).toContain('"A; B"')
    expect(lines[1]).toContain('1210,50;CZK;doklad-a.pdf')
    expect(lines).toContain('Celkem CZK;;;;;;1210,50;CZK;')
    expect(lines).toContain('Celkem EUR;;;;;;20,00;EUR;')
  })

  it('rok z adresy jen rozumný', () => {
    expect(parseExportYear('2026', 2026)).toBe(2026)
    expect(parseExportYear('2027', 2026)).toBe(2027)
    expect(parseExportYear('2030', 2026)).toBeNull()
    expect(parseExportYear('26', 2026)).toBeNull()
    expect(parseExportYear("2026' OR 1=1", 2026)).toBeNull()
  })
})

describe('export za rok — data a routa', () => {
  it('rok bere výdaje a doklady jen z toho roku, CSV ukazuje název dokladu v ZIP', async () => {
    const a = await savedDoc('a', { issuedOn: '2026-03-14', amount: 1210, supplier: 'Wedos', number: 'F1' })
    await savedDoc('b', { issuedOn: '2026-05-01', amount: 15, currency: 'EUR', supplier: 'Hetzner' })
    await savedDoc('c', { issuedOn: '2025-12-31', amount: 99, supplier: 'Loni' })

    const data = await loadCostsExport(2026)
    expect(data.ready).toBe(true)
    expect(data.rows.map((r) => [r.date, r.currency, r.amount])).toEqual([
      ['2026-03-14', 'CZK', 1210],
      ['2026-05-01', 'EUR', 15],
    ])
    expect(data.docs).toHaveLength(2)
    expect(data.names.get(a)).toBe('2026-03-14_Wedos_F1.pdf')
    expect(data.rows[0].doc_ids).toEqual([a])
    expect(totalsByCurrency(data.rows)).toEqual([
      { currency: 'CZK', amount: 1210 },
      { currency: 'EUR', amount: 15 },
    ])
  })

  it('ZIP obsahuje doklady, chybějící soubor je v chybi.txt', async () => {
    await savedDoc('a', { issuedOn: '2026-03-14', amount: 10, supplier: 'Wedos' })
    const b = await savedDoc('b', { issuedOn: '2026-04-14', amount: 20, supplier: 'Druhy' })
    const [lost] = await rows<{ storage_path: string }>('SELECT storage_path FROM cost_documents WHERE id = $1', [b])
    stored.delete(lost.storage_path)

    const data = await loadCostsExport(2026)
    const zip = await exportZipPart(data, 1)
    expect(zip).not.toBeNull()
    const text = Buffer.from(zip!).toString('latin1')
    expect(zip![0]).toBe(0x50) // PK
    expect(text).toContain('2026-03-14_Wedos.pdf')
    expect(text).toContain('chybi.txt')
    expect(text).toContain('2026-04-14_Druhy.pdf')
    expect(await exportZipPart(data, 2)).toBeNull()
  })

  it('routa: bez přihlášení 401, přehled JSON, CSV a ZIP jako příloha, neplatný rok 400', async () => {
    await savedDoc('a', { issuedOn: '2026-03-14', amount: 10, supplier: 'Wedos' })

    sessionMock.mockResolvedValueOnce(null)
    expect((await exportGET(exportReq('co=csv&rok=2026'))).status).toBe(401)

    const summary = await exportGET(exportReq('co=prehled'))
    expect(summary.status).toBe(200)
    expect(await summary.json()).toMatchObject({ success: true, ready: true, year: 2026, years: [2026], rows: 1, docs: 1, parts: [{ index: 1, docs: 1 }] })

    const csv = await exportGET(exportReq('co=csv&rok=2026'))
    expect(csv.headers.get('content-disposition')).toBe('attachment; filename="naklady-2026.csv"')
    expect(csv.headers.get('cache-control')).toContain('no-store')
    expect(await csv.text()).toContain('Wedos')

    const zip = await exportGET(exportReq('co=doklady&rok=2026&cast=1'))
    expect(zip.headers.get('content-type')).toBe('application/zip')
    expect(zip.headers.get('content-disposition')).toBe('attachment; filename="doklady-2026.zip"')

    expect((await exportGET(exportReq('co=csv&rok=abc'))).status).toBe(400)
    expect((await exportGET(exportReq('co=doklady&rok=2026&cast=5'))).status).toBe(404)
  })
})

describe('retence dokladů', () => {
  it('maže jen prošlé a zahozené po 30 dnech, i se souborem; náklad zůstane bez dokladu', async () => {
    const old = await savedDoc('old', { issuedOn: '2026-03-14', amount: 10 })
    const fresh = await savedDoc('fresh', { issuedOn: '2026-04-14', amount: 20 })
    const rejUp = await uploadCostDocument({ bytes: pdf('rej-old'), filename: 'r.pdf' }, { today: '2026-12-10', aiReady: false })
    const rejNew = await uploadCostDocument({ bytes: pdf('rej-new'), filename: 'r2.pdf' }, { today: '2026-12-10', aiReady: false })
    if (!rejUp.ok || !rejNew.ok) throw new Error('upload')
    const pending = await uploadCostDocument({ bytes: pdf('pending'), filename: 'p.pdf' }, { today: '2026-12-10', aiReady: false })
    if (!pending.ok) throw new Error('upload')

    await db.query(`UPDATE cost_documents SET retain_until = '2036-12-30' WHERE id = $1`, [old])
    await db.query(`UPDATE cost_documents SET status = 'rejected', rejected_at = '2036-11-01' WHERE id = $1`, [rejUp.id])
    await db.query(`UPDATE cost_documents SET status = 'rejected', rejected_at = '2036-12-20' WHERE id = $1`, [rejNew.id])
    const paths = new Map(
      (await rows<{ id: string; storage_path: string }>('SELECT id::text, storage_path FROM cost_documents')).map((r) => [r.id, r.storage_path]),
    )

    const result = await purgeCostDocuments({ today: '2036-12-31', storageReady: true })
    expect(result).toEqual({ expired: 1, rejected: 1 })

    const left = (await rows<{ id: string }>('SELECT id::text FROM cost_documents ORDER BY created_at')).map((r) => r.id).sort()
    expect(left).toEqual([fresh, rejNew.id, pending.id].sort())
    expect(removed.sort()).toEqual([paths.get(old), paths.get(rejUp.id)].sort())
    // Náklad z prošlého dokladu zůstal, jen bez dokladu.
    const costs = await rows<{ document_id: string | null; amount: string }>('SELECT document_id::text, amount::text FROM costs ORDER BY amount')
    expect(costs).toHaveLength(2)
    expect(costs[0].document_id).toBeNull()
    expect(costs[1].document_id).toBe(fresh)
  })

  it('bez úložiště nemaže nic', async () => {
    await savedDoc('x', { issuedOn: '2026-03-14', amount: 10 })
    await db.query(`UPDATE cost_documents SET retain_until = '2020-01-01'`)
    expect(await purgeCostDocuments({ today: '2036-12-31', storageReady: false })).toBeNull()
    expect(await rows('SELECT id FROM cost_documents')).toHaveLength(1)
  })
})
