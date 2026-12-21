import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: async () => false, recordApiRequest: async () => {} }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { addDays, pragueToday } from '@/lib/ws/time'
import { DEMO_ACCOUNT_EXT, DemoAdsSource } from '@/lib/admin/ads/demo-source'
import { syncAdsAccount } from '@/lib/admin/ads/sync'
import { parsePastedReview, parseRecommendations, parseTargetTag, cloudReviewSchema } from '@/lib/admin/ads/analysis-format'
import { loadAdsContext } from '@/lib/admin/ads/context'
import {
  decideRecommendation,
  deleteAdsReview,
  loadAdsAnalyses,
  restoreAdsReview,
  saveAdsAiContext,
  saveAdsReview,
  undoDecision,
} from '@/lib/admin/ads/analyses'
import { GET as contextRoute } from '@/app/api/public/reklamy/kontext/route'
import { POST as submitRoute } from '@/app/api/public/reklamy/rozbory/route'
import { pgliteAdminDriver } from './helpers/admin-pglite'
import { ADS_CRM_BASE } from './helpers/ads-crm-schema'

/**
 * Reklamy RK04 (R-206): rozbory od AI a doporučení.
 *
 * Hlídá: rozpoznání vloženého rozboru (blok ```json, priority, `tyka_se`,
 * skryté znaky, vadná doporučení); kontext pro AI obsahuje kampaně se
 * značkami a cíle, ale ne jména lidí z CRM; uložení rozboru ověří položky
 * účtu; cloudová úloha nezdvojí tentýž rozbor; rozhodnutí a Zpět;
 * „Provedeno" podle deníku; smazání a obnovení; kontext podnikání nesmaže
 * ostatní nastavení; routy pro cloudovou úlohu (klíč, tvar, ukázkový účet).
 */

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/188_reklamy.sql'), 'utf8')
const NOW = new Date('2026-12-20T10:00:00Z')
const KEY = 'k'.repeat(40)

let db: PGlite
let accountId: string

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ADS_CRM_BASE)
  // Skutečná tabulka má klíč boolean (migrace 107), pomocné schéma zatím integer.
  await db.exec(`DROP TABLE admin_settings; CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id));`)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM ads_attributions; DELETE FROM ads_accounts; DELETE FROM admin_settings; DELETE FROM contacts`)
  const r = await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 60, isDemo: true })
  if (!r.ok) throw new Error('sync')
  accountId = r.accountId
})

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]

const PASTED = `## Souhrn
Kampaň na leady funguje, prokliková ne.\u200b

## Co funguje
Video s člověkem.

\`\`\`json
{"doporuceni": [
  {"co": "Přesunout 30 % rozpočtu z prokliků na leady", "proc": "Lead tam stojí o polovinu míň", "ocekavany_dopad": "O 3 leady víc za měsíc", "priorita": "vysoká", "tyka_se": "kampan:demo-c1"},
  {"co": "Vyměnit unavenou reklamu", "priorita": "nizka", "tyka_se": "reklama:neexistuje"},
  {"co": "x"},
  {"co": "Nastavit měsíční rozpočet", "tyka_se": "ucet"}
]}
\`\`\``

describe('formát rozboru', () => {
  it('rozpozná doporučení z bloku a zbytek nechá jako text', () => {
    const r = parsePastedReview(PASTED)
    expect(r.summary).toContain('Kampaň na leady funguje')
    expect(r.summary).not.toContain('```')
    expect(r.summary).not.toContain('\u200b')
    expect(r.recommendations).toHaveLength(3)
    expect(r.recommendations[0]).toMatchObject({ priority: 'high', target: { level: 'campaign', externalId: 'demo-c1' } })
    expect(r.recommendations[1]).toMatchObject({ priority: 'low', target: { level: 'ad', externalId: 'neexistuje' } })
    expect(r.recommendations[2].target).toEqual({ level: 'account', externalId: null })
    expect(r.problems.join(' ')).toContain('Vynechal jsem 1')
  })

  it('bez bloku nebo s vadným JSON uloží jen text a řekne proč', () => {
    expect(parsePastedReview('Jen text bez doporučení, ale dost dlouhý.').problems[0]).toContain('není blok')
    const bad = parsePastedReview('Rozbor\n```json\n{nejde to\n```')
    expect(bad.recommendations).toEqual([])
    expect(bad.problems[0]).toContain('nepodařilo přečíst')
  })

  it('značky položek', () => {
    expect(parseTargetTag('kampaň:123')).toEqual({ level: 'campaign', externalId: '123' })
    expect(parseTargetTag('SADA:abc_1')).toEqual({ level: 'adset', externalId: 'abc_1' })
    expect(parseTargetTag('účet')).toEqual({ level: 'account', externalId: null })
    expect(parseTargetTag('kampan:<script>')).toBeNull()
    expect(parseTargetTag(42)).toBeNull()
  })

  it('doporučení má strop počtu i délky', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ co: `Doporučení číslo ${i}`, proc: 'p'.repeat(5000) }))
    const r = parseRecommendations(many)
    expect(r.items).toHaveLength(12)
    expect(r.items[0].reason?.length).toBe(2000)
    expect(cloudReviewSchema.safeParse({ ucet: accountId, obdobi_od: '2026-12-10', obdobi_do: '2026-12-01', souhrn: 'x' }).success).toBe(false)
  })
})

describe('kontext pro AI', () => {
  it('nese kampaně se značkami, cíle a kontext podnikání, ale ne jména lidí', async () => {
    await db.query(`INSERT INTO admin_settings (id, ads_settings) VALUES (true, $1::jsonb)`, [
      JSON.stringify({ maxCpl: 250, aiContext: 'Weby pro řemeslníky za 25 000 Kč.' }),
    ])
    const c = await one<{ id: string }>(`INSERT INTO contacts (display_name, created_at) VALUES ('Jana Tajná', '2026-12-10T09:00:00Z') RETURNING id::text`)
    await db.query(
      `INSERT INTO ads_attributions (account_id, contact_id, campaign_ext, ad_ext, source, captured_at) VALUES ($1, $2, 'demo-c1', 'demo-a1', 'lead_form', '2026-12-10T09:00:00Z')`,
      [accountId, c.id],
    )
    const ctx = await loadAdsContext(null, { now: NOW })
    if (!ctx.available || !ctx.account) throw new Error('kontext')
    expect(ctx.text).toContain('[kampan:demo-c1]')
    expect(ctx.text).toContain('[reklama:demo-a1]')
    expect(ctx.text).toContain('Weby pro řemeslníky')
    expect(ctx.text).toContain('nejvyšší přijatelná cena za lead')
    expect(ctx.text).toContain('leady v CRM 1')
    expect(ctx.text).toContain('UKÁZKOVÁ DATA')
    expect(ctx.text).not.toContain('Jana')
    expect(ctx.text).toContain('"doporuceni"')
    expect(ctx.hash).toMatch(/^[0-9a-f]{16}$/)
    expect(ctx.from).toBe('2026-11-21')
  })

  it('cloudová úloha ukázkový účet nedostane', async () => {
    const ctx = await loadAdsContext(null, { now: NOW, includeDemo: false })
    expect(ctx).toMatchObject({ available: true, account: null })
  })

  it('deník, poznatky a zamítnutá doporučení jdou do kontextu', async () => {
    await db.query(
      `INSERT INTO ads_changes (account_id, level, external_id, kind, before, after, source, why, outcome, detected_at)
       VALUES ($1, 'campaign', 'demo-c1', 'budget', '{"daily_budget": 100}', '{"daily_budget": 200}', 'sync', 'Víc leadů', 'worse', '2026-12-01T10:00:00Z')`,
      [accountId],
    )
    await db.query(`INSERT INTO ads_learnings (account_id, text, confidence) VALUES ($1, 'Široké publikum zdražuje lead.', 'repeated')`, [accountId])
    const saved = await saveAdsReview({ accountId, from: '2026-11-01', to: '2026-11-30', source: 'pasted', summary: 'Starší rozbor, který má dost textu.', recommendations: parsePastedReview(PASTED).recommendations, contextHash: null })
    if (!saved.ok) throw new Error(saved.error)
    const rec = await one<{ id: string }>(`SELECT id::text FROM ads_recommendations ORDER BY title LIMIT 1`)
    await decideRecommendation({ id: rec.id, action: 'reject', reason: 'Nemám rozpočet' })
    const ctx = await loadAdsContext(null, { now: NOW })
    if (!ctx.available || !ctx.account) throw new Error('kontext')
    expect(ctx.text).toContain('Víc leadů')
    expect(ctx.text).toContain('výsledek: horší')
    expect(ctx.text).toContain('Široké publikum zdražuje lead.')
    expect(ctx.text).toContain('Důvod zamítnutí: Nemám rozpočet')
  })
})

describe('rozbory a doporučení', () => {
  it('uloží rozbor; neznámou položku zahodí, doporučení nechá', async () => {
    const p = parsePastedReview(PASTED)
    const r = await saveAdsReview({ accountId, from: '2026-11-21', to: '2026-12-20', source: 'pasted', summary: p.summary, recommendations: p.recommendations, contextHash: 'abcdef0123456789' })
    expect(r).toMatchObject({ ok: true, recommendations: 3, unknownTargets: 1, duplicate: false })
    const rows = (await db.query<{ title: string; target_level: string | null; target_ext: string | null; priority: string }>(
      `SELECT title, target_level, target_ext, priority FROM ads_recommendations ORDER BY priority`,
    )).rows
    expect(rows.find((x) => x.title.startsWith('Vyměnit'))).toMatchObject({ target_level: null, target_ext: null })
    expect(rows.find((x) => x.title.startsWith('Přesunout'))).toMatchObject({ target_level: 'campaign', target_ext: 'demo-c1', priority: 'high' })
    expect(rows.find((x) => x.title.startsWith('Nastavit'))).toMatchObject({ target_level: 'account', target_ext: null })
  })

  it('krátký text nebo cizí účet odmítne', async () => {
    expect((await saveAdsReview({ accountId, from: '2026-12-01', to: '2026-12-20', source: 'pasted', summary: 'krátké', recommendations: [], contextHash: null })).ok).toBe(false)
    const other = await saveAdsReview({ accountId: '00000000-0000-4000-8000-000000000000', from: '2026-12-01', to: '2026-12-20', source: 'pasted', summary: 'Dost dlouhý rozbor na uložení.', recommendations: [], contextHash: null })
    expect(other.ok).toBe(false)
  })

  it('rozhodnutí, Zpět a „Provedeno" podle deníku', async () => {
    const p = parsePastedReview(PASTED)
    await saveAdsReview({ accountId, from: '2026-11-21', to: '2026-12-20', source: 'pasted', summary: p.summary, recommendations: p.recommendations, contextHash: null })
    const rec = await one<{ id: string }>(`SELECT id::text FROM ads_recommendations WHERE target_ext = 'demo-c1'`)

    const later = await decideRecommendation({ id: rec.id, action: 'later' })
    if (!later.ok) throw new Error(later.error)
    expect(later.snapshot.status).toBe('open')
    const undo = await undoDecision(later.snapshot)
    expect(undo.ok).toBe(true)
    expect((await one<{ status: string; decided_at: Date | null }>(`SELECT status, decided_at FROM ads_recommendations WHERE id = $1`, [rec.id]))).toMatchObject({ status: 'open', decided_at: null })

    const accepted = await decideRecommendation({ id: rec.id, action: 'accept' })
    expect(accepted.ok).toBe(true)
    let screen = await loadAdsAnalyses(null)
    if (!screen.available) throw new Error('screen')
    const view = () => (screen.available ? screen.reviews[0].recommendations.find((r) => r.id === rec.id) : undefined)
    expect(view()).toMatchObject({ status: 'accepted', targetName: expect.any(String) })

    // Změna té kampaně v Ads Manageru, kterou zachytí deník (RK03), ji označí jako provedenou.
    await db.query(
      `INSERT INTO ads_changes (account_id, level, external_id, kind, source, detected_at) VALUES ($1, 'campaign', 'demo-c1', 'budget', 'sync', now() + interval '1 minute')`,
      [accountId],
    )
    screen = await loadAdsAnalyses(null)
    expect(view()).toMatchObject({ status: 'done', storedStatus: 'accepted' })
    if (!screen.available) throw new Error('screen')
    expect(screen.openCount).toBe(2)
  })

  it('smazání rozboru jde vrátit i s doporučeními a jejich stavem', async () => {
    const p = parsePastedReview(PASTED)
    const saved = await saveAdsReview({ accountId, from: '2026-11-21', to: '2026-12-20', source: 'pasted', summary: p.summary, recommendations: p.recommendations, contextHash: null })
    if (!saved.ok) throw new Error(saved.error)
    const rec = await one<{ id: string }>(`SELECT id::text FROM ads_recommendations LIMIT 1`)
    await decideRecommendation({ id: rec.id, action: 'reject', reason: 'Ne' })
    const del = await deleteAdsReview(saved.id)
    if (!del.ok) throw new Error(del.error)
    expect(Number((await one<{ n: number }>(`SELECT count(*)::int AS n FROM ads_recommendations`)).n)).toBe(0)
    expect((await restoreAdsReview(del.snapshot)).ok).toBe(true)
    expect(Number((await one<{ n: number }>(`SELECT count(*)::int AS n FROM ads_recommendations`)).n)).toBe(3)
    expect(await one(`SELECT status, reject_reason FROM ads_recommendations WHERE id = $1`, [rec.id])).toEqual({ status: 'rejected', reject_reason: 'Ne' })
  })

  it('kontext podnikání nesmaže cíle ani zapsané náklady', async () => {
    await db.query(`INSERT INTO admin_settings (id, ads_settings) VALUES (true, $1::jsonb)`, [JSON.stringify({ maxCpl: 300, costs_recorded: { 'x:2026-11': 'id' } })])
    expect((await saveAdsAiContext('Prodávám weby.')).ok).toBe(true)
    const s = await one<{ v: Record<string, unknown> }>(`SELECT ads_settings AS v FROM admin_settings`)
    expect(s.v).toEqual({ maxCpl: 300, costs_recorded: { 'x:2026-11': 'id' }, aiContext: 'Prodávám weby.' })
  })
})

describe('routy pro cloudovou úlohu', () => {
  const get = (url: string, key: string | null = KEY) =>
    contextRoute(new NextRequest(url, { headers: key ? { authorization: `Bearer ${key}` } : {} }))
  const post = (body: unknown, key: string | null = KEY) =>
    submitRoute(
      new NextRequest('https://www.zakaziq.cz/api/public/reklamy/rozbory', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify(body),
      }),
    )

  it('bez klíče nebo bez nastavené proměnné odmítne', async () => {
    vi.stubEnv('ADS_REVIEW_API_KEY', '')
    expect((await get('https://www.zakaziq.cz/api/public/reklamy/kontext')).status).toBe(401)
    vi.stubEnv('ADS_REVIEW_API_KEY', KEY)
    expect((await get('https://www.zakaziq.cz/api/public/reklamy/kontext', 'spatny')).status).toBe(401)
    expect((await post({}, null)).status).toBe(401)
    expect((await get('https://www.zakaziq.cz/api/public/reklamy/kontext?dni=5')).status).toBe(400)
  })

  it('vlastní účet: kontext → rozbor; druhé odeslání nic nezdvojí', async () => {
    vi.stubEnv('ADS_REVIEW_API_KEY', KEY)
    // Ukázkový účet se úloze nedá.
    expect(await (await get('https://www.zakaziq.cz/api/public/reklamy/kontext')).json()).toEqual({ success: true, ucet: null })
    await db.query(`UPDATE ads_accounts SET is_demo = false`)
    const res = await get('https://www.zakaziq.cz/api/public/reklamy/kontext?dni=7')
    expect(res.status).toBe(200)
    const ctx = (await res.json()) as { ucet: { id: string }; obdobi_od: string; obdobi_do: string; otisk: string; kontext: string }
    expect(ctx.ucet.id).toBe(accountId)
    // Route počítá období od skutečného dneška (7 dní včetně dneška).
    expect(ctx.obdobi_od).toBe(addDays(pragueToday(new Date()), -6))
    const body = {
      ucet: ctx.ucet.id,
      obdobi_od: ctx.obdobi_od,
      obdobi_do: ctx.obdobi_do,
      otisk: ctx.otisk,
      souhrn: 'Týdenní rozbor: kampaň na leady drží cenu, prokliková ztrácí.',
      doporuceni: [{ co: 'Pozastavit proklikovou kampaň', priorita: 'stredni', tyka_se: 'kampan:demo-c2' }, { bad: true }],
    }
    const first = await post(body)
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({ success: true, doporuceni: 1, vynechano: 1, uz_ulozeno: false })
    const again = await post(body)
    expect(await again.json()).toMatchObject({ success: true, uz_ulozeno: true })
    expect(Number((await one<{ n: number }>(`SELECT count(*)::int AS n FROM ads_reviews WHERE source = 'cloud'`)).n)).toBe(1)
    expect((await post({ ...body, navic: 1 })).status).toBe(400)
  })
})
