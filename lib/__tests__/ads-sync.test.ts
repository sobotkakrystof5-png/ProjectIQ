import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { DEMO_ACCOUNT_EXT, DemoAdsSource } from '@/lib/admin/ads/demo-source'
import { redactSourceError, syncAdsAccount } from '@/lib/admin/ads/sync'
import { loadAdsCampaigns, loadAdsEntity, loadAdsOverview } from '@/lib/admin/ads/load'
import type { AdsSource, SourceStructure } from '@/lib/admin/ads/source'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Reklamy (R-205, RK01) proti skutečnému Postgresu se SQL z migrace 188.
 *
 * Hlídá: migrace jde pustit dvakrát; synchronizace uloží účet, strukturu
 * a denní čísla a druhý běh nic nezdvojí; položka, kterou zdroj už nevrátí,
 * dostane `removed_at`; selhání zdroje zapíše chybu k účtu a nic nerozbije;
 * načítání Přehledu, Kampaní a detailu sedí na součty ze zdroje; bez migrace
 * obrazovka hlásí `available: false`.
 */

const ROOT = path.resolve(__dirname, '../..')
const BASE = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE admin_settings (id integer PRIMARY KEY DEFAULT 1);
`
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/188_reklamy.sql'), 'utf8')
const NOW = new Date('2026-12-20T10:00:00Z')

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('DELETE FROM ads_accounts')
})

const count = async (table: string) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n)

describe('synchronizace', () => {
  it('uloží účet, strukturu a denní čísla; druhý běh nic nezdvojí', async () => {
    const first = await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 120, isDemo: true })
    expect(first).toMatchObject({ ok: true, campaigns: 4, adsets: 5, ads: 8 })
    const rows = await count('ads_insights_daily')
    expect(rows).toBeGreaterThan(500)
    const again = await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, isDemo: true })
    expect(again.ok).toBe(true)
    expect(await count('ads_accounts')).toBe(1)
    expect(await count('ads_campaigns')).toBe(4)
    expect(await count('ads_ads')).toBe(8)
    expect(await count('ads_insights_daily')).toBe(rows)
    const acc = (await db.query<{ is_demo: boolean; last_synced_at: Date | null }>('SELECT is_demo, last_synced_at FROM ads_accounts')).rows[0]
    expect(acc.is_demo).toBe(true)
    expect(acc.last_synced_at).not.toBeNull()
  })

  it('položka, kterou zdroj už nevrátí, dostane removed_at a s dalším výskytem ho ztratí', async () => {
    const demo = new DemoAdsSource(NOW)
    await syncAdsAccount(demo, DEMO_ACCOUNT_EXT, { now: NOW, days: 7, isDemo: true })
    const full = await demo.fetchStructure()
    const without: AdsSource = {
      kind: 'demo',
      getAccount: () => demo.getAccount(),
      fetchStructure: async (): Promise<SourceStructure> => ({
        campaigns: full.campaigns.filter((c) => c.externalId !== 'demo-c4'),
        adsets: full.adsets.filter((s) => s.campaignExternalId !== 'demo-c4'),
        ads: full.ads.filter((a) => a.adsetExternalId !== 'demo-s5'),
      }),
      fetchInsights: (acc, from, to) => demo.fetchInsights(acc, from, to),
    }
    await syncAdsAccount(without, DEMO_ACCOUNT_EXT, { now: NOW, days: 7, isDemo: true })
    const removed = await db.query<{ external_id: string }>('SELECT external_id FROM ads_campaigns WHERE removed_at IS NOT NULL')
    expect(removed.rows.map((r) => r.external_id)).toEqual(['demo-c4'])
    expect((await db.query('SELECT 1 FROM ads_ads WHERE removed_at IS NOT NULL')).rows.length).toBe(1)
    await syncAdsAccount(demo, DEMO_ACCOUNT_EXT, { now: NOW, days: 7, isDemo: true })
    expect((await db.query('SELECT 1 FROM ads_campaigns WHERE removed_at IS NOT NULL')).rows.length).toBe(0)
  })

  it('selhání zdroje zapíše chybu k účtu a vrátí českou hlášku', async () => {
    await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 3, isDemo: true })
    const broken: AdsSource = {
      kind: 'meta',
      getAccount: async () => {
        throw new Error('token expired')
      },
      fetchStructure: async () => ({ campaigns: [], adsets: [], ads: [] }),
      fetchInsights: async () => [],
    }
    const result = await syncAdsAccount(broken, DEMO_ACCOUNT_EXT, { now: NOW })
    expect(result).toEqual({ ok: false, error: 'Data se ze zdroje nepodařilo načíst. Zkuste to za chvíli znovu.' })
    const acc = (await db.query<{ sync_error: string }>('SELECT sync_error FROM ads_accounts')).rows[0]
    expect(acc.sync_error).toBe('token expired')
    expect(await count('ads_campaigns')).toBe(4)
  })
})

describe('chyba zdroje bez tokenu', () => {
  it('skryje access_token v adrese i samotný token Mety', () => {
    const msg = redactSourceError('GET https://graph.facebook.com/v23.0/act_1/insights?fields=spend&access_token=EAABsbCS1iHgBAKZBZCx1234567890abcdef&appsecret_proof=abc123 selhalo')
    expect(msg).not.toContain('EAABsb')
    expect(msg).not.toContain('abc123')
    expect(msg).toContain('access_token=[skryto]')
    expect(redactSourceError('token EAABsbCS1iHgBAKZBZCx1234567890abcdef vypršel')).toBe('token [skryto] vypršel')
  })
})

describe('načítání obrazovek', () => {
  beforeEach(async () => {
    await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 120, isDemo: true })
  })

  it('Přehled sedí na součty kampaní ze zdroje za období', async () => {
    const screen = await loadAdsOverview('30', null, NOW)
    if (!screen.available) throw new Error('nedostupné')
    const source = await new DemoAdsSource(NOW).fetchInsights(DEMO_ACCOUNT_EXT, '2026-11-21', '2026-12-20')
    const spend = source.filter((r) => r.level === 'campaign').reduce((n, r) => n + r.spend, 0)
    expect(screen.totals.spend).toBeCloseTo(spend, 1)
    expect(screen.account?.isDemo).toBe(true)
    expect(screen.series).toHaveLength(30)
    expect(screen.previousTotals.spend).toBeGreaterThan(0)
    // Pozastavená kampaň bez útraty v období na Přehledu není.
    expect(screen.campaigns.map((c) => c.info.externalId)).not.toContain('demo-c4')
    expect(screen.hasCampaigns).toBe(true)
  })

  it('Kampaně: strom se sadami a reklamami, filtr běžících schová pozastavenou', async () => {
    const running = await loadAdsCampaigns('30', null, 'running', NOW)
    const all = await loadAdsCampaigns('90', null, 'all', NOW)
    if (!running.available || !all.available) throw new Error('nedostupné')
    expect(running.tree.map((c) => c.info.externalId)).not.toContain('demo-c4')
    expect(running.hidden).toBeGreaterThan(0)
    expect(all.tree.map((c) => c.info.externalId)).toContain('demo-c4')
    const c1 = running.tree.find((c) => c.info.externalId === 'demo-c1')!
    expect(c1.adsets).toHaveLength(2)
    expect(c1.adsets.flatMap((s) => s.ads)).toHaveLength(4)
    const adSpend = c1.adsets.flatMap((s) => s.ads).reduce((n, a) => n + a.totals.spend, 0)
    expect(c1.totals.spend).toBeCloseTo(adSpend, 1)
  })

  it('detail kampaně a reklamy: nastavení, publikum, kreativa a podřízené položky', async () => {
    const { account } = (await loadAdsOverview('30', null, NOW)) as { account: { id: string } }
    const campaign = await loadAdsEntity(account.id, 'campaign', 'demo-c1', '30', NOW)
    expect(campaign).toMatchObject({ name: 'Weby pro řemeslníky — poptávky', objective: 'OUTCOME_LEADS', dailyBudget: 250 })
    expect(campaign!.children.map((c) => c.level)).toEqual(['adset', 'adset'])
    const ad = await loadAdsEntity(account.id, 'ad', 'demo-a1', '30', NOW)
    expect(ad!.campaign?.externalId).toBe('demo-c1')
    expect(ad!.adset?.externalId).toBe('demo-s1')
    expect(ad!.targetingSummary).toContain('Praha + 40 km')
    expect(ad!.creative?.format).toBe('video')
    expect(ad!.children).toEqual([])
    expect(await loadAdsEntity(account.id, 'ad', 'neexistuje', '30', NOW)).toBeNull()
  })
})

describe('bez migrace', () => {
  it('obrazovky hlásí available: false, ne pád', async () => {
    const empty = new PGlite()
    setAdminDbForTests(pgliteAdminDriver(empty))
    try {
      expect(await loadAdsOverview('30', null, NOW)).toEqual({ available: false })
      expect(await loadAdsCampaigns('30', null, 'all', NOW)).toEqual({ available: false })
    } finally {
      setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
      await empty.close()
    }
  }, 30_000) // nová PGlite startuje při plné sadě i přes 5 s
})
