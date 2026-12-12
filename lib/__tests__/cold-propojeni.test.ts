import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { propagateContact } from '@/lib/admin/contact-sync'
import { saveColdLead } from '@/lib/admin/cold/calls'
import { setColdListIndustry, undoColdListIndustry } from '@/lib/admin/cold/lists'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Cold calling propojený s Kontakty a Hovory oběma směry (R-192): oprava
 * e-mailu nebo telefonu u firmy dorazí do kontaktu a Hovorů, oprava v kontaktu
 * do firmy. Obor pro celý seznam najednou se Zpět. Migrace 179 srovná data.
 */

const ROOT = path.resolve(__dirname, '../..')
const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text, phone text, source text NOT NULL DEFAULT 'manual',
  ico text, dic text, note text,
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
  last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz
);
CREATE UNIQUE INDEX contacts_email_uq ON contacts (lower(email)) WHERE merged_into IS NULL AND email IS NOT NULL;
CREATE UNIQUE INDEX contacts_phone_uq ON contacts (phone) WHERE merged_into IS NULL AND phone IS NOT NULL;
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text NOT NULL DEFAULT 'cold', notes text,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  updated_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text, client_email text, client_phone text,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, price numeric(12,2));
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text);
`
const MIGRATIONS = ['165_cold_calling.sql', '166_cold_stejne_obory.sql', '172_cold_vysledky_portfolio.sql']
const M179 = fs.readFileSync(path.join(ROOT, 'migrations/179_cold_upravy.sql'), 'utf8')

let db: PGlite
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]

async function contact(email: string | null, phone: string | null): Promise<string> {
  return (await one<{ id: string }>(`INSERT INTO contacts (display_name, company, email, phone, source) VALUES ('Lenka', 'Salon', $1, $2, 'cold') RETURNING id::text`, [email, phone])).id
}

async function firm(over: { email?: string | null; phone?: string; status?: string; contactId?: string | null; clientLeadId?: string | null; listId?: string | null } = {}): Promise<string> {
  return (
    await one<{ id: string }>(
      `INSERT INTO cold_leads (company, contact_name, phone, email, status, contact_id, client_lead_id, list_id)
       VALUES ('Salon Lenka', 'Lenka', $1, $2, $3, $4, $5, $6) RETURNING id::text`,
      [over.phone ?? '+420777100200', over.email ?? null, over.status ?? 'new', over.contactId ?? null, over.clientLeadId ?? null, over.listId ?? null],
    )
  ).id
}

const fields = (email: string | null, phone = '+420777100200') => ({
  company: 'Salon Lenka',
  contactName: 'Lenka',
  phone,
  email,
  website: null,
  ico: null,
  city: null,
  industry: null,
  note: null,
})

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of MIGRATIONS) await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', m), 'utf8'))
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM cold_lists; DELETE FROM client_leads; DELETE FROM contacts;`)
})

describe('z firmy do kontaktu a Hovorů', () => {
  it('nový e-mail a telefon u firmy doplní kontakt i řádek v Hovorech', async () => {
    const c = await contact(null, '+420777100200')
    const lead = (await one<{ id: string }>(`INSERT INTO client_leads (company_name, phone, contact_id) VALUES ('Salon Lenka', '+420777100200', $1) RETURNING id::text`, [c])).id
    const id = await firm({ contactId: c, clientLeadId: lead })
    expect((await saveColdLead(id, fields('lenka@salon.cz'))).ok).toBe(true)
    expect((await one<{ email: string }>(`SELECT email FROM contacts WHERE id = $1`, [c])).email).toBe('lenka@salon.cz')
    expect((await one<{ email: string }>(`SELECT email FROM client_leads WHERE id = $1`, [lead])).email).toBe('lenka@salon.cz')
  })

  it('firma bez kontaktu propíše e-mail aspoň do Hovorů', async () => {
    const lead = (await one<{ id: string }>(`INSERT INTO client_leads (company_name, phone) VALUES ('Salon Lenka', '+420777100200') RETURNING id::text`)).id
    const id = await firm({ clientLeadId: lead })
    expect((await saveColdLead(id, fields('lenka@salon.cz'))).ok).toBe(true)
    expect((await one<{ email: string }>(`SELECT email FROM client_leads WHERE id = $1`, [lead])).email).toBe('lenka@salon.cz')
  })
})

describe('z kontaktu do firmy', () => {
  it('oprava e-mailu a telefonu v kontaktu přepíše firmu, která měla starou hodnotu', async () => {
    const c = await contact('stary@salon.cz', '+420777100200')
    const id = await firm({ contactId: c, email: 'stary@salon.cz' })
    await db.query(`UPDATE contacts SET email = 'novy@salon.cz', phone = '+420777100201' WHERE id = $1`, [c])
    await propagateContact(c, { email: 'stary@salon.cz', phone: '+420777100200' })
    expect(await one(`SELECT email, phone FROM cold_leads WHERE id = $1`, [id])).toEqual({ email: 'novy@salon.cz', phone: '+420777100201' })
  })

  it('jinou ručně zapsanou adresu ani Nevolat nepřepíše', async () => {
    const c = await contact('stary@salon.cz', null)
    const own = await firm({ contactId: c, email: 'jina@salon.cz', phone: '+420777100210' })
    const dnc = await firm({ contactId: c, email: 'stary@salon.cz', phone: '+420777100211', status: 'do_not_call' })
    await db.query(`UPDATE contacts SET email = 'novy@salon.cz' WHERE id = $1`, [c])
    await propagateContact(c, { email: 'stary@salon.cz', phone: null })
    expect((await one<{ email: string }>(`SELECT email FROM cold_leads WHERE id = $1`, [own])).email).toBe('jina@salon.cz')
    expect((await one<{ email: string }>(`SELECT email FROM cold_leads WHERE id = $1`, [dnc])).email).toBe('stary@salon.cz')
  })

  it('telefon, který už má jiná firma, nepřepíše (duplicita zůstane na Kryštofovi)', async () => {
    const c = await contact(null, '+420777100200')
    const id = await firm({ contactId: c })
    await firm({ phone: '+420777100299' })
    await db.query(`UPDATE contacts SET phone = '+420777100299' WHERE id = $1`, [c])
    await propagateContact(c, { email: null, phone: '+420777100200' })
    expect((await one<{ phone: string }>(`SELECT phone FROM cold_leads WHERE id = $1`, [id])).phone).toBe('+420777100200')
  })
})

describe('obor pro celý seznam', () => {
  it('doplní obor firmám bez oboru a jejich hovorům; Zpět ho vrátí', async () => {
    const list = (await one<{ id: string }>(`INSERT INTO cold_lists (name) VALUES ('Praha 2') RETURNING id::text`)).id
    const a = await firm({ listId: list, phone: '+420777100301' })
    const b = await firm({ listId: list, phone: '+420777100302' })
    await db.query(`UPDATE cold_leads SET industry = 'Kosmetika', industry_key = 'kosmetika' WHERE id = $1`, [b])
    await db.query(`INSERT INTO cold_calls (lead_id, outcome) VALUES ($1, 'no_answer')`, [a])

    const res = await setColdListIndustry(list, 'Kadeřnictví')
    if (!res.ok) throw new Error(res.error)
    expect(res.count).toBe(1)
    expect(await one(`SELECT industry, industry_key FROM cold_leads WHERE id = $1`, [a])).toEqual({ industry: 'Kadeřnictví', industry_key: 'kadernictvi' })
    expect((await one<{ industry_key: string }>(`SELECT industry_key FROM cold_leads WHERE id = $1`, [b])).industry_key).toBe('kosmetika')
    expect((await one<{ industry_key: string }>(`SELECT industry_key FROM cold_calls WHERE lead_id = $1`, [a])).industry_key).toBe('kadernictvi')

    expect((await undoColdListIndustry(list, res.industry, res.leadIds)).ok).toBe(true)
    expect(await one(`SELECT industry, industry_key FROM cold_leads WHERE id = $1`, [a])).toEqual({ industry: null, industry_key: null })
    expect((await one<{ industry_key: string | null }>(`SELECT industry_key FROM cold_calls WHERE lead_id = $1`, [a])).industry_key).toBeNull()
    expect((await one<{ industry_key: string }>(`SELECT industry_key FROM cold_leads WHERE id = $1`, [b])).industry_key).toBe('kosmetika')
  })

  it('prázdný obor odmítne', async () => {
    const list = (await one<{ id: string }>(`INSERT INTO cold_lists (name) VALUES ('Brno') RETURNING id::text`)).id
    expect((await setColdListIndustry(list, '   ')).ok).toBe(false)
  })
})

describe('migrace 179', () => {
  it('Nevolat z 8. 12. dá Nemá cenu volat, pozdější nechá; schůzka v Hovorech Velký zájem; jde pustit dvakrát', async () => {
    const first = await firm({ phone: '+420777100401', status: 'do_not_call' })
    await db.query(`INSERT INTO cold_calls (lead_id, called_at, outcome) VALUES ($1, '2026-12-08T13:00Z', 'do_not_call')`, [first])
    const later = await firm({ phone: '+420777100402', status: 'do_not_call' })
    await db.query(`INSERT INTO cold_calls (lead_id, called_at, outcome) VALUES ($1, '2026-12-09T13:00Z', 'do_not_call')`, [later])
    // 8. 12. Nevolat, 9. 12. znovu Nevolat: poslední hovor je z 9. 12., firma zůstane Nevolat.
    const twice = await firm({ phone: '+420777100403', status: 'do_not_call' })
    await db.query(`INSERT INTO cold_calls (lead_id, called_at, outcome) VALUES ($1, '2026-12-08T09:00Z', 'do_not_call'), ($1, '2026-12-09T09:00Z', 'do_not_call')`, [twice])
    // 7. 12. 23:30 UTC je v Praze už 8. 12.
    const midnight = await firm({ phone: '+420777100404', status: 'do_not_call' })
    await db.query(`INSERT INTO cold_calls (lead_id, called_at, outcome) VALUES ($1, '2026-12-07T23:30Z', 'do_not_call')`, [midnight])
    const lead = (await one<{ id: string }>(`INSERT INTO client_leads (company_name, lead_status) VALUES ('Schůzka', 'cold') RETURNING id::text`)).id
    const meeting = await firm({ phone: '+420777100405', status: 'meeting', clientLeadId: lead })

    await db.exec(M179)
    await db.exec(M179)

    const statusOf = async (id: string) => (await one<{ status: string }>(`SELECT status FROM cold_leads WHERE id = $1`, [id])).status
    expect(await statusOf(first)).toBe('no_point')
    expect(await statusOf(midnight)).toBe('no_point')
    expect(await statusOf(later)).toBe('do_not_call')
    expect(await statusOf(twice)).toBe('do_not_call')
    expect(await statusOf(meeting)).toBe('meeting')
    const outcomes = await db.query<{ day: string; outcome: string }>(
      `SELECT (called_at AT TIME ZONE 'Europe/Prague')::date::text AS day, outcome FROM cold_calls ORDER BY called_at`,
    )
    expect(outcomes.rows.filter((r) => r.day === '2026-12-08').every((r) => r.outcome === 'no_point')).toBe(true)
    expect(outcomes.rows.filter((r) => r.day === '2026-12-09').every((r) => r.outcome === 'do_not_call')).toBe(true)
    expect((await one<{ lead_status: string }>(`SELECT lead_status FROM client_leads WHERE id = $1`, [lead])).lead_status).toBe('hot')
  })
})
