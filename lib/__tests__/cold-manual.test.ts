import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Ruční práce v cold callingu proti Postgresu s migrací 165: přidání jedné firmy
 * (duplicity jako u importu, Zpět) a ruční stav bez hovoru (Zpět, zakázané stavy).
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setAdminSessionForTests } from '@/lib/auth'
import { createColdLead, restoreColdLeadStatus, setColdLeadStatus, undoCreateColdLead } from '@/lib/admin/cold/manual'
import { loadColdQueue } from '@/lib/admin/cold/queue'
import { createColdLeadAction, setColdLeadStatusAction } from '@/app/cold-calling-actions'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const BASE = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, phone text, email text,
  source text NOT NULL DEFAULT 'manual', merged_into uuid, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text DEFAULT 'cold', next_action text, next_action_type text, notes text,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
, updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text);
`
const MIGRATION = ['165_cold_calling.sql', '172_cold_vysledky_portfolio.sql']
  .map((f) => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'))
  .join('\n')

const FIELDS = {
  company: ' Kadeřnictví Eva ',
  contactName: 'Eva',
  phone: '777 000 001',
  email: null,
  website: 'eva.cz',
  ico: null,
  city: 'Praha',
  industry: 'Kadeřnictví',
  note: null,
}

async function state(id: string) {
  const res = await db.query<{ status: string; attempts: number; next_call_at: Date | null; list_id: string | null; owner: string | null }>(
    `SELECT l.status, l.attempts, l.next_call_at, l.list_id, cc.name AS owner
     FROM cold_leads l LEFT JOIN cold_callers cc ON cc.id = l.owner_caller_id WHERE l.id = $1`,
    [id],
  )
  return res.rows[0]
}

async function lead(company: string, phone: string, extra: Record<string, unknown> = {}): Promise<string> {
  const cols = ['company', 'phone', ...Object.keys(extra)]
  const vals = [company, phone, ...Object.values(extra)]
  const res = await db.query<{ id: string }>(
    `INSERT INTO cold_leads (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    vals,
  )
  return res.rows[0].id
}

const clear = (table: string) => db.exec(`DELETE FROM ${table}`)

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  setAdminSessionForTests(null)
  await db.close()
})

beforeEach(async () => {
  for (const t of ['cold_calls', 'cold_leads', 'client_leads', 'contacts', 'outreach_leads']) await clear(t)
})

describe('ruční přidání firmy', () => {
  it('firma bez seznamu jde rovnou do fronty, Zpět ji smaže', async () => {
    const res = await createColdLead(FIELDS)
    expect(res).toMatchObject({ ok: true, company: 'Kadeřnictví Eva' })
    if (!res.ok) return
    expect(await state(res.id)).toMatchObject({ status: 'new', attempts: 0, list_id: null, owner: 'Kryštof' })
    const queue = await loadColdQueue({ industry: null, list: null })
    expect(queue.available && queue.queue.map((l) => l.phone)).toEqual(['+420777000001'])
    expect(await undoCreateColdLead(res.id)).toEqual({ ok: true })
    expect(await state(res.id)).toBeUndefined()
  })

  it('známé číslo nepřidá: cold calling, Nevolat, Kontakty, Hovory, AI asistent', async () => {
    await lead('Stará', '+420777000001')
    expect(await createColdLead(FIELDS)).toMatchObject({ ok: false, error: expect.stringContaining('už v cold callingu') })
    await db.exec(`UPDATE cold_leads SET status = 'do_not_call'`)
    expect(await createColdLead(FIELDS)).toMatchObject({ ok: false, error: expect.stringContaining('Nevolat') })
    await clear('cold_leads')
    await db.query(`INSERT INTO contacts (display_name, phone) VALUES ('Eva', '+420777000001')`)
    expect(await createColdLead(FIELDS)).toMatchObject({ ok: false, error: expect.stringContaining('Kontaktech') })
    await clear('contacts')
    await db.query(`INSERT INTO client_leads (company_name, phone) VALUES ('Eva', '777 000 001')`)
    expect(await createColdLead(FIELDS)).toMatchObject({ ok: false, error: expect.stringContaining('Hovorech') })
    await clear('client_leads')
    await db.query(`INSERT INTO outreach_leads (phone) VALUES ('+420 777 000 001')`)
    expect(await createColdLead(FIELDS)).toMatchObject({ ok: false, error: expect.stringContaining('AI asistent') })
  })

  it('bez názvu nebo s nesmyslným telefonem nepřidá', async () => {
    expect((await createColdLead({ ...FIELDS, phone: 'abc' })).ok).toBe(false)
    expect((await createColdLead({ ...FIELDS, company: '  ' })).ok).toBe(false)
  })

  it('Zpět nejde u firmy, které se už volalo', async () => {
    const res = await createColdLead(FIELDS)
    if (!res.ok) throw new Error(res.error)
    await db.query(`UPDATE cold_leads SET attempts = 1 WHERE id = $1`, [res.id])
    expect((await undoCreateColdLead(res.id)).ok).toBe(false)
  })

  it('akce bez přihlášení nic nepřidá', async () => {
    setAdminSessionForTests(async () => null)
    await expect(createColdLeadAction(FIELDS)).rejects.toThrow()
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    expect((await createColdLeadAction(FIELDS)).ok).toBe(true)
  })
})

describe('ruční stav', () => {
  it('Nezájem bez hovoru: stav se změní, hovor ani pokus nepřibude, Zpět vrátí termín', async () => {
    const next = new Date('2026-12-08T08:00:00Z')
    const id = await lead('Firma', '+420777000001', { status: 'no_answer', attempts: 2, next_call_at: next.toISOString() })
    const res = await setColdLeadStatus(id, 'not_interested', null)
    expect(res).toEqual({ ok: true, previous: { status: 'no_answer', nextCallAt: next.toISOString() } })
    expect(await state(id)).toMatchObject({ status: 'not_interested', attempts: 2, next_call_at: null })
    expect((await db.query('SELECT 1 FROM cold_calls')).rows).toHaveLength(0)
    if (!res.ok) return
    expect(await restoreColdLeadStatus(id, 'not_interested', res.previous)).toEqual({ ok: true })
    expect((await state(id)).next_call_at?.toISOString()).toBe(next.toISOString())
  })

  it('Zavolat znovu potřebuje termín; Vzdáno jde zpátky do fronty', async () => {
    const id = await lead('Firma', '+420777000001', { status: 'gave_up' })
    expect((await setColdLeadStatus(id, 'callback', null)).ok).toBe(false)
    const at = new Date('2026-12-10T09:00:00Z')
    expect((await setColdLeadStatus(id, 'callback', at)).ok).toBe(true)
    expect((await state(id)).next_call_at?.toISOString()).toBe(at.toISOString())
    expect((await setColdLeadStatus(id, 'new', null)).ok).toBe(true)
    expect(await state(id)).toMatchObject({ status: 'new', next_call_at: null })
  })

  it('Warm, Schůzka a Klient ručně změnit nejde', async () => {
    const locked = ['warm', 'meeting', 'won']
    for (const [i, status] of locked.entries()) {
      const id = await lead(status, `+42077700010${i}`, { status })
      expect((await setColdLeadStatus(id, 'new', null)).ok).toBe(false)
      expect((await state(id)).status).toBe(status)
    }
  })

  it('Nevolat jde zrušit zpátky na Nová (R-192); Nezvedl ručně dá termín za 2 pracovní dny', async () => {
    const id = await lead('Nevolat omylem', '+420777000109', { status: 'do_not_call' })
    expect((await setColdLeadStatus(id, 'new', null)).ok).toBe(true)
    expect(await state(id)).toMatchObject({ status: 'new', next_call_at: null })
    expect((await setColdLeadStatus(id, 'no_answer', null)).ok).toBe(true)
    const s = await state(id)
    expect(s.status).toBe('no_answer')
    expect(s.next_call_at).not.toBeNull()
  })

  it('Zpět nepřepíše stav, který se mezitím změnil', async () => {
    const id = await lead('Firma', '+420777000001')
    const res = await setColdLeadStatus(id, 'no_point', null)
    if (!res.ok) throw new Error(res.error)
    await db.query(`UPDATE cold_leads SET status = 'warm' WHERE id = $1`, [id])
    expect((await restoreColdLeadStatus(id, 'no_point', res.previous)).ok).toBe(false)
    expect((await state(id)).status).toBe('warm')
  })

  it('akce odmítne termín v minulosti a stav mimo povolené', async () => {
    const id = await lead('Firma', '+420777000001')
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    expect(await setColdLeadStatusAction({ leadId: id, status: 'callback', nextCallAt: '2020-01-01T09:00:00Z' })).toEqual({
      ok: false,
      error: 'Termín dalšího hovoru je v minulosti.',
    })
    expect((await setColdLeadStatusAction({ leadId: id, status: 'warm' })).ok).toBe(false)
  })
})
