import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/admin/invoice-issue', () => ({
  loadIssuerProfile: async () => ({ configured: false, profile: null }),
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { createContract, listContracts, resetContractsReadyForTests } from '@/lib/admin/contracts/store'
import { EMPTY_PARTY } from '@/lib/admin/contracts/model'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Archiv smluv (R-205, SM05): filtr podle klienta a zakázky a nabídka
 * filtrů jen z klientů a zakázek, které nějakou smlouvu mají.
 */

const M190 = fs.readFileSync(path.join(process.cwd(), 'migrations/190_smlouvy.sql'), 'utf8')

let db: PGlite
const ids = { jana: '', petr: '', web: '', eshop: '' }

async function contract(title: string, contactId: string | null, projectId: string | null) {
  const r = await createContract({
    kind: 'vlastni',
    title,
    contactId,
    projectId,
    offerId: null,
    templateId: null,
    rulesVersionId: null,
    counterparty: { ...EMPTY_PARTY, name: title },
    articles: [{ key: 'predmet', title: 'Předmět', body: 'Text.' }],
    values: {},
  })
  if (!r.ok) throw new Error(r.error)
  return r.id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app;
    CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL DEFAULT '',
      company text, email text, ico text, dic text, address text);
    CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company text, kind text, chosen_variant text,
      chosen_management boolean, management_monthly int, deposit_percent int, variants jsonb, sent_variants jsonb);
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL DEFAULT '', contact_id uuid,
      client_email text, description text, service_type text, notes text, price numeric, deadline date, project_url text,
      offer_proposal_id uuid);
  `)
  await db.exec(M190)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
  resetContractsReadyForTests()

  const contacts = await db.query<{ id: string }>(
    `INSERT INTO contacts (display_name) VALUES ('Jana Nováková'), ('Petr Bez Smlouvy') RETURNING id::text AS id`,
  )
  ids.jana = contacts.rows[0].id
  ids.petr = contacts.rows[1].id
  const projects = await db.query<{ id: string }>(
    `INSERT INTO projects (client_name, description) VALUES ('Salon Jana', 'Nový web'), ('Salon Jana', 'E-shop') RETURNING id::text AS id`,
  )
  ids.web = projects.rows[0].id
  ids.eshop = projects.rows[1].id

  await contract('Smlouva o dílo — web', ids.jana, ids.web)
  await contract('NDA', ids.jana, null)
  await contract('Cizí smlouva', null, null)
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

describe('smlouvy — archiv podle klienta a zakázky', () => {
  it('filtr klienta a zakázky zúží výpis i počty pohledů', async () => {
    const all = await listContracts({ view: 'vse' })
    expect(all.items).toHaveLength(3)

    const jana = await listContracts({ view: 'vse', contactId: ids.jana })
    expect(jana.items.map((c) => c.title).sort()).toEqual(['NDA', 'Smlouva o dílo — web'])
    expect(jana.counts.vse).toBe(2)

    const web = await listContracts({ view: 'koncepty', projectId: ids.web })
    expect(web.items.map((c) => c.title)).toEqual(['Smlouva o dílo — web'])
    expect(web.counts.koncepty).toBe(1)

    expect((await listContracts({ view: 'vse', projectId: ids.eshop })).items).toHaveLength(0)
  })

  it('nabídka filtrů ukáže jen klienty a zakázky se smlouvou', async () => {
    const { options } = await listContracts({ view: 'vse' })
    expect(options.clients).toEqual([{ id: ids.jana, name: 'Jana Nováková' }])
    expect(options.projects).toEqual([{ id: ids.web, name: 'Salon Jana · Nový web' }])
  })
})
