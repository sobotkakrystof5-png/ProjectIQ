import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Výsledek hovoru v panelu firmy (R-192): panel ve Firmách a v Historii zapisuje
 * přes `recordColdCallAction` stejně jako volací režim, takže hovor z mobilu se
 * objeví v dnešních číslech (Výkon, denní cíl). Zvednutý hovor zvedne „hovory",
 * Nezvedl jen vytočení. Zavolat jindy bez termínu čeká mimo frontu.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setAdminSessionForTests } from '@/lib/auth'
import { recordColdCallAction } from '@/app/cold-calling-actions'
import { loadColdSnapshots } from '@/lib/admin/cold/progress-load'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const BASE = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, phone text, email text,
  source text NOT NULL DEFAULT 'manual', merged_into uuid, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text DEFAULT 'cold', next_action text, next_action_type text, notes text,
  next_action_date date, next_action_time time, portfolio_sent_at timestamptz,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz
);
CREATE TABLE lead_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid, content text);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), price numeric(12,2));
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text);
`
const MIGRATION = ['165_cold_calling.sql', '172_cold_vysledky_portfolio.sql']
  .map((f) => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'))
  .join('\n')

async function lead(company: string, phone: string, status = 'new'): Promise<string> {
  const res = await db.query<{ id: string }>(`INSERT INTO cold_leads (company, phone, status) VALUES ($1, $2, $3) RETURNING id`, [company, phone, status])
  return res.rows[0].id
}

async function state(id: string) {
  const res = await db.query<{ status: string; attempts: number; next_call_at: Date | null }>(
    'SELECT status, attempts, next_call_at FROM cold_leads WHERE id = $1',
    [id],
  )
  return res.rows[0]
}

/** Totéž, co pošle panel firmy: bez délky hovoru a bez vybraného volajícího. */
const fromPanel = (leadId: string, outcome: string, extra: Record<string, unknown> = {}) =>
  recordColdCallAction({ leadId, outcome, note: 'Volal jsem z mobilu', callerId: null, durationS: null, ...extra })

const today = async () => {
  const snaps = await loadColdSnapshots(new Date())
  if (!snaps) throw new Error('Výkon se nenačetl')
  return snaps.all
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db))
  setAdminSessionForTests(async () => ({ email: 'admin@example.cz' }) as never)
})

afterAll(async () => {
  setAdminDbForTests(null)
  setAdminSessionForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM client_leads; DELETE FROM contacts;')
})

describe('výsledek hovoru z panelu firmy', () => {
  it('zvednutý hovor se započítá do dnešních hovorů i cíle, Nezvedl jen do vytočení', async () => {
    const before = await today()
    expect(before.calls).toBe(0)

    const a = await lead('Eko topení', '+420777000001')
    const res = await fromPanel(a, 'not_interested')
    if (!res.ok) throw new Error(res.error)
    expect(await state(a)).toMatchObject({ status: 'not_interested', attempts: 1 })
    const call = await db.query<{ outcome: string; note: string; duration_s: number | null; caller_id: string | null }>(
      'SELECT outcome, note, duration_s, caller_id FROM cold_calls WHERE lead_id = $1',
      [a],
    )
    expect(call.rows).toEqual([{ outcome: 'not_interested', note: 'Volal jsem z mobilu', duration_s: null, caller_id: expect.any(String) }])

    const b = await lead('Topení Čerpadlem', '+420777000002')
    expect((await fromPanel(b, 'no_answer')).ok).toBe(true)

    const after = await today()
    expect(after.calls).toBe(1)
    expect(after.dials).toBe(2)
  })

  it('Zavolat jindy s termínem vrátí firmu do fronty v čase, bez termínu čeká mimo frontu', async () => {
    const at = new Date(Date.now() + 2 * 60 * 60_000)
    const a = await lead('Instalatér Milichovský', '+420777000003')
    expect((await fromPanel(a, 'callback', { callbackAt: at.toISOString() })).ok).toBe(true)
    const withTerm = await state(a)
    expect(withTerm.status).toBe('callback')
    expect(withTerm.next_call_at?.toISOString()).toBe(at.toISOString())

    const b = await lead('Vostav', '+420777000004')
    expect((await fromPanel(b, 'callback')).ok).toBe(true)
    expect(await state(b)).toMatchObject({ status: 'later', next_call_at: null })

    expect((await today()).calls).toBe(2)
  })

  it('termín v minulosti odmítne a firmě na Nevolat hovor nezapíše', async () => {
    const a = await lead('DGservis', '+420777000005')
    const past = await fromPanel(a, 'callback', { callbackAt: '2020-01-01T09:00:00Z' })
    expect(past.ok).toBe(false)
    expect(await state(a)).toMatchObject({ status: 'new', attempts: 0 })

    const b = await lead('Jiří Srb', '+420777000006', 'do_not_call')
    expect((await fromPanel(b, 'not_interested')).ok).toBe(false)
    expect((await db.query('SELECT 1 FROM cold_calls')).rows).toHaveLength(0)
  })
})
