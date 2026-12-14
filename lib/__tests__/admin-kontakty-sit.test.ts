import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Síť kontaktů (R-198) proti skutečnému Postgresu se SQL z migrace 185:
 * každá adresa, kterou admin u kontaktu viděl, se zapamatuje; hledání najde
 * kontakt bez diakritiky i podle dřívější adresy a nabídne firmy z cold
 * callingu a od AI asistenta, které kontakt nemají; zakázka se ke kontaktu
 * připojí sama.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('@/lib/db', () => ({ sql: async () => [] }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { ensureContact, findContact } from '@/lib/admin/contacts'
import {
  forgetContactAddress,
  foldText,
  loadContactAddresses,
  restoreContactAddress,
  searchContactNetwork,
} from '@/lib/admin/contact-network'
import { absorbIntoContact } from '@/lib/admin/contact-sync'
import { linkProjectContact } from '@/lib/admin/project-contact'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text,
  phone text CHECK (phone ~ '^\\+[1-9][0-9]{6,14}$'),
  source text NOT NULL DEFAULT 'manual', ico text, dic text, address text, note text,
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
  last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz
);
CREATE UNIQUE INDEX contacts_email_uq ON contacts (lower(email)) WHERE merged_into IS NULL AND email IS NOT NULL;
CREATE UNIQUE INDEX contacts_phone_uq ON contacts (phone) WHERE merged_into IS NULL AND phone IS NOT NULL;
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name text, client_email text, client_phone text,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cold_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company text NOT NULL, contact_name text, phone text NOT NULL, email text, ico text,
  industry text, status text NOT NULL DEFAULT 'new',
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  anonymized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE outreach_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(), last_call_at timestamptz
);
`

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations', '185_kontakty_sit.sql'), 'utf8')

async function addresses(contactId: string) {
  const r = await db.query<{ kind: string; value: string; source: string }>(
    `SELECT kind, value, source FROM contact_addresses WHERE contact_id = $1 ORDER BY kind, value`,
    [contactId],
  )
  return r.rows
}

beforeAll(async () => {
  db = new PGlite()
  setAdminDbForTests(pgliteAdminDriver(db))
  await db.exec(SCHEMA)
  // Data z doby před migrací: doplnění je musí najít.
  await db.exec(`
    INSERT INTO contacts (id, display_name, email, phone, source)
    VALUES ('00000000-0000-4000-8000-000000000001', 'Stará Klientka', 'Stara@Example.cz', '+420777000001', 'lead');
    INSERT INTO projects (client_name, client_email, client_phone, contact_id)
    VALUES ('Stará Klientka', 'ucetni@example.cz', '777 000 009', '00000000-0000-4000-8000-000000000001');
  `)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION) // idempotence
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    DELETE FROM projects WHERE client_name <> 'Stará Klientka';
    DELETE FROM cold_leads; DELETE FROM outreach_leads; DELETE FROM client_leads;
    DELETE FROM contacts WHERE id <> '00000000-0000-4000-8000-000000000001';
  `)
})

describe('migrace 185', () => {
  it('doplní adresy z kontaktů i z připojených zakázek, normalizované a bez duplicit', async () => {
    expect(await addresses('00000000-0000-4000-8000-000000000001')).toEqual([
      { kind: 'email', value: 'stara@example.cz', source: 'lead' },
      { kind: 'email', value: 'ucetni@example.cz', source: 'zakazka' },
      { kind: 'phone', value: '+420777000001', source: 'lead' },
      { kind: 'phone', value: '+420777000009', source: 'zakazka' },
    ])
  })

  it('trigger si pamatuje starý i nový hlavní e-mail a neplatný přeskočí', async () => {
    const id = await ensureContact({ name: 'Jana Nováková', email: 'jana@salon.cz', phone: '777 111 222' })
    await db.query(`UPDATE contacts SET email = 'jana.novakova@gmail.com' WHERE id = $1`, [id])
    await db.query(`UPDATE contacts SET email = 'nesmysl' WHERE id = $1`, [id])
    const emails = (await addresses(id!)).filter((a) => a.kind === 'email').map((a) => a.value)
    expect(emails).toEqual(['jana.novakova@gmail.com', 'jana@salon.cz'])
  })
})

describe('paměť adres', () => {
  it('jiný e-mail u známého telefonu se nezahodí a kontakt se podle něj pak najde', async () => {
    const id = await ensureContact({ name: 'Petr Veselý', email: 'petr@firma.cz', phone: '+420777222333' })
    const again = await ensureContact({ name: 'Petr Veselý', email: 'fakturace@firma.cz', phone: '+420777222333', source: 'faktura' })
    expect(again).toBe(id)
    const main = await db.query<{ email: string }>(`SELECT email FROM contacts WHERE id = $1`, [id])
    expect(main.rows[0].email).toBe('petr@firma.cz')
    expect(await findContact(null, 'Fakturace@firma.cz')).toBe(id)
    expect((await addresses(id!)).find((a) => a.value === 'fakturace@firma.cz')?.source).toBe('faktura')
  })

  it('neověřený vstup z webu (fillMissing: false) si cizí adresu u kontaktu nepamatuje', async () => {
    const id = await ensureContact({ name: 'Eva', phone: '+420777333444', email: 'eva@example.cz' })
    await ensureContact({ name: 'Útočník', phone: '+420777333444', email: 'utocnik@example.cz', fillMissing: false })
    expect((await addresses(id!)).map((a) => a.value)).not.toContain('utocnik@example.cz')
    expect(await findContact(null, 'utocnik@example.cz')).toBeNull()
  })

  it('absorbIntoContact zapamatuje e-mail, který kontakt jako hlavní nepřevezme', async () => {
    const id = await ensureContact({ name: 'Karel', email: 'karel@example.cz', phone: null })
    await absorbIntoContact(id!, { email: 'karel.osobni@example.cz', phone: null }, undefined, 'voice')
    expect(await addresses(id!)).toContainEqual({ kind: 'email', value: 'karel.osobni@example.cz', source: 'voice' })
  })

  it('karta ukáže hlavní adresy první; hlavní zapomenout nejde, další ano a Zpět ji vrátí', async () => {
    const id = (await ensureContact({ name: 'Lucie', email: 'lucie@example.cz', phone: '+420777444555' }))!
    await absorbIntoContact(id, { email: 'lucie@jinde.cz', phone: null }, undefined, 'hovory')
    const rows = await loadContactAddresses(id)
    expect(rows.filter((r) => r.primary).map((r) => r.value).sort()).toEqual(['+420777444555', 'lucie@example.cz'])
    const main = rows.find((r) => r.value === 'lucie@example.cz')!
    expect(await forgetContactAddress(id, main.id)).toBeNull()
    const other = rows.find((r) => r.value === 'lucie@jinde.cz')!
    const removed = await forgetContactAddress(id, other.id)
    expect(removed?.value).toBe('lucie@jinde.cz')
    expect((await loadContactAddresses(id)).map((r) => r.value)).not.toContain('lucie@jinde.cz')
    await restoreContactAddress(removed!)
    expect((await loadContactAddresses(id)).map((r) => r.value)).toContain('lucie@jinde.cz')
  })

  it('adresa, kterou má jiný kontakt jako hlavní, nabídne sloučení', async () => {
    const a = (await ensureContact({ name: 'Firma A', email: 'info@firma-a.cz', phone: null }))!
    const b = (await ensureContact({ name: 'Jan z Firmy A', email: 'jan@firma-a.cz', phone: null }))!
    await absorbIntoContact(b, { email: 'info@firma-a.cz', phone: null }, undefined, 'schuzka')
    const shared = (await loadContactAddresses(b)).find((r) => r.value === 'info@firma-a.cz')
    expect(shared?.heldBy?.id).toBe(a)
  })
})

describe('hledání v síti', () => {
  it('bez diakritiky a podle části jména nebo firmy', async () => {
    await ensureContact({ name: 'Jana Nováková', company: 'Salon Růže', email: 'jana@ruze.cz', phone: null })
    expect((await searchContactNetwork('novakova')).map((h) => h.name)).toContain('Jana Nováková')
    expect((await searchContactNetwork('RUZE')).map((h) => h.name)).toContain('Jana Nováková')
    expect(foldText('ŽLUŤOUČKÝ')).toBe('zlutoucky')
  })

  it('podle telefonu zapsaného jinak a podle dřívějšího e-mailu, s označením', async () => {
    const id = (await ensureContact({ name: 'Ondřej', email: 'ondra@nove.cz', phone: '+420777555666' }))!
    await db.query(`UPDATE contacts SET email = 'ondra@novejsi.cz' WHERE id = $1`, [id])
    const byPhone = await searchContactNetwork('777 555 666')
    expect(byPhone[0]?.id).toBe(id)
    const byOld = await searchContactNetwork('ondra@nove.cz')
    expect(byOld[0]).toMatchObject({ id, email: 'ondra@novejsi.cz', matched: 'ondra@nove.cz' })
  })

  it('přesná shoda e-mailu má přednost před shodou jména', async () => {
    await ensureContact({ name: 'Marek mail', email: 'x@y.cz', phone: null })
    const target = (await ensureContact({ name: 'Někdo jiný', email: 'marek@firma.cz', phone: null }))!
    const hits = await searchContactNetwork('marek@firma.cz')
    expect(hits[0]?.id).toBe(target)
  })

  it('firmy z cold callingu a od AI asistenta bez kontaktu, s původem; se shodným telefonem ne', async () => {
    await ensureContact({ name: 'Kadeřnictví Vlna', email: null, phone: '+420777666777' })
    await db.exec(`
      INSERT INTO cold_leads (company, phone, industry, status) VALUES
        ('Kadeřnictví Vlna', '+420777666777', 'Kadeřnictví', 'new'),
        ('Kadeřnictví Kudrna', '+420777666888', 'Kadeřnictví', 'callback');
      INSERT INTO cold_leads (company, phone, status, anonymized_at) VALUES ('Kadeřnictví Pryč', '+420777666999', 'gave_up', now());
      INSERT INTO outreach_leads (company_name, contact_name, phone) VALUES ('Kadeřnictví U Lípy', 'Pavla', '+420777666111');
    `)
    const hits = await searchContactNetwork('kadernictvi')
    expect(hits.map((h) => [h.origin, h.company ?? h.name])).toEqual([
      ['kontakt', 'Kadeřnictví Vlna'],
      ['cold', 'Kadeřnictví Kudrna'],
      ['asistent', 'Kadeřnictví U Lípy'],
    ])
    const cold = hits.find((h) => h.origin === 'cold')!
    expect(cold).toMatchObject({ id: null, hint: 'Cold calling · Kadeřnictví · Zavolat v termínu' })
    expect((await searchContactNetwork('kadernictvi', { contactsOnly: true })).every((h) => h.origin === 'kontakt')).toBe(true)
  })

  it('krátký dotaz nic nehledá', async () => {
    expect(await searchContactNetwork('a')).toEqual([])
  })
})

describe('zakázka a kontakt', () => {
  async function project(name: string, email: string | null, phone: string | null) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO projects (client_name, client_email, client_phone) VALUES ($1, $2, $3) RETURNING id::text`,
      [name, email, phone],
    )
    return r.rows[0].id
  }
  const linked = async (id: string) =>
    (await db.query<{ contact_id: string | null }>(`SELECT contact_id::text FROM projects WHERE id = $1`, [id])).rows[0].contact_id

  it('ruční zakázka s e-mailem založí kontakt a připojí ho', async () => {
    const p = await project('Nový Klient', 'novy@klient.cz', null)
    const contactId = await linkProjectContact(p, { name: 'Nový Klient', email: 'novy@klient.cz', phone: null })
    expect(contactId).not.toBeNull()
    expect(await linked(p)).toBe(contactId)
    const c = await db.query<{ source: string }>(`SELECT source FROM contacts WHERE id = $1`, [contactId])
    expect(c.rows[0].source).toBe('zakazka')
  })

  it('vybraný kontakt se připojí a jiný e-mail ze zakázky si zapamatuje', async () => {
    const c = (await ensureContact({ name: 'Vybraná', email: 'vybrana@example.cz', phone: null }))!
    const p = await project('Vybraná', 'jiny@example.cz', null)
    await linkProjectContact(p, { contactId: c, name: 'Vybraná', email: 'jiny@example.cz', phone: null })
    expect(await linked(p)).toBe(c)
    expect((await addresses(c)).map((a) => a.value)).toContain('jiny@example.cz')
  })

  it('jen jméno kontakt nezaloží; Odpojit vazbu zruší', async () => {
    const p = await project('Jen Jméno', null, null)
    expect(await linkProjectContact(p, { name: 'Jen Jméno', email: null, phone: null })).toBeNull()
    expect(await linked(p)).toBeNull()
    const c = (await ensureContact({ name: 'Někdo', email: 'nekdo@example.cz', phone: null }))!
    await linkProjectContact(p, { contactId: c, name: 'Někdo', email: null, phone: null })
    expect(await linked(p)).toBe(c)
    await linkProjectContact(p, { contactId: null, name: 'Někdo', email: null, phone: null })
    expect(await linked(p)).toBeNull()
  })
})
