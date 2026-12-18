import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Doklady k nákladům (R-202, NA01): ověření souboru, čištění výstupu modelu,
 * strop, kategorie z historie, ARES, duplicity, potvrzení a Zpět proti
 * Postgresu (PGlite) se skutečnými migracemi 109 a 179. Model, ARES ani
 * úložiště se nevolají — jsou podvržené.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite

vi.mock('server-only', () => ({}))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  aiCanRead,
  cleanExtract,
  COST_DOC_MAX_BYTES,
  missingFields,
  retainUntil,
  sniffCostDocMime,
  type CostDocExtractRaw,
} from '@/lib/admin/cost-docs/model'
import { extractReceivedDocument, type ModelReader } from '@/lib/admin/cost-docs/extract'
import {
  attachCostDocument,
  confirmCostDocument,
  countPendingCostDocuments,
  loadCostDocsState,
  rejectCostDocument,
  undoCostDocument,
  uploadCostDocument,
  type CostDocDeps,
} from '@/lib/admin/cost-docs/documents'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const enc = (text: string) => new TextEncoder().encode(text)
const pdf = (marker: string) => enc(`%PDF-1.7\n${marker}\n%%EOF`)
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const heic = new Uint8Array([0, 0, 0, 24, ...enc('ftypheic'), 0, 0, 0, 0])

const raw = (over: Partial<CostDocExtractRaw> = {}): CostDocExtractRaw => ({
  supplier_name: 'Hosting s.r.o. (z AI)',
  supplier_ico: '27082440',
  supplier_dic: 'CZ27082440',
  document_number: 'FV-2026-001',
  issued_on: '2026-11-15',
  due_on: '2026-11-29',
  amount: 1210,
  currency: 'czk',
  variable_symbol: '2026001',
  category: 'software',
  ...over,
})

async function rows<T>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(text, params)).rows
}

const uploads: string[] = []
const removed: string[] = []
const aresCalls: string[] = []

function deps(reader: ModelReader, over: Partial<CostDocDeps> = {}): CostDocDeps {
  return {
    storageReady: true,
    aiReady: true,
    today: '2026-12-10',
    dailyLimit: 40,
    upload: async (p) => {
      uploads.push(p)
    },
    remove: async (paths) => {
      removed.push(...paths)
    },
    ares: async (ico) => {
      aresCalls.push(ico)
      return { status: 'ok', subject: { ico, name: 'Hosting s.r.o.', address: 'Praha 1', dic: 'CZ27082440', vatPayer: true } }
    },
    reader,
    ...over,
  }
}

const reads = (value: CostDocExtractRaw | null) => vi.fn<ModelReader>(async () => value)

beforeAll(async () => {
  process.env.ANTHROPIC_API_KEY = 'test'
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
  // Idempotence: 179 dvakrát po sobě.
  await db.exec(read('179_naklady_doklady.sql'))
  await db.exec(read('179_naklady_doklady.sql'))
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM finance_transactions; UPDATE cost_documents SET cost_id = NULL; DELETE FROM costs; DELETE FROM cost_documents;`)
  uploads.length = 0
  removed.length = 0
  aresCalls.length = 0
})

describe('doklady — model', () => {
  it('typ souboru podle obsahu: PDF, JPG, HEIC ano, HTML a prázdno ne', () => {
    expect(sniffCostDocMime(pdf('a'))).toBe('application/pdf')
    expect(sniffCostDocMime(jpg)).toBe('image/jpeg')
    expect(sniffCostDocMime(heic)).toBe('image/heic')
    expect(sniffCostDocMime(enc('<html><script>'))).toBeNull()
    expect(sniffCostDocMime(new Uint8Array())).toBeNull()
  })

  it('HEIC a obrázek nad 5 MB model nečte', () => {
    expect(aiCanRead('image/heic', 1000)).toBe(false)
    expect(aiCanRead('image/jpeg', 6 * 1024 * 1024)).toBe(false)
    expect(aiCanRead('application/pdf', 3 * 1024 * 1024)).toBe(true)
  })

  it('čištění výstupu modelu: nesmyslné hodnoty pryč, skryté znaky pryč', () => {
    const out = cleanExtract(
      raw({
        supplier_name: 'Firma​ ‮a.s.',
        supplier_ico: '270 82 440',
        issued_on: '15. 11. 2026',
        due_on: '2026-02-30',
        amount: -5,
        currency: 'Kč',
        variable_symbol: 'VS: 12 34',
        category: 'jídlo' as never,
      }),
    )
    expect(out.supplier_name).toBe('Firma a.s.')
    expect(out.supplier_ico).toBe('27082440')
    expect(out.issued_on).toBeNull()
    expect(out.due_on).toBeNull()
    expect(out.amount).toBeNull()
    expect(out.currency).toBeNull()
    expect(out.variable_symbol).toBe('1234')
    expect(out.category).toBeNull()
    expect(cleanExtract(raw()).currency).toBe('CZK')
    expect(missingFields(out)).toEqual(['amount', 'currency', 'issued_on'])
  })

  it('držení dokladu do konce roku vystavení + 10 let', () => {
    expect(retainUntil('2026-03-01', '2027-01-05')).toBe('2036-12-31')
    expect(retainUntil(null, '2027-01-05')).toBe('2037-12-31')
  })
})

describe('doklady — čtení modelem', () => {
  it('neplatný výstup haiku → jeden pokus sonnetem', async () => {
    const reader = vi.fn<ModelReader>().mockResolvedValueOnce(null).mockResolvedValueOnce(raw())
    const res = await extractReceivedDocument({ bytes: pdf('x'), mime: 'application/pdf' }, reader)
    expect(reader).toHaveBeenCalledTimes(2)
    expect(reader.mock.calls[0][0]).toBe('claude-haiku-5-5')
    expect(reader.mock.calls[1][0]).toBe('claude-sonnet-5-5')
    expect('data' in res && res.data.amount).toBe(1210)
  })

  it('chyba modelu nevyhazuje, vrátí českou větu', async () => {
    const res = await extractReceivedDocument({ bytes: pdf('x'), mime: 'application/pdf' }, async () => {
      throw new Error('boom')
    })
    expect(res).toEqual({ error: 'Doklad se nepodařilo přečíst. Vyplňte údaje ručně.' })
  })
})

describe('doklady — nahrání', () => {
  it('špatný typ a velikost odmítne, nic neuloží', async () => {
    const reader = reads(raw())
    expect(await uploadCostDocument({ bytes: enc('<svg onload=x>'), filename: 'a.svg' }, deps(reader))).toEqual({
      ok: false,
      error: 'Nahrát jde PDF nebo fotka (JPG, PNG, WebP, HEIC).',
    })
    const big = new Uint8Array(COST_DOC_MAX_BYTES + 1)
    big.set(enc('%PDF-'))
    expect((await uploadCostDocument({ bytes: big, filename: 'velky.pdf' }, deps(reader))).ok).toBe(false)
    expect(uploads).toEqual([])
    expect(reader).not.toHaveBeenCalled()
  })

  it('PDF → Ke kontrole s údaji, jméno z ARES, kategorie z modelu', async () => {
    const res = await uploadCostDocument({ bytes: pdf('a'), filename: 'faktura.pdf' }, deps(reads(raw())))
    expect(res.ok && !res.sameFile).toBe(true)
    expect(uploads[0]).toMatch(/^naklady\/2026\/[0-9a-f-]{36}\.pdf$/)
    const state = await loadCostDocsState()
    expect(state.pending).toHaveLength(1)
    const doc = state.pending[0]
    expect(doc.supplierName).toBe('Hosting s.r.o.')
    expect(doc.aiSupplierName).toBe('Hosting s.r.o. (z AI)')
    expect(doc.amount).toBe(1210)
    expect(doc.currency).toBe('CZK')
    expect(doc.category).toBe('software')
    expect(aresCalls).toEqual(['27082440'])
    expect(await countPendingCostDocuments()).toBe(1)
  })

  it('kategorie z dřívějšího nákladu od stejného IČO má přednost před AI', async () => {
    await db.query(`INSERT INTO costs (name, amount, cost_type, category, supplier_ico) VALUES ('Starý hosting', 100, 'one_time', 'hosting', '27082440')`)
    await uploadCostDocument({ bytes: pdf('b'), filename: 'f.pdf' }, deps(reads(raw({ category: 'software' }))))
    expect((await loadCostDocsState()).pending[0].category).toBe('hosting')
  })

  it('stejný soubor podruhé = týž doklad, model se nevolá', async () => {
    const reader = reads(raw())
    const first = await uploadCostDocument({ bytes: pdf('c'), filename: 'f.pdf' }, deps(reader))
    const second = await uploadCostDocument({ bytes: pdf('c'), filename: 'f.pdf' }, deps(reader))
    expect(second).toEqual({ ok: true, id: first.ok ? first.id : '', sameFile: true })
    expect(reader).toHaveBeenCalledTimes(1)
    expect(await countPendingCostDocuments()).toBe(1)
  })

  it('denní strop: nad limit se model nevolá, doklad čeká na ruční vyplnění', async () => {
    const reader = reads(raw())
    await uploadCostDocument({ bytes: pdf('d1'), filename: 'a.pdf' }, deps(reader, { dailyLimit: 1 }))
    await uploadCostDocument({ bytes: pdf('d2'), filename: 'b.pdf' }, deps(reader, { dailyLimit: 1 }))
    expect(reader).toHaveBeenCalledTimes(1)
    const errors = (await loadCostDocsState()).pending.map((d) => d.extractError)
    expect(errors).toEqual([null, 'Dnes už AI přečetla 1 dokladů, víc nejde. Vyplňte údaje ručně.'])
  })

  it('HEIC se uloží bez čtení modelem', async () => {
    const reader = reads(raw())
    expect((await uploadCostDocument({ bytes: heic, filename: 'IMG_1.HEIC' }, deps(reader))).ok).toBe(true)
    expect(reader).not.toHaveBeenCalled()
    expect((await loadCostDocsState()).pending[0].extractError).toMatch(/HEIC/)
  })
})

const confirmInput = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: 'Hosting s.r.o. · FV-2026-001',
  supplierName: 'Hosting s.r.o.',
  supplierIco: '27082440',
  documentNumber: 'FV-2026-001',
  issuedOn: '2026-11-15',
  dueOn: '2026-11-29',
  amount: 1210,
  currency: 'CZK' as const,
  category: 'software' as const,
  note: null,
  allowDuplicate: false,
  ...over,
})

async function uploaded(marker: string, value = raw()): Promise<string> {
  const res = await uploadCostDocument({ bytes: pdf(marker), filename: `${marker}.pdf` }, deps(reads(value)))
  if (!res.ok) throw new Error(res.error)
  return res.id
}

describe('doklady — kontrola a uložení', () => {
  it('Uložit náklad: náklad i výdaj s měnou a datem dokladu, Zpět obojí smaže', async () => {
    const id = await uploaded('e', raw({ currency: 'EUR', amount: 49 }))
    const res = await confirmCostDocument(confirmInput(id, { amount: 49, currency: 'EUR' }), { today: '2026-12-10' })
    expect(res.ok).toBe(true)
    const [cost] = await rows<{ cost_type: string; currency: string; document_id: string; supplier_ico: string; incurred_on: string }>(
      `SELECT cost_type, currency, document_id::text, supplier_ico, incurred_on::text FROM costs`,
    )
    expect(cost).toMatchObject({ cost_type: 'one_time', currency: 'EUR', document_id: id, supplier_ico: '27082440', incurred_on: '2026-11-15' })
    const tx = await rows<{ amount: string; currency: string; date: string }>(`SELECT amount::text, currency, date::text FROM finance_transactions`)
    expect(tx).toEqual([{ amount: '49', currency: 'EUR', date: '2026-11-15' }])
    expect(await countPendingCostDocuments()).toBe(0)

    expect(await undoCostDocument(id)).toEqual({ ok: true })
    expect(await rows(`SELECT 1 FROM costs`)).toHaveLength(0)
    expect(await rows(`SELECT 1 FROM finance_transactions`)).toHaveLength(0)
    expect(await countPendingCostDocuments()).toBe(1)
  })

  it('druhé uložení téhož dokladu neprojde', async () => {
    const id = await uploaded('f')
    await confirmCostDocument(confirmInput(id))
    expect(await confirmCostDocument(confirmInput(id))).toEqual({ ok: false, error: 'Doklad už je vyřízený.' })
    expect(await rows(`SELECT 1 FROM costs`)).toHaveLength(1)
  })

  it('duplicita podle IČO a čísla: „Tohle už máte", uložit jde jen vědomě', async () => {
    const first = await uploaded('g1')
    await confirmCostDocument(confirmInput(first))
    const second = await uploaded('g2')
    const state = await loadCostDocsState()
    expect(state.pending[0].duplicate).toMatchObject({ id: first, status: 'confirmed', reason: 'number' })

    const blocked = await confirmCostDocument(confirmInput(second))
    expect(blocked.ok).toBe(false)
    expect(!blocked.ok && blocked.duplicate?.id).toBe(first)
    expect(await rows(`SELECT 1 FROM costs`)).toHaveLength(1)

    expect((await confirmCostDocument(confirmInput(second, { allowDuplicate: true }))).ok).toBe(true)
    expect(await rows(`SELECT 1 FROM costs`)).toHaveLength(2)
  })

  it('duplicita podle dodavatele, částky a data i bez IČO', async () => {
    const value = raw({ supplier_ico: null, document_number: null })
    await uploaded('h1', value)
    await uploaded('h2', value)
    const pending = (await loadCostDocsState()).pending
    expect(pending[1].duplicate).toMatchObject({ id: pending[0].id, reason: 'amount' })
  })

  it('zahozený doklad se nepočítá jako duplicita; Zpět ho vrátí', async () => {
    const first = await uploaded('i1')
    expect(await rejectCostDocument(first)).toEqual({ ok: true })
    await uploaded('i2')
    expect((await loadCostDocsState()).pending[0].duplicate).toBeNull()
    expect(await undoCostDocument(first)).toEqual({ ok: true })
    expect(await countPendingCostDocuments()).toBe(2)
  })

  it('přiložení k fixnímu nákladu nepřidá výdaj; Zpět fixní náklad nechá', async () => {
    const [fixed] = await rows<{ id: string }>(`INSERT INTO costs (name, amount, cost_type, category) VALUES ('Vercel', 500, 'fixed_monthly', 'hosting') RETURNING id::text`)
    const id = await uploaded('j')
    expect((await loadCostDocsState()).fixedCosts.map((c) => c.name)).toEqual(['Vercel'])
    expect(await attachCostDocument(id, fixed.id)).toEqual({ ok: true })
    expect(await rows(`SELECT 1 FROM finance_transactions`)).toHaveLength(0)
    expect(await undoCostDocument(id)).toEqual({ ok: true })
    expect(await rows(`SELECT 1 FROM costs WHERE id = $1`, [fixed.id])).toHaveLength(1)
  })

  it('Zpět po minutě už nejde', async () => {
    const id = await uploaded('k')
    await confirmCostDocument(confirmInput(id))
    await db.query(`UPDATE cost_documents SET confirmed_at = now() - interval '5 minutes' WHERE id = $1`, [id])
    expect(await undoCostDocument(id)).toEqual({ ok: false, error: 'Na vrácení už je pozdě.' })
  })
})
