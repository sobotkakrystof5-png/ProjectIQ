import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * Plátci a neplátci DPH v evidenci faktur (migrace 168).
 *
 * Hlídá se: klient se počítá jednou, i když má víc faktur; bez IČO a DIČ je
 * odběratel neplátce; rejstřík doplní jen to, co nikdo neurčil ručně, a při
 * výpadku nic nezapíše; ruční volba platí pro všechny faktury klienta
 * a jde i u vystavené (zamčené) faktury; storno se do peněz nepočítá;
 * a admin bez migrace 168 nespadne.
 */

const dbRef: { current: PGlite | null } = { current: null }
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0]
    for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`
    return (await dbRef.current!.query(text, values)).rows
  },
}))

const { setAdminDbForTests } = await import('@/lib/admin/db')
const { pgliteAdminDriver } = await import('./helpers/admin-pglite')
const { loadInvoiceRegistry } = await import('@/lib/admin/invoices')
const { parseTableParams } = await import('@/lib/admin-table')
const { clearAresCache } = await import('@/lib/ares')
const vat = await import('@/lib/admin/invoice-vat')

const ROOT = path.resolve(__dirname, '../..')
const ORIGINAL_FETCH = globalThis.fetch
let db: PGlite

// Platná IČO (kontrolní číslice mod 11).
const ICO_PLATCE = '27074358'
const ICO_NEPLATCE = '29977231'

const params = () =>
  parseTableParams({}, {
    allowed: { vystaveno: { sql: 'i.issued_on', dir: 'desc' as const } },
    defaultSort: 'vystaveno',
    pageSize: 50,
    tiebreak: 'i.created_at',
  })

const registry = (dph: 'vse' | 'platci' | 'neplatci' | 'nezjisteno' = 'vse') =>
  loadInvoiceRegistry(params(), { year: null, status: 'vse', query: '', vat: dph })

function ares(stav: Record<string, string | null>) {
  const spy = vi.fn(async (url: string | URL) => {
    const ico = String(url).split('/').pop()!
    if (!(ico in stav)) return new Response('{}', { status: 404 })
    const registrace = stav[ico]
    return new Response(
      JSON.stringify({
        ico,
        obchodniJmeno: `Firma ${ico}`,
        ...(registrace ? { seznamRegistraci: { stavZdrojeDph: registrace } } : {}),
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  })
  globalThis.fetch = spy as unknown as typeof fetch
  return spy
}

beforeAll(async () => {
  db = new PGlite()
  dbRef.current = db
  await db.exec(`
    CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL);
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, description text, lead_origin text NOT NULL DEFAULT 'vizeon', created_at timestamptz DEFAULT now());
    CREATE TABLE finance_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount numeric NOT NULL, type text NOT NULL, category text, note text, date date NOT NULL, user_id uuid, source_project_id uuid REFERENCES projects(id) ON DELETE SET NULL, source_invoice_id uuid, declared boolean DEFAULT false);
    CREATE TABLE invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text NOT NULL, project_id uuid REFERENCES projects(id) ON DELETE SET NULL, client_name text, client_ico text, client_dic text, issued_on date NOT NULL, due_on date, paid_on date, amount numeric NOT NULL CHECK (amount >= 0), currency text NOT NULL DEFAULT 'CZK', note text, pdf_data bytea, pdf_filename text, pdf_size integer, ai_extracted jsonb, finance_transaction_id uuid REFERENCES finance_transactions(id) ON DELETE SET NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz);
    CREATE UNIQUE INDEX invoices_number_key ON invoices (invoice_number);
  `)
  await db.exec(fs.readFileSync(path.join(ROOT, 'migrations/107_fakturace_vystavovani.sql'), 'utf8'))
  setAdminDbForTests(pgliteAdminDriver(db))

  await db.exec(`
    -- Plátce: dvě faktury, jedna zaplacená, a jedna stornovaná (do peněz nepatří).
    INSERT INTO invoices (invoice_number, issued_on, amount, client_name, client_ico, paid_on)
      VALUES ('P-1', '2026-03-01', 10000, 'Velká firma', '${ICO_PLATCE}', '2026-03-10');
    INSERT INTO invoices (invoice_number, issued_on, amount, client_name, client_ico)
      VALUES ('P-2', '2026-04-01', 5000, 'Velká firma a.s.', '270 743 58');
    INSERT INTO invoices (invoice_number, issued_on, amount, client_name, client_ico, cancelled_at)
      VALUES ('P-3', '2026-04-02', 99999, 'Velká firma', '${ICO_PLATCE}', now());
    -- Neplátce s IČO, v eurech.
    INSERT INTO invoices (invoice_number, issued_on, amount, currency, client_name, client_ico, paid_on)
      VALUES ('N-1', '2026-05-01', 300, 'EUR', 'Malá firma', '${ICO_NEPLATCE}', '2026-05-05');
    -- Soukromá osoba bez IČO a DIČ.
    INSERT INTO invoices (invoice_number, issued_on, amount, client_name, paid_on)
      VALUES ('S-1', '2026-05-02', 2000, 'Jana Nováková', '2026-05-03');
    -- Zahraniční odběratel jen s DIČ, dvě faktury.
    INSERT INTO invoices (invoice_number, issued_on, amount, client_name, client_dic)
      VALUES ('Z-1', '2026-06-01', 700, 'Foreign GmbH', 'DE123456789');
    INSERT INTO invoices (invoice_number, issued_on, amount, client_name, client_dic, paid_on)
      VALUES ('Z-2', '2026-06-02', 800, 'foreign gmbh ', 'DE123456789', '2026-06-03');
  `)
})

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH
  clearAresCache()
})

afterAll(async () => {
  setAdminDbForTests(null)
  dbRef.current = null
  await db.close()
})

describe('bez migrace 168', () => {
  it('evidence běží dál, jen bez přehledu podle DPH', async () => {
    vat.resetClientVatReadyForTests()
    const screen = await registry('platci')
    expect(screen.vat).toBeNull()
    // Filtr DPH se bez sloupce ignoruje, výpis je celý.
    expect(screen.total).toBe(7)
    expect(screen.rows.every((row) => row.client_vat_payer === null)).toBe(true)
  })
})

describe('s migrací 168', () => {
  beforeAll(async () => {
    const sql = fs.readFileSync(path.join(ROOT, 'migrations/168_odberatel_platce_dph.sql'), 'utf8')
    await db.exec(sql)
    await db.exec(sql) // Běhoun smí migraci pustit znovu.
    vat.resetClientVatReadyForTests()
  })

  it('bez rejstříku: soukromá osoba je neplátce, firmy s IČO čekají', async () => {
    const { vat: split } = await registry()
    expect(split!.groups.platci.clients).toBe(0)
    expect(split!.groups.neplatci).toMatchObject({ clients: 1, invoices: 1 })
    expect(split!.groups.neplatci.money).toEqual([{ currency: 'CZK', total: 2000, paid: 2000 }])
    // Velká firma (IČO s mezerami i bez) je jeden klient, Foreign GmbH taky.
    expect(split!.groups.nezjisteno).toMatchObject({ clients: 3, invoices: 5 })
    expect(split!.pendingRegistry).toBe(3)
  })

  it('výpadek rejstříku nic nezapíše', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('síť')
    }) as unknown as typeof fetch
    expect(await vat.fillClientVatFromRegistry()).toBe(0)
    const { n } = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM invoices WHERE client_vat_source IS NOT NULL`)).rows[0]
    expect(n).toBe(0)
  })

  it('rejstřík doplní plátce i neplátce a na jedno IČO se ptá jednou', async () => {
    const spy = ares({ [ICO_PLATCE]: 'AKTIVNI', [ICO_NEPLATCE]: null })
    expect(await vat.fillClientVatFromRegistry()).toBe(2)
    expect(spy).toHaveBeenCalledTimes(2)

    const { vat: split } = await registry()
    expect(split!.groups.platci).toMatchObject({ clients: 1, invoices: 2 })
    expect(split!.groups.platci.money).toEqual([{ currency: 'CZK', total: 15000, paid: 10000 }])
    expect(split!.groups.neplatci).toMatchObject({ clients: 2, invoices: 2 })
    // Koruny a eura vedle sebe, nesečtené.
    expect(split!.groups.neplatci.money).toEqual([
      { currency: 'CZK', total: 2000, paid: 2000 },
      { currency: 'EUR', total: 300, paid: 300 },
    ])
    expect(split!.groups.nezjisteno).toMatchObject({ clients: 1, invoices: 2 })
    expect(split!.pendingRegistry).toBe(0)

    // Podruhé už se neptá.
    expect(await vat.fillClientVatFromRegistry()).toBe(0)
  })

  it('filtr ukáže jen faktury plátců a řádek nese zařazení', async () => {
    const screen = await registry('platci')
    // Stornovaná P-3 zůstává ve výpisu (evidence), jen ne v penězích přehledu.
    expect(screen.rows.map((row) => row.invoice_number).sort()).toEqual(['P-1', 'P-2', 'P-3'])
    expect(screen.rows.every((row) => row.client_vat_payer === true)).toBe(true)
    // Dlaždice se filtrem DPH nemění.
    expect(screen.vat!.groups.neplatci.clients).toBe(2)
    expect((await registry('nezjisteno')).rows.map((row) => row.invoice_number).sort()).toEqual(['Z-1', 'Z-2'])
  })

  it('ruční volba platí pro všechny faktury klienta a rejstřík ji nepřepíše', async () => {
    const { id } = (await db.query<{ id: string }>(`SELECT id::text FROM invoices WHERE invoice_number = 'Z-1'`)).rows[0]
    expect(await vat.setClientVat(id, true)).toBe(2)
    expect(await vat.loadClientVat(id)).toEqual({ value: true, source: 'rucne', sameClient: 2 })

    const { vat: split } = await registry()
    expect(split!.groups.platci.clients).toBe(2)
    expect(split!.groups.nezjisteno.invoices).toBe(0)

    // Ručně přepnutý plátce z rejstříku zůstane ručně.
    const p1 = (await db.query<{ id: string }>(`SELECT id::text FROM invoices WHERE invoice_number = 'P-1'`)).rows[0].id
    expect(await vat.setClientVat(p1, false)).toBe(3)
    ares({ [ICO_PLATCE]: 'AKTIVNI' })
    await vat.fillClientVatFromRegistry()
    expect(await vat.loadClientVat(p1)).toMatchObject({ value: false, source: 'rucne' })
  })

  it('soukromá osoba bez IČO má zdroj „bez IČO"', async () => {
    const { id } = (await db.query<{ id: string }>(`SELECT id::text FROM invoices WHERE invoice_number = 'S-1'`)).rows[0]
    expect(await vat.loadClientVat(id)).toEqual({ value: false, source: 'bez-ico', sameClient: 1 })
  })

  it('jde nastavit i u vystavené faktury, kterou hlídá zámek', async () => {
    const { id } = (
      await db.query<{ id: string }>(`
        INSERT INTO invoices (invoice_number, number_seq, direction, pdf_generated, issued_on, due_on, amount, client_name, client_ico, items, issuer, supplied_on)
        VALUES ('2026001', 2026001, 'issued', true, '2026-07-01', '2026-07-15', 100, 'Vystavená s.r.o.', '00006947',
                '[{"description":"Web","quantity":1,"unitPrice":100,"vatRate":0}]'::jsonb,
                '{"name":"Dodavatel","address":"Ulice 1","ico":"12345679","dic":"","bank":"","vatPayer":false}'::jsonb,
                '2026-07-01')
        RETURNING id::text`)
    ).rows[0]
    expect(await vat.setClientVat(id, true)).toBe(1)
    expect(await vat.loadClientVat(id)).toMatchObject({ value: true, source: 'rucne' })
  })
})
