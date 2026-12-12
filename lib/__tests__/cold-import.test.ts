import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

/**
 * Import seznamu pro cold calling (R-179, CC01) proti skutečnému Postgresu
 * se SQL z migrace 165.
 *
 * Hlídá: migrace jde pustit dvakrát a rozšíří zdroj schůzky o `cold`; náhled nic
 * nezapíše; import zapíše seznam i firmy a přeskočí duplicity v souboru,
 * v cold callingu, na Nevolat, v Kontaktech, v Hovorech a u AI asistenta; druhý
 * import téhož souboru nepřidá nic; route pustí jen přihlášeného ze stejného
 * originu, hlídá velikost a příponu.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setAdminSessionForTests } from '@/lib/auth'
import { commitColdImport, previewColdImport, type ImportInput } from '@/lib/admin/cold/import'
import { loadColdImports } from '@/lib/admin/cold/lists'
import { POST } from '@/app/api/cold-calling/import/route'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const BASE = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, phone text, email text,
  merged_into uuid REFERENCES contacts(id)
);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, phone text, updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text,
  CONSTRAINT calendar_events_source_check CHECK (source IS NULL OR source IN ('kalendar', 'web')) NOT VALID);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text);
`

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/165_cold_calling.sql'), 'utf8')

const enc = (s: string) => new TextEncoder().encode(s)
const input = (text: string, extra: Partial<ImportInput> = {}): ImportInput => ({
  bytes: enc(text),
  fileName: 'kadernictvi-praha.csv',
  hasHeader: null,
  mapping: null,
  listName: null,
  defaultIndustry: null,
  ...extra,
})

const CSV = [
  'Firma;Telefon;E-mail;Web;Obor;Město',
  'Kadeřnictví Eva;777 111 001;eva@example.cz;kadernictvi-eva.cz;Kadeřnictví;Praha',
  'Barber Kuba;777 111 002;;;Barber;Brno',
  'Barber Kuba znovu;+420777111002;;;Barber;Brno',
  'Bez telefonu;;;;;',
  'Špatné číslo;12;;;;',
  'Známý kontakt;777 111 003;;;;',
  'V Hovorech;777 111 004;;;;',
  'U robota;777 111 005;;;;',
  'Nevolat;777 111 006;;;;',
  'Už v cold callingu;777 111 007;;;;',
].join('\n')

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  setAdminSessionForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM cold_lists;
    DELETE FROM contacts; DELETE FROM client_leads; DELETE FROM outreach_leads;
    INSERT INTO contacts (display_name, phone) VALUES ('Známý', '+420777111003');
    INSERT INTO client_leads (company_name, phone) VALUES ('V Hovorech', '777 111 004');
    INSERT INTO outreach_leads (phone) VALUES ('00420 777 111 005');
    INSERT INTO cold_leads (company, phone, status) VALUES ('Nevolat', '+420777111006', 'do_not_call'), ('Starý', '+420777111007', 'no_answer');
  `)
})

describe('migrace 165', () => {
  it('jde pustit dvakrát, má výchozího volajícího a zdroj schůzky cold', async () => {
    const callers = await db.query<{ name: string }>('SELECT name FROM cold_callers')
    expect(callers.rows.map((r) => r.name)).toEqual(['Kryštof'])
    await db.query(`INSERT INTO calendar_events (source) VALUES ('cold')`)
    await expect(db.query(`INSERT INTO calendar_events (source) VALUES ('nesmysl')`)).rejects.toThrow()
  })

  it('hlídá stav, výsledek hovoru a tvar telefonu', async () => {
    await expect(db.query(`INSERT INTO cold_leads (company, phone, status) VALUES ('X', '+420777000000', 'jiny')`)).rejects.toThrow()
    await expect(db.query(`INSERT INTO cold_leads (company, phone) VALUES ('X', '777000000')`)).rejects.toThrow()
    const lead = await db.query<{ id: string }>(`INSERT INTO cold_leads (company, phone) VALUES ('X', '+420777000000') RETURNING id`)
    await expect(db.query(`INSERT INTO cold_calls (lead_id, outcome) VALUES ($1, 'mozna')`, [lead.rows[0].id])).rejects.toThrow()
    await db.query(`INSERT INTO cold_calls (lead_id, outcome) VALUES ($1, 'meeting')`, [lead.rows[0].id])
  })
})

describe('náhled', () => {
  it('pozná hlavičku, spočítá přeskočené podle důvodu a nic nezapíše', async () => {
    const res = await previewColdImport(input(CSV))
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const p = res.preview
    expect(p.hasHeader).toBe(true)
    expect(p.delimiter).toBe(';')
    expect(p.totalRows).toBe(10)
    expect(p.importable).toBe(2)
    expect(p.skipped).toEqual({ in_file: 1, no_phone: 1, bad_phone: 1, contact: 1, calls: 1, assistant: 1, do_not_call: 1, cold: 1 })
    expect(p.mapping).toMatchObject({ company: 0, phone: 1, email: 2, website: 3, industry: 4, city: 5 })
    expect(p.listName).toBe('kadernictvi-praha')
    expect(p.sample[0].status).toBe('ok')
    const lists = await db.query('SELECT 1 FROM cold_lists')
    expect(lists.rows).toHaveLength(0)
  })

  it('tabulka vložená z Excelu bez hlavičky se přiřadí podle obsahu', async () => {
    const res = await previewColdImport(input('Kadeřnictví Eva\t777 222 001\teva@example.cz\nBarber Kuba\t777 222 002\tkuba@example.cz', { fileName: null }))
    expect(res.ok && res.preview.hasHeader).toBe(false)
    expect(res.ok && res.preview.mapping).toMatchObject({ company: 0, phone: 1, email: 2 })
    expect(res.ok && res.preview.importable).toBe(2)
    expect(res.ok && res.preview.listName).toMatch(/^Vložený seznam /)
  })

  it('prázdný soubor, jen hlavička a příliš mnoho řádků', async () => {
    expect(await previewColdImport(input(''))).toEqual({ ok: false, error: 'V souboru nejsou žádné řádky.' })
    expect(await previewColdImport(input('Firma;Telefon'))).toMatchObject({ ok: false })
    const many = ['Firma;Telefon', ...Array.from({ length: 5001 }, (_, i) => `F${i};777${String(i).padStart(6, '0')}`)].join('\n')
    expect(await previewColdImport(input(many))).toMatchObject({ ok: false, error: expect.stringContaining('5000') })
    const wide = `Firma;Telefon\nA;777111001${';x'.repeat(60)}`
    expect(await previewColdImport(input(wide))).toMatchObject({ ok: false, error: expect.stringContaining('sloupců') })
  })
})

describe('import', () => {
  it('zapíše seznam a firmy, obor z oboru seznamu, druhý import nepřidá nic', async () => {
    const res = await commitColdImport(input(CSV, { defaultIndustry: 'Péče o vlasy' }))
    expect(res).toMatchObject({ ok: true, imported: 2, skipped: 8, listName: 'kadernictvi-praha' })
    const leads = await db.query<{ company: string; phone: string; website: string | null; industry: string; industry_key: string; status: string }>(
      `SELECT company, phone, website, industry, industry_key, status FROM cold_leads WHERE list_id IS NOT NULL ORDER BY phone`,
    )
    expect(leads.rows).toEqual([
      { company: 'Kadeřnictví Eva', phone: '+420777111001', website: 'https://kadernictvi-eva.cz/', industry: 'Kadeřnictví', industry_key: 'kadernictvi', status: 'new' },
      { company: 'Barber Kuba', phone: '+420777111002', website: null, industry: 'Barber', industry_key: 'barber', status: 'new' },
    ])
    const list = await db.query<{ row_count: number; imported_count: number; skipped_count: number; caller: string }>(
      `SELECT l.row_count, l.imported_count, l.skipped_count, c.name AS caller FROM cold_lists l JOIN cold_callers c ON c.id = l.caller_id`,
    )
    expect(list.rows[0]).toEqual({ row_count: 10, imported_count: 2, skipped_count: 8, caller: 'Kryštof' })

    expect(await commitColdImport(input(CSV))).toMatchObject({ ok: false, error: expect.stringContaining('Není co nahrát') })

    const screen = await loadColdImports()
    expect(screen.available && screen.lists[0]).toMatchObject({ name: 'kadernictvi-praha', importedCount: 2, untouched: 2 })
    expect(screen.available && screen.industries).toEqual(['Barber', 'Kadeřnictví'])
  })

  it('ruční přiřazení sloupců přebije automatické', async () => {
    const res = await previewColdImport(
      input('A;B\nEva;777 333 001\nKuba;777 333 002', {
        hasHeader: true,
        mapping: { company: 0, contact_name: null, phone: 1, email: null, website: null, industry: null, city: null, ico: null, note: null },
      }),
    )
    expect(res.ok && res.preview.importable).toBe(2)
  })
})

describe('route', () => {
  const request = (form: FormData, opts: { origin?: string; nahled?: boolean } = {}) =>
    new Request(`http://localhost/api/cold-calling/import${opts.nahled ? '?nahled=1' : ''}`, {
      method: 'POST',
      headers: { origin: opts.origin ?? 'http://localhost' },
      body: form,
    }) as unknown as NextRequest

  // NextRequest má `nextUrl`; obyčejný Request ho dostane tady.
  const withNextUrl = (r: NextRequest) => Object.assign(r, { nextUrl: new URL(r.url) })

  it('bez přihlášení 401, z cizího originu 403', async () => {
    setAdminSessionForTests(async () => null)
    const form = new FormData()
    form.set('text', CSV)
    expect((await POST(withNextUrl(request(form)))).status).toBe(401)
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    expect((await POST(withNextUrl(request(form, { origin: 'https://zly.example' })))).status).toBe(403)
  })

  it('náhled a zápis přes formulář, soubor jen CSV', async () => {
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    const form = new FormData()
    form.set('file', new File([CSV], 'seznam.csv', { type: 'text/csv' }))
    const preview = await POST(withNextUrl(request(form, { nahled: true })))
    expect(preview.status).toBe(200)
    expect(await preview.json()).toMatchObject({ success: true, preview: { importable: 2 } })
    expect(await db.query('SELECT 1 FROM cold_lists').then((r) => r.rows.length)).toBe(0)

    const commit = await POST(withNextUrl(request(form)))
    expect(await commit.json()).toMatchObject({ success: true, imported: 2, listName: 'seznam' })

    const xlsx = new FormData()
    xlsx.set('file', new File(['PK'], 'seznam.xlsx'))
    const bad = await POST(withNextUrl(request(xlsx)))
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toContain('CSV')

    const empty = await POST(withNextUrl(request(new FormData())))
    expect(empty.status).toBe(400)

    const badMapping = new FormData()
    badMapping.set('text', CSV)
    badMapping.set('mapping', '{"phone":"x"}')
    expect((await POST(withNextUrl(request(badMapping, { nahled: true })))).status).toBe(400)
  })
})
