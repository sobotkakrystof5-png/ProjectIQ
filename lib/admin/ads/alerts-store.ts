import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { addDays, pragueToday } from '@/lib/ws/time'
import { alertKey, evaluateAlerts, type AlertAd, type AlertCampaign, type AlertLead } from './alerts'
import { crmLeadsQuery, FAMILY, mapLeadRows } from './crm'
import { adsBatch, fatigueWindows, mapRow } from './load'
import { bumpReviewQuery, dueChangeRowsQuery, dueChangesQuery, evaluateDue, mapDueChanges } from './journal-store'
import { parseAdsSettings, type AdsSettings } from './settings'

/**
 * Ukládání upozornění (R-205, plán oddíl 7). Po každé úspěšné synchronizaci
 * `refreshAdsAlerts` spočítá, co platí, a jedním zápisem:
 * - přidá nová upozornění (stejné otevřené nebo do 7 dní skryté se neopakuje),
 * - u otevřených obnoví čísla,
 * - otevřená, která přestala platit, vyřeší (i chybu synchronizace),
 * - posune termín vyhodnocení u změn, kde zatím nejsou data.
 * Chyba tady synchronizaci nikdy neshodí (volá se v try/catch).
 */

export const settingsQuery = (): AdminQuery => q`SELECT to_jsonb(s) -> 'ads_settings' AS v FROM admin_settings s LIMIT 1`

export const readAdsSettings = (rows: readonly AdminRow[]): AdsSettings => parseAdsSettings(rows[0]?.v ?? null)

/** Leady z reklam za posledních 14 dní, starší 24 h, na které nikdo nereagoval. */
export function leadsWithoutResponseQuery(pick: { text: string; params: readonly unknown[] }, now: Date): AdminQuery {
  return {
    text: `
      WITH att AS (
        SELECT a.id, a.captured_at, a.campaign_ext, a.client_lead_id, a.web_lead_id,
               coalesce(ct.merged_into, ct.id) AS root
        FROM ads_attributions a
        LEFT JOIN client_leads cl ON cl.id = a.client_lead_id
        LEFT JOIN projects wp ON wp.id = a.web_lead_id
        LEFT JOIN contacts ct ON ct.id = coalesce(a.contact_id, cl.contact_id, wp.contact_id)
        WHERE a.account_id = (${pick.text})
          AND a.captured_at >= $2::timestamptz - interval '14 days'
          AND a.captured_at <= $2::timestamptz - interval '24 hours'
      ),
      l AS (
        SELECT DISTINCT ON (coalesce(root::text, id::text)) *
        FROM att ORDER BY coalesce(root::text, id::text), captured_at DESC
      )
      SELECT l.id::text AS attribution_id, l.captured_at,
             (l.captured_at AT TIME ZONE 'Europe/Prague')::date::text AS captured_day, l.campaign_ext,
             coalesce(c.company, c.display_name) AS name
      FROM l LEFT JOIN contacts c ON c.id = l.root
      WHERE NOT EXISTS (
              SELECT 1 FROM lead_notes n JOIN client_leads cn ON cn.id = n.lead_id
              WHERE (cn.contact_id IN ${FAMILY} OR cn.id = l.client_lead_id) AND n.created_at >= l.captured_at)
        AND NOT EXISTS (
              SELECT 1 FROM calendar_events e
              WHERE e.created_at >= l.captured_at - interval '1 hour'
                AND coalesce(e.event_type, 'manual') <> 'block'
                AND (e.contact_id IN ${FAMILY}
                     OR (l.client_lead_id IS NOT NULL AND e.lead_id = l.client_lead_id)
                     OR (l.web_lead_id IS NOT NULL AND e.project_id = l.web_lead_id)))
        AND NOT EXISTS (
              SELECT 1 FROM projects p
              WHERE (p.contact_id IN ${FAMILY} OR p.id = l.web_lead_id)
                AND NOT coalesce(p.lead_pending, false)
                AND coalesce(p.project_type, 'client') <> 'personal'
                AND p.created_at >= l.captured_at - interval '1 hour')
        AND NOT EXISTS (
              SELECT 1 FROM client_leads cs
              WHERE (cs.contact_id IN ${FAMILY} OR cs.id = l.client_lead_id)
                AND coalesce(cs.lead_status, 'cold') <> 'cold'
                AND cs.updated_at >= l.captured_at)
      ORDER BY l.captured_at`,
    params: [...pick.params, now.toISOString()],
  }
}

export function mapLeadsWithoutResponse(rows: readonly AdminRow[]): AlertLead[] {
  return rows.map((r) => ({
    attributionId: String(r.attribution_id),
    capturedAt: r.captured_at instanceof Date ? r.captured_at.toISOString() : String(r.captured_at),
    capturedDay: String(r.captured_day),
    name: r.name === null || r.name === undefined ? null : String(r.name),
    campaignExt: r.campaign_ext === null || r.campaign_ext === undefined ? null : String(r.campaign_ext),
  }))
}

const countBy = (leads: ReadonlyArray<{ campaignExt: string | null; capturedDay: string }>, from: string): Map<string, number> => {
  const out = new Map<string, number>()
  for (const l of leads) {
    if (!l.campaignExt || l.capturedDay < from) continue
    out.set(l.campaignExt, (out.get(l.campaignExt) ?? 0) + 1)
  }
  return out
}

export async function refreshAdsAlerts(accountId: string, now: Date = new Date()): Promise<{ open: number }> {
  const today = pragueToday(now)
  const monthStart = `${today.slice(0, 8)}01`
  const twoWeeks = addDays(today, -13)
  const rowsFrom = monthStart < twoWeeks ? monthStart : twoWeeks
  const win = fatigueWindows(today)
  const pick = { text: 'SELECT $1::uuid', params: [accountId] as const }

  const rows = await adsBatch(
    [
      settingsQuery(),
      q`SELECT external_id, name, effective_status, objective, removed_at IS NOT NULL AS removed,
               (start_at AT TIME ZONE 'Europe/Prague')::date::text AS start_day
        FROM ads_campaigns WHERE account_id = ${accountId}::uuid`,
      q`SELECT a.external_id, a.name, a.effective_status, a.removed_at IS NOT NULL AS removed,
               coalesce(sum(i.impressions) FILTER (WHERE i.day >= ${win.recentFrom}::date), 0) AS r_impr,
               coalesce(sum(i.link_clicks) FILTER (WHERE i.day >= ${win.recentFrom}::date), 0) AS r_clicks,
               coalesce(sum(i.impressions) FILTER (WHERE i.day <= ${win.earlierTo}::date), 0) AS e_impr,
               coalesce(sum(i.link_clicks) FILTER (WHERE i.day <= ${win.earlierTo}::date), 0) AS e_clicks
        FROM ads_ads a
        LEFT JOIN ads_insights_daily i ON i.account_id = a.account_id AND i.level = 'ad' AND i.external_id = a.external_id
         AND i.day BETWEEN ${win.earlierFrom}::date AND ${today}::date
        WHERE a.account_id = ${accountId}::uuid
        GROUP BY a.external_id, a.name, a.effective_status, a.removed_at`,
      q`SELECT level, external_id, day::text AS day, spend, impressions, clicks, link_clicks, results, result_type, leads
        FROM ads_insights_daily
        WHERE account_id = ${accountId}::uuid AND level = 'campaign' AND day BETWEEN ${rowsFrom}::date AND ${today}::date`,
      crmLeadsQuery(pick, { from: twoWeeks, to: today }),
      leadsWithoutResponseQuery(pick, now),
      dueChangesQuery(pick, today),
      dueChangeRowsQuery(pick, today),
    ],
    [0, 4, 5],
  )

  const settings = readAdsSettings(rows[0])
  const campaigns: AlertCampaign[] = rows[1].map((r) => ({
    externalId: String(r.external_id),
    name: String(r.name),
    effectiveStatus: r.effective_status === null ? null : String(r.effective_status),
    objective: r.objective === null ? null : String(r.objective),
    startDay: r.start_day === null || r.start_day === undefined ? null : String(r.start_day),
    removed: r.removed === true,
  }))
  const ads: AlertAd[] = rows[2].map((r) => ({
    externalId: String(r.external_id),
    name: String(r.name),
    effectiveStatus: r.effective_status === null ? null : String(r.effective_status),
    removed: r.removed === true,
    recent: { impressions: Number(r.r_impr), linkClicks: Number(r.r_clicks) },
    earlier: { impressions: Number(r.e_impr), linkClicks: Number(r.e_clicks) },
  }))
  const crmLeads = mapLeadRows(rows[4])
  const candidates = evaluateAlerts({
    today,
    settings,
    campaigns,
    ads,
    campaignRows: rows[3].map(mapRow),
    crmLeads3: countBy(crmLeads, addDays(today, -2)),
    crmLeads14: countBy(crmLeads, twoWeeks),
    leadsWithoutResponse: mapLeadsWithoutResponse(rows[5]),
  })

  const due = mapDueChanges(rows[6])
  const states = evaluateDue(due, rows[7], today)
  const bumps: Array<{ id: string; due: string }> = []
  for (const [id, s] of states) if (s.state === 'waiting') bumps.push({ id, due: s.next })

  const json = JSON.stringify(candidates.map((c) => ({ rule: c.rule, level: c.level, external_id: c.externalId, day: c.day, detail: c.detail })))
  const keys = candidates.map(alertKey)
  const writes: AdminQuery[] = [
    q`UPDATE ads_alerts a SET detail = x.detail
      FROM jsonb_to_recordset(${json}::jsonb) AS x(rule text, level text, external_id text, day date, detail jsonb)
      WHERE a.account_id = ${accountId}::uuid AND a.status = 'open'
        AND a.rule = x.rule AND a.level = x.level AND a.external_id = x.external_id`,
    q`INSERT INTO ads_alerts (account_id, rule, level, external_id, day, detail)
      SELECT ${accountId}::uuid, x.rule, x.level, x.external_id, x.day, x.detail
      FROM jsonb_to_recordset(${json}::jsonb) AS x(rule text, level text, external_id text, day date, detail jsonb)
      WHERE NOT EXISTS (
        SELECT 1 FROM ads_alerts a
        WHERE a.account_id = ${accountId}::uuid AND a.rule = x.rule AND a.level = x.level AND a.external_id = x.external_id
          AND (a.status = 'open' OR (a.status = 'dismissed' AND a.day > x.day - 7)))
      ON CONFLICT (account_id, rule, level, external_id, day) DO UPDATE
        SET status = 'open', resolved_at = NULL, detail = EXCLUDED.detail
        WHERE ads_alerts.status = 'resolved'`,
    q`UPDATE ads_alerts SET status = 'resolved', resolved_at = now()
      WHERE account_id = ${accountId}::uuid AND status = 'open'
        AND NOT ((rule || '|' || level || '|' || external_id) = ANY(${keys}::text[]))`,
  ]
  const bump = bumpReviewQuery(accountId, bumps)
  if (bump) writes.push(bump)
  writes.push(q`SELECT count(*)::int AS n FROM ads_alerts WHERE account_id = ${accountId}::uuid AND status = 'open'`)
  const result = await adminDb.batch(writes)
  return { open: Number((result[result.length - 1][0] as { n: number } | undefined)?.n ?? 0) }
}

/** Synchronizace selhala: upozornění k účtu (jen když účet už existuje). */
export async function recordAdsSyncFailure(provider: string, accountExternalId: string, message: string, now: Date = new Date()): Promise<void> {
  const today = pragueToday(now)
  await adminDb`
    INSERT INTO ads_alerts (account_id, rule, level, external_id, day, detail)
    SELECT a.id, 'sync', 'account', '', ${today}::date, jsonb_build_object('error', ${message.slice(0, 400)}::text)
    FROM ads_accounts a
    WHERE a.provider = ${provider} AND a.external_id = ${accountExternalId}
      AND NOT coalesce((SELECT (s.ads_settings -> 'disabledAlerts') ? 'sync' FROM admin_settings s LIMIT 1), false)
      AND NOT EXISTS (
        SELECT 1 FROM ads_alerts x
        WHERE x.account_id = a.id AND x.rule = 'sync' AND x.level = 'account' AND x.external_id = ''
          AND (x.status = 'open' OR (x.status = 'dismissed' AND x.day > ${today}::date - 7)))
    ON CONFLICT (account_id, rule, level, external_id, day) DO NOTHING`
}
