import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Jednotné obory a srovnání s AI asistentem (R-179, CC05): různé zápisy téhož
 * oboru dají stejný klíč, srovnání nad podstrčenými řádky robota, vlastní páry
 * z migrace 166 nad PGlite a že se data robota nemění (D-C8).
 */

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { canonicalIndustry, industryBaseKey, industryKey, validateAlias, type IndustryAlias } from '@/lib/admin/cold/industry'
import { compareWithAi, type AiCall } from '@/lib/admin/cold/compare'
import type { ColdSegment, ColdTotals } from '@/lib/admin/cold/metrics'
import { addIndustryAlias, loadSameIndustries, removeIndustryAlias } from '@/lib/admin/cold/industry-aliases'
import { loadColdOverview } from '@/lib/admin/cold/overview'
import { loadColdToday } from '@/lib/admin/cold/today'
import { pgliteAdminDriver } from './helpers/admin-pglite'

describe('industryKey: různé zápisy téhož oboru', () => {
  it('velká písmena, diakritika, mezery a pomlčky dají stejný klíč', () => {
    for (const raw of ['Kadeřnictví', ' kadeřnictví ', 'KADEŘNICTVÍ', 'Kadeřnice', 'Kadeřník', 'Kadeřnický salon', 'Dámské kadeřnictví']) {
      expect(industryKey(raw)).toBe('kadernictvi')
    }
    for (const raw of ['Barber', 'Barbershop', 'Barber shop', 'barber-shop', 'Holičství', 'Pánské kadeřnictví']) {
      expect(industryKey(raw)).toBe('barber')
    }
    expect(industryKey('Tattoo studio')).toBe('tetovani')
    expect(industryKey('Manikúra a pedikúra')).toBe('nehty')
    expect(industryKey('Prodlužování řas')).toBe('rasy a oboci')
  })

  it('prázdný obor je null, neznámý obor zůstane svým klíčem', () => {
    expect(industryKey(null)).toBeNull()
    expect(industryKey('   ')).toBeNull()
    expect(industryKey('Pekařství')).toBe('pekarstvi')
  })

  it('vlastní páry mají přednost a smí mířit na vestavěný', () => {
    expect(industryKey('Vlasové studio', { 'vlasove studio': 'kadernictvi' })).toBe('kadernictvi')
    expect(industryKey('Salon krásy', { 'salon krasy': 'kosmeticky salon' })).toBe('kosmetika')
    expect(canonicalIndustry('kadernice', { kadernice: 'barber' })).toBe('barber')
  })

  it('validateAlias hlídá prázdno, totéž a řetězy', () => {
    const existing: IndustryAlias[] = [{ aliasKey: 'salon krasy', aliasLabel: 'Salon krásy', canonicalKey: 'kosmetika', canonicalLabel: 'Kosmetika' }]
    expect(validateAlias('', 'Barber', existing)).toEqual({ ok: false, error: 'Vyplňte oba obory.' })
    expect(validateAlias('Kadeřnictví', 'kadeřnictví', existing)).toEqual({ ok: false, error: 'Tohle je jeden a tentýž obor.' })
    // Cíl, který je sám spojený jinam, se zkrátí na konečný obor.
    expect(validateAlias('Vizážistka', 'Salon krásy', existing)).toEqual({ ok: true, aliasKey: 'vizazistka', canonicalKey: 'kosmetika' })
    expect(validateAlias('Kosmetika', 'Nehty', existing)).toEqual({
      ok: false,
      error: 'Na tenhle obor už jiný obor odkazuje. Spojte je obráceně.',
    })
    expect(industryBaseKey('Fyzio/rehabilitace')).toBe('fyzio rehabilitace')
  })
})

const totals = (calls: number, reached: number, meetingsFromReached: number): ColdTotals =>
  ({
    calls,
    firms: calls,
    reachedCalls: reached,
    reachRate: { n: reached, of: calls },
    meetings: meetingsFromReached,
    bookRate: { n: meetingsFromReached, of: reached },
  }) as ColdTotals

const seg = (key: string, label: string, t: ColdTotals): ColdSegment => ({ key, label, totals: t, mark: 'average' })

describe('compareWithAi nad podstrčenými řádky robota', () => {
  const NOW = new Date('2026-12-04T09:00:00Z')
  const FROM = new Date('2026-11-04T09:00:00Z')
  const ai = (leadKey: string, result: string, industry: string | null, calledAt = '2026-12-01T10:00:00Z'): AiCall => ({ leadKey, result, industry, calledAt })

  it('obory robota se sejdou s lidskými pod jedním řádkem', () => {
    const res = compareWithAi({
      humanIndustries: [seg('kadernictvi', 'Kadeřnictví', totals(40, 20, 4)), seg('', 'Bez oboru', totals(3, 1, 0))],
      aiCalls: [
        ai('a', 'SOUHLAS', 'Kadeřnice'),
        ai('b', 'položil', 'kadeřnictví'),
        ai('c', 'nezvedl', 'Kadeřnický salon'),
        ai('d', 'SOUHLAS', 'Pekařství'),
        ai('e', 'čeká', 'Kadeřnice'),
        ai('f', 'SOUHLAS', 'Kadeřnice', '2026-10-01T10:00:00Z'),
      ],
      aiMeetings: [{ leadKey: 'a' }, { leadKey: 'zz' }],
      from: FROM,
      now: NOW,
      custom: {},
    })
    // „čeká" a hovor mimo období do čísel nejdou.
    expect(res.ai).toMatchObject({ calls: 4, firms: 4, reachedCalls: 3, reachedFirms: 3, acceptedFirms: 2, meetings: 1 })
    expect(res.ai.acceptRate).toEqual({ n: 2, of: 3 })
    expect(res.rows.map((r) => r.key)).toEqual(['kadernictvi', 'pekarstvi', ''])
    const kad = res.rows[0]
    expect(kad.label).toBe('Kadeřnictví')
    expect(kad.human?.bookRate).toEqual({ n: 4, of: 20 })
    expect(kad.ai).toMatchObject({ calls: 3, reachedCalls: 2, acceptedFirms: 1 })
    expect(kad.ai?.acceptRate).toEqual({ n: 1, of: 2 })
    expect(res.rows[1]).toMatchObject({ label: 'Pekařství', human: null })
  })

  it('vlastní pár spojí obor robota s lidským', () => {
    const res = compareWithAi({
      humanIndustries: [seg('barber', 'Barber', totals(10, 5, 1))],
      aiCalls: [ai('a', 'SOUHLAS', 'Pánský salon')],
      aiMeetings: [],
      from: null,
      now: NOW,
      custom: { 'pansky salon': 'barber' },
    })
    expect(res.rows).toHaveLength(1)
    expect(res.rows[0].ai?.acceptedFirms).toBe(1)
  })
})

const ROOT = path.resolve(__dirname, '../..')
const BASE = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text, phone text, email text);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid, updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), price numeric);
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text);
CREATE TABLE voice_meetings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), calendar_event_id uuid);
CREATE TABLE outreach_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_id text NOT NULL UNIQUE, phone text, industry text, meeting_at timestamptz
);
CREATE TABLE outreach_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_id text NOT NULL UNIQUE, lead_external_id text NOT NULL,
  report_date date NOT NULL, called_at timestamptz, result text NOT NULL, industry text
);
`
const M165 = fs.readFileSync(path.join(ROOT, 'migrations/165_cold_calling.sql'), 'utf8')
const M166 = fs.readFileSync(path.join(ROOT, 'migrations/166_cold_stejne_obory.sql'), 'utf8')
const M173 = fs.readFileSync(path.join(ROOT, 'migrations/173_cold_rucni_upravy.sql'), 'utf8')

describe('stejné obory a srovnání nad PGlite (migrace 166)', () => {
  let db: PGlite
  const NOW = new Date('2026-12-04T09:00:00Z')

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(BASE)
    await db.exec(M165)
    await db.exec(M166)
    await db.exec(M166)
    await db.exec(M173)
    setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
  })
  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })
  beforeEach(async () => {
    await db.exec('DELETE FROM cold_calls; DELETE FROM cold_leads; DELETE FROM cold_industry_aliases; DELETE FROM outreach_calls; DELETE FROM outreach_leads;')
  })

  async function lead(company: string, industry: string, key: string, extra = ''): Promise<string> {
    const res = await db.query<{ id: string }>(
      `INSERT INTO cold_leads (company, phone, industry, industry_key${extra ? ', status, next_call_at' : ''})
       VALUES ($1, $2, $3, $4${extra ? `, 'callback', $5` : ''}) RETURNING id`,
      extra ? [company, `+42077700${Math.floor(Math.random() * 9000 + 1000)}`, industry, key, extra] : [company, `+42077700${Math.floor(Math.random() * 9000 + 1000)}`, industry, key],
    )
    return res.rows[0].id
  }

  it('migrace 166 jde pustit dvakrát a odmítne pár sám na sebe', async () => {
    await expect(db.query(`INSERT INTO cold_industry_aliases VALUES ('a', 'A', 'a', 'A')`)).rejects.toThrow()
  })

  it('spojení přepíše klíč firem i hovorů a odpojení ho vrátí', async () => {
    const id = await lead('Salon Eva', 'Vlasové studio', 'vlasove studio')
    await db.query(`INSERT INTO cold_calls (lead_id, outcome, industry_key) VALUES ($1, 'no_answer', 'vlasove studio')`, [id])
    const other = await lead('Kadeřnictví Jana', 'Kadeřnictví', 'kadernictvi')

    const added = await addIndustryAlias('Vlasové studio', 'Kadeřnictví')
    expect(added).toMatchObject({ ok: true, leads: 1, alias: { aliasKey: 'vlasove studio', canonicalKey: 'kadernictvi' } })
    const keys = await db.query<{ industry_key: string }>('SELECT industry_key FROM cold_leads ORDER BY company')
    expect(keys.rows.map((r) => r.industry_key)).toEqual(['kadernictvi', 'kadernictvi'])
    const callKey = await db.query<{ industry_key: string }>('SELECT industry_key FROM cold_calls')
    expect(callKey.rows[0].industry_key).toBe('kadernictvi')

    expect(await addIndustryAlias('Vlasové studio', 'Barber')).toEqual({ ok: false, error: 'Tenhle obor už je s jiným spojený. Nejdřív ho odpojte.' })

    const removed = await removeIndustryAlias('vlasove studio')
    expect(removed.ok).toBe(true)
    const back = await db.query<{ id: string; industry_key: string }>('SELECT id, industry_key FROM cold_leads')
    expect(Object.fromEntries(back.rows.map((r) => [r.id, r.industry_key]))).toEqual({ [id]: 'vlasove studio', [other]: 'kadernictvi' })
    const callBack = await db.query<{ industry_key: string }>('SELECT industry_key FROM cold_calls')
    expect(callBack.rows[0].industry_key).toBe('vlasove studio')
  })

  it('Přehled srovná člověka s robotem a data robota nezmění', async () => {
    const id = await lead('Salon Eva', 'Kadeřnictví', 'kadernictvi')
    await db.query(
      `INSERT INTO cold_calls (lead_id, outcome, industry_key, called_at) VALUES ($1, 'meeting', 'kadernictvi', '2026-12-01T10:00:00Z')`,
      [id],
    )
    await db.exec(`
      INSERT INTO outreach_leads (external_id, industry, meeting_at) VALUES ('x1', 'Kadeřnice', '2026-12-10T10:00:00Z'), ('x2', NULL, NULL);
      INSERT INTO outreach_calls (external_id, lead_external_id, report_date, called_at, result, industry) VALUES
        ('c1', 'x1', '2026-12-01', '2026-12-01T09:00:00Z', 'SOUHLAS', NULL),
        ('c2', 'x2', '2026-12-02', NULL, 'nezvedl', 'kadeřnictví'),
        ('c3', 'x2', '2026-12-03', NULL, 'čeká', 'kadeřnictví');
    `)
    const before = await db.query('SELECT * FROM outreach_calls ORDER BY external_id')
    const leadsBefore = await db.query('SELECT * FROM outreach_leads ORDER BY external_id')

    const screen = await loadColdOverview('30', { caller: null, list: null }, NOW)
    expect(screen.available).toBe(true)
    if (!screen.available) return
    expect(screen.ai?.ai).toMatchObject({ calls: 2, reachedCalls: 1, acceptedFirms: 1, meetings: 1 })
    expect(screen.ai?.rows).toHaveLength(1)
    expect(screen.ai?.rows[0]).toMatchObject({ key: 'kadernictvi' })
    expect(screen.ai?.rows[0].human?.calls).toBe(1)

    expect((await db.query('SELECT * FROM outreach_calls ORDER BY external_id')).rows).toEqual(before.rows)
    expect((await db.query('SELECT * FROM outreach_leads ORDER BY external_id')).rows).toEqual(leadsBefore.rows)
  })

  it('nabídka názvů ve formuláři spojí stejné obory z obou stran', async () => {
    await lead('Salon Eva', 'Kadeřnictví', 'kadernictvi')
    await db.exec(`INSERT INTO outreach_leads (external_id, industry) VALUES ('x1', 'kadeřnictví'), ('x2', 'Pekařství')`)
    const same = await loadSameIndustries()
    expect(same.names).toEqual(['Kadeřnictví', 'Pekařství'])
    expect(same.aliases).toEqual([])
  })

  it('Dnes: dnešní Zavolat znovu a schůzky bez výsledku', async () => {
    expect(await loadColdToday(NOW)).toBeNull()
    await lead('Salon Eva', 'Kadeřnictví', 'kadernictvi', '2026-12-04T13:00:00Z')
    await lead('Barber Max', 'Barber', 'barber', '2026-12-08T13:00:00Z')
    const meetingLead = await lead('Nehty Iva', 'Nehty', 'nehty')
    await db.query(`UPDATE cold_leads SET meeting_at = '2026-12-03T10:00:00Z' WHERE id = $1`, [meetingLead])
    const today = await loadColdToday(NOW)
    expect(today?.callbacks).toBe(1)
    expect(today?.nextCallbacks.map((c) => c.company)).toEqual(['Salon Eva'])
    expect(today?.meetings.map((m) => m.company)).toEqual(['Nehty Iva'])
  })
})
