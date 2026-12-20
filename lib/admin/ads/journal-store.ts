import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { addDays, pragueToday } from '@/lib/ws/time'
import { diffStructure, REVIEW_AFTER_DAYS, REVIEWABLE_KINDS, type JournalChange, type JournalItem } from './journal'
import type { AdsLevel } from './model'
import type { AdsDailyRow } from './metrics'
import { evaluateChange, type ReviewState } from './review'
import { mapRow } from './load'
import type { SourceStructure } from './source'

/**
 * Deník změn v databázi (R-205, plán oddíl 9). Synchronizace si před zápisem
 * přečte uložený stav účtu (`journalSnapshotQuery`), porovná ho se zdrojem
 * a do stejné transakce jako zápis čísel přidá `journalInsertQuery`. Změna
 * u položky, ke které je přijaté doporučení, se k němu připojí a doporučení
 * se označí jako hotové.
 */

/** Uložený stav kampaní, sad a reklam účtu ve tvaru pro porovnání. */
export function journalSnapshotQuery(provider: string, accountExternalId: string): AdminQuery {
  return q`
    WITH acc AS (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId})
    SELECT 'campaign' AS level, c.external_id, NULL::text AS parent, c.removed_at IS NOT NULL AS removed,
           jsonb_build_object('status', c.status, 'daily_budget', c.daily_budget, 'lifetime_budget', c.lifetime_budget,
                              'bid_strategy', c.bid_strategy, 'objective', c.objective, 'stop_at', c.stop_at) AS fields
    FROM ads_campaigns c WHERE c.account_id = (SELECT id FROM acc)
    UNION ALL
    SELECT 'adset', s.external_id, 'campaign:' || c.external_id, s.removed_at IS NOT NULL,
           jsonb_build_object('status', s.status, 'daily_budget', s.daily_budget, 'lifetime_budget', s.lifetime_budget,
                              'optimization_goal', s.optimization_goal, 'targeting', s.targeting, 'stop_at', s.stop_at)
    FROM ads_adsets s JOIN ads_campaigns c ON c.id = s.campaign_id WHERE s.account_id = (SELECT id FROM acc)
    UNION ALL
    SELECT 'ad', a.external_id, 'adset:' || s.external_id, a.removed_at IS NOT NULL,
           jsonb_build_object('status', a.status, 'creative', a.creative)
    FROM ads_ads a JOIN ads_adsets s ON s.id = a.adset_id WHERE a.account_id = (SELECT id FROM acc)`
}

export function mapSnapshot(rows: readonly AdminRow[]): JournalItem[] {
  return rows.map((r) => ({
    level: r.level as AdsLevel,
    externalId: String(r.external_id),
    parent: r.parent === null || r.parent === undefined ? null : String(r.parent),
    hash: null,
    removed: r.removed === true,
    fields: (r.fields ?? {}) as Record<string, unknown>,
  }))
}

/** Nový stav ze zdroje. Pole odpovídají tomu, co ukládá synchronizace. */
export function sourceJournalItems(structure: SourceStructure): JournalItem[] {
  return [
    ...structure.campaigns.map((c) => ({
      level: 'campaign' as const,
      externalId: c.externalId,
      parent: null,
      hash: null,
      removed: false,
      fields: {
        status: c.status,
        daily_budget: c.dailyBudget,
        lifetime_budget: c.lifetimeBudget,
        bid_strategy: c.bidStrategy,
        objective: c.objective,
        stop_at: c.stopAt,
      },
    })),
    ...structure.adsets.map((s) => ({
      level: 'adset' as const,
      externalId: s.externalId,
      parent: `campaign:${s.campaignExternalId}`,
      hash: null,
      removed: false,
      fields: {
        status: s.status,
        daily_budget: s.dailyBudget,
        lifetime_budget: s.lifetimeBudget,
        optimization_goal: s.optimizationGoal,
        targeting: s.targeting ?? {},
        stop_at: s.stopAt,
      },
    })),
    ...structure.ads.map((a) => ({
      level: 'ad' as const,
      externalId: a.externalId,
      parent: `adset:${a.adsetExternalId}`,
      hash: null,
      removed: false,
      fields: { status: a.status, creative: a.creative ?? {} },
    })),
  ]
}

/** Změny pro deník; chyba čtení deník jen přeskočí, synchronizaci nezastaví. */
export function journalChanges(snapshot: readonly AdminRow[], structure: SourceStructure): JournalChange[] {
  return diffStructure(mapSnapshot(snapshot), sourceJournalItems(structure))
}

/**
 * Zápis změn do deníku. Patří do stejné dávky jako zápis synchronizace,
 * takže změna se uloží, jen když se uloží i čísla.
 */
export function journalInsertQuery(provider: string, accountExternalId: string, changes: readonly JournalChange[], now: Date): AdminQuery {
  const json = JSON.stringify(
    changes.map((c) => ({
      level: c.level,
      external_id: c.externalId,
      kind: c.kind,
      before: c.before,
      after: c.after,
      reviewable: REVIEWABLE_KINDS.has(c.kind),
    })),
  )
  const due = addDays(pragueToday(now), REVIEW_AFTER_DAYS)
  return q`
    WITH acc AS (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId}),
    ins AS (
      INSERT INTO ads_changes (account_id, level, external_id, kind, before, after, source, detected_at, review_due, recommendation_id)
      SELECT acc.id, x.level, x.external_id, x.kind, x.before, x.after, 'sync', ${now.toISOString()}::timestamptz,
             CASE WHEN x.reviewable THEN ${due}::date END,
             (SELECT r.id FROM ads_recommendations r JOIN ads_reviews v ON v.id = r.review_id
              WHERE v.account_id = acc.id AND r.status = 'accepted' AND r.target_level = x.level AND r.target_ext = x.external_id
              ORDER BY r.decided_at DESC NULLS LAST LIMIT 1)
      FROM jsonb_to_recordset(${json}::jsonb) AS x(level text, external_id text, kind text, before jsonb, after jsonb, reviewable boolean)
      CROSS JOIN acc
      RETURNING recommendation_id
    )
    UPDATE ads_recommendations SET status = 'done'
    WHERE id IN (SELECT recommendation_id FROM ins WHERE recommendation_id IS NOT NULL)`
}

// ─── Vyhodnocení po 7 dnech ──────────────────────────────────────────────────

type Pick = { text: string; params: readonly unknown[] }

/** Změny čekající na vyhodnocení (termín nastal, výsledek zatím nikdo nepotvrdil). */
export function dueChangesQuery(pick: Pick, today: string, limit = 100): AdminQuery {
  return {
    text: `SELECT id::text, level, coalesce(external_id, '') AS external_id,
                  (detected_at AT TIME ZONE 'Europe/Prague')::date::text AS detected_day, review_due::text AS review_due
           FROM ads_changes
           WHERE account_id = (${pick.text}) AND outcome IS NULL AND review_due IS NOT NULL AND review_due <= $2::date
           ORDER BY review_due, detected_at LIMIT $3::int`,
    params: [...pick.params, today, Math.max(1, Math.min(500, Math.trunc(limit)))],
  }
}

/** Denní čísla k těm změnám: položka sama, u celého účtu kampaně. Okno −7 až +28 dní. */
export function dueChangeRowsQuery(pick: Pick, today: string): AdminQuery {
  return {
    text: `SELECT ch.id::text AS change_id, i.level, i.external_id, i.day::text AS day, i.spend, i.impressions, i.clicks, i.link_clicks, i.results, i.result_type, i.leads
           FROM ads_changes ch
           JOIN ads_insights_daily i ON i.account_id = ch.account_id
            AND ((ch.level = 'account' AND i.level = 'campaign') OR (i.level = ch.level AND i.external_id = ch.external_id))
            AND i.day BETWEEN (ch.detected_at AT TIME ZONE 'Europe/Prague')::date - 7
                          AND (ch.detected_at AT TIME ZONE 'Europe/Prague')::date + 28
           WHERE ch.account_id = (${pick.text}) AND ch.outcome IS NULL AND ch.review_due IS NOT NULL AND ch.review_due <= $2::date`,
    params: [...pick.params, today],
  }
}

export interface DueChange {
  id: string
  level: string
  externalId: string
  detectedDay: string
  reviewDue: string
}

export function mapDueChanges(rows: readonly AdminRow[]): DueChange[] {
  return rows.map((r) => ({
    id: String(r.id),
    level: String(r.level),
    externalId: String(r.external_id ?? ''),
    detectedDay: String(r.detected_day),
    reviewDue: String(r.review_due),
  }))
}

/** Stav vyhodnocení každé čekající změny podle čísel. */
export function evaluateDue(changes: readonly DueChange[], rows: readonly AdminRow[], today: string): Map<string, ReviewState> {
  const byChange = new Map<string, AdsDailyRow[]>()
  for (const r of rows) {
    const id = String(r.change_id)
    const list = byChange.get(id) ?? []
    list.push(mapRow(r))
    byChange.set(id, list)
  }
  const out = new Map<string, ReviewState>()
  for (const c of changes) {
    out.set(c.id, evaluateChange({ detectedDay: c.detectedDay, reviewDue: c.reviewDue, today, rows: byChange.get(c.id) ?? [] }))
  }
  return out
}

/** Posun termínu u změn, kde zatím nejsou data na závěr (jinak by visely v Dnes). */
export function bumpReviewQuery(accountId: string, bumps: ReadonlyArray<{ id: string; due: string }>): AdminQuery | null {
  if (bumps.length === 0) return null
  return q`UPDATE ads_changes c SET review_due = x.due
           FROM jsonb_to_recordset(${JSON.stringify(bumps)}::jsonb) AS x(id uuid, due date)
           WHERE c.id = x.id AND c.account_id = ${accountId}::uuid AND c.outcome IS NULL`
}

/**
 * Ukázkový deník (jen ukázkový účet, jen když je deník prázdný): změna
 * rozpočtu před 12 dny (už jde vyhodnotit), nový text reklamy před 3 dny
 * a ruční záznam bez „proč", ať je vidět, co Deník umí.
 */
export function demoJournalQuery(accountId: string, now: Date): AdminQuery {
  const today = pragueToday(now)
  const at = (daysAgo: number) => `${addDays(today, -daysAgo)}T08:00:00Z`
  return q`
    INSERT INTO ads_changes (account_id, level, external_id, kind, before, after, source, why, expected, detected_at, review_due)
    SELECT ${accountId}::uuid, x.level, x.external_id, x.kind, x.before, x.after, x.source, x.why, x.expected, x.detected_at, x.review_due
    FROM (VALUES
      ('campaign', 'demo-c1', 'budget', '{"daily_budget": 200}'::jsonb, '{"daily_budget": 250}'::jsonb, 'sync',
       'Kampaň nesla levné leady, ať jich je víc', 'Víc leadů za stejnou cenu', ${at(12)}::timestamptz, ${addDays(today, -5)}::date),
      ('ad', 'demo-a3', 'creative', '{"creative": {"body": "Původní text"}}'::jsonb, '{"creative": {"body": "Nový text"}}'::jsonb, 'sync',
       NULL, NULL, ${at(3)}::timestamptz, ${addDays(today, 4)}::date),
      ('account', NULL, 'other', NULL, '{"popis": "Nový ceník na webu"}'::jsonb, 'manual',
       NULL, NULL, ${at(9)}::timestamptz, ${addDays(today, -2)}::date)
    ) AS x(level, external_id, kind, before, after, source, why, expected, detected_at, review_due)
    WHERE EXISTS (SELECT 1 FROM ads_accounts a WHERE a.id = ${accountId}::uuid AND a.is_demo)
      AND NOT EXISTS (SELECT 1 FROM ads_changes c WHERE c.account_id = ${accountId}::uuid)`
}
