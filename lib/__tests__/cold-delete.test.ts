import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Smazání firmy z cold callingu natrvalo (R-186) proti Postgresu s migracemi 165–167:
 * firma i hovory pryč, čísla v Přehledu za „Vše" stejná, kontakt zůstane.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setAdminSessionForTests } from '@/lib/auth'
import { deleteColdLead } from '@/lib/admin/cold/manual'
import { loadColdOverview } from '@/lib/admin/cold/overview'
import { deleteColdLeadAction } from '@/app/cold-calling-actions'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const BASE = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, phone text, email text);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), price numeric);
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
`
const MIGRATIONS = ['165_cold_calling.sql', '166_cold_stejne_obory.sql', '167_cold_retence.sql'].map((f) =>
  fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'),
)

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params)).rows[0]
}

const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(sql, params)).n

/** Firma s hovory včera. */
async function firm(company: string, phone: string, outcomes: string[], extra: Record<string, unknown> = {}) {
  const caller = (await one<{ id: string }>(`SELECT id FROM cold_callers LIMIT 1`)).id
  const cols = ['company', 'phone', 'status', 'industry', 'industry_key', 'owner_caller_id', 'attempts', ...Object.keys(extra)]
  const vals = [company, phone, outcomes.length ? 'no_answer' : 'new', 'Kadeřnictví', 'kadernictvi', caller, outcomes.length, ...Object.values(extra)]
  const id = (
    await one<{ id: string }>(
      `INSERT INTO cold_leads (${cols.join(', ')}, last_call_at)
       VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, now() - interval '1 day') RETURNING id`,
      vals,
    )
  ).id
  for (const outcome of outcomes) {
    await db.query(
      `INSERT INTO cold_calls (lead_id, caller_id, outcome, industry_key, note, called_at)
       VALUES ($1, $2, $3, 'kadernictvi', 'poznámka', now() - interval '1 day')`,
      [id, caller, outcome],
    )
  }
  return id
}

const totals = async () => {
  const o = await loadColdOverview('vse', { caller: null, list: null })
  if (!o.available) throw new Error('Přehled není dostupný')
  return o.metrics.totals
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  for (const sql of MIGRATIONS) await db.exec(sql)
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  setAdminSessionForTests(null)
  await db.close()
})

beforeEach(async () => {
  for (const t of ['cold_stats_monthly', 'cold_calls', 'cold_leads', 'contacts']) await db.exec(`DELETE FROM ${t}`)
})

describe('smazání firmy z cold callingu', () => {
  it('smaže firmu i hovory a Přehled ukazuje stejná čísla', async () => {
    const id = await firm('Kadeřnictví Eva', '+420777000001', ['no_answer', 'not_interested'])
    await firm('Salon Jana', '+420777000002', ['warm'])
    const before = await totals()

    expect(await deleteColdLead(id)).toEqual({ ok: true, company: 'Kadeřnictví Eva' })
    expect(await count(`SELECT count(*)::int AS n FROM cold_leads WHERE id = $1`, [id])).toBe(0)
    expect(await count(`SELECT count(*)::int AS n FROM cold_calls WHERE lead_id = $1`, [id])).toBe(0)
    // Souhrn nese jen čísla, ne jméno ani telefon.
    const archive = JSON.stringify((await db.query(`SELECT * FROM cold_stats_monthly`)).rows)
    expect(archive).not.toContain('Eva')
    expect(archive).not.toContain('777000001')
    expect(await totals()).toEqual(before)
  })

  it('firma bez hovoru zmizí a souhrn se nezmění', async () => {
    const id = await firm('Nový salon', '+420777000003', [])
    expect((await deleteColdLead(id)).ok).toBe(true)
    expect(await count(`SELECT count(*)::int AS n FROM cold_stats_monthly`)).toBe(0)
  })

  it('kontakt navázaný na firmu zůstane', async () => {
    const contact = (await one<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Eva') RETURNING id`)).id
    const id = await firm('Kadeřnictví Eva', '+420777000004', ['warm'], { contact_id: contact })
    expect((await deleteColdLead(id)).ok).toBe(true)
    expect(await count(`SELECT count(*)::int AS n FROM contacts WHERE id = $1`, [contact])).toBe(1)
  })

  it('podruhé hlásí, že firma už není', async () => {
    const id = await firm('Kadeřnictví Eva', '+420777000005', ['no_answer'])
    await deleteColdLead(id)
    expect(await deleteColdLead(id)).toEqual({ ok: false, error: 'Tahle firma už v cold callingu není.' })
  })

  it('akce chce přihlášení a platné id', async () => {
    const id = await firm('Kadeřnictví Eva', '+420777000006', [])
    setAdminSessionForTests(async () => null)
    await expect(deleteColdLeadAction(id)).rejects.toThrow()
    expect(await count(`SELECT count(*)::int AS n FROM cold_leads WHERE id = $1`, [id])).toBe(1)
    setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
    expect(await deleteColdLeadAction('nesmysl')).toEqual({ ok: false, error: 'Firma nenalezena.' })
    expect((await deleteColdLeadAction(id)).ok).toBe(true)
  })
})
