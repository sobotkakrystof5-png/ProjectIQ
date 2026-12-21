import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { adsRanges, summarizeTargeting, type AdsCreative, type AdsLevel, type AdsPeriod, type AdsRange } from './model'
import {
  buildTree,
  changePct,
  dailySeries,
  derive,
  funnel,
  hideRemovedWithoutSpend,
  returnOnSpend,
  sumTotals,
  type AdsAdInfo,
  type AdsAdsetInfo,
  type AdsCampaignInfo,
  type AdsDailyRow,
  type AdsDaySeries,
  type AdsDerived,
  type AdsFunnelStep,
  type AdsTotals,
  type AdsTreeCampaign,
} from './metrics'
import {
  buildCreativeCards,
  EMPTY_CRM,
  FATIGUE_WINDOW_DAYS,
  type AdsCrmCounts,
  sortCreatives,
  type AdsCreativeCard,
  type AdsCreativeInput,
  type AdsCreativeSort,
} from './creatives'
import { JOURNAL_SELECT, mapJournalEntry, type AdsJournalEntry } from './journal-entry'
import { crmCountsBy, crmLeadsQuery, crmTotals, mapLeadRows, mapUnassigned, unassignedQuery, type AdsLeadRow, type AdsUnassignedLead } from './crm'

/**
 * Načítání obrazovek Reklam (R-206). Každá obrazovka jedním požadavkem
 * (R-092): účet se vybere přímo v SQL (zvolený, jinak první vlastní, ukázkový
 * až nakonec). Chybějící migrace 188 = `available: false`, ne pád stránky.
 */

export interface AdsAccountRow {
  id: string
  externalId: string
  name: string
  currency: string
  owner: 'self' | 'client'
  isDemo: boolean
  lastSyncedAt: string | null
  syncError: string | null
}

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v))
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v))

export function mapAccount(r: AdminRow): AdsAccountRow {
  return {
    id: String(r.id),
    externalId: String(r.external_id),
    name: String(r.name),
    currency: String(r.currency),
    owner: r.owner === 'client' ? 'client' : 'self',
    isDemo: r.is_demo === true,
    lastSyncedAt: iso(r.last_synced_at),
    syncError: str(r.sync_error),
  }
}

export function mapRow(r: AdminRow): AdsDailyRow {
  return {
    level: r.level as AdsLevel,
    externalId: String(r.external_id),
    day: String(r.day),
    spend: num(r.spend),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    linkClicks: num(r.link_clicks),
    results: num(r.results),
    resultType: str(r.result_type),
    leads: num(r.leads),
  }
}

export const accountsQuery = (): AdminQuery =>
  q`SELECT id::text, external_id, name, currency, owner, is_demo, last_synced_at, sync_error
    FROM ads_accounts WHERE active ORDER BY is_demo, created_at`

/** Vybraný účet jako poddotaz: zvolené id, jinak první vlastní, ukázkový až nakonec. */
export const chosen = (accountId: string | null): AdminQuery => ({
  // Jediný parametr ($1), aby na něj dotazy mohly navázat svými $2, $3.
  text: `SELECT id FROM ads_accounts WHERE active AND id = coalesce($1::uuid, id) ORDER BY is_demo, created_at LIMIT 1`,
  params: [accountId],
})

export function pickAccount(accounts: AdsAccountRow[], accountId: string | null): AdsAccountRow | null {
  return (accountId ? accounts.find((a) => a.id === accountId) : null) ?? accounts[0] ?? null
}

const NONE: AdminQuery = { text: 'SELECT NULL WHERE false', params: [] }

/**
 * Dávka obrazovky, ve které smí dotazy na CRM (pozice `crm`) selhat na
 * chybějící tabulce nebo sloupci starší databáze (třeba bez migrace 184).
 * Čísla reklam se pak ukážou dál a CRM je prázdné; chybějící tabulky reklam
 * (migrace 188) dál vyhodí chybu a obrazovka řekne, že čeká na nastavení.
 */
export async function adsBatch(queries: AdminQuery[], crm: number[]): Promise<AdminRow[][]> {
  try {
    return await adminDb.batch(queries)
  } catch (err) {
    if (!isMissingSchema(err) || crm.length === 0) throw err
    // Jen při chybě: zjistit, který dotaz CRM selhává, a vypnout jen ten.
    const broken = new Set<number>()
    for (const i of crm) {
      try {
        await adminDb.batch([queries[i]])
      } catch (e) {
        if (!isMissingSchema(e)) throw e
        broken.add(i)
      }
    }
    if (broken.size === 0) throw err
    let rows: AdminRow[][]
    try {
      rows = await adminDb.batch(queries.map((q, i) => (broken.has(i) ? NONE : q)))
    } catch {
      throw err
    }
    console.warn('[reklamy] část čísel z CRM nejde načíst, ukazuji zbytek', (err as { message?: string })?.message)
    return rows
  }
}

export const ROW_COLUMNS = 'level, external_id, day::text AS day, spend, impressions, clicks, link_clicks, results, result_type, leads'

function campaignInfo(r: AdminRow): AdsCampaignInfo {
  return {
    externalId: String(r.external_id),
    name: String(r.name),
    effectiveStatus: str(r.effective_status),
    removed: r.removed_at !== null && r.removed_at !== undefined,
    objective: str(r.objective),
    dailyBudget: numOrNull(r.daily_budget),
    lifetimeBudget: numOrNull(r.lifetime_budget),
  }
}

function adsetInfo(r: AdminRow): AdsAdsetInfo {
  return {
    externalId: String(r.external_id),
    name: String(r.name),
    effectiveStatus: str(r.effective_status),
    removed: r.removed_at !== null && r.removed_at !== undefined,
    campaignExternalId: String(r.campaign_ext),
    optimizationGoal: str(r.optimization_goal),
  }
}

function adInfo(r: AdminRow): AdsAdInfo {
  const creative = (r.creative ?? {}) as AdsCreative
  return {
    externalId: String(r.external_id),
    name: String(r.name),
    effectiveStatus: str(r.effective_status),
    removed: r.removed_at !== null && r.removed_at !== undefined,
    adsetExternalId: String(r.adset_ext),
    format: creative.format ?? null,
  }
}

// ─── Přehled ────────────────────────────────────────────────────────────────

export type AdsOverviewScreen =
  | { available: false }
  | {
      available: true
      accounts: AdsAccountRow[]
      account: AdsAccountRow | null
      current: AdsRange
      previous: AdsRange
      today: string
      totals: AdsTotals
      previousTotals: AdsTotals
      derived: AdsDerived
      previousDerived: AdsDerived
      series: AdsDaySeries[]
      funnel: AdsFunnelStep[]
      /** Leady z reklam v CRM a jejich schůzky, klienti a tržby (CZK). */
      crm: AdsCrmCounts
      previousCrm: AdsCrmCounts
      /** Tržby / útrata, jen při účtu v CZK. */
      returnOnSpend: number | null
      /** Kampaně s útratou v období nebo běžící, seřazené podle relevance (bez sad a reklam). */
      campaigns: AdsTreeCampaign[]
      /** Má účet vůbec nějakou kampaň (i bez útraty v období)? */
      hasCampaigns: boolean
    }

export async function loadAdsOverview(period: AdsPeriod, accountId: string | null, now: Date = new Date()): Promise<AdsOverviewScreen> {
  const { current, previous, today } = adsRanges(period, now)
  const pick = chosen(accountId)
  let rows: AdminRow[][]
  try {
    rows = await adsBatch([
      accountsQuery(),
      {
        text: `SELECT ${ROW_COLUMNS} FROM ads_insights_daily
               WHERE account_id = (${pick.text}) AND level = 'campaign' AND day BETWEEN $2::date AND $3::date`,
        params: [...pick.params, previous.from, current.to],
      },
      {
        text: `SELECT external_id, name, objective, effective_status, daily_budget, lifetime_budget, removed_at
               FROM ads_campaigns WHERE account_id = (${pick.text})`,
        params: [...pick.params],
      },
      crmLeadsQuery(pick, { from: previous.from, to: current.to }),
    ], [3])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const account = pickAccount(accounts, accountId)
  const leads = mapLeadRows(rows[3])
  const crm = crmTotals(leads.filter((l) => l.capturedDay >= current.from))
  const previousCrm = crmTotals(leads.filter((l) => l.capturedDay <= previous.to))
  const all = rows[1].map(mapRow)
  const cur = all.filter((r) => r.day >= current.from)
  const prev = all.filter((r) => r.day <= previous.to)
  const totals = sumTotals(cur)
  const previousTotals = sumTotals(prev)
  const campaignRows = rows[2].map(campaignInfo)
  const tree = hideRemovedWithoutSpend(buildTree(campaignRows, [], [], cur)).filter(
    (c) => c.totals.spend > 0 || c.info.effectiveStatus === 'ACTIVE',
  )
  return {
    available: true,
    accounts,
    account,
    current,
    previous,
    today,
    totals,
    previousTotals,
    derived: derive(totals),
    previousDerived: derive(previousTotals),
    series: dailySeries(cur, current),
    funnel: funnel(totals, crm),
    crm,
    previousCrm,
    returnOnSpend: returnOnSpend(crm.revenue, totals.spend, account?.currency ?? 'CZK'),
    campaigns: tree,
    hasCampaigns: campaignRows.length > 0,
  }
}

export { changePct }

// ─── Kampaně ────────────────────────────────────────────────────────────────

export type AdsStatusFilter = 'running' | 'all'

export type AdsCampaignsScreen =
  | { available: false }
  | {
      available: true
      accounts: AdsAccountRow[]
      account: AdsAccountRow | null
      current: AdsRange
      tree: AdsTreeCampaign[]
      /** Kolik kampaní filtr schoval. */
      hidden: number
      totals: AdsTotals
      /** Leady z CRM po položkách (`level:externalId`) za období (RK03). */
      crm: Record<string, AdsCrmCounts>
    }

const isRunningTree = (c: AdsTreeCampaign): boolean =>
  c.info.effectiveStatus === 'ACTIVE' || c.info.effectiveStatus === 'WITH_ISSUES' || c.info.effectiveStatus === 'IN_PROCESS' || c.info.effectiveStatus === 'PENDING_REVIEW'

export async function loadAdsCampaigns(
  period: AdsPeriod,
  accountId: string | null,
  filter: AdsStatusFilter,
  now: Date = new Date(),
): Promise<AdsCampaignsScreen> {
  const { current } = adsRanges(period, now)
  const pick = chosen(accountId)
  let rows: AdminRow[][]
  try {
    rows = await adsBatch([
      accountsQuery(),
      {
        text: `SELECT external_id, name, objective, effective_status, daily_budget, lifetime_budget, removed_at
               FROM ads_campaigns WHERE account_id = (${pick.text})`,
        params: [...pick.params],
      },
      {
        text: `SELECT s.external_id, s.name, s.effective_status, s.optimization_goal, s.removed_at, c.external_id AS campaign_ext
               FROM ads_adsets s JOIN ads_campaigns c ON c.id = s.campaign_id WHERE s.account_id = (${pick.text})`,
        params: [...pick.params],
      },
      {
        text: `SELECT a.external_id, a.name, a.effective_status, a.creative, a.removed_at, s.external_id AS adset_ext
               FROM ads_ads a JOIN ads_adsets s ON s.id = a.adset_id WHERE a.account_id = (${pick.text})`,
        params: [...pick.params],
      },
      {
        text: `SELECT ${ROW_COLUMNS} FROM ads_insights_daily
               WHERE account_id = (${pick.text}) AND day BETWEEN $2::date AND $3::date`,
        params: [...pick.params, current.from, current.to],
      },
      crmLeadsQuery(pick, current),
    ], [5])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const dailyRows = rows[4].map(mapRow)
  const leads = mapLeadRows(rows[5])
  const crm: Record<string, AdsCrmCounts> = {}
  for (const level of ['campaign', 'adset', 'ad'] as const) {
    for (const [ext, counts] of crmCountsBy(leads, level)) crm[`${level}:${ext}`] = counts
  }
  const full = hideRemovedWithoutSpend(buildTree(rows[1].map(campaignInfo), rows[2].map(adsetInfo), rows[3].map(adInfo), dailyRows))
  const tree = filter === 'running' ? full.filter((c) => isRunningTree(c) || c.totals.spend > 0) : full
  return {
    available: true,
    accounts,
    account: pickAccount(accounts, accountId),
    current,
    tree,
    hidden: full.length - tree.length,
    totals: sumTotals(dailyRows.filter((r) => r.level === 'campaign')),
    crm,
  }
}

// ─── Detail položky v panelu ────────────────────────────────────────────────

export interface AdsEntityChild {
  level: AdsLevel
  externalId: string
  name: string
  effectiveStatus: string | null
  totals: AdsTotals
  derived: AdsDerived
}

export interface AdsEntityDetail {
  level: AdsLevel
  externalId: string
  name: string
  status: string | null
  effectiveStatus: string | null
  removed: boolean
  account: AdsAccountRow
  /** Nadřazená kampaň a sada (u kampaně prázdné). */
  campaign: { externalId: string; name: string } | null
  adset: { externalId: string; name: string } | null
  objective: string | null
  optimizationGoal: string | null
  bidStrategy: string | null
  dailyBudget: number | null
  lifetimeBudget: number | null
  startAt: string | null
  stopAt: string | null
  targetingSummary: string | null
  creative: AdsCreative | null
  /** Id reklamy v databázi (náhled přes `/api/ads/nahled/<id>`); u kampaně a sady `null`. */
  adId: string | null
  totals: AdsTotals
  previousTotals: AdsTotals
  derived: AdsDerived
  previousDerived: AdsDerived
  series: AdsDaySeries[]
  children: AdsEntityChild[]
  current: AdsRange
  /** Leady z CRM přiřazené k položce za období (RK03). */
  crm: AdsCrmCounts
  /** Posledních 10 záznamů deníku k položce (RK03). */
  changes: AdsJournalEntry[]
}

export async function loadAdsEntity(
  accountId: string,
  level: AdsLevel,
  externalId: string,
  period: AdsPeriod,
  now: Date = new Date(),
): Promise<AdsEntityDetail | null> {
  const { current, previous } = adsRanges(period, now)
  const childLevel: AdsLevel | null = level === 'campaign' ? 'adset' : level === 'adset' ? 'ad' : null
  const entityQuery: AdminQuery =
    level === 'campaign'
      ? q`SELECT c.external_id, c.name, c.status, c.effective_status, c.removed_at, c.objective, NULL AS optimization_goal,
                 c.bid_strategy, c.daily_budget, c.lifetime_budget, c.start_at, c.stop_at, NULL::jsonb AS targeting, NULL::jsonb AS creative, NULL AS ad_id,
                 NULL AS campaign_ext, NULL AS campaign_name, NULL AS adset_ext, NULL AS adset_name
          FROM ads_campaigns c WHERE c.account_id = ${accountId}::uuid AND c.external_id = ${externalId}`
      : level === 'adset'
        ? q`SELECT s.external_id, s.name, s.status, s.effective_status, s.removed_at, c.objective, s.optimization_goal,
                   c.bid_strategy, s.daily_budget, s.lifetime_budget, s.start_at, s.stop_at, s.targeting, NULL::jsonb AS creative, NULL AS ad_id,
                   c.external_id AS campaign_ext, c.name AS campaign_name, NULL AS adset_ext, NULL AS adset_name
            FROM ads_adsets s JOIN ads_campaigns c ON c.id = s.campaign_id
            WHERE s.account_id = ${accountId}::uuid AND s.external_id = ${externalId}`
        : q`SELECT a.external_id, a.name, a.status, a.effective_status, a.removed_at, c.objective, s.optimization_goal,
                   c.bid_strategy, NULL AS daily_budget, NULL AS lifetime_budget, NULL AS start_at, NULL AS stop_at, s.targeting, a.creative, a.id::text AS ad_id,
                   c.external_id AS campaign_ext, c.name AS campaign_name, s.external_id AS adset_ext, s.name AS adset_name
            FROM ads_ads a JOIN ads_adsets s ON s.id = a.adset_id JOIN ads_campaigns c ON c.id = s.campaign_id
            WHERE a.account_id = ${accountId}::uuid AND a.external_id = ${externalId}`
  const childrenQuery: AdminQuery =
    level === 'campaign'
      ? q`SELECT s.external_id, s.name, s.effective_status, s.removed_at FROM ads_adsets s JOIN ads_campaigns c ON c.id = s.campaign_id
          WHERE s.account_id = ${accountId}::uuid AND c.external_id = ${externalId}`
      : level === 'adset'
        ? q`SELECT a.external_id, a.name, a.effective_status, a.removed_at FROM ads_ads a JOIN ads_adsets s ON s.id = a.adset_id
            WHERE a.account_id = ${accountId}::uuid AND s.external_id = ${externalId}`
        : q`SELECT NULL WHERE false`

  let rows: AdminRow[][]
  try {
    rows = await adsBatch([
      q`SELECT id::text, external_id, name, currency, owner, is_demo, last_synced_at, sync_error FROM ads_accounts WHERE id = ${accountId}::uuid`,
      entityQuery,
      {
        text: `SELECT ${ROW_COLUMNS} FROM ads_insights_daily
               WHERE account_id = $1::uuid AND level = $2 AND external_id = $3 AND day BETWEEN $4::date AND $5::date`,
        params: [accountId, level, externalId, previous.from, current.to],
      },
      childrenQuery,
      {
        text: `SELECT ${ROW_COLUMNS} FROM ads_insights_daily
               WHERE account_id = $1::uuid AND level = $2 AND day BETWEEN $3::date AND $4::date`,
        params: [accountId, childLevel ?? 'none', current.from, current.to],
      },
      crmLeadsQuery({ text: 'SELECT $1::uuid', params: [accountId] }, current),
      {
        text: `${JOURNAL_SELECT} WHERE ch.account_id = $1::uuid AND ch.level = $2 AND ch.external_id = $3 ORDER BY ch.detected_at DESC LIMIT 10`,
        params: [accountId, level, externalId],
      },
    ], [5])
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
  const accountRow = rows[0][0]
  const e = rows[1][0]
  if (!accountRow || !e) return null
  const all = rows[2].map(mapRow)
  const cur = all.filter((r) => r.day >= current.from)
  const prev = all.filter((r) => r.day <= previous.to)
  const totals = sumTotals(cur)
  const previousTotals = sumTotals(prev)
  const childRows = rows[4].map(mapRow)
  const children: AdsEntityChild[] = childLevel
    ? rows[3]
        .map((c) => {
          const ext = String(c.external_id)
          const t = sumTotals(childRows.filter((r) => r.externalId === ext))
          return { level: childLevel, externalId: ext, name: String(c.name), effectiveStatus: str(c.effective_status), totals: t, derived: derive(t), removed: c.removed_at != null }
        })
        .filter((c) => !c.removed || c.totals.spend > 0)
        .map(({ removed: _removed, ...c }) => c)
        .sort((a, b) => b.totals.spend - a.totals.spend)
    : []
  // Řada po dnech jen z řádků téhle položky (dailySeries bere úroveň kampaně, proto přepsat úroveň).
  const series = dailySeries(cur.map((r) => ({ ...r, level: 'campaign' as const })), current)
  const targeting = e.targeting && typeof e.targeting === 'object' ? e.targeting : null
  return {
    level,
    externalId,
    name: String(e.name),
    status: str(e.status),
    effectiveStatus: str(e.effective_status),
    removed: e.removed_at !== null && e.removed_at !== undefined,
    account: mapAccount(accountRow),
    campaign: e.campaign_ext ? { externalId: String(e.campaign_ext), name: String(e.campaign_name) } : null,
    adset: e.adset_ext ? { externalId: String(e.adset_ext), name: String(e.adset_name) } : null,
    objective: str(e.objective),
    optimizationGoal: str(e.optimization_goal),
    bidStrategy: str(e.bid_strategy),
    dailyBudget: numOrNull(e.daily_budget),
    lifetimeBudget: numOrNull(e.lifetime_budget),
    startAt: iso(e.start_at),
    stopAt: iso(e.stop_at),
    targetingSummary: targeting ? summarizeTargeting(targeting) : null,
    creative: e.creative && typeof e.creative === 'object' ? (e.creative as AdsCreative) : null,
    adId: str(e.ad_id),
    totals,
    previousTotals,
    derived: derive(totals),
    previousDerived: derive(previousTotals),
    series,
    children,
    current,
    crm: crmCountsBy(mapLeadRows(rows[5]), level).get(externalId) ?? { ...EMPTY_CRM },
    changes: rows[6].map(mapJournalEntry),
  }
}

// ─── Reklamy (galerie kreativ, RK02) ────────────────────────────────────────

export type AdsCreativesScreen =
  | { available: false }
  | {
      available: true
      accounts: AdsAccountRow[]
      account: AdsAccountRow | null
      current: AdsRange
      cards: AdsCreativeCard[]
      /** Kolik reklam bez útraty v období (pozastavené, smazané) se neukazuje. */
      hidden: number
    }

/** Okno únavy: posledních 7 dní do dneška a 7 dní předtím (nezávisle na zvoleném období). */
export function fatigueWindows(today: string): { recentFrom: string; earlierFrom: string; earlierTo: string } {
  const shift = (days: number) => {
    const d = new Date(`${today}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + days)
    return d.toISOString().slice(0, 10)
  }
  return { recentFrom: shift(-(FATIGUE_WINDOW_DAYS - 1)), earlierFrom: shift(-(2 * FATIGUE_WINDOW_DAYS - 1)), earlierTo: shift(-FATIGUE_WINDOW_DAYS) }
}

export async function loadAdsCreatives(
  period: AdsPeriod,
  accountId: string | null,
  sort: AdsCreativeSort,
  now: Date = new Date(),
): Promise<AdsCreativesScreen> {
  const { current, today } = adsRanges(period, now)
  const win = fatigueWindows(today)
  const pick = chosen(accountId)
  const from = win.earlierFrom < current.from ? win.earlierFrom : current.from
  let rows: AdminRow[][]
  try {
    rows = await adsBatch([
      accountsQuery(),
      {
        text: `SELECT a.id::text, a.external_id, a.name, a.effective_status, a.creative, a.removed_at,
                      (a.raw ->> 'frequency7d')::float AS frequency7d,
                      s.external_id AS adset_ext, s.name AS adset_name, c.external_id AS campaign_ext, c.name AS campaign_name
               FROM ads_ads a JOIN ads_adsets s ON s.id = a.adset_id JOIN ads_campaigns c ON c.id = s.campaign_id
               WHERE a.account_id = (${pick.text})`,
        params: [...pick.params],
      },
      {
        text: `SELECT ${ROW_COLUMNS} FROM ads_insights_daily
               WHERE account_id = (${pick.text}) AND level = 'ad' AND day BETWEEN $2::date AND $3::date`,
        params: [...pick.params, from, today > current.to ? today : current.to],
      },
      crmLeadsQuery(pick, current),
    ], [3])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const daily = rows[2].map(mapRow)
  const crm = crmCountsBy(mapLeadRows(rows[3]), 'ad')
  const window = (ext: string, fromDay: string, toDay: string) =>
    daily
      .filter((r) => r.externalId === ext && r.day >= fromDay && r.day <= toDay)
      .reduce((acc, r) => ({ impressions: acc.impressions + r.impressions, linkClicks: acc.linkClicks + r.linkClicks }), { impressions: 0, linkClicks: 0 })
  const inputs: AdsCreativeInput[] = rows[1].map((r) => {
    const ext = String(r.external_id)
    const totals = sumTotals(daily.filter((d) => d.externalId === ext && d.day >= current.from && d.day <= current.to))
    return {
      id: String(r.id),
      externalId: ext,
      name: String(r.name),
      effectiveStatus: str(r.effective_status),
      removed: r.removed_at !== null && r.removed_at !== undefined,
      frequency7d: typeof r.frequency7d === 'number' ? r.frequency7d : null,
      campaign: { externalId: String(r.campaign_ext), name: String(r.campaign_name) },
      adset: { externalId: String(r.adset_ext), name: String(r.adset_name) },
      creative: (r.creative ?? {}) as AdsCreative,
      totals,
      crm: crm.get(ext) ?? { ...EMPTY_CRM },
      recent: window(ext, win.recentFrom, today),
      earlier: window(ext, win.earlierFrom, win.earlierTo),
    }
  })
  const shown = inputs.filter((c) => c.totals.spend > 0 || c.effectiveStatus === 'ACTIVE')
  return {
    available: true,
    accounts,
    account: pickAccount(accounts, accountId),
    current,
    cards: sortCreatives(buildCreativeCards(shown), sort),
    hidden: inputs.length - shown.length,
  }
}

// ─── Leady (RK02) ───────────────────────────────────────────────────────────

export interface AdsLeadView extends AdsLeadRow {
  campaignName: string | null
  adsetName: string | null
  adName: string | null
}

export interface AdsCampaignOption {
  externalId: string
  name: string
}

export type AdsLeadsScreen =
  | { available: false }
  | {
      available: true
      accounts: AdsAccountRow[]
      account: AdsAccountRow | null
      current: AdsRange
      leads: AdsLeadView[]
      crm: AdsCrmCounts
      /** Leady hlášené Metou za období (vedle CRM, rozdíl je vidět). */
      metaLeads: number
      spend: number
      unassigned: AdsUnassignedLead[]
      /** Kampaně účtu pro ruční přiřazení: běžící první, pak podle názvu. */
      campaigns: AdsCampaignOption[]
    }

export async function loadAdsLeads(period: AdsPeriod, accountId: string | null, now: Date = new Date()): Promise<AdsLeadsScreen> {
  const { current } = adsRanges(period, now)
  const pick = chosen(accountId)
  let rows: AdminRow[][]
  try {
    rows = await adsBatch([
      accountsQuery(),
      crmLeadsQuery(pick, current),
      {
        text: `SELECT c.external_id, c.name, c.effective_status, c.removed_at FROM ads_campaigns c WHERE c.account_id = (${pick.text})`,
        params: [...pick.params],
      },
      {
        text: `SELECT s.external_id, s.name FROM ads_adsets s WHERE s.account_id = (${pick.text})`,
        params: [...pick.params],
      },
      {
        text: `SELECT a.external_id, a.name FROM ads_ads a WHERE a.account_id = (${pick.text})`,
        params: [...pick.params],
      },
      {
        text: `SELECT coalesce(sum(leads), 0) AS leads, coalesce(sum(spend), 0) AS spend FROM ads_insights_daily
               WHERE account_id = (${pick.text}) AND level = 'campaign' AND day BETWEEN $2::date AND $3::date`,
        params: [...pick.params, current.from, current.to],
      },
      unassignedQuery(current),
    ], [1, 6])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const names = (rs: AdminRow[]) => new Map(rs.map((r) => [String(r.external_id), String(r.name)]))
  const campaignNames = names(rows[2])
  const adsetNames = names(rows[3])
  const adNames = names(rows[4])
  const leads = mapLeadRows(rows[1]).map((l) => ({
    ...l,
    campaignName: l.campaignExt ? (campaignNames.get(l.campaignExt) ?? null) : null,
    adsetName: l.adsetExt ? (adsetNames.get(l.adsetExt) ?? null) : null,
    adName: l.adExt ? (adNames.get(l.adExt) ?? null) : null,
  }))
  const campaigns = rows[2]
    .filter((r) => r.removed_at === null || r.removed_at === undefined)
    .map((r) => ({ externalId: String(r.external_id), name: String(r.name), running: r.effective_status === 'ACTIVE' }))
    .sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name, 'cs'))
    .map(({ externalId, name }) => ({ externalId, name }))
  return {
    available: true,
    accounts,
    account: pickAccount(accounts, accountId),
    current,
    leads,
    crm: crmTotals(leads),
    metaLeads: num(rows[5][0]?.leads),
    spend: num(rows[5][0]?.spend),
    unassigned: mapUnassigned(rows[6]),
    campaigns,
  }
}
