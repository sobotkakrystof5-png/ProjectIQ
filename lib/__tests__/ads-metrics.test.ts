import { describe, expect, it } from 'vitest'
import {
  adsManagerHref,
  adsRanges,
  adsStatusLabel,
  adsStatusTone,
  parseAdsItem,
  parseAdsPeriod,
  safeHttpsUrl,
  summarizeTargeting,
} from '@/lib/admin/ads/model'
import { buildTree, changePct, dailySeries, derive, formatChange, funnel, hideRemovedWithoutSpend, returnOnSpend, sumTotals, type AdsDailyRow } from '@/lib/admin/ads/metrics'
import { DemoAdsSource } from '@/lib/admin/ads/demo-source'

/**
 * Reklamy (R-205, RK01): výpočty, období, popisky a ukázkový zdroj.
 * Hlídá hlavně, že se celek nepočítá víckrát (kampaň + sady + reklamy),
 * že dělení nulou nedá nekonečno a že ukázková data drží součty jako Meta.
 */

const row = (p: Partial<AdsDailyRow>): AdsDailyRow => ({
  level: 'campaign',
  externalId: 'c1',
  day: '2026-12-01',
  spend: 0,
  impressions: 0,
  clicks: 0,
  linkClicks: 0,
  results: 0,
  resultType: 'lead',
  leads: 0,
  ...p,
})

describe('období', () => {
  const now = new Date('2026-12-20T10:00:00Z')

  it('30 dní včetně dneška a stejně dlouhé období před ním', () => {
    const r = adsRanges('30', now)
    expect(r.current).toEqual({ from: '2026-11-21', to: '2026-12-20', days: 30 })
    expect(r.previous).toEqual({ from: '2026-10-22', to: '2026-11-20', days: 30 })
  })

  it('tento měsíc od prvního dne, srovnání se stejným počtem dní před ním', () => {
    const r = adsRanges('mesic', now)
    expect(r.current).toEqual({ from: '2026-12-01', to: '2026-12-20', days: 20 })
    expect(r.previous.to).toBe('2026-11-30')
    expect(r.previous.days).toBe(20)
  })

  it('neznámé období dá výchozích 30 dní', () => {
    expect(parseAdsPeriod('365')).toBe('30')
    expect(parseAdsPeriod('7')).toBe('7')
  })
})

describe('součty a odvozená čísla', () => {
  it('sečte řádky a spočítá CTR, cenu za proklik, za lead a za 1 000 zobrazení', () => {
    const t = sumTotals([
      row({ day: '2026-12-01', spend: 100, impressions: 1000, linkClicks: 20, leads: 2, results: 2 }),
      row({ day: '2026-12-02', spend: 50.5, impressions: 500, linkClicks: 10, leads: 1, results: 1 }),
    ])
    expect(t).toMatchObject({ spend: 150.5, impressions: 1500, linkClicks: 30, leads: 3, results: 3, resultType: 'lead', activeDays: 2 })
    const d = derive(t)
    expect(d.ctr).toBeCloseTo(0.02)
    expect(d.cpc).toBeCloseTo(150.5 / 30)
    expect(d.cpl).toBeCloseTo(150.5 / 3)
    expect(d.cpm).toBeCloseTo(100.333, 2)
    expect(d.costPerResult).toBeCloseTo(150.5 / 3)
  })

  it('bez zobrazení, prokliků a leadů vrací null, ne nekonečno', () => {
    const d = derive(sumTotals([row({ spend: 30 })]))
    expect(d).toEqual({ ctr: null, cpc: null, cpm: null, cpl: null, costPerResult: null })
  })

  it('různé typy výsledků se nesčítají do ceny za výsledek', () => {
    const t = sumTotals([row({ spend: 10, results: 5, resultType: 'lead' }), row({ externalId: 'c2', spend: 10, results: 50, resultType: 'link_click' })])
    expect(t.resultType).toBeNull()
    expect(derive(t).costPerResult).toBeNull()
  })

  it('změna proti minulému období v procentech, bez základu null', () => {
    expect(changePct(120, 100)).toBe(20)
    expect(changePct(80, 100)).toBe(-20)
    expect(changePct(5, 0)).toBeNull()
    expect(changePct(null, 10)).toBeNull()
    expect(formatChange(-8)).toBe('−8 %')
    expect(formatChange(0)).toBe('beze změny')
  })
})

describe('strom a řada po dnech', () => {
  const rows = [
    row({ level: 'campaign', externalId: 'c1', spend: 30, impressions: 300, linkClicks: 6 }),
    row({ level: 'adset', externalId: 's1', spend: 30, impressions: 300, linkClicks: 6 }),
    row({ level: 'ad', externalId: 'a1', spend: 20, impressions: 200, linkClicks: 4 }),
    row({ level: 'ad', externalId: 'a2', spend: 10, impressions: 100, linkClicks: 2 }),
    row({ level: 'campaign', externalId: 'c1', day: '2026-12-03', spend: 5 }),
  ]

  it('každá úroveň bere jen své řádky, celek se nenačte třikrát', () => {
    const tree = buildTree(
      [{ externalId: 'c1', name: 'Kampaň', effectiveStatus: 'ACTIVE', removed: false, objective: 'OUTCOME_LEADS', dailyBudget: 100, lifetimeBudget: null }],
      [{ externalId: 's1', name: 'Sada', effectiveStatus: 'ACTIVE', removed: false, campaignExternalId: 'c1', optimizationGoal: null }],
      [
        { externalId: 'a2', name: 'B', effectiveStatus: 'ACTIVE', removed: false, adsetExternalId: 's1', format: 'image' },
        { externalId: 'a1', name: 'A', effectiveStatus: 'ACTIVE', removed: false, adsetExternalId: 's1', format: 'video' },
      ],
      rows,
    )
    expect(tree[0].totals.spend).toBe(35)
    expect(tree[0].adsets[0].totals.spend).toBe(30)
    expect(tree[0].adsets[0].ads.map((a) => a.info.externalId)).toEqual(['a1', 'a2'])
  })

  it('řada po dnech má i dny bez dat a bere jen kampaně', () => {
    const s = dailySeries(rows, { from: '2026-12-01', to: '2026-12-03' })
    expect(s.map((d) => [d.day, d.spend])).toEqual([
      ['2026-12-01', 30],
      ['2026-12-02', 0],
      ['2026-12-03', 5],
    ])
  })

  it('smazaná položka bez útraty v období zmizí, s útratou zůstane', () => {
    const tree = buildTree(
      [
        { externalId: 'c1', name: 'Smazaná s útratou', effectiveStatus: 'DELETED', removed: true, objective: null, dailyBudget: null, lifetimeBudget: null },
        { externalId: 'c9', name: 'Smazaná bez útraty', effectiveStatus: 'DELETED', removed: true, objective: null, dailyBudget: null, lifetimeBudget: null },
      ],
      [],
      [],
      rows,
    )
    expect(hideRemovedWithoutSpend(tree).map((c) => c.info.externalId)).toEqual(['c1'])
  })

  it('trychtýř: leady z CRM, podíl na předchozím kroku a cena za krok', () => {
    const f = funnel(sumTotals([row({ spend: 100, impressions: 2000, linkClicks: 40, leads: 9 })]), { leads: 4, meetings: 2, clients: 1 })
    expect(f.map((s) => s.value)).toEqual([2000, 40, 4, 2, 1])
    expect(f[1].rate).toBeCloseTo(0.02)
    expect(f[2].rate).toBeCloseTo(0.1)
    expect(f[2].cost).toBe(25)
    expect(f[4].cost).toBe(100)
    expect(f[4].rate).toBeCloseTo(0.5)
  })

  it('trychtýř bez leadů v CRM: nuly a pomlčky, ne nekonečno', () => {
    const f = funnel(sumTotals([row({ spend: 100, impressions: 2000, linkClicks: 40 })]), { leads: 0, meetings: 0, clients: 0 })
    expect(f.slice(2).map((s) => [s.value, s.cost, s.rate])).toEqual([[0, null, 0], [0, null, null], [0, null, null]])
  })

  it('návratnost jen v CZK a s útratou', () => {
    expect(returnOnSpend(25000, 10000, 'CZK')).toBe(2.5)
    expect(returnOnSpend(25000, 10000, 'EUR')).toBeNull()
    expect(returnOnSpend(0, 0, 'CZK')).toBeNull()
  })
})

describe('popisky a bezpečnost vstupů', () => {
  it('stavy z Mety v češtině a s tónem', () => {
    expect(adsStatusLabel('ACTIVE')).toBe('Běží')
    expect(adsStatusLabel('CAMPAIGN_PAUSED')).toBe('Kampaň pozastavená')
    expect(adsStatusLabel('NEW_STATE')).toBe('new state')
    expect(adsStatusTone('DISAPPROVED')).toBe('problem')
    expect(adsStatusTone('PAUSED')).toBe('paused')
  })

  it('publikum v lidské řeči', () => {
    expect(
      summarizeTargeting({
        age_min: 25,
        age_max: 55,
        geo_locations: { cities: [{ name: 'Praha', radius: 40, distance_unit: 'kilometer' }] },
        flexible_spec: [{ interests: [{ name: 'Stavebnictví' }] }],
        publisher_platforms: ['facebook', 'instagram'],
      }),
    ).toBe('25–55 let, Praha + 40 km, zájmy: Stavebnictví, Facebook a Instagram')
    expect(summarizeTargeting({ age_min: 18, age_max: 65, geo_locations: { countries: ['CZ'] } })).toBe('18–65+ let, Česko')
    expect(summarizeTargeting({})).toBe('Široké publikum')
    expect(summarizeTargeting(null)).toBe('Široké publikum')
  })

  it('obrázek nebo odkaz jen přes https', () => {
    expect(safeHttpsUrl('https://vizeon.cz/a.jpg')).toBe('https://vizeon.cz/a.jpg')
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpsUrl('http://vizeon.cz')).toBeNull()
    expect(safeHttpsUrl(42)).toBeNull()
  })

  it('parametr panelu v adrese přijme jen úroveň a bezpečné ID', () => {
    expect(parseAdsItem('campaign:52611799349925')).toEqual({ level: 'campaign', externalId: '52611799349925' })
    expect(parseAdsItem('ad:demo-a1')).toEqual({ level: 'ad', externalId: 'demo-a1' })
    expect(parseAdsItem("ad:1' OR 1=1")).toBeNull()
    expect(parseAdsItem('account:1')).toBeNull()
  })

  it('odkaz do Ads Manageru', () => {
    expect(adsManagerHref('act_1072376125477100', 'campaign', '52611799349925')).toBe(
      'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=1072376125477100&selected_campaign_ids=52611799349925',
    )
  })
})

describe('ukázkový zdroj', () => {
  const source = new DemoAdsSource(new Date('2026-12-20T10:00:00Z'))

  it('je deterministický a sady i kampaně mají součty svých reklam', async () => {
    const a = await source.fetchInsights('demo-ucet', '2026-12-01', '2026-12-20')
    const b = await new DemoAdsSource(new Date('2026-12-20T10:00:00Z')).fetchInsights('demo-ucet', '2026-12-01', '2026-12-20')
    expect(a).toEqual(b)
    const { adsets, ads } = await source.fetchStructure()
    const day = a.filter((r) => r.day === '2026-12-10')
    for (const s of adsets) {
      const adSum = day.filter((r) => r.level === 'ad' && ads.find((x) => x.externalId === r.externalId)?.adsetExternalId === s.externalId)
      const setRow = day.find((r) => r.level === 'adset' && r.externalId === s.externalId)
      if (!setRow) continue
      expect(setRow.spend).toBeCloseTo(adSum.reduce((n, r) => n + r.spend, 0), 2)
      expect(setRow.linkClicks).toBe(adSum.reduce((n, r) => n + r.linkClicks, 0))
    }
  })

  it('pozastavená kampaň neutrácí mimo své dny a nové kampaně nemají data před startem', async () => {
    const rows = await source.fetchInsights('demo-ucet', '2026-08-01', '2026-12-20')
    const c4 = rows.filter((r) => r.level === 'campaign' && r.externalId === 'demo-c4')
    expect(c4.length).toBe(3)
    const c3 = rows.filter((r) => r.level === 'campaign' && r.externalId === 'demo-c3')
    expect(c3[0].day).toBe('2026-11-29')
    expect(rows.every((r) => r.spend >= 0 && r.impressions >= 0)).toBe(true)
  })
})
