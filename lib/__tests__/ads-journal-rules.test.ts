import { describe, expect, it } from 'vitest'
import { describeChange, diffStructure, normalizeField, stableJson, type JournalItem } from '@/lib/admin/ads/journal'
import { describeReview, evaluateChange } from '@/lib/admin/ads/review'
import { describeAlert, evaluateAlerts, type AlertInput } from '@/lib/admin/ads/alerts'
import { adsSettingsSchema, alertEnabled, DEFAULT_ADS_SETTINGS, parseAdsSettings } from '@/lib/admin/ads/settings'
import type { AdsDailyRow } from '@/lib/admin/ads/metrics'

/**
 * Pravidla Reklam RK03 bez databáze: rozdíl struktury pro deník, vyhodnocení
 * změny po týdnu, upozornění a čtení nastavení.
 */

const item = (level: JournalItem['level'], externalId: string, fields: Record<string, unknown>, extra: Partial<JournalItem> = {}): JournalItem => ({
  level,
  externalId,
  parent: null,
  hash: null,
  removed: false,
  fields,
  ...extra,
})

describe('rozdíl pro deník', () => {
  it('první načtení nic nezapíše', () => {
    expect(diffStructure([], [item('campaign', 'c1', { status: 'ACTIVE' })])).toEqual([])
  })

  it('čísla z Postgresu jako text a klíče jsonb v jiném pořadí nejsou změna', () => {
    const before = [item('campaign', 'c1', { daily_budget: '250.00', targeting: { b: 1, a: 2 }, stop_at: '2026-12-31T10:00:00+00:00' })]
    const after = [item('campaign', 'c1', { daily_budget: 250, targeting: { a: 2, b: 1 }, stop_at: '2026-12-31T10:00:00.000Z' })]
    expect(diffStructure(before, after)).toEqual([])
    expect(normalizeField('daily_budget', '')).toBeNull()
    expect(stableJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}')
  })

  it('víc změn jedné položky = jeden záznam s nejdůležitějším druhem', () => {
    const out = diffStructure(
      [item('adset', 's1', { status: 'ACTIVE', daily_budget: 100, targeting: { age: 18 } })],
      [item('adset', 's1', { status: 'ACTIVE', daily_budget: 150, targeting: { age: 25 } })],
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ kind: 'budget', before: { daily_budget: 100, targeting: { age: 18 } }, after: { daily_budget: 150, targeting: { age: 25 } } })
  })

  it('nová kampaň zapíše jen sebe, ne své sady a reklamy; obnovená má značku', () => {
    const prev = [item('campaign', 'c1', { status: 'ACTIVE' }), item('campaign', 'c2', { status: 'PAUSED' }, { removed: true })]
    const next = [
      item('campaign', 'c1', { status: 'ACTIVE' }),
      item('campaign', 'c2', { status: 'PAUSED' }),
      item('campaign', 'c3', { status: 'ACTIVE' }),
      item('adset', 's3', {}, { parent: 'campaign:c3' }),
      item('ad', 'a3', {}, { parent: 'adset:s3' }),
    ]
    const out = diffStructure(prev, next)
    expect(out.map((c) => `${c.externalId}:${c.kind}`)).toEqual(['c2:created', 'c3:created'])
    expect(out[0].after).toEqual({ obnoveno: true })
  })

  it('věty v lidské řeči', () => {
    const money = (v: number) => `${v} Kč`
    expect(describeChange({ kind: 'budget', before: { daily_budget: 150 }, after: { daily_budget: 250 } }, money)).toEqual(['Denní rozpočet: 150 Kč → 250 Kč'])
    expect(describeChange({ kind: 'status', before: { status: 'ACTIVE' }, after: { status: 'PAUSED' } }, money)).toEqual(['Stav: běží → pozastaveno'])
    expect(describeChange({ kind: 'other', before: null, after: { popis: 'Nová cena na webu' } }, money)).toEqual(['Nová cena na webu'])
    expect(describeChange({ kind: 'removed', before: null, after: null }, money)[0]).toContain('Zmizelo')
  })
})

const row = (day: string, p: Partial<AdsDailyRow>): AdsDailyRow => ({
  level: 'campaign',
  externalId: 'c1',
  day,
  spend: 0,
  impressions: 0,
  clicks: 0,
  linkClicks: 0,
  results: 0,
  resultType: 'lead',
  leads: 0,
  ...p,
})

/** 7 dní před a po změně 10. 12. s danou útratou a výsledky za den. */
function week(before: Partial<AdsDailyRow>, after: Partial<AdsDailyRow>): AdsDailyRow[] {
  const out: AdsDailyRow[] = []
  for (let d = 3; d <= 9; d++) out.push(row(`2026-12-0${d}`, before))
  for (let d = 11; d <= 17; d++) out.push(row(`2026-12-${d}`, after))
  return out
}

describe('vyhodnocení po týdnu', () => {
  const base = { detectedDay: '2026-12-10', reviewDue: '2026-12-17', today: '2026-12-18' }

  it('před termínem čeká', () => {
    expect(evaluateChange({ ...base, today: '2026-12-15', rows: [] })).toEqual({ state: 'not_due', due: '2026-12-17' })
  })

  it('levnější výsledek = pomohlo, dražší = zhoršilo, podobný = beze změny', () => {
    const worked = evaluateChange({ ...base, rows: week({ spend: 100, results: 1 }, { spend: 70, results: 1 }) })
    expect(worked).toMatchObject({ state: 'ready', outcome: 'worked', metric: 'cost_per_result', changePct: -30 })
    if (worked.state === 'ready') expect(describeReview(worked, (v) => `${v} Kč`)).toContain('100 Kč → 70 Kč (−30 %)')
    expect(evaluateChange({ ...base, rows: week({ spend: 100, results: 1 }, { spend: 140, results: 1 }) })).toMatchObject({ outcome: 'worse' })
    expect(evaluateChange({ ...base, rows: week({ spend: 100, results: 1 }, { spend: 105, results: 1 }) })).toMatchObject({ outcome: 'no_effect' })
  })

  it('bez výsledků se porovná míra prokliku', () => {
    const r = evaluateChange({ ...base, rows: week({ spend: 50, impressions: 500, linkClicks: 5 }, { spend: 50, impressions: 500, linkClicks: 8 }) })
    expect(r).toMatchObject({ state: 'ready', metric: 'ctr', outcome: 'worked' })
  })

  it('málo dat = počká, po 28 dnech = nedá se říct; po změně neutrácí = nedá se říct', () => {
    expect(evaluateChange({ ...base, rows: week({ spend: 5, impressions: 10 }, { spend: 5, impressions: 10 }) })).toMatchObject({ state: 'waiting', next: '2026-12-25' })
    expect(evaluateChange({ ...base, today: '2027-01-08', rows: week({ spend: 5, impressions: 10 }, { spend: 5, impressions: 10 }) })).toMatchObject({
      state: 'ready',
      outcome: 'unclear',
      reason: 'little_data',
    })
    expect(evaluateChange({ ...base, rows: week({ spend: 100, results: 2 }, { spend: 0 }) })).toMatchObject({ outcome: 'unclear', reason: 'no_spend' })
  })
})

describe('upozornění', () => {
  const today = '2026-12-20'
  const base: AlertInput = {
    today,
    settings: { ...DEFAULT_ADS_SETTINGS, maxCpl: 300, monthlyBudget: 5000 },
    campaigns: [
      { externalId: 'c1', name: 'Leady', effectiveStatus: 'ACTIVE', objective: 'OUTCOME_LEADS', startDay: '2026-11-01', removed: false },
      { externalId: 'c2', name: 'Prokliky', effectiveStatus: 'ACTIVE', objective: 'OUTCOME_TRAFFIC', startDay: '2026-11-01', removed: false },
      { externalId: 'c3', name: 'Nová', effectiveStatus: 'ACTIVE', objective: 'OUTCOME_LEADS', startDay: '2026-12-19', removed: false },
    ],
    ads: [
      { externalId: 'a1', name: 'Zamítnutá', effectiveStatus: 'DISAPPROVED', removed: false, recent: { impressions: 0, linkClicks: 0 }, earlier: { impressions: 0, linkClicks: 0 } },
      { externalId: 'a2', name: 'Unavená', effectiveStatus: 'ACTIVE', removed: false, recent: { impressions: 2000, linkClicks: 10 }, earlier: { impressions: 2000, linkClicks: 30 } },
      { externalId: 'a3', name: 'Smazaná', effectiveStatus: 'DISAPPROVED', removed: true, recent: { impressions: 0, linkClicks: 0 }, earlier: { impressions: 0, linkClicks: 0 } },
    ],
    campaignRows: [
      // c1: 3 dny po 400 Kč a 1 leadu = 400 Kč za lead (nad limitem 300), včera útrata.
      row('2026-12-18', { externalId: 'c1', spend: 400, leads: 1 }),
      row('2026-12-19', { externalId: 'c1', spend: 400, leads: 1 }),
      row('2026-12-20', { externalId: 'c1', spend: 400, leads: 1 }),
      // c2: utrácí bez leadů, ale je to kampaň na prokliky; včera nula.
      row('2026-12-10', { externalId: 'c2', spend: 900 }),
      // c3: začala předevčírem, včera nula, to ještě nevadí.
    ],
    crmLeads3: new Map(),
    crmLeads14: new Map(),
    leadsWithoutResponse: [{ attributionId: 'att1', capturedAt: '2026-12-18T09:00:00Z', capturedDay: '2026-12-18', name: 'Jana', campaignExt: 'c1' }],
  }

  it('každé pravidlo hlídá svoje', () => {
    const out = evaluateAlerts(base)
    const keys = out.map((a) => `${a.rule}:${a.externalId}`).sort()
    expect(keys).toEqual(['disapproved:a1', 'expensive_lead:c1', 'fatigue:a2', 'lead_no_response:att1', 'no_spend:c2'])
  })

  it('kampaň bez leadu s cílem na leady = utrácí bez výsledku; CRM leady ho vypnou', () => {
    const input: AlertInput = { ...base, campaignRows: [row('2026-12-15', { externalId: 'c1', spend: 700 })] }
    expect(evaluateAlerts(input).some((a) => a.rule === 'spend_no_result' && a.externalId === 'c1')).toBe(true)
    expect(evaluateAlerts({ ...input, crmLeads14: new Map([['c1', 1]]) }).some((a) => a.rule === 'spend_no_result')).toBe(false)
  })

  it('rozpočet 90 % a 100 % s prvním dnem měsíce; vypnuté pravidlo mlčí', () => {
    const big: AlertInput = { ...base, campaignRows: [row('2026-12-05', { externalId: 'c2', spend: 4600 })] }
    expect(evaluateAlerts(big).find((a) => a.rule.startsWith('budget'))).toMatchObject({ rule: 'budget_90', day: '2026-12-01' })
    const over: AlertInput = { ...base, campaignRows: [row('2026-12-05', { externalId: 'c2', spend: 5200 })] }
    expect(evaluateAlerts(over).find((a) => a.rule.startsWith('budget'))?.rule).toBe('budget_100')
    const off = evaluateAlerts({ ...over, settings: { ...over.settings, disabledAlerts: ['budget_90'] } })
    expect(off.some((a) => a.rule.startsWith('budget'))).toBe(false)
  })

  it('bez nejvyšší ceny za lead se drahý lead nehlídá; věty pro člověka', () => {
    expect(evaluateAlerts({ ...base, settings: DEFAULT_ADS_SETTINGS }).some((a) => a.rule === 'expensive_lead')).toBe(false)
    const money = (v: number) => `${v} Kč`
    expect(describeAlert({ rule: 'expensive_lead', detail: { name: 'Leady', cpl: 400, limit: 300 } }, money)).toBe('Leady: lead za 3 dny 400 Kč, limit je 300 Kč.')
    expect(describeAlert({ rule: 'sync', detail: {} }, money)).toContain('nepodařilo načíst')
  })
})

describe('nastavení', () => {
  it('čtení snese cokoli a sloučí vypínače rozpočtu', () => {
    expect(parseAdsSettings(null)).toEqual(DEFAULT_ADS_SETTINGS)
    expect(parseAdsSettings({ maxCpl: -5, monthlyBudget: 'x', disabledAlerts: ['budget_100', 'nesmysl', 'fatigue'] })).toEqual({
      ...DEFAULT_ADS_SETTINGS,
      disabledAlerts: ['budget_90', 'fatigue'],
    })
    expect(alertEnabled({ ...DEFAULT_ADS_SETTINGS, disabledAlerts: ['budget_90'] }, 'budget_100')).toBe(false)
  })

  it('formulář: nula a záporné = bez cíle, příliš velké odmítne', () => {
    const ok = adsSettingsSchema.safeParse({ monthlyBudget: 0, maxCpl: 299.999, targetCostPerClient: null, avgDealValue: null, disabledAlerts: ['fatigue', 'fatigue'] })
    expect(ok.success && ok.data).toEqual({ monthlyBudget: null, maxCpl: 300, targetCostPerClient: null, avgDealValue: null, disabledAlerts: ['fatigue'] })
    expect(adsSettingsSchema.safeParse({ monthlyBudget: 1e12, maxCpl: null, targetCostPerClient: null, avgDealValue: null, disabledAlerts: [] }).success).toBe(false)
  })
})
