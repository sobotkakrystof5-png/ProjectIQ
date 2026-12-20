import type { AdminRow } from '@/lib/admin/db'
import type { AdsChangeKind } from './journal'
import type { AdsOutcome } from './review'

/**
 * Záznam deníku pro obrazovky (Deník, panel položky). Samostatný soubor bez
 * závislostí na načítání, aby ho mohl použít `load.ts` i `journal-load.ts`.
 */

export interface AdsJournalEntry {
  id: string
  level: 'account' | 'campaign' | 'adset' | 'ad'
  externalId: string
  /** Název položky (u účtu a u položky, která už v databázi není, `null`). */
  name: string | null
  kind: AdsChangeKind
  source: 'sync' | 'manual' | 'meta_activity'
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  why: string | null
  expected: string | null
  detectedAt: string
  detectedDay: string
  reviewDue: string | null
  outcome: AdsOutcome | null
  outcomeNote: string | null
  recommendationTitle: string | null
  learningId: string | null
}

/** Sloupce záznamu včetně názvu položky; `ch` = ads_changes. */
export const JOURNAL_SELECT = `
  SELECT ch.id::text, ch.level, coalesce(ch.external_id, '') AS external_id, ch.kind, ch.source, ch.before, ch.after,
         ch.why, ch.expected, ch.detected_at, (ch.detected_at AT TIME ZONE 'Europe/Prague')::date::text AS detected_day,
         ch.review_due::text AS review_due, ch.outcome, ch.outcome_note, ch.learning_id::text AS learning_id,
         r.title AS recommendation_title,
         CASE ch.level
           WHEN 'campaign' THEN (SELECT x.name FROM ads_campaigns x WHERE x.account_id = ch.account_id AND x.external_id = ch.external_id)
           WHEN 'adset' THEN (SELECT x.name FROM ads_adsets x WHERE x.account_id = ch.account_id AND x.external_id = ch.external_id)
           WHEN 'ad' THEN (SELECT x.name FROM ads_ads x WHERE x.account_id = ch.account_id AND x.external_id = ch.external_id)
         END AS name
  FROM ads_changes ch LEFT JOIN ads_recommendations r ON r.id = ch.recommendation_id`

const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

export function mapJournalEntry(r: AdminRow): AdsJournalEntry {
  return {
    id: String(r.id),
    level: r.level as AdsJournalEntry['level'],
    externalId: String(r.external_id ?? ''),
    name: str(r.name),
    kind: r.kind as AdsChangeKind,
    source: r.source as AdsJournalEntry['source'],
    before: obj(r.before),
    after: obj(r.after),
    why: str(r.why),
    expected: str(r.expected),
    detectedAt: r.detected_at instanceof Date ? r.detected_at.toISOString() : String(r.detected_at),
    detectedDay: String(r.detected_day),
    reviewDue: str(r.review_due),
    outcome: (str(r.outcome) as AdsOutcome | null) ?? null,
    outcomeNote: str(r.outcome_note),
    recommendationTitle: str(r.recommendation_title),
    learningId: str(r.learning_id),
  }
}
