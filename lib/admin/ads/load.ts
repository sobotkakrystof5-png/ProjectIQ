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

/**
 * Načítání obrazovek Reklam (R-205). Každá obrazovka jedním požadavkem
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

function mapAccount(r: AdminRow): AdsAccountRow {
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

function mapRow(r: AdminRow): AdsDailyRow {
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

const accountsQuery = (): AdminQuery =>
  q`SELECT id::text, external_id, name, currency, owner, is_demo, last_synced_at, sync_error
    FROM ads_accounts WHERE active ORDER BY is_demo, created_at`

/** Vybraný účet jako poddotaz: zvolené id, jinak první vlastní, ukázkový až nakonec. */
const chosen = (accountId: string | null): AdminQuery => ({
  // Jediný parametr ($1), aby na něj dotazy mohly navázat svými $2, $3.
  text: `SELECT id FROM ads_accounts WHERE active AND id = coalesce($1::uuid, id) ORDER BY is_demo, created_at LIMIT 1`,
  params: [accountId],
})

function pickAccount(accounts: AdsAccountRow[], accountId: string | null): AdsAccountRow | null {
  return (accountId ? accounts.find((a) => a.id === accountId) : null) ?? accounts[0] ?? null
}

const ROW_COLUMNS = 'level, external_id, day::text AS day, spend, impressions, clicks, link_clicks, results, result_type, leads'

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
    rows = await adminDb.batch([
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
    ])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const account = pickAccount(accounts, accountId)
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
    funnel: funnel(totals),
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
    rows = await adminDb.batch([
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
    ])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const dailyRows = rows[4].map(mapRow)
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
  totals: AdsTotals
  previousTotals: AdsTotals
  derived: AdsDerived
  previousDerived: AdsDerived
  series: AdsDaySeries[]
  children: AdsEntityChild[]
  current: AdsRange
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
                 c.bid_strategy, c.daily_budget, c.lifetime_budget, c.start_at, c.stop_at, NULL::jsonb AS targeting, NULL::jsonb AS creative,
                 NULL AS campaign_ext, NULL AS campaign_name, NULL AS adset_ext, NULL AS adset_name
          FROM ads_campaigns c WHERE c.account_id = ${accountId}::uuid AND c.external_id = ${externalId}`
      : level === 'adset'
        ? q`SELECT s.external_id, s.name, s.status, s.effective_status, s.removed_at, c.objective, s.optimization_goal,
                   c.bid_strategy, s.daily_budget, s.lifetime_budget, s.start_at, s.stop_at, s.targeting, NULL::jsonb AS creative,
                   c.external_id AS campaign_ext, c.name AS campaign_name, NULL AS adset_ext, NULL AS adset_name
            FROM ads_adsets s JOIN ads_campaigns c ON c.id = s.campaign_id
            WHERE s.account_id = ${accountId}::uuid AND s.external_id = ${externalId}`
        : q`SELECT a.external_id, a.name, a.status, a.effective_status, a.removed_at, c.objective, s.optimization_goal,
                   c.bid_strategy, NULL AS daily_budget, NULL AS lifetime_budget, NULL AS start_at, NULL AS stop_at, s.targeting, a.creative,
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
    rows = await adminDb.batch([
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
    ])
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
    totals,
    previousTotals,
    derived: derive(totals),
    previousDerived: derive(previousTotals),
    series,
    children,
    current,
  }
}
