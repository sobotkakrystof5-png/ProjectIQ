import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Správa webů (R-210, SW01) proti skutečnému Postgresu (PGlite): migrace faktur
 * (053, 107, 117), navrhovače (136, 137, 142) a nové 192 a 193 dvakrát po sobě.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))

import { setAdminDbForTests, type AdminDriver } from '@/lib/admin/db'
import { resetIssuingReadyForTests, saveIssuerProfile } from '@/lib/admin/invoice-issue'
import { listRecurring, prepareRecurringDrafts, resetDraftsReadyForTests, saveRecurring } from '@/lib/admin/invoice-drafts'
import {
  articlesLine,
  formatMinutes,
  monthUsage,
  newSiteSchema,
  normalizeSiteUrl,
  type NewSiteInput,
} from '@/lib/admin/sites/model'
import { getSite, listSites, loadSitePrefill, resetSitesReadyForTests, sitesFor } from '@/lib/admin/sites/queries'
import {
  addWork,
  createSite,
  createSiteRecurring,
  deleteWork,
  ensurePendingSiteFromOffer,
  recurringSchedule,
  restoreSiteStatus,
  restoreWork,
  setSiteStatus,
  updateSite,
} from '@/lib/admin/sites/service'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/* ------------------------------------------------------------------ */
/* Bez databáze                                                        */
/* ------------------------------------------------------------------ */

describe('adresa webu', () => {
  it('doplní https, odebere www z domény, zahodí dotaz a lomítko', () => {
    expect(normalizeSiteUrl('kavarna.cz')).toEqual({ url: 'https://kavarna.cz', domain: 'kavarna.cz' })
    expect(normalizeSiteUrl(' http://www.Kavarna.cz/menu/?x=1#a ')).toEqual({ url: 'https://www.kavarna.cz/menu', domain: 'kavarna.cz' })
    expect(normalizeSiteUrl('https://shop.kavarna.cz/')).toEqual({ url: 'https://shop.kavarna.cz', domain: 'shop.kavarna.cz' })
  })

  it('odmítne neveřejné a nesmyslné adresy', () => {
    for (const bad of ['', 'localhost', 'https://localhost:3000', '127.0.0.1', 'http://10.0.0.1', 'ftp://kavarna.cz', 'kavarna',
      'https://user:pass@kavarna.cz', 'https://kavarna.cz:8080', 'https://[::1]/', 'tiskarna.local', 'a b.cz', 'https://www.cz']) {
      expect(normalizeSiteUrl(bad), bad).toBeNull()
    }
  })
})

describe('tarif a deník', () => {
  it('minuty úprav a články se počítají zvlášť a jen v měsíci', () => {
    const usage = monthUsage(
      [
        { doneOn: '2026-12-02', kind: 'edit', minutes: 40 },
        { doneOn: '2026-12-10', kind: 'update', minutes: 35 },
        { doneOn: '2026-12-11', kind: 'article', minutes: 90 },
        { doneOn: '2026-11-30', kind: 'edit', minutes: 300 },
      ],
      '2026-12',
      { includedMinutes: 60, includedArticles: 4 },
    )
    expect(usage).toMatchObject({ minutes: 75, articles: 1, overMinutes: 15, overArticles: 0 })
  })

  it('čitelné texty', () => {
    expect(formatMinutes(45)).toBe('45 min')
    expect(formatMinutes(75)).toBe('1 h 15 min')
    expect(formatMinutes(120)).toBe('2 h')
    expect(articlesLine(1, 4)).toBe('1 ze 4 článků')
    expect(articlesLine(0, 5)).toBe('0 z 5 článků')
    expect(articlesLine(0, 1)).toBe('0 z 1 článku')
  })

  it('den a měsíc pravidelné faktury', () => {
    expect(recurringSchedule('2026-12-21', 'monthly')).toEqual({ dayOfMonth: 21, monthOfYear: null })
    expect(recurringSchedule('2026-12-30', 'monthly')).toEqual({ dayOfMonth: 28, monthOfYear: null })
    expect(recurringSchedule('2026-03-05', 'yearly')).toEqual({ dayOfMonth: 5, monthOfYear: 3 })
    expect(recurringSchedule('2026-12-30', 'yearly')).toEqual({ dayOfMonth: 1, monthOfYear: 1 })
  })
})

/* ------------------------------------------------------------------ */
/* Databáze                                                            */
/* ------------------------------------------------------------------ */

const ISSUER = {
  name: 'Kryštof Sobotka', address: 'Kamenice 64, 294 04 Dobšín', ico: '29977231', dic: '',
  bank: 'CZ6508000000192000145399', email: 'krystof@example.cz', vatPayer: false, tradeName: 'VIZEON',
  registry: 'Fyzická osoba zapsaná v živnostenském rejstříku', phone: '', web: 'vizeon.cz',
}

const TODAY = '2026-12-21'
let batches = 0

function input(extra: Partial<NewSiteInput> = {}): NewSiteInput {
  return newSiteSchema.parse({
    name: 'Kavárna U Mostu',
    url: 'kavarna-u-mostu.cz',
    monthlyPrice: 999,
    billing: 'monthly',
    includedMinutes: 60,
    includedArticles: 4,
    startedOn: '',
    note: '',
    reportEmail: '',
    contactId: '',
    contactName: 'Jana Nováková',
    contactEmail: 'jana@kavarna.example.cz',
    contactPhone: '777 123 456',
    projectId: '',
    createInvoice: false,
    ...extra,
  })
}

async function recurringOf(siteId: string) {
  return (
    await db.query<{ id: string; active: boolean; every_months: number; month_of_year: number | null; day_of_month: number; items: { quantity: number; unitPrice: number; description: string }[]; client_email: string; counterparty: { name: string } }>(
      `SELECT r.id::text, r.active, r.every_months, r.month_of_year, r.day_of_month, r.items, r.client_email, r.counterparty
         FROM managed_sites s JOIN invoice_recurring r ON r.id = s.invoice_recurring_id WHERE s.id = $1`,
      [siteId],
    )
  ).rows[0]
}

describe('správa webů nad databází (migrace 192)', () => {
  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      CREATE TABLE contacts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text, phone text,
        ico text, dic text, address text, source text NOT NULL DEFAULT 'manual', last_seen_at timestamptz,
        merged_into uuid REFERENCES contacts(id)
      );
      CREATE TABLE projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        client_name text NOT NULL, client_email text, client_phone text, service_type text, description text, notes text,
        project_url text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0, price numeric,
        deposit_amount numeric, deposit_paid boolean NOT NULL DEFAULT false, paid boolean NOT NULL DEFAULT false,
        lead_origin text, project_type text NOT NULL DEFAULT 'client',
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
        public_token uuid NOT NULL DEFAULT gen_random_uuid(),
        created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
      );
      CREATE TABLE finance_transactions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, amount numeric NOT NULL, type text NOT NULL,
        category text NOT NULL, note text, date date NOT NULL DEFAULT current_date, declared boolean NOT NULL DEFAULT false,
        source_project_id uuid, created_at timestamptz DEFAULT now()
      );
      CREATE TABLE outreach_leads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_updated_at timestamptz NOT NULL DEFAULT now(),
        company_name text NOT NULL, website text, industry text, city text, research jsonb,
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL
      );
    `)
    await db.exec(read('053_invoices.sql'))
    await db.exec(`ALTER TABLE finance_transactions ADD COLUMN source_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL;`)
    await db.exec(read('107_fakturace_vystavovani.sql'))
    await db.exec(read('117_faktury_koncepty.sql'))
    for (const name of ['136_navrhovac_rozbor.sql', '137_navrhovac_fronta.sql', '142_navrhovac_nabidky.sql']) await db.exec(read(name))
    // Idempotence: 192 a 193 dvakrát po sobě.
    await db.exec(`
      CREATE TABLE IF NOT EXISTS project_web_keys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        prefix text NOT NULL DEFAULT 'x', revoked_at timestamptz);
      CREATE TABLE IF NOT EXISTS project_web_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        kind text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
    `)
    await db.exec(read('192_sprava_webu.sql'))
    await db.exec(read('192_sprava_webu.sql'))
    await db.exec(read('193_sprava_hlidani.sql'))
    await db.exec(read('193_sprava_hlidani.sql'))

    const inner = pgliteAdminDriver(db)
    const counting: AdminDriver = {
      async transaction(queries) {
        batches += 1
        return inner.transaction(queries)
      },
    }
    setAdminDbForTests(counting)
    resetIssuingReadyForTests()
    resetDraftsReadyForTests()
    resetSitesReadyForTests()
    await saveIssuerProfile(ISSUER)
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  beforeEach(async () => {
    await db.exec(`DELETE FROM site_work_log; DELETE FROM managed_sites; DELETE FROM invoice_drafts; DELETE FROM invoice_recurring;
                   DELETE FROM offer_proposals; DELETE FROM offer_research; DELETE FROM projects; DELETE FROM contacts;`)
  })

  it('ruční založení: nový kontakt, web ve správě, bez faktury', async () => {
    const res = await createSite(input(), TODAY)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const site = await getSite(res.id, '2026-12')
    expect(site).toMatchObject({
      status: 'active', url: 'https://kavarna-u-mostu.cz', domain: 'kavarna-u-mostu.cz', startedOn: TODAY,
      contactName: 'Jana Nováková', contactPhone: '+420777123456', monthlyPrice: 999, includedMinutes: 60, includedArticles: 4,
      recurring: null,
    })
  })

  it('jedna doména jednou: www i bez www kolidují, ukončený web doménu uvolní', async () => {
    const first = await createSite(input(), TODAY)
    expect(first.ok).toBe(true)
    const second = await createSite(input({ url: 'https://www.kavarna-u-mostu.cz/' }), TODAY)
    expect(second).toEqual({ ok: false, error: 'Web kavarna-u-mostu.cz už ve správě je. Najdete ho ve Správě webů.' })
    if (!first.ok) return
    expect((await setSiteStatus(first.id, 'ended', TODAY)).ok).toBe(true)
    expect((await createSite(input({ url: 'www.kavarna-u-mostu.cz' }), TODAY)).ok).toBe(true)
    // Ukončený se nevrátí, dokud žije nový.
    expect(await setSiteStatus(first.id, 'active', TODAY)).toMatchObject({ ok: false })
  })

  it('převod ze zakázky: předvyplnění, kontakt k zakázce a „už ve správě"', async () => {
    const p = (
      await db.query<{ id: string }>(
        `INSERT INTO projects (client_name, client_email, client_phone, description, project_url)
         VALUES ('Studny Novák', 'novak@example.cz', '+420606111222', 'Nový web', 'https://www.studny-novak.cz') RETURNING id::text`,
      )
    ).rows[0].id
    const prefill = await loadSitePrefill(p)
    expect(prefill).toMatchObject({
      name: 'Studny Novák', url: 'https://www.studny-novak.cz', contactId: null, contactEmail: 'novak@example.cz',
      projectLabel: 'Studny Novák — Nový web', existingSiteId: null,
    })
    const res = await createSite(
      input({ name: prefill!.name, url: prefill!.url, contactName: prefill!.contactName, contactEmail: prefill!.contactEmail,
        contactPhone: prefill!.contactPhone, projectId: p }),
      TODAY,
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const linked = (await db.query<{ contact_id: string }>(`SELECT contact_id::text FROM projects WHERE id = $1`, [p])).rows[0].contact_id
    const site = await getSite(res.id)
    expect(site?.contactId).toBe(linked)
    expect(site?.projectLabel).toBe('Studny Novák — Nový web')
    expect((await loadSitePrefill(p))?.existingSiteId).toBe(res.id)
    expect((await sitesFor({ projectId: p })).map((s) => s.id)).toEqual([res.id])
    expect((await sitesFor({ contactId: linked })).map((s) => s.id)).toEqual([res.id])
  })

  it('stavy: pozastavení a ukončení vypnou pravidelnou fakturu, návrat a Zpět ji zapnou', async () => {
    const res = await createSite(input({ createInvoice: true }), TODAY)
    expect(res).toMatchObject({ ok: true })
    if (!res.ok) return
    let rec = await recurringOf(res.id)
    expect(rec).toMatchObject({ active: true, every_months: 1, month_of_year: null, day_of_month: 21, client_email: 'jana@kavarna.example.cz' })
    expect(rec.items).toEqual([{ description: 'Správa webu kavarna-u-mostu.cz', quantity: 1, unitPrice: 999, vatRate: 0 }])
    expect(rec.counterparty.name).toBe('Jana Nováková')

    const paused = await setSiteStatus(res.id, 'paused', TODAY)
    expect(paused.ok).toBe(true)
    expect((await recurringOf(res.id)).active).toBe(false)
    if (!paused.ok) return
    expect((await restoreSiteStatus(res.id, paused.previous)).ok).toBe(true)
    expect((await recurringOf(res.id)).active).toBe(true)

    const ended = await setSiteStatus(res.id, 'ended', '2027-01-15')
    expect(ended.ok).toBe(true)
    rec = await recurringOf(res.id)
    expect(rec.active).toBe(false)
    expect((await getSite(res.id))?.endedOn).toBe('2027-01-15')
    // Ukončený web koncept nedostane.
    expect(await prepareRecurringDrafts('2027-01-25')).toBe(0)
  })

  it('pravidelná faktura chodí jako koncept, druhé založení nic nezdvojí', async () => {
    const res = await createSite(input(), TODAY)
    if (!res.ok) throw new Error(res.error)
    const a = await createSiteRecurring(res.id, TODAY)
    const b = await createSiteRecurring(res.id, TODAY)
    expect(a.ok && b.ok && a.recurringId === b.recurringId).toBe(true)
    await db.query(`UPDATE invoice_recurring SET created_at = '2026-12-01T10:00:00Z'`)
    expect(await prepareRecurringDrafts('2026-12-21')).toBe(1)
    expect(await prepareRecurringDrafts('2026-12-22')).toBe(0)
    const [site] = (await listSites({ view: 'vse', month: '2026-12' })).items
    expect(site.lastInvoice).toEqual({ period: '2026-12', state: 'draft' })
  })

  it('ročně předem: jeden koncept za rok ve svém měsíci, 12 × cena', async () => {
    const res = await createSite(input({ billing: 'yearly', startedOn: '2026-03-05', createInvoice: true }), TODAY)
    if (!res.ok) throw new Error(res.error)
    const rec = await recurringOf(res.id)
    expect(rec).toMatchObject({ every_months: 12, month_of_year: 3, day_of_month: 5 })
    expect(rec.items[0]).toMatchObject({ quantity: 12, unitPrice: 999, description: 'Správa webu kavarna-u-mostu.cz na 12 měsíců' })
    await db.query(`UPDATE invoice_recurring SET created_at = '2026-01-01T10:00:00Z'`)
    expect(await prepareRecurringDrafts('2027-02-10')).toBe(0)
    expect(await prepareRecurringDrafts('2027-03-05')).toBe(1)
    expect(await prepareRecurringDrafts('2027-04-05')).toBe(0)
    const note = (await db.query<{ note: string }>(`SELECT note FROM invoice_drafts`)).rows[0].note
    expect(note).toBe('Za rok od březen 2027.')
    // Formulář Pravidelných faktur interval neposílá: roční zůstane roční.
    const [r] = await listRecurring()
    expect(r).toMatchObject({ everyMonths: 12, monthOfYear: 3 })
    const { id, everyMonths: _e, monthOfYear: _m, active: _a, total: _t, projectLabel: _p, lastPeriod: _l, ...fields } = r
    await saveRecurring(id, { ...fields, label: 'Správa webu (roční)' })
    expect(await recurringOf(res.id)).toMatchObject({ every_months: 12, month_of_year: 3 })
  })

  it('změna tarifu přepíše položku i interval pravidelné faktury', async () => {
    const res = await createSite(input({ createInvoice: true }), TODAY)
    if (!res.ok) throw new Error(res.error)
    const fields = { ...input(), monthlyPrice: 1290, billing: 'yearly' as const, startedOn: '2026-06-10' }
    expect(await updateSite(res.id, fields)).toEqual({ ok: true })
    expect(await recurringOf(res.id)).toMatchObject({ every_months: 12, month_of_year: 6, day_of_month: 10 })
    expect((await recurringOf(res.id)).items[0]).toMatchObject({ quantity: 12, unitPrice: 1290 })
  })

  it('deník: minuty a články v měsíci, smazat a Zpět', async () => {
    const res = await createSite(input(), TODAY)
    if (!res.ok) throw new Error(res.error)
    const e = { visibleToClient: true }
    await addWork(res.id, { ...e, doneOn: '2026-12-02', kind: 'edit', text: 'Nová fotka na úvod', minutes: 30 })
    const second = await addWork(res.id, { ...e, doneOn: '2026-12-09', kind: 'update', text: 'Aktualizace pluginů', minutes: 40 })
    await addWork(res.id, { ...e, doneOn: '2026-12-10', kind: 'article', text: 'Článek o vánoční otevírací době', minutes: 120 })
    await addWork(res.id, { ...e, doneOn: '2026-11-28', kind: 'edit', text: 'Starší úprava', minutes: 15 })

    let [row] = (await listSites({ view: 'vse', month: '2026-12' })).items
    expect(row).toMatchObject({ monthMinutes: 70, monthArticles: 1 })

    if (!second.ok) throw new Error(second.error)
    const del = await deleteWork(second.id)
    expect(del.ok).toBe(true)
    ;[row] = (await listSites({ view: 'vse', month: '2026-12' })).items
    expect(row.monthMinutes).toBe(30)
    if (!del.ok) return
    expect(await restoreWork(del.deleted)).toEqual({ ok: true })
    ;[row] = (await listSites({ view: 'vse', month: '2026-12' })).items
    expect(row.monthMinutes).toBe(70)
    const site = await getSite(res.id, '2026-12')
    expect(site?.work.map((w) => w.kind)).toEqual(['article', 'update', 'edit', 'edit'])
    // Článek nese 0 minut, čas se do hodiny úprav nepočítá.
    expect(site?.work[0].minutes).toBe(0)
  })

  it('výpis jedním kolem, pohledy a hledání', async () => {
    const a = await createSite(input(), TODAY)
    const b = await createSite(input({ name: 'Studny Novák', url: 'studny-novak.cz', contactName: 'Petr Novák', contactEmail: 'petr@example.cz', contactPhone: '' }), TODAY)
    if (!a.ok || !b.ok) throw new Error('založení')
    await setSiteStatus(b.id, 'paused', TODAY)
    await listSites({ view: 'vse' }) // připravenost se zjistí jednou
    batches = 0
    const screen = await listSites({ view: 'vse', query: 'STUDNY' })
    expect(batches).toBe(1)
    expect(screen.items.map((s) => s.name)).toEqual(['Studny Novák'])
    // Hledá i podle klienta: „novák" najde Petra Nováka i Janu Novákovou.
    expect((await listSites({ view: 'vse', query: 'novák' })).items).toHaveLength(2)
    expect(screen.counts).toEqual({ vse: 2, ceka: 0, pozastavene: 1, ukoncene: 0 })
    expect((await listSites({ view: 'pozastavene' })).items.map((s) => s.id)).toEqual([b.id])
    // Zástupné znaky v hledání se berou doslova.
    expect((await listSites({ view: 'vse', query: '%' })).items).toEqual([])
  })

  it('nabídka se správou: web čeká na spuštění, opakované přijetí nic nezdvojí, spuštění chce adresu', async () => {
    const contact = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Studny Novák') RETURNING id::text`)).rows[0].id
    const research = (
      await db.query<{ id: string }>(
        `INSERT INTO offer_research (contact_id, status, brief, result) VALUES ($1, 'done', '{}'::jsonb, '{"web":{"url":"http://studny-novak.cz/"}}'::jsonb) RETURNING id::text`,
        [contact],
      )
    ).rows[0].id
    const offer = (
      await db.query<{ id: string }>(
        `INSERT INTO offer_proposals (contact_id, research_id, company, kind, inputs, value, variants) VALUES ($1, $2, 'Studny Novák', 'web', '{}', '{}', '[]') RETURNING id::text`,
        [contact, research],
      )
    ).rows[0].id
    const project = (await db.query<{ id: string }>(`INSERT INTO projects (client_name, contact_id) VALUES ('Studny Novák', $1) RETURNING id::text`, [contact])).rows[0].id

    const one = await ensurePendingSiteFromOffer({ id: offer, contactId: contact, projectId: project, company: 'Studny Novák', monthly: 999 })
    const two = await ensurePendingSiteFromOffer({ id: offer, contactId: contact, projectId: project, company: 'Studny Novák', monthly: 999 })
    expect(one).not.toBeNull()
    expect(two).toBe(one)
    const site = await getSite(one!)
    expect(site).toMatchObject({ status: 'pending', url: 'https://studny-novak.cz', domain: 'studny-novak.cz', projectId: project })
    expect((await listSites({ view: 'ceka' })).items).toHaveLength(1)

    // Bez adresy (doména už je ve správě jinde) počká, spustit jde až s adresou.
    await db.query(`UPDATE managed_sites SET url = NULL, domain = NULL WHERE id = $1`, [one])
    expect(await setSiteStatus(one!, 'active', TODAY)).toEqual({ ok: false, error: 'Doplňte adresu webu (Upravit), pak správu spusťte.' })
    expect(await updateSite(one!, { ...input(), url: 'studny-novak.cz', startedOn: null })).toEqual({ ok: true })
    expect((await setSiteStatus(one!, 'active', TODAY)).ok).toBe(true)
    expect((await getSite(one!))?.startedOn).toBe(TODAY)
  })

  it('databáze odmítne web ve správě bez adresy a neplatný stav', async () => {
    const contact = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('X') RETURNING id::text`)).rows[0].id
    await expect(db.query(`INSERT INTO managed_sites (contact_id, name, status) VALUES ($1, 'X', 'active')`, [contact])).rejects.toThrow()
    await expect(db.query(`INSERT INTO managed_sites (contact_id, name, url, domain, status) VALUES ($1, 'X', 'http://x.cz', 'x.cz', 'active')`, [contact])).rejects.toThrow()
    await expect(db.query(`INSERT INTO managed_sites (contact_id, name, url, domain, status) VALUES ($1, 'X', 'https://x.cz', 'x.cz', 'live')`, [contact])).rejects.toThrow()
  })
})
