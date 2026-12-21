import 'server-only'
import { q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { pragueToday } from '@/lib/ws/time'
import { isAlertRule, type AdsAlertRule, type AdsSettings } from './settings'
import type { AdsAlertLevel } from './alerts'
import { ADS_STALE_HOURS } from './alerts-count'
import { readAdsSettings, settingsQuery } from './alerts-store'
import { JOURNAL_SELECT, mapJournalEntry, type AdsJournalEntry } from './journal-entry'
import { dueChangeRowsQuery, dueChangesQuery, evaluateDue, mapDueChanges } from './journal-store'
import { reportsDueQuery } from './client-reports'
import { accountsQuery, adsBatch, chosen, mapAccount, pickAccount, type AdsAccountRow } from './load'
import type { AdsLevel } from './model'
import type { ReviewState } from './review'

/**
 * Načítání Deníku, upozornění, Nastavení a karty na Dnes (R-205, RK03).
 * Každá obrazovka jedním požadavkem (R-092); bez migrace 188 `available: false`.
 */


// ─── Upozornění ─────────────────────────────────────────────────────────────

export interface AdsAlertView {
  id: string
  rule: AdsAlertRule
  level: AdsAlertLevel
  externalId: string
  day: string
  detail: Record<string, unknown>
  /** Upozornění, které se neukládá (stará synchronizace): nejde skrýt. */
  virtual: boolean
}

/** Pořadí podle toho, co pálí nejvíc. */
const RULE_ORDER: AdsAlertRule[] = ['sync', 'disapproved', 'lead_no_response', 'budget_100', 'spend_no_result', 'expensive_lead', 'no_spend', 'budget_90', 'fatigue']

export const sortAlerts = <T extends { rule: AdsAlertRule; day: string }>(alerts: T[]): T[] =>
  [...alerts].sort((a, b) => RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule) || (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))

/** Jméno u leadu se čte z kontaktu teď, v upozornění se neukládá (GDPR výmaz). */
const LEAD_NAME = `CASE WHEN al.level = 'lead' THEN (
    SELECT coalesce(c.company, c.display_name) FROM ads_attributions a
    LEFT JOIN client_leads cl ON cl.id = a.client_lead_id
    LEFT JOIN projects wp ON wp.id = a.web_lead_id
    LEFT JOIN contacts c ON c.id = coalesce(a.contact_id, cl.contact_id, wp.contact_id)
    WHERE a.id::text = al.external_id) END AS lead_name`

const withLeadName = (r: AdminRow): Record<string, unknown> => {
  const detail = (r.detail ?? {}) as Record<string, unknown>
  return r.lead_name ? { ...detail, name: String(r.lead_name) } : detail
}

const openAlertsQuery = (pick: { text: string; params: readonly unknown[] }): AdminQuery => ({
  text: `SELECT al.id::text, al.rule, al.level, al.external_id, al.day::text AS day, al.detail, ${LEAD_NAME} FROM ads_alerts al
         WHERE al.account_id = (${pick.text}) AND al.status = 'open' ORDER BY al.created_at DESC LIMIT 50`,
  params: [...pick.params],
})

function mapAlerts(rows: readonly AdminRow[], account: AdsAccountRow | null, now: Date, syncOff: boolean): AdsAlertView[] {
  const out: AdsAlertView[] = rows
    .filter((r) => isAlertRule(r.rule))
    .map((r) => ({
      id: String(r.id),
      rule: r.rule as AdsAlertRule,
      level: r.level as AdsAlertLevel,
      externalId: String(r.external_id ?? ''),
      day: String(r.day),
      detail: withLeadName(r),
      virtual: false,
    }))
  if (!syncOff && account && !account.isDemo && account.lastSyncedAt && !out.some((a) => a.rule === 'sync')) {
    const hours = (now.getTime() - Date.parse(account.lastSyncedAt)) / 3_600_000
    if (hours > ADS_STALE_HOURS) {
      out.push({ id: `stale:${account.id}`, rule: 'sync', level: 'account', externalId: '', day: pragueToday(now), detail: { stale: true, at: account.lastSyncedAt }, virtual: true })
    }
  }
  return sortAlerts(out)
}

/** Otevřená upozornění vybraného účtu (karta na Přehledu). */
export async function loadAdsAlerts(accountId: string | null, now: Date = new Date()): Promise<AdsAlertView[]> {
  const pick = chosen(accountId)
  try {
    const [accounts, alerts, settings] = await adsBatch([accountsQuery(), openAlertsQuery(pick), settingsQuery()], [])
    const syncOff = readAdsSettings(settings).disabledAlerts.includes('sync')
    return mapAlerts(alerts, pickAccount(accounts.map(mapAccount), accountId), now, syncOff)
  } catch (err) {
    if (isMissingSchema(err)) return []
    throw err
  }
}

// ─── Deník ──────────────────────────────────────────────────────────────────

export interface AdsJournalItemOption {
  level: AdsLevel
  externalId: string
  name: string
  /** Název kampaně u sady a reklamy (pro výběr v ručním záznamu). */
  campaignName: string | null
}

export interface AdsLearning {
  id: string
  text: string
  evidence: string | null
  confidence: 'once' | 'repeated'
  active: boolean
  createdAt: string
}

export type AdsJournalScreen =
  | { available: false }
  | {
      available: true
      accounts: AdsAccountRow[]
      account: AdsAccountRow | null
      today: string
      entries: Array<AdsJournalEntry & { review: ReviewState | null }>
      learnings: AdsLearning[]
      items: AdsJournalItemOption[]
    }

export async function loadAdsJournal(accountId: string | null, now: Date = new Date()): Promise<AdsJournalScreen> {
  const today = pragueToday(now)
  const pick = chosen(accountId)
  let rows: AdminRow[][]
  try {
    rows = await adsBatch(
      [
        accountsQuery(),
        { text: `${JOURNAL_SELECT} WHERE ch.account_id = (${pick.text}) ORDER BY ch.detected_at DESC LIMIT 150`, params: [...pick.params] },
        dueChangesQuery(pick, today),
        dueChangeRowsQuery(pick, today),
        {
          text: `SELECT id::text, text, evidence, confidence, active, created_at FROM ads_learnings
                 WHERE account_id = (${pick.text}) OR account_id IS NULL
                 ORDER BY active DESC, confidence = 'repeated' DESC, created_at DESC LIMIT 200`,
          params: [...pick.params],
        },
        {
          text: `SELECT 'campaign' AS level, c.external_id, c.name, NULL AS campaign_name, 0 AS ord
                 FROM ads_campaigns c WHERE c.account_id = (${pick.text}) AND c.removed_at IS NULL
                 UNION ALL
                 SELECT 'adset', s.external_id, s.name, c.name, 1 FROM ads_adsets s JOIN ads_campaigns c ON c.id = s.campaign_id
                 WHERE s.account_id = (${pick.text}) AND s.removed_at IS NULL
                 UNION ALL
                 SELECT 'ad', a.external_id, a.name, c.name, 2 FROM ads_ads a JOIN ads_adsets s ON s.id = a.adset_id JOIN ads_campaigns c ON c.id = s.campaign_id
                 WHERE a.account_id = (${pick.text}) AND a.removed_at IS NULL
                 ORDER BY ord, campaign_name NULLS FIRST, name`,
          params: [...pick.params],
        },
      ],
      [],
    )
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const states = evaluateDue(mapDueChanges(rows[2]), rows[3], today)
  return {
    available: true,
    accounts,
    account: pickAccount(accounts, accountId),
    today,
    entries: rows[1].map((r) => {
      const e = mapJournalEntry(r)
      return { ...e, review: e.outcome === null ? (states.get(e.id) ?? null) : null }
    }),
    learnings: rows[4].map((r) => ({
      id: String(r.id),
      text: String(r.text),
      evidence: r.evidence === null || r.evidence === undefined ? null : String(r.evidence),
      confidence: r.confidence === 'repeated' ? 'repeated' : 'once',
      active: r.active === true,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    })),
    items: rows[5].map((r) => ({
      level: r.level as AdsLevel,
      externalId: String(r.external_id),
      name: String(r.name),
      campaignName: r.campaign_name === null || r.campaign_name === undefined ? null : String(r.campaign_name),
    })),
  }
}

// ─── Nastavení ──────────────────────────────────────────────────────────────

export type AdsSettingsScreen =
  | { available: false }
  | { available: true; accounts: AdsAccountRow[]; account: AdsAccountRow | null; settings: AdsSettings }

export async function loadAdsSettingsScreen(accountId: string | null): Promise<AdsSettingsScreen> {
  try {
    const [accounts, settings] = await adsBatch([accountsQuery(), settingsQuery()], [])
    const list = accounts.map(mapAccount)
    return { available: true, accounts: list, account: pickAccount(list, accountId), settings: readAdsSettings(settings) }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

// ─── Karta na Dnes ──────────────────────────────────────────────────────────

export interface AdsTodayData {
  alerts: Array<AdsAlertView & { currency: string }>
  alertCount: number
  withoutWhy: number
  reviewsDue: number
  recommendations: number
  /** Klientské účty s útratou v minulém měsíci bez zveřejněné zprávy (RK07). */
  clientReports: number
}

/** Data karty na Dnes; `null`, když není co řešit (karta se pak nekreslí). */
export async function loadAdsToday(now: Date = new Date()): Promise<AdsTodayData | null> {
  const today = pragueToday(now)
  let rows: AdminRow[][]
  try {
    rows = await adsBatch(
      [
        {
          text: `SELECT al.id::text, al.rule, al.level, al.external_id, al.day::text AS day, al.detail, a.currency, ${LEAD_NAME}
          FROM ads_alerts al JOIN ads_accounts a ON a.id = al.account_id
          WHERE a.active AND al.status = 'open' ORDER BY al.created_at DESC LIMIT 50`,
          params: [],
        },
        q`SELECT a.id::text, a.currency, a.last_synced_at FROM ads_accounts a
          WHERE a.active AND NOT a.is_demo AND a.last_synced_at IS NOT NULL
            AND a.last_synced_at < now() - make_interval(hours => ${ADS_STALE_HOURS})
            AND NOT EXISTS (SELECT 1 FROM ads_alerts al WHERE al.account_id = a.id AND al.rule = 'sync' AND al.status = 'open')
            AND NOT coalesce((SELECT (s.ads_settings -> 'disabledAlerts') ? 'sync' FROM admin_settings s LIMIT 1), false)`,
        q`SELECT
            (SELECT count(*)::int FROM ads_changes ch JOIN ads_accounts a ON a.id = ch.account_id
             WHERE a.active AND ch.source = 'sync' AND ch.why IS NULL AND ch.outcome IS NULL
               AND ch.detected_at > now() - interval '14 days') AS without_why,
            (SELECT count(*)::int FROM ads_changes ch JOIN ads_accounts a ON a.id = ch.account_id
             WHERE a.active AND ch.outcome IS NULL AND ch.review_due IS NOT NULL AND ch.review_due <= ${today}::date) AS reviews_due,
            (SELECT count(*)::int FROM ads_recommendations r JOIN ads_reviews v ON v.id = r.review_id
             JOIN ads_accounts a ON a.id = v.account_id WHERE a.active AND r.status = 'open') AS recommendations`,
        // Zprávy pro klienty (RK07, migrace 189); bez migrace se vypne jen tenhle dotaz.
        reportsDueQuery(now),
      ],
      [3],
    )
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
  const stored = rows[0]
    .filter((r) => isAlertRule(r.rule))
    .map((r) => ({
      id: String(r.id),
      rule: r.rule as AdsAlertRule,
      level: r.level as AdsAlertLevel,
      externalId: String(r.external_id ?? ''),
      day: String(r.day),
      detail: withLeadName(r),
      virtual: false,
      currency: String(r.currency),
    }))
  const stale = rows[1].map((r) => ({
    id: `stale:${String(r.id)}`,
    rule: 'sync' as const,
    level: 'account' as const,
    externalId: '',
    day: today,
    detail: { stale: true, at: r.last_synced_at instanceof Date ? r.last_synced_at.toISOString() : String(r.last_synced_at) },
    virtual: true,
    currency: String(r.currency),
  }))
  const alerts = sortAlerts([...stored, ...stale])
  const c = (rows[2][0] ?? {}) as { without_why?: number; reviews_due?: number; recommendations?: number }
  const data: AdsTodayData = {
    alerts: alerts.slice(0, 3),
    alertCount: alerts.length,
    withoutWhy: Number(c.without_why ?? 0),
    reviewsDue: Number(c.reviews_due ?? 0),
    recommendations: Number(c.recommendations ?? 0),
    clientReports: Number(rows[3]?.[0]?.n ?? 0),
  }
  return data.alertCount + data.withoutWhy + data.reviewsDue + data.recommendations + data.clientReports > 0 ? data : null
}
