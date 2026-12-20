import { describe, expect, it } from 'vitest'
import { appSecretProof, mapCreative, mapInsightRow, metaBudget, metaResultType, MetaApiError, MetaApiSource } from '@/lib/admin/ads/meta-source'
import { adsPreviewSrc, isMetaImageUrl } from '@/lib/admin/ads/model'
import { isTired } from '@/lib/admin/ads/creatives'
import { redactSourceError } from '@/lib/admin/ads/sync'
import { fakeMetaGraph, META_ACCOUNT, META_SECRET, META_TOKEN } from './helpers/fake-meta-graph'

/**
 * Zdroj dat z Marketing API Mety (R-205, RK05) proti podvržené Graph API.
 *
 * Hlídá: token jde jen v hlavičce a ke každému požadavku `appsecret_proof`;
 * adresa další stránky se pouští bez tokenu; rozpočty z haléřů na koruny;
 * výsledek podle cíle optimalizace a leady z `actions`; větší náhled kreativy;
 * limit Mety se zkusí znovu, vypršelý token skončí chybou přístupu; nic
 * neposílá jinou metodou než GET (aplikace v Metě nic nemění, D-R4).
 */

const noSleep = async () => {}
const source = (graph: ReturnType<typeof fakeMetaGraph>) =>
  new MetaApiSource({ token: META_TOKEN, appSecret: META_SECRET }, { fetch: graph.fetch, sleep: noSleep })

describe('převody', () => {
  it('rozpočet z haléřů, měny bez setin beze změny, nula je nic', () => {
    expect(metaBudget('5500', 'CZK')).toBe(55)
    expect(metaBudget('12345', 'EUR')).toBe(123.45)
    expect(metaBudget('500', 'JPY')).toBe(500)
    expect(metaBudget('0', 'CZK')).toBeNull()
    expect(metaBudget(undefined, 'CZK')).toBeNull()
  })

  it('typ výsledku podle cíle optimalizace, jinak podle cíle kampaně', () => {
    expect(metaResultType('LINK_CLICKS', 'OUTCOME_LEADS')).toBe('link_click')
    expect(metaResultType(null, 'OUTCOME_LEADS')).toBe('lead')
    expect(metaResultType('NEZNAMY', 'NEZNAMY')).toBeNull()
  })

  it('řádek insights: čísla z řetězců, leady z actions, prokliky jako výsledek', () => {
    const row = mapInsightRow('ad', {
      ad_id: '1',
      date_start: '2026-12-19',
      optimization_goal: 'LEAD_GENERATION',
      spend: '41.27',
      impressions: '900',
      reach: '700',
      clicks: '30',
      inline_link_clicks: '22',
      frequency: '1.2857',
      actions: [
        { action_type: 'onsite_conversion.lead_grouped', value: '3' },
        { action_type: 'link_click', value: '22' },
      ],
    })
    expect(row).toEqual({
      level: 'ad',
      externalId: '1',
      day: '2026-12-19',
      spend: 41.27,
      impressions: 900,
      reach: 700,
      clicks: 30,
      linkClicks: 22,
      results: 3,
      resultType: 'lead',
      leads: 3,
      frequency: 1.286,
    })
    expect(mapInsightRow('campaign', { date_start: '2026-12-19' })).toBeNull()
  })

  it('kreativa: text z kreativy nebo z object_story_spec, video, odkaz a UTM', () => {
    const c = mapCreative({
      object_type: 'SHARE',
      url_tags: 'utm_source=meta',
      object_story_spec: { link_data: { name: 'Nadpis', message: 'Text', link: 'https://vizeon.cz/', picture: 'https://scontent.xx.fbcdn.net/a.jpg', call_to_action: { type: 'GET_QUOTE' } } },
    })
    expect(c).toMatchObject({ title: 'Nadpis', body: 'Text', linkUrl: 'https://vizeon.cz/', callToAction: 'GET_QUOTE', format: 'image', urlTags: 'utm_source=meta' })
    expect(mapCreative({ object_type: 'VIDEO', thumbnail_url: 'https://x.fbcdn.net/m.jpg' }, 'https://x.fbcdn.net/v.jpg')).toMatchObject({ format: 'video', imageUrl: 'https://x.fbcdn.net/v.jpg', title: null })
  })
})

describe('MetaApiSource', () => {
  it('účet, struktura a čísla ve tvaru aplikace; token jen v hlavičce, appsecret_proof všude', async () => {
    const graph = fakeMetaGraph()
    const src = source(graph)
    const account = await src.getAccount(`act_${META_ACCOUNT}`)
    expect(account).toEqual({ externalId: META_ACCOUNT, name: 'Vizeon', currency: 'CZK', timezone: 'Europe/Prague' })

    const structure = await src.fetchStructure(META_ACCOUNT)
    expect(structure.campaigns[0]).toMatchObject({ externalId: '52611799349925', objective: 'LINK_CLICKS', lifetimeBudget: 55, dailyBudget: null })
    expect(structure.adsets[0]).toMatchObject({ campaignExternalId: '52611799349925', optimizationGoal: 'LINK_CLICKS' })
    expect(structure.ads[0].creative).toMatchObject({
      format: 'video',
      body: 'Kuba otevírá zabouchnuté dveře poctivě.',
      callToAction: 'LEARN_MORE',
      imageUrl: 'https://scontent-iad3-2.xx.fbcdn.net/v/t15.5256-10/velky.jpg?stp=p600x600',
    })

    const rows = await src.fetchInsights(META_ACCOUNT, '2026-12-18', '2026-12-19')
    expect(rows).toHaveLength(6)
    const adRow = rows.find((r) => r.level === 'ad' && r.day === '2026-12-19')
    expect(adRow).toMatchObject({ spend: 27.5, results: 16, resultType: 'link_click', leads: 1, linkClicks: 16 })
    const insights = graph.calls.filter((c) => c.url.pathname.endsWith('/insights'))
    expect(insights.map((c) => c.url.searchParams.get('level'))).toEqual(['campaign', 'adset', 'ad'])
    expect(JSON.parse(insights[0].url.searchParams.get('time_range') ?? '{}')).toEqual({ since: '2026-12-18', until: '2026-12-19' })

    expect(await src.fetchRecentFrequency(META_ACCOUNT)).toEqual({ '52611799416725': 3.912 })

    const proof = appSecretProof(META_TOKEN, META_SECRET)
    for (const call of graph.calls) {
      expect(call.url.hostname).toBe('graph.facebook.com')
      expect(call.url.searchParams.get('access_token')).toBeNull()
      expect(call.url.searchParams.get('appsecret_proof')).toBe(proof)
      expect(call.auth).toBe(`Bearer ${META_TOKEN}`)
    }
  })

  it('projde všechny stránky; z adresy další stránky odstraní token', async () => {
    const graph = fakeMetaGraph({ paginateCampaigns: true })
    const structure = await source(graph).fetchStructure(META_ACCOUNT)
    expect(structure.campaigns.map((c) => c.externalId)).toEqual(['52611799349925', '52611799349999'])
    expect(structure.campaigns[1].dailyBudget).toBe(150)
    const second = graph.calls.find((c) => c.url.searchParams.get('after') === 'c2')
    expect(second?.url.searchParams.get('access_token')).toBeNull()
  })

  it('limit Mety zkusí znovu, napotřetí uspěje', async () => {
    const graph = fakeMetaGraph({ rateLimitTimes: 2 })
    const account = await source(graph).getAccount(META_ACCOUNT)
    expect(account.name).toBe('Vizeon')
    expect(graph.calls).toHaveLength(3)
  })

  it('vypršelý token: chyba přístupu, bez opakování; text chyby nenese token', async () => {
    const graph = fakeMetaGraph({ expiredToken: true })
    const err = await source(graph).getAccount(META_ACCOUNT).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(MetaApiError)
    expect((err as MetaApiError).auth).toBe(true)
    expect((err as MetaApiError).code).toBe(190)
    expect(graph.calls).toHaveLength(1)
    expect(redactSourceError(`chyba access_token=${META_TOKEN} a ${META_TOKEN}`)).not.toContain(META_TOKEN)
  })

  it('seznam účtů s firmou', async () => {
    const list = await source(fakeMetaGraph()).listAccounts()
    expect(list).toEqual([
      expect.objectContaining({ externalId: META_ACCOUNT, name: 'Vizeon', businessName: 'Vizeon', problem: null }),
      expect.objectContaining({ externalId: '2235452130197205', businessName: null }),
    ])
  })

  it('nic jiného než GET (aplikace v Metě nic nemění)', async () => {
    const methods: string[] = []
    const graph = fakeMetaGraph()
    const src = new MetaApiSource(
      { token: META_TOKEN, appSecret: META_SECRET },
      { fetch: (u, init) => (methods.push(String(init.method)), graph.fetch(u, init)), sleep: noSleep },
    )
    await src.listAccounts()
    await src.fetchStructure(META_ACCOUNT)
    await src.fetchInsights(META_ACCOUNT, '2026-12-19', '2026-12-19')
    expect(new Set(methods)).toEqual(new Set(['GET']))
  })
})

describe('náhled a únava', () => {
  it('náhled jen z CDN Facebooku a Instagramu přes náš server', () => {
    const id = '11111111-2222-4333-8444-555555555555'
    expect(isMetaImageUrl('https://scontent-iad3-2.xx.fbcdn.net/v/x.jpg')).toBe(true)
    expect(isMetaImageUrl('https://scontent.cdninstagram.com/x.jpg')).toBe(true)
    expect(isMetaImageUrl('https://fbcdn.net.zly.cz/x.jpg')).toBe(false)
    expect(isMetaImageUrl('http://scontent.xx.fbcdn.net/x.jpg')).toBe(false)
    expect(adsPreviewSrc(id, { imageUrl: 'https://scontent.xx.fbcdn.net/x.jpg' })).toBe(`/api/ads/nahled/${id}`)
    expect(adsPreviewSrc(id, { imageUrl: 'https://example.com/x.jpg' })).toBeNull()
    expect(adsPreviewSrc('nesmysl', { imageUrl: 'https://scontent.xx.fbcdn.net/x.jpg' })).toBeNull()
  })

  it('Unavená: s frekvencí od Mety jen nad 3,5; bez ní stačí pokles CTR', () => {
    const recent = { impressions: 2000, linkClicks: 20 }
    const earlier = { impressions: 2000, linkClicks: 40 }
    expect(isTired(recent, earlier, null)).toBe(true)
    expect(isTired(recent, earlier, 2.1)).toBe(false)
    expect(isTired(recent, earlier, 3.9)).toBe(true)
  })
})
