import { describe, expect, it } from 'vitest'
import {
  buildCreativeCards,
  ctrDrop,
  EMPTY_CRM,
  isTired,
  parseCreativeSort,
  sortCreatives,
  type AdsCreativeInput,
} from '@/lib/admin/ads/creatives'
import { EMPTY_TOTALS } from '@/lib/admin/ads/metrics'

const base = (id: string, over: Partial<AdsCreativeInput> = {}): AdsCreativeInput => ({
  externalId: id,
  name: `Reklama ${id}`,
  effectiveStatus: 'ACTIVE',
  removed: false,
  campaign: { externalId: 'c1', name: 'Kampaň' },
  adset: { externalId: 's1', name: 'Sada' },
  creative: { format: 'image' },
  totals: { ...EMPTY_TOTALS, spend: 1000, impressions: 20000, linkClicks: 300, results: 10, leads: 10, resultType: 'lead' },
  crm: { ...EMPTY_CRM },
  recent: { impressions: 5000, linkClicks: 75 },
  earlier: { impressions: 5000, linkClicks: 75 },
  ...over,
})

describe('únava', () => {
  it('pokles CTR o víc než 30 % s dost zobrazeními = unavená', () => {
    expect(ctrDrop({ impressions: 5000, linkClicks: 60 }, { impressions: 5000, linkClicks: 100 })).toBe(0.4)
    expect(isTired({ impressions: 5000, linkClicks: 60 }, { impressions: 5000, linkClicks: 100 })).toBe(true)
  })

  it('přesně 30 % ještě ne, málo zobrazení ne, bez základu ne', () => {
    expect(isTired({ impressions: 5000, linkClicks: 70 }, { impressions: 5000, linkClicks: 100 })).toBe(false)
    expect(isTired({ impressions: 900, linkClicks: 1 }, { impressions: 5000, linkClicks: 100 })).toBe(false)
    expect(ctrDrop({ impressions: 5000, linkClicks: 10 }, { impressions: 5000, linkClicks: 0 })).toBeNull()
    expect(ctrDrop({ impressions: 0, linkClicks: 0 }, { impressions: 5000, linkClicks: 100 })).toBeNull()
  })
})

describe('značky', () => {
  it('nejlepší podle ceny za výsledek ve stejném typu, málo dat se nesrovnává', () => {
    const cards = buildCreativeCards([
      base('a', { totals: { ...EMPTY_TOTALS, spend: 1000, results: 10, resultType: 'lead' } }),
      base('b', { totals: { ...EMPTY_TOTALS, spend: 500, results: 10, resultType: 'lead' } }),
      base('c', { totals: { ...EMPTY_TOTALS, spend: 10, results: 2, resultType: 'lead' } }),
    ])
    const by = Object.fromEntries(cards.map((c) => [c.externalId, c.badges]))
    expect(by.b).toEqual(['best'])
    expect(by.a).toEqual([])
    expect(by.c).toEqual(['little_data'])
  })

  it('jediná srovnatelná reklama nejlepší není', () => {
    const cards = buildCreativeCards([base('a'), base('b', { totals: { ...EMPTY_TOTALS, spend: 50, results: 20, resultType: 'link_click' } })])
    expect(cards.flatMap((c) => c.badges)).not.toContain('best')
  })

  it('s klienty z CRM rozhoduje cena za klienta, ne výsledky z Mety', () => {
    const cards = buildCreativeCards([
      base('levna-mety', { totals: { ...EMPTY_TOTALS, spend: 3000, results: 60, resultType: 'lead' }, crm: { leads: 10, meetings: 5, clients: 3, revenue: 30000 } }),
      base('levna-klient', { totals: { ...EMPTY_TOTALS, spend: 2000, results: 10, resultType: 'lead' }, crm: { leads: 6, meetings: 5, clients: 4, revenue: 40000 } }),
    ])
    const best = cards.find((c) => c.badges.includes('best'))
    expect(best?.externalId).toBe('levna-klient')
    expect(best?.costPerClient).toBe(500)
    expect(cards[0].costPerCrmLead).toBe(300)
  })

  it('unavená reklama nese značku vedle ostatních', () => {
    const [card] = buildCreativeCards([base('a', { recent: { impressions: 5000, linkClicks: 40 }, earlier: { impressions: 5000, linkClicks: 100 } })])
    expect(card.badges).toContain('tired')
    expect(card.ctrDrop).toBe(0.6)
  })
})

describe('řazení', () => {
  it('cena vzestupně, bez ceny a málo dat na konec, útrata sestupně', () => {
    const cards = buildCreativeCards([
      base('draha', { totals: { ...EMPTY_TOTALS, spend: 2000, results: 10, resultType: 'lead' } }),
      base('levna', { totals: { ...EMPTY_TOTALS, spend: 500, results: 10, resultType: 'lead' } }),
      base('malo', { totals: { ...EMPTY_TOTALS, spend: 5, results: 1, resultType: 'lead' } }),
    ])
    expect(sortCreatives(cards, 'cena').map((c) => c.externalId)).toEqual(['levna', 'draha', 'malo'])
    expect(sortCreatives(cards, 'utrata').map((c) => c.externalId)).toEqual(['draha', 'levna', 'malo'])
    expect(sortCreatives(cards, 'klient').map((c) => c.externalId)).toEqual(['draha', 'levna', 'malo'])
  })

  it('neznámé řazení = cena', () => {
    expect(parseCreativeSort('x')).toBe('cena')
    expect(parseCreativeSort('klient')).toBe('klient')
  })
})
