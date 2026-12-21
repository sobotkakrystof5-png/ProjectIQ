/**
 * Výpočty Reklam (R-206, plán oddíl 6). Čisté funkce nad denními řádky,
 * bez databáze. Pravidla:
 *  - celek účtu = součet řádků **kampaní** (sady a reklamy by se načetly víckrát);
 *  - dosah a frekvence se přes dny nesčítají (stejný člověk se počítá každý den),
 *    proto je součty nenabízejí;
 *  - dělení nulou dá `null` (v rozhraní pomlčka), ne nekonečno.
 */

import { daysInRange, type AdsLevel, type AdsRange } from './model'

export interface AdsDailyRow {
  level: AdsLevel
  externalId: string
  day: string
  spend: number
  impressions: number
  clicks: number
  linkClicks: number
  results: number
  resultType: string | null
  leads: number
}

export interface AdsTotals {
  spend: number
  impressions: number
  clicks: number
  linkClicks: number
  results: number
  leads: number
  /** Typ výsledku, když je v řádcích jediný; jinak `null` (výsledky různých cílů se nesčítají smysluplně). */
  resultType: string | null
  /** Kolik dní mělo útratu. */
  activeDays: number
}

export interface AdsDerived {
  /** Prokliky na odkaz / zobrazení. */
  ctr: number | null
  /** Útrata / prokliky na odkaz. */
  cpc: number | null
  /** Útrata za 1 000 zobrazení. */
  cpm: number | null
  /** Útrata / leady z Mety. */
  cpl: number | null
  /** Útrata / výsledky (jen při jednom typu výsledku). */
  costPerResult: number | null
}

export const EMPTY_TOTALS: AdsTotals = { spend: 0, impressions: 0, clicks: 0, linkClicks: 0, results: 0, leads: 0, resultType: null, activeDays: 0 }

const round2 = (n: number) => Math.round(n * 100) / 100
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null)

export function sumTotals(rows: readonly AdsDailyRow[]): AdsTotals {
  if (rows.length === 0) return { ...EMPTY_TOTALS }
  const types = new Set(rows.filter((r) => r.results > 0 || r.spend > 0).map((r) => r.resultType ?? ''))
  const days = new Set<string>()
  let spend = 0
  let impressions = 0
  let clicks = 0
  let linkClicks = 0
  let results = 0
  let leads = 0
  for (const r of rows) {
    spend += r.spend
    impressions += r.impressions
    clicks += r.clicks
    linkClicks += r.linkClicks
    results += r.results
    leads += r.leads
    if (r.spend > 0) days.add(r.day)
  }
  const only = types.size === 1 ? [...types][0] : null
  return { spend: round2(spend), impressions, clicks, linkClicks, results, leads, resultType: only || null, activeDays: days.size }
}

export function derive(t: AdsTotals): AdsDerived {
  const cpm = ratio(t.spend, t.impressions)
  return {
    ctr: ratio(t.linkClicks, t.impressions),
    cpc: ratio(t.spend, t.linkClicks),
    cpm: cpm === null ? null : cpm * 1000,
    cpl: ratio(t.spend, t.leads),
    costPerResult: t.resultType ? ratio(t.spend, t.results) : null,
  }
}

/** Změna proti minulému období v procentech (+12 = o 12 % víc). Bez základu `null`. */
export function changePct(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

export interface AdsDaySeries {
  day: string
  spend: number
  linkClicks: number
  leads: number
  results: number
}

/** Řada po dnech za období (dny bez dat jsou nuly), jen z řádků kampaní. */
export function dailySeries(rows: readonly AdsDailyRow[], range: Pick<AdsRange, 'from' | 'to'>): AdsDaySeries[] {
  const byDay = new Map<string, AdsDaySeries>()
  for (const day of daysInRange(range)) byDay.set(day, { day, spend: 0, linkClicks: 0, leads: 0, results: 0 })
  for (const r of rows) {
    if (r.level !== 'campaign') continue
    const d = byDay.get(r.day)
    if (!d) continue
    d.spend = round2(d.spend + r.spend)
    d.linkClicks += r.linkClicks
    d.leads += r.leads
    d.results += r.results
  }
  return [...byDay.values()]
}

// ─── Strom kampaň → sada → reklama ──────────────────────────────────────────

export interface AdsEntityInfo {
  externalId: string
  name: string
  effectiveStatus: string | null
  removed: boolean
}

export interface AdsCampaignInfo extends AdsEntityInfo {
  objective: string | null
  dailyBudget: number | null
  lifetimeBudget: number | null
}

export interface AdsAdsetInfo extends AdsEntityInfo {
  campaignExternalId: string
  optimizationGoal: string | null
}

export interface AdsAdInfo extends AdsEntityInfo {
  adsetExternalId: string
  format: string | null
}

export interface AdsTreeNode<I extends AdsEntityInfo = AdsEntityInfo> {
  level: AdsLevel
  info: I
  totals: AdsTotals
  derived: AdsDerived
}

export interface AdsTreeCampaign extends AdsTreeNode<AdsCampaignInfo> {
  adsets: (AdsTreeNode<AdsAdsetInfo> & { ads: AdsTreeNode<AdsAdInfo>[] })[]
}

function node<I extends AdsEntityInfo>(level: AdsLevel, info: I, rows: Map<string, AdsDailyRow[]>): AdsTreeNode<I> {
  const totals = sumTotals(rows.get(`${level}:${info.externalId}`) ?? [])
  return { level, info, totals, derived: derive(totals) }
}

const RUNNING = new Set(['ACTIVE', 'IN_PROCESS', 'PENDING_REVIEW', 'PREAPPROVED', 'WITH_ISSUES', 'DISAPPROVED'])

/** Pořadí: běžící nahoře, pak podle útraty za období, pak podle názvu. */
function byRelevance<T extends AdsTreeNode>(a: T, b: T): number {
  const ra = RUNNING.has(a.info.effectiveStatus ?? '') ? 0 : 1
  const rb = RUNNING.has(b.info.effectiveStatus ?? '') ? 0 : 1
  return ra - rb || b.totals.spend - a.totals.spend || a.info.name.localeCompare(b.info.name, 'cs')
}

export function buildTree(
  campaigns: readonly AdsCampaignInfo[],
  adsets: readonly AdsAdsetInfo[],
  ads: readonly AdsAdInfo[],
  rows: readonly AdsDailyRow[],
): AdsTreeCampaign[] {
  const byKey = new Map<string, AdsDailyRow[]>()
  for (const r of rows) {
    const key = `${r.level}:${r.externalId}`
    const list = byKey.get(key)
    if (list) list.push(r)
    else byKey.set(key, [r])
  }
  return campaigns
    .map((c) => ({
      ...node('campaign', c, byKey),
      adsets: adsets
        .filter((s) => s.campaignExternalId === c.externalId)
        .map((s) => ({
          ...node('adset', s, byKey),
          ads: ads
            .filter((a) => a.adsetExternalId === s.externalId)
            .map((a) => node('ad', a, byKey))
            .sort(byRelevance),
        }))
        .sort(byRelevance),
    }))
    .sort(byRelevance)
}

/** Zobrazit smazanou položku jen tehdy, když v období něco utratila. */
export function hideRemovedWithoutSpend(tree: AdsTreeCampaign[]): AdsTreeCampaign[] {
  return tree
    .filter((c) => !c.info.removed || c.totals.spend > 0)
    .map((c) => ({
      ...c,
      adsets: c.adsets
        .filter((s) => !s.info.removed || s.totals.spend > 0)
        .map((s) => ({ ...s, ads: s.ads.filter((a) => !a.info.removed || a.totals.spend > 0) })),
    }))
}

// ─── Trychtýř (zatím jen čísla z Mety) ──────────────────────────────────────

export interface AdsFunnelStep {
  key: 'impressions' | 'linkClicks' | 'leads' | 'meetings' | 'clients'
  label: string
  value: number
  /** Podíl na předchozím kroku. */
  rate: number | null
  /** Útrata / počet v tomto kroku. */
  cost: number | null
}

/** Čísla z CRM pro trychtýř (přiřazené leady, plán oddíl 6). */
export interface AdsFunnelCrm {
  leads: number
  meetings: number
  clients: number
}

/**
 * Trychtýř zobrazení → prokliky → leady v CRM → schůzky → klienti. Leady jsou
 * přiřazené k reklamě v CRM, ne hlášení Mety (to je vedle jako „Leady z Mety").
 * Lead nemusí přijít přes proklik (formulář Mety, telefon), proto podíl leadů
 * na proklicích může přesáhnout 100 %; ukazuje se, jak je.
 */
export function funnel(t: AdsTotals, crm: AdsFunnelCrm): AdsFunnelStep[] {
  return [
    { key: 'impressions', label: 'Zobrazení', value: t.impressions, rate: null, cost: t.impressions > 0 ? (t.spend / t.impressions) * 1000 : null },
    { key: 'linkClicks', label: 'Prokliky na odkaz', value: t.linkClicks, rate: ratio(t.linkClicks, t.impressions), cost: ratio(t.spend, t.linkClicks) },
    { key: 'leads', label: 'Leady', value: crm.leads, rate: ratio(crm.leads, t.linkClicks), cost: ratio(t.spend, crm.leads) },
    { key: 'meetings', label: 'Schůzky', value: crm.meetings, rate: ratio(crm.meetings, crm.leads), cost: ratio(t.spend, crm.meetings) },
    { key: 'clients', label: 'Klienti', value: crm.clients, rate: ratio(crm.clients, crm.meetings), cost: ratio(t.spend, crm.clients) },
  ]
}

/** Návratnost = tržby / útrata; jen při útratě v CZK (tržby jsou jen CZK, R-049). */
export function returnOnSpend(revenue: number, spend: number, currency: string): number | null {
  if (currency !== 'CZK' || spend <= 0) return null
  return Math.round((revenue / spend) * 100) / 100
}

// ─── Formát ─────────────────────────────────────────────────────────────────

export const formatPct = (v: number | null, digits = 1): string =>
  v === null ? '—' : `${(v * 100).toLocaleString('cs-CZ', { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`

export const formatCount = (v: number): string => v.toLocaleString('cs-CZ')

/** „+12 %", „−8 %", nebo prázdno. Pro útratu a ceny je růst „horší", pro výsledky „lepší". */
export function formatChange(pct: number | null): string | null {
  if (pct === null) return null
  if (pct === 0) return 'beze změny'
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`
}
