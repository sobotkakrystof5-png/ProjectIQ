import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

/**
 * Retence cold callingu (R-179, CC06, migrace 167) proti skutečnému Postgresu:
 * nezájem, vzdané a špatné číslo po 12 měsících pryč, z Nevolat jen telefon,
 * čerstvé a rozjednané firmy zůstanou. Přehled za „Vše" ukazuje po retenci
 * stejná čísla, protože se smazané firmy přičtou do měsíčního souhrnu.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

import { setAdminDbForTests } from '@/lib/admin/db'
import { purgeColdRetention } from '@/lib/admin/contact-gdpr'
import { loadColdOverview } from '@/lib/admin/cold/overview'
import { withArchive, type ColdArchiveRow } from '@/lib/admin/cold/archive'
import type { ColdMetrics } from '@/lib/admin/cold/metrics'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const BASE = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, phone text, email text);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), price numeric);
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
`
const MIGRATIONS = ['165_cold_calling.sql', '166_cold_stejne_obory.sql', '167_cold_retence.sql', '172_cold_vysledky_portfolio.sql'].map((f) =>
  fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'),
)

let caller: string
let list: string

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params)).rows[0]
}

/** Firma s hovory `ago` dní zpátky v 10:00 UTC (11 nebo 12 v Praze). */
async function firm(company: string, phone: string, status: string, ago: number, outcomes: string[], extra: Record<string, unknown> = {}) {
  const cols = ['company', 'phone', 'status', 'industry', 'industry_key', 'list_id', 'owner_caller_id', 'attempts', 'last_call_at', ...Object.keys(extra)]
  const at = `date_trunc('day', now()) - interval '${ago} days' + interval '10 hours'`
  const vals = [company, phone, status, 'Kadeřnictví', 'kadernictvi', list, caller, outcomes.length, ...Object.values(extra)]
  const placeholders = cols.map((c, i) => (c === 'last_call_at' ? at : `$${i < 8 ? i + 1 : i}`))
  const id = (await one<{ id: string }>(
    `INSERT INTO cold_leads (${cols.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING id`,
    vals,
  )).id
  for (const [i, outcome] of outcomes.entries()) {
    await db.query(
      `INSERT INTO cold_calls (lead_id, caller_id, outcome, industry_key, note, called_at)
       VALUES ($1, $2, $3, 'kadernictvi', 'poznámka k hovoru', ${at} - interval '${outcomes.length - 1 - i} days')`,
      [id, caller, outcome],
    )
  }
  return id
}

const overview = async (list: string | null = null): Promise<ColdMetrics> => {
  const o = await loadColdOverview('vse', { caller: null, list })
  if (!o.available) throw new Error('Přehled není dostupný')
  return o.metrics
}
const numbers = (m: ColdMetrics) => ({
  totals: m.totals,
  funnel: m.funnel,
  industries: m.industries.map((s) => [s.key, s.totals, s.mark]),
  lists: m.lists.map((s) => [s.key, s.totals]),
  callers: m.callers.map((s) => [s.key, s.totals]),
  heatmap: m.heatmap,
})

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  for (const sql of [...MIGRATIONS, ...MIGRATIONS]) await db.exec(sql)
  setAdminDbForTests(pgliteAdminDriver(db))
})
afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

let gone: string, dnc: string, fresh: string, warm: string, met: string

beforeEach(async () => {
  for (const t of ['cold_stats_monthly', 'cold_calls', 'cold_leads', 'cold_lists']) await db.exec(`DELETE FROM ${t}`)
  caller = (await one<{ id: string }>(`SELECT id FROM cold_callers LIMIT 1`)).id
  list = (await one<{ id: string }>(`INSERT INTO cold_lists (name) VALUES ('Salony Brno') RETURNING id`)).id
  gone = await firm('Stará firma', '+420601000001', 'not_interested', 400, ['no_answer', 'no_answer', 'not_interested'])
  dnc = await firm('Nevolat s.r.o.', '+420601000002', 'do_not_call', 420, ['do_not_call'], { contact_name: 'Pan Nevolat', email: 'n@example.cz' })
  fresh = await firm('Čerstvě vzdaná', '+420601000003', 'gave_up', 60, ['no_answer', 'no_answer'])
  warm = await firm('Stará warm', '+420601000004', 'warm', 500, ['warm'])
  met = await firm('Schůzka a pak nic', '+420601000005', 'not_interested', 450, ['meeting', 'not_interested'], {
    meeting_booked_at: new Date(Date.now() - 460 * 86_400_000).toISOString(),
    meeting_at: new Date(Date.now() - 455 * 86_400_000).toISOString(),
    meeting_outcome: 'held',
  })
})

describe('Retence cold callingu (migrace 167)', () => {
  it('nezájem po 12 měsících pryč i s hovory, z Nevolat jen telefon, čerstvé a warm zůstanou', async () => {
    expect(await purgeColdRetention()).toEqual({ deleted: 2, kept_phone: 1 })
    const ids = (await db.query<{ id: string }>(`SELECT id FROM cold_leads`)).rows.map((r) => r.id).sort()
    expect(ids).toEqual([dnc, fresh, warm].sort())
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM cold_calls WHERE lead_id IN ($1, $2, $3)`, [gone, met, dnc])).n).toBe(0)

    const stub = await one<Record<string, unknown>>(`SELECT * FROM cold_leads WHERE id = $1`, [dnc])
    expect(stub).toMatchObject({
      company: 'Smazaná firma', phone: '+420601000002', status: 'do_not_call',
      contact_name: null, email: null, industry: null, list_id: null, note: null,
    })
    expect(stub.anonymized_at).not.toBeNull()
  })

  it('Nemá cenu volat po 12 měsících pryč, Zavolat jindy zůstane a do dovolaných se nepočítá (R-187)', async () => {
    const noPoint = await firm('Dobrý web', '+420601000006', 'no_point', 400, ['no_point'])
    const later = await firm('Jindy', '+420601000007', 'later', 400, ['later'])
    await purgeColdRetention()
    const ids = (await db.query<{ id: string }>(`SELECT id FROM cold_leads`)).rows.map((r) => r.id)
    expect(ids).not.toContain(noPoint)
    expect(ids).toContain(later)
    await db.exec('DELETE FROM cold_stats_monthly')
    await db.query(`SELECT public.cold_archive_leads(ARRAY[$1]::uuid[])`, [later])
    const row = await one<{ calls: number; reached: number }>(
      `SELECT sum(calls)::int AS calls, sum(reached)::int AS reached FROM cold_stats_monthly WHERE kind = 'calls'`,
    )
    expect(row).toEqual({ calls: 1, reached: 0 })
  })

  it('druhý běh nic nesmaže ani nepřičte', async () => {
    await purgeColdRetention()
    const before = await one<{ n: number }>(`SELECT count(*)::int n FROM cold_stats_monthly`)
    expect(await purgeColdRetention()).toEqual({ deleted: 0, kept_phone: 0 })
    expect(await one<{ n: number }>(`SELECT count(*)::int n FROM cold_stats_monthly`)).toEqual(before)
  })

  it('v souhrnu nezůstane jméno, telefon ani poznámka', async () => {
    await purgeColdRetention()
    const dump = (await one<{ j: string }>(`SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]')::text j FROM cold_stats_monthly s`)).j
    for (const s of ['Stará firma', 'Nevolat', '601000001', 'poznámka']) expect(dump).not.toContain(s)
  })

  it('Přehled za „Vše" ukáže po retenci stejná čísla (celkem, obory, seznamy, volající, mřížka)', async () => {
    const before = numbers(await overview())
    expect(before.totals).toMatchObject({ calls: 9, firms: 5, meetings: 1, held: 1 })
    await purgeColdRetention()
    expect(numbers(await overview())).toEqual(before)
  })

  it('filtr seznamu platí i pro souhrn', async () => {
    const before = numbers(await overview(list))
    await purgeColdRetention()
    expect(numbers(await overview(list))).toEqual(before)
    const other = await overview('00000000-0000-0000-0000-000000000000')
    expect(other.totals.calls).toBe(0)
  })

  it('bez migrace 167 se Přehled ukáže bez souhrnu (žádná chyba)', async () => {
    await db.exec(`ALTER TABLE cold_stats_monthly RENAME TO cold_stats_monthly_x`)
    try {
      expect((await overview()).totals.calls).toBe(9)
    } finally {
      await db.exec(`ALTER TABLE cold_stats_monthly_x RENAME TO cold_stats_monthly`)
    }
  })
})

describe('withArchive', () => {
  const row = (extra: Partial<ColdArchiveRow>): ColdArchiveRow => ({
    kind: 'calls', industryKey: 'kadernictvi', callerId: 'C1', listId: 'L1', weekday: 2, hour: 10,
    calls: 0, reached: 0, firms: 0, reachedFirms: 0, warmFirms: 0, meetings: 0, held: 0, noShow: 0, cancelled: 0, ...extra,
  })
  const empty: ColdMetrics = {
    totals: { calls: 0, firms: 0, reachedCalls: 0, reachedFirms: 0, warmFirms: 0, meetings: 0, held: 0, noShow: 0, cancelled: 0,
      clients: 0, clientsValue: 0, reachRate: { n: 0, of: 0 }, firmReachRate: { n: 0, of: 0 }, bookRate: { n: 0, of: 0 },
      bookRateDialed: { n: 0, of: 0 }, callsPerMeeting: null, showRate: { n: 0, of: 0 } },
    funnel: [], industries: [], lists: [], callers: [], heatmap: { rows: [], outside: 0 }, weeks: [],
  }
  const labels = { industries: { kadernictvi: 'Kadeřnictví' }, lists: { L1: 'Salony' }, callers: { C1: 'Kryštof' } }

  it('hovory mimo 8–18 jdou do „mimo", víkend přidá řádek, filtr volajícího odfiltruje cizí', () => {
    const m = withArchive(
      empty,
      [row({ calls: 4, reached: 1 }), row({ hour: 20, calls: 3 }), row({ weekday: 6, calls: 2, reached: 2 }), row({ callerId: 'C2', calls: 50 }),
        row({ kind: 'firms', weekday: null, hour: null, firms: 3, reachedFirms: 2, meetings: 1 })],
      { filter: { caller: 'C1', list: null }, labels },
    )
    expect(m.totals).toMatchObject({ calls: 9, reachedCalls: 3, firms: 3, reachedFirms: 2, meetings: 1, bookRate: { n: 1, of: 2 } })
    expect(m.heatmap.outside).toBe(3)
    expect(m.heatmap.rows.map((r) => r.weekday)).toEqual([2, 6])
    expect(m.industries).toEqual([expect.objectContaining({ key: 'kadernictvi', label: 'Kadeřnictví' })])
    expect(m.funnel[0]).toMatchObject({ key: 'dialed', count: 3 })
  })

  it('prázdný souhrn vrátí Přehled beze změny', () => {
    expect(withArchive(empty, [], { filter: { caller: null, list: null }, labels })).toBe(empty)
  })
})
