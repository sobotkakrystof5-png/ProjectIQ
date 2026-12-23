import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { LANDING_INQUIRY_COMPANY, purgeLandingInquiries } from '@/lib/admin/inquiry-retention'
import { pgliteAdminDriver } from './helpers/admin-pglite'

// Dotazy z kontaktního formuláře landing page: zásady ochrany údajů slibují
// výmaz nejdéle 3 roky od poslední komunikace (R-065).

let db: PGlite

const insertLead = async (company: string, yearsAgo: number, contact = false): Promise<string> => {
  const contactId = contact
    ? (await db.query<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Jana') RETURNING id`)).rows[0].id
    : null
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO client_leads (company_name, contact_id, created_at, updated_at)
     VALUES ($1, $2, now() - make_interval(years => $3), now() - make_interval(years => $3)) RETURNING id`,
    [company, contactId, yearsAgo],
  )
  return rows[0].id
}

const exists = async (id: string) =>
  (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM client_leads WHERE id = $1`, [id])).rows[0].n === 1

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL);
    CREATE TABLE client_leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL,
      contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
      created_at timestamptz DEFAULT now(), updated_at timestamptz
    );
    CREATE TABLE lead_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      lead_id uuid NOT NULL REFERENCES client_leads(id) ON DELETE CASCADE,
      content text, created_at timestamptz DEFAULT now()
    );
  `)
  setAdminDbForTests(pgliteAdminDriver(db))
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  await db?.close()
})

describe('retence dotazů z landing page', () => {
  it('smaže jen starý dotaz z formuláře bez kontaktu a bez nové poznámky', async () => {
    const old = await insertLead(LANDING_INQUIRY_COMPANY, 4)
    const recent = await insertLead(LANDING_INQUIRY_COMPANY, 1)
    const withContact = await insertLead(LANDING_INQUIRY_COMPANY, 4, true)
    const otherFirm = await insertLead('Novák s.r.o.', 5)
    const withNote = await insertLead(LANDING_INQUIRY_COMPANY, 4)
    await db.query(`INSERT INTO lead_notes (lead_id, content, created_at) VALUES ($1, 'Volal zpět', now() - interval '1 year')`, [withNote])
    await db.query(`INSERT INTO lead_notes (lead_id, content, created_at) VALUES ($1, 'Stará', now() - interval '4 years')`, [old])

    expect(await purgeLandingInquiries()).toEqual({ deleted: 1 })
    expect(await exists(old)).toBe(false)
    expect(await exists(recent)).toBe(true)
    expect(await exists(withContact)).toBe(true)
    expect(await exists(otherFirm)).toBe(true)
    expect(await exists(withNote)).toBe(true)
    // poznámky smazaného dotazu odešly s ním
    expect((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM lead_notes WHERE lead_id = $1`, [old])).rows[0].n).toBe(0)
    // druhý běh nic nesmaže
    expect(await purgeLandingInquiries()).toEqual({ deleted: 0 })
  })
})
