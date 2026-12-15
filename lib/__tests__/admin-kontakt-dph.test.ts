import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Plátce DPH u kontaktu (migrace 169, R-182).
 *
 * Hlídá se: zápis u kontaktu přepíše jeho faktury (přes zakázku i podle IČO);
 * nová faktura převezme hodnotu z kontaktu, ale ruční volbu ani rejstřík
 * nepřepíše; zápis u faktury přepíše kontakt (u sloučeného cílový);
 * bez migrace 169 faktury fungují dál; přehled za rok počítá jen ten rok.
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
const vat = await import('@/lib/admin/invoice-vat')
const contactVat = await import('@/lib/admin/contact-vat')

const ROOT = path.resolve(__dirname, '../..')
const migration = (name: string) => fs.readFileSync(path.join(ROOT, 'migrations', name), 'utf8')
let db: PGlite

const SCHEMA = `
  CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, ico text, dic text,
    merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL, updated_at timestamptz);
  CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL,
    contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
  CREATE TABLE invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text NOT NULL,
    project_id uuid REFERENCES projects(id) ON DELETE SET NULL, client_name text, client_ico text, client_dic text,
    issued_on date NOT NULL, paid_on date, amount numeric NOT NULL, currency text NOT NULL DEFAULT 'CZK',
    cancelled_at timestamptz, created_at timestamptz DEFAULT now());
`

async function fresh(withContactMigration: boolean) {
  // Jedna databáze na describe: víc instancí PGlite v jednom souboru
  // se v plném běhu zasekávalo.
  if (db) await db.close()
  db = new PGlite()
  dbRef.current = db
  await db.exec(SCHEMA)
  await db.exec(migration('168_odberatel_platce_dph.sql'))
  if (withContactMigration) {
    await db.exec(migration('169_kontakt_platce_dph.sql'))
    // Idempotence: druhý běh nesmí spadnout.
    await db.exec(migration('169_kontakt_platce_dph.sql'))
    // 186: trigger se schématem, aby prošel i z admin_invoice_issue.
    await db.exec(migration('186_faktura_dph_search_path.sql'))
    await db.exec(migration('186_faktura_dph_search_path.sql'))
  }
  setAdminDbForTests(pgliteAdminDriver(db))
  vat.resetClientVatReadyForTests()
}

async function one<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(text, params)).rows[0]
}

async function seed() {
  const firma = await one<{ id: string }>(`INSERT INTO contacts (display_name, ico) VALUES ('Velká firma', '27074358') RETURNING id`)
  const osoba = await one<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Jana Nováková') RETURNING id`)
  const zakazka = await one<{ id: string }>(
    `INSERT INTO projects (client_name, contact_id) VALUES ('Velká firma', $1) RETURNING id`,
    [firma.id],
  )
  // Faktura přes zakázku, faktura jen se stejným IČO (s mezerami) a cizí faktura.
  await db.query(
    `INSERT INTO invoices (invoice_number, project_id, client_name, client_ico, issued_on, amount, paid_on)
     VALUES ('F-1', $1, 'Velká firma', '27074358', '2026-03-01', 10000, '2026-03-05')`,
    [zakazka.id],
  )
  await db.query(
    `INSERT INTO invoices (invoice_number, client_name, client_ico, issued_on, amount)
     VALUES ('F-2', 'Velká firma a.s.', '270 743 58', '2026-04-01', 5000)`,
  )
  await db.query(
    `INSERT INTO invoices (invoice_number, client_name, client_ico, issued_on, amount)
     VALUES ('F-3', 'Jiná firma', '29977231', '2025-12-01', 7000)`,
  )
  return { firma: firma.id, osoba: osoba.id, zakazka: zakazka.id }
}

function invoiceVat(number: string) {
  return one<{ client_vat_payer: boolean | null; client_vat_source: string | null }>(
    `SELECT client_vat_payer, client_vat_source FROM invoices WHERE invoice_number = $1`,
    [number],
  )
}

function contactPayer(id: string) {
  return one<{ vat_payer: boolean | null }>(`SELECT vat_payer FROM contacts WHERE id = $1`, [id])
}

describe('s migrací 169', () => {
  let ids: Awaited<ReturnType<typeof seed>>
  beforeAll(async () => {
    await fresh(true)
  })
  beforeEach(async () => {
    await db.exec('TRUNCATE invoices, projects, contacts CASCADE')
    ids = await seed()
  })

  it('zápis u kontaktu přepíše jeho faktury přes zakázku i podle IČO, cizí ne', async () => {
    expect(await contactVat.loadContactVat(ids.firma)).toEqual({ value: null, source: null, invoices: 2 })

    expect(await contactVat.setContactVat(ids.firma, true)).toBe(2)

    expect(await invoiceVat('F-1')).toEqual({ client_vat_payer: true, client_vat_source: 'rucne' })
    expect(await invoiceVat('F-2')).toEqual({ client_vat_payer: true, client_vat_source: 'rucne' })
    expect(await invoiceVat('F-3')).toEqual({ client_vat_payer: null, client_vat_source: null })
    expect(await contactVat.loadContactVat(ids.firma)).toEqual({ value: true, source: 'kontakt', invoices: 2 })
  })

  it('neexistující kontakt vrátí null a nic nezapíše', async () => {
    expect(await contactVat.setContactVat('00000000-0000-4000-8000-000000000000', true)).toBeNull()
    expect(await invoiceVat('F-1')).toEqual({ client_vat_payer: null, client_vat_source: null })
  })

  it('nová faktura převezme hodnotu z kontaktu přes zakázku i podle IČO', async () => {
    await contactVat.setContactVat(ids.firma, false)
    await db.query(
      `INSERT INTO invoices (invoice_number, project_id, issued_on, amount) VALUES ('F-4', $1, '2026-05-01', 100)`,
      [ids.zakazka],
    )
    await db.query(
      `INSERT INTO invoices (invoice_number, client_ico, issued_on, amount) VALUES ('F-5', '27074358', '2026-05-02', 100)`,
    )
    expect(await invoiceVat('F-4')).toEqual({ client_vat_payer: false, client_vat_source: 'rucne' })
    expect(await invoiceVat('F-5')).toEqual({ client_vat_payer: false, client_vat_source: 'rucne' })
  })

  it('faktura vložená z funkce s cestou pg_catalog (jako admin_invoice_issue) projde a převezme hodnotu', async () => {
    // admin_invoice_issue má SET search_path = pg_catalog, pg_temp a ta platí
    // i pro trigger. Před migrací 186 tu padalo „relation projects does not exist".
    await db.exec(`
      CREATE OR REPLACE FUNCTION zkouska_vystaveni(p_project uuid, p_ico text) RETURNS void
      LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'pg_temp' AS $$
      BEGIN
        INSERT INTO public.invoices (invoice_number, project_id, client_ico, issued_on, amount)
        VALUES ('F-9', p_project, p_ico, DATE '2026-12-15', 100);
      END $$;
    `)
    await contactVat.setContactVat(ids.firma, true)
    await db.query(`SELECT zkouska_vystaveni($1, '27074358')`, [ids.zakazka])
    expect(await invoiceVat('F-9')).toEqual({ client_vat_payer: true, client_vat_source: 'rucne' })
  })

  it('trigger nepřepíše ruční volbu ani údaj z rejstříku na faktuře', async () => {
    await contactVat.setContactVat(ids.firma, false)
    await db.query(
      `INSERT INTO invoices (invoice_number, project_id, issued_on, amount, client_vat_payer, client_vat_source)
       VALUES ('F-6', $1, '2026-05-01', 100, true, 'rejstrik')`,
      [ids.zakazka],
    )
    expect(await invoiceVat('F-6')).toEqual({ client_vat_payer: true, client_vat_source: 'rejstrik' })
  })

  it('koncept dostane hodnotu, když se mu doplní zakázka', async () => {
    await contactVat.setContactVat(ids.firma, true)
    await db.query(`INSERT INTO invoices (invoice_number, issued_on, amount) VALUES ('F-7', '2026-05-01', 100)`)
    expect(await invoiceVat('F-7')).toEqual({ client_vat_payer: null, client_vat_source: null })
    await db.query(`UPDATE invoices SET project_id = $1 WHERE invoice_number = 'F-7'`, [ids.zakazka])
    expect(await invoiceVat('F-7')).toEqual({ client_vat_payer: true, client_vat_source: 'rucne' })
  })

  it('zápis u faktury přepíše kontakt (přes zakázku i IČO), jiný ne', async () => {
    const f2 = await one<{ id: string }>(`SELECT id FROM invoices WHERE invoice_number = 'F-2'`)
    expect(await vat.setClientVat(f2.id, true)).toBe(2)
    expect(await contactPayer(ids.firma)).toEqual({ vat_payer: true })
    expect(await contactPayer(ids.osoba)).toEqual({ vat_payer: null })
  })

  it('u sloučeného kontaktu se zapisuje cílový', async () => {
    const dite = await one<{ id: string }>(
      `INSERT INTO contacts (display_name, merged_into) VALUES ('Firma (starý zápis)', $1) RETURNING id`,
      [ids.firma],
    )
    const zakazka = await one<{ id: string }>(
      `INSERT INTO projects (client_name, contact_id) VALUES ('Firma', $1) RETURNING id`,
      [dite.id],
    )
    const faktura = await one<{ id: string }>(
      `INSERT INTO invoices (invoice_number, project_id, client_name, issued_on, amount)
       VALUES ('F-8', $1, 'Firma', '2026-06-01', 100) RETURNING id`,
      [zakazka.id],
    )

    await contactVat.setContactVat(dite.id, true)
    expect(await contactPayer(ids.firma)).toEqual({ vat_payer: true })
    expect(await contactPayer(dite.id)).toEqual({ vat_payer: null })
    expect(await invoiceVat('F-8')).toEqual({ client_vat_payer: true, client_vat_source: 'rucne' })

    await vat.setClientVat(faktura.id, false)
    expect(await contactPayer(ids.firma)).toEqual({ vat_payer: false })
  })

  it('bez označení u kontaktu ukáže údaj z faktur, bez IČO a DIČ neplátce', async () => {
    await db.query(`UPDATE invoices SET client_vat_payer = true, client_vat_source = 'rejstrik' WHERE invoice_number = 'F-2'`)
    expect(await contactVat.loadContactVat(ids.firma)).toEqual({ value: true, source: 'faktury', invoices: 2 })
    expect(await contactVat.loadContactVat(ids.osoba)).toEqual({ value: false, source: 'bez-ico', invoices: 0 })
  })

  it('přehled za rok počítá jen faktury vystavené v tom roce', async () => {
    await contactVat.setContactVat(ids.firma, true)
    const split2026 = await vat.loadVatSplitForYear(2026)
    expect(split2026?.groups.platci).toMatchObject({ clients: 1, invoices: 2 })
    expect(split2026?.groups.platci.money).toEqual([{ currency: 'CZK', total: 15000, paid: 10000 }])
    expect(split2026?.groups.nezjisteno.invoices).toBe(0)
    const split2025 = await vat.loadVatSplitForYear(2025)
    expect(split2025?.groups.platci.invoices).toBe(0)
    expect(split2025?.groups.nezjisteno.invoices).toBe(1)
  })
})

describe('bez migrace 169', () => {
  beforeAll(async () => {
    await fresh(false)
  })

  it('kontakt označení neukáže a zápis u faktury funguje dál', async () => {
    const { firma } = await seed()
    expect(await contactVat.isContactVatReady()).toBe(false)
    expect(await contactVat.loadContactVat(firma)).toBeNull()
    const f1 = await one<{ id: string }>(`SELECT id FROM invoices WHERE invoice_number = 'F-1'`)
    expect(await vat.setClientVat(f1.id, true)).toBe(2)
  })
})
