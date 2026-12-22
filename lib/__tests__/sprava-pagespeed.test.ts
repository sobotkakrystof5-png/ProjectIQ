import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Správa webů SW03 (R-212): PageSpeed jednou týdně, bez klíče nic, dostupnost
 * v % z kontrol a poptávky z webu v detailu. Síť podvržená, databáze PGlite.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { checkPageSpeed, parsePageSpeed, type Probe } from '@/lib/admin/sites/checks'
import { formatPct, pagespeedPoints, scoreLevel, uptimePct, uptimeSeries } from '@/lib/admin/sites/charts'
import { runSiteChecks, type MonitorDeps } from '@/lib/admin/sites/monitor'
import { getSite, resetSitesReadyForTests } from '@/lib/admin/sites/queries'
import { resetDraftsReadyForTests } from '@/lib/admin/invoice-drafts'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/** Zkrácená odpověď PageSpeed Insights v5 (tvar podle dokumentace Google). */
function psiResponse(score: number, extra: Record<string, unknown> = {}) {
  return {
    lighthouseResult: {
      categories: { performance: { score } },
      audits: {
        'largest-contentful-paint': { numericValue: 2534.2 },
        'cumulative-layout-shift': { numericValue: 0.01234 },
      },
    },
    loadingExperience: { metrics: { INTERACTION_TO_NEXT_PAINT: { percentile: 183 } } },
    ...extra,
  }
}

describe('odpověď PageSpeed', () => {
  it('skóre 0–100, LCP v ms, CLS na 3 místa, INP z dat návštěvníků', () => {
    expect(parsePageSpeed(psiResponse(0.874))).toEqual({ score: 87, lcpMs: 2534, cls: 0.012, inpMs: 183 })
  })
  it('INP z celé domény, když stránka vlastní data nemá; bez dat null', () => {
    const r = psiResponse(0.5, { loadingExperience: {}, originLoadingExperience: { metrics: { INTERACTION_TO_NEXT_PAINT: { percentile: 240 } } } })
    expect(parsePageSpeed(r)?.inpMs).toBe(240)
    expect(parsePageSpeed(psiResponse(0.5, { loadingExperience: {} }))?.inpMs).toBeNull()
  })
  it('chyba měření, chybějící skóre a nesmysl = null', () => {
    expect(parsePageSpeed({ lighthouseResult: { runtimeError: { code: 'FAILED_DOCUMENT_REQUEST' }, categories: { performance: { score: 0.9 } } } })).toBeNull()
    expect(parsePageSpeed({ lighthouseResult: { categories: { performance: { score: null } } } })).toBeNull()
    expect(parsePageSpeed({ lighthouseResult: { categories: { performance: { score: 7 } } } })).toBeNull()
    expect(parsePageSpeed('x')).toBeNull()
    expect(parsePageSpeed(null)).toBeNull()
  })

  it('měří telefon i počítač, klíč jen v adrese API, http se neměří', async () => {
    const urls: URL[] = []
    const fake = (async (input: RequestInfo | URL) => {
      const u = new URL(String(input))
      urls.push(u)
      return new Response(JSON.stringify(psiResponse(u.searchParams.get('strategy') === 'mobile' ? 0.61 : 0.95)))
    }) as typeof fetch
    const run = await checkPageSpeed('https://kavarna.cz/', 'tajny-klic', { fetch: fake })
    expect(run).toMatchObject({ ok: true, mobile: { score: 61 }, desktop: { score: 95 } })
    expect(urls.map((u) => u.origin + u.pathname)).toEqual([
      'https://www.googleapis.com/pagespeedonline/v5/runPagespeed',
      'https://www.googleapis.com/pagespeedonline/v5/runPagespeed',
    ])
    expect(urls.map((u) => u.searchParams.get('strategy')).sort()).toEqual(['desktop', 'mobile'])
    expect(urls.every((u) => u.searchParams.get('url') === 'https://kavarna.cz/' && u.searchParams.get('key') === 'tajny-klic')).toBe(true)

    urls.length = 0
    expect(await checkPageSpeed('http://kavarna.cz/', 'k', { fetch: fake })).toEqual({ ok: false, mobile: null, desktop: null })
    expect(urls).toEqual([])
    const broken = (async () => {
      throw new Error('síť spadla, key=tajny-klic')
    }) as typeof fetch
    expect(await checkPageSpeed('https://kavarna.cz/', 'k', { fetch: broken })).toEqual({ ok: false, mobile: null, desktop: null })
    const limit = (async () => new Response('{"error":{"code":429}}', { status: 429 })) as unknown as typeof fetch
    expect((await checkPageSpeed('https://kavarna.cz/', 'k', { fetch: limit })).ok).toBe(false)
  })
})

describe('dostupnost v %', () => {
  it('z kontrol, bez zaokrouhlení na 100 při výpadku', () => {
    expect(uptimePct(96, 96)).toBe(100)
    expect(uptimePct(96, 95)).toBe(98.95)
    expect(uptimePct(10_000, 9_999)).toBe(99.99)
    expect(uptimePct(0, 0)).toBeNull()
    expect(uptimePct(5, 9)).toBe(100)
    expect(formatPct(98.95)).toBe('98,95 %')
    expect(formatPct(100)).toBe('100 %')
    expect(formatPct(null)).toBe('—')
  })
  it('řada dní končí dneškem, den bez kontrol je prázdný, součet přes celé období', () => {
    const s = uptimeSeries(
      [
        { day: '2026-12-21', total: 96, ok: 96 },
        { day: '2026-12-20', total: 96, ok: 94 },
        { day: '2026-11-01', total: 96, ok: 0 },
      ],
      '2026-12-21',
      30,
    )
    expect(s.days).toHaveLength(30)
    expect(s.days[0].day).toBe('2026-11-22')
    expect(s.days[29]).toEqual({ day: '2026-12-21', total: 96, ok: 96, pct: 100 })
    expect(s.days[28].pct).toBe(97.91)
    expect(s.days[0].pct).toBeNull()
    expect(s).toMatchObject({ total: 192, failed: 2, pct: 98.95 })
    expect(uptimeSeries([], '2026-03-30', 90).days[0].day).toBe('2025-12-31')
  })
  it('body PageSpeed a hodnocení skóre', () => {
    expect(
      pagespeedPoints([
        { at: '2026-12-14T10:00:00Z', detail: { mobile: { score: 70 }, desktop: null } },
        { at: '2026-12-07T10:00:00Z', detail: { mobile: { score: 65 }, desktop: { score: 92 } } },
        { at: '2026-12-01T10:00:00Z', detail: { mobile: null, desktop: null } },
      ]),
    ).toEqual([
      { at: '2026-12-07T10:00:00Z', mobile: 65, desktop: 92 },
      { at: '2026-12-14T10:00:00Z', mobile: 70, desktop: null },
    ])
    expect([scoreLevel(95), scoreLevel(90), scoreLevel(89), scoreLevel(49), scoreLevel(null)]).toEqual(['good', 'good', 'mid', 'poor', null])
  })
})

const T0 = Date.parse('2026-12-21T09:00:00Z')
const DAY = 86_400_000

describe('týdenní PageSpeed a detail webu nad databází', () => {
  let clock = T0
  let psiCalls = 0
  let psiFails = false
  let siteId = ''
  let contactId = ''
  const okProbe: Probe = async () => 200

  const psiFetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('https://www.googleapis.com/pagespeedonline/')) {
      psiCalls += 1
      if (psiFails) return new Response('{}', { status: 500 })
      const strategy = new URL(url).searchParams.get('strategy')
      return new Response(JSON.stringify(psiResponse(strategy === 'mobile' ? 0.58 : 0.93)))
    }
    return new Response(JSON.stringify({ events: [{ eventAction: 'expiration', eventDate: '2028-01-01T00:00:00Z' }] }))
  }) as typeof fetch

  const deps = (extra: Partial<MonitorDeps> = {}): MonitorDeps => ({
    now: () => clock,
    resolve: async () => ['93.184.216.34'],
    probe: okProbe,
    readCert: async () => ({ validTo: '2027-09-01', valid: true }),
    fetch: psiFetch,
    notify: async () => {},
    sms: async () => ({ ok: true }),
    phone: null,
    pagespeedKey: 'tajny-klic',
    ...extra,
  })

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text,
        phone text, ico text, dic text, address text, source text NOT NULL DEFAULT 'manual', last_seen_at timestamptz, merged_into uuid);
      CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, description text, project_url text,
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
      CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
      CREATE TABLE invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text, amount numeric, paid_on date);
      CREATE TABLE invoice_recurring (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL DEFAULT 'x', active boolean NOT NULL DEFAULT true,
        day_of_month integer NOT NULL DEFAULT 1, client_email text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE invoice_drafts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recurring_id uuid, period text, status text NOT NULL DEFAULT 'draft',
        invoice_id uuid, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE project_web_keys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        prefix text NOT NULL DEFAULT 'x', revoked_at timestamptz);
      CREATE TABLE project_web_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        kind text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
    `)
    for (const f of ['192_sprava_webu.sql', '193_sprava_hlidani.sql']) await db.exec(read(f))
    setAdminDbForTests(pgliteAdminDriver(db))
    resetSitesReadyForTests()
    resetDraftsReadyForTests()
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  beforeEach(async () => {
    await db.exec(`DELETE FROM site_checks; DELETE FROM managed_sites; DELETE FROM project_web_events; DELETE FROM project_web_keys; DELETE FROM projects; DELETE FROM contacts;`)
    contactId = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Jana') RETURNING id::text`)).rows[0].id
    siteId = (
      await db.query<{ id: string }>(
        `INSERT INTO managed_sites (contact_id, name, url, domain) VALUES ($1, 'Kavárna', 'https://kavarna.cz', 'kavarna.cz') RETURNING id::text`,
        [contactId],
      )
    ).rows[0].id
    clock = T0
    psiCalls = 0
    psiFails = false
  })

  const lastPs = async (id = siteId) =>
    (await db.query<{ ps: Record<string, unknown> | null }>(`SELECT last_pagespeed AS ps FROM managed_sites WHERE id = $1`, [id])).rows[0].ps

  it('změří jednou, další týden znovu; mezitím nic', async () => {
    expect(await runSiteChecks({ deps: deps() })).toMatchObject({ pagespeed: 1 })
    expect(psiCalls).toBe(2)
    const first = await lastPs()
    expect(first).toMatchObject({ at: '2026-12-21T09:00:00.000Z', nextAt: '2026-12-28T09:00:00.000Z', mobile: { score: 58 }, desktop: { score: 93 } })

    clock += 6 * DAY
    expect(await runSiteChecks({ deps: deps() })).toMatchObject({ pagespeed: 0 })
    expect(psiCalls).toBe(2)

    clock += DAY
    expect(await runSiteChecks({ deps: deps() })).toMatchObject({ pagespeed: 1 })
    expect(psiCalls).toBe(4)
    const checks = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM site_checks WHERE kind = 'pagespeed'`)).rows[0].n
    expect(checks).toBe(2)
  })

  it('nejvýš jeden web za běh, další přijde na řadu příště', async () => {
    await db.query(`INSERT INTO managed_sites (contact_id, name, url, domain) VALUES ($1, 'Druhý', 'https://druhy.cz', 'druhy.cz')`, [contactId])
    expect(await runSiteChecks({ deps: deps() })).toMatchObject({ pagespeed: 1 })
    clock += 15 * 60_000
    expect(await runSiteChecks({ deps: deps() })).toMatchObject({ pagespeed: 1 })
    const measured = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM managed_sites WHERE last_pagespeed ? 'at'`)).rows[0].n
    expect(measured).toBe(2)
  })

  it('nepovedené měření nechá předchozí čísla a zkusí se zítra', async () => {
    await runSiteChecks({ deps: deps() })
    clock += 8 * DAY
    psiFails = true
    expect(await runSiteChecks({ deps: deps() })).toMatchObject({ pagespeed: 0 })
    const ps = await lastPs()
    expect(ps).toMatchObject({ at: '2026-12-21T09:00:00.000Z', mobile: { score: 58 }, failedAt: new Date(clock).toISOString() })
    expect(ps?.nextAt).toBe(new Date(clock + DAY).toISOString())
    const site = await getSite(siteId, '2026-12')
    expect(site?.pagespeed).toMatchObject({ at: '2026-12-21T09:00:00.000Z', mobile: { score: 58 } })
    expect(site?.pagespeed?.failedAt).not.toBeNull()
  })

  it('bez klíče se PageSpeed přeskočí bez chyby', async () => {
    const saved = process.env.PAGESPEED_API_KEY
    delete process.env.PAGESPEED_API_KEY
    try {
      const summary = await runSiteChecks({ deps: deps({ pagespeedKey: undefined }) })
      expect(summary).toMatchObject({ checked: 1, pagespeed: 0 })
      expect(psiCalls).toBe(0)
      expect(await lastPs()).toBeNull()
      expect(await runSiteChecks({ deps: deps({ pagespeedKey: null }) })).toMatchObject({ pagespeed: 0 })
    } finally {
      if (saved !== undefined) process.env.PAGESPEED_API_KEY = saved
    }
  })

  it('detail webu: dostupnost po pražských dnech, PageSpeed za 12 týdnů, poptávky přes zakázku', async () => {
    // Kolem pražské půlnoci: 30 minut před ní patří ke včerejšku, 30 minut po ní k dnešku.
    const midnight = `date_trunc('day', now() AT TIME ZONE 'Europe/Prague') AT TIME ZONE 'Europe/Prague'`
    const check = (offset: string, ok: boolean) =>
      db.query(`INSERT INTO site_checks (site_id, checked_at, kind, ok) VALUES ($1, ${midnight} + interval '${offset}', 'uptime', $2)`, [siteId, ok])
    await check('30 minutes', false)
    await check('31 minutes', true)
    await check('-30 minutes', true)
    await db.query(`INSERT INTO site_checks (site_id, checked_at, kind, ok, detail) VALUES ($1, now() - interval '7 days', 'pagespeed', true, '{"mobile":{"score":61},"desktop":{"score":90}}')`, [siteId])
    await db.query(`INSERT INTO site_checks (site_id, checked_at, kind, ok, detail) VALUES ($1, now() - interval '1 day', 'pagespeed', true, '{"mobile":{"score":66},"desktop":null}')`, [siteId])
    await db.query(`INSERT INTO site_checks (site_id, checked_at, kind, ok, detail) VALUES ($1, now() - interval '100 days', 'pagespeed', true, '{"mobile":{"score":10}}')`, [siteId])

    let site = await getSite(siteId, '2026-12')
    expect(site?.webLeads).toBeNull()
    expect(site?.pagespeedHistory.map((p) => p.mobile)).toEqual([61, 66])

    const project = (await db.query<{ id: string }>(`INSERT INTO projects (client_name, contact_id) VALUES ('Kavárna', $1) RETURNING id::text`, [contactId])).rows[0].id
    await db.query(`UPDATE managed_sites SET project_id = $2 WHERE id = $1`, [siteId, project])
    await db.query(`INSERT INTO project_web_events (project_id, kind) VALUES ($1, 'poptavka'), ($1, 'poptavka'), ($1, 'objednavka')`, [project])
    await db.query(`INSERT INTO project_web_events (project_id, kind, is_test) VALUES ($1, 'poptavka', true)`, [project])
    const month = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date()).slice(0, 7)
    site = await getSite(siteId, month)
    expect(site?.webLeads).toMatchObject({ hasKey: false, stats: { thisMonth: 3, total: 3, hasOrders: true } })
    await db.query(`INSERT INTO project_web_keys (project_id) VALUES ($1)`, [project])
    expect((await getSite(siteId, month))?.webLeads?.hasKey).toBe(true)

    const pragueDay = (ms: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date(ms))
    const today = pragueDay(Date.now())
    const byDay = Object.fromEntries((site?.uptimeRows ?? []).map((r) => [r.day, r]))
    expect(byDay[today]).toEqual({ day: today, total: 2, ok: 1 })
    const yesterday = Object.values(byDay).find((r) => r.day !== today)
    expect(yesterday).toMatchObject({ total: 1, ok: 1 })
  })
})
