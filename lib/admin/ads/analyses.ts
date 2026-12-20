import 'server-only'
import { z } from 'zod'
import { adminDb, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { accountsQuery, chosen, mapAccount, pickAccount, type AdsAccountRow } from './load'
import {
  REC_LIMITS,
  REVIEW_SUMMARY_MAX,
  cleanAiText,
  type AdsParsedRecommendation,
  type AdsRecPriority,
  type AdsRecStatus,
  type AdsRecTargetLevel,
} from './analysis-format'

/**
 * Rozbory reklam a doporučení (R-205, RK04, plán 5.5 a D-R7). Doporučení se
 * jen schvaluje jako úkol: Udělám to / Zamítnout / Později, vše se Zpět.
 * „Provedeno" se nezapisuje zvlášť: přijaté doporučení s položkou se ukáže
 * jako provedené, jakmile deník (RK03) zachytí změnu té položky po
 * rozhodnutí (`REC_STATUS_SQL`), takže nic nemusí běžet na pozadí.
 */

export type AdsResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string }

const MISSING = 'Reklamy čekají na nastavení databáze (migrace 188).'
const EXT = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Stav doporučení pro čtení: přijaté a mezitím provedené v Ads Manageru je
 * `done`. Potřebuje aliasy `r` (ads_recommendations) a `v` (ads_reviews).
 */
export const REC_STATUS_SQL = `CASE WHEN r.status = 'accepted' AND r.target_level IN ('campaign', 'adset', 'ad') AND EXISTS (
    SELECT 1 FROM ads_changes ch WHERE ch.account_id = v.account_id AND ch.level = r.target_level
      AND ch.external_id = r.target_ext AND ch.detected_at > r.decided_at) THEN 'done' ELSE r.status END`

async function guard<T extends object>(what: string, fn: () => Promise<AdsResult<T>>): Promise<AdsResult<T>> {
  try {
    return await fn()
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    console.error(`[reklamy] ${what} selhalo`, err)
    return { ok: false, error: 'Nepodařilo se to uložit. Zkuste to znovu.' }
  }
}

// ─── Uložení rozboru ────────────────────────────────────────────────────────

export interface SaveReviewInput {
  accountId: string
  from: string
  to: string
  source: 'cloud' | 'pasted' | 'manual'
  summary: string
  recommendations: AdsParsedRecommendation[]
  contextHash: string | null
}

export type SaveReviewResult = AdsResult<{ id: string; recommendations: number; unknownTargets: number; duplicate: boolean }>

const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Uloží rozbor s doporučeními jedním příkazem. Položka, na kterou doporučení
 * ukazuje (`tyka_se`), musí v účtu existovat; jinak doporučení zůstane, jen
 * bez položky (`unknownTargets`). Cloudová úloha, která pošle tentýž rozbor
 * znovu (stejný otisk kontextu do 2 dnů), dostane id původního.
 */
export async function saveAdsReview(input: SaveReviewInput): Promise<SaveReviewResult> {
  const summary = cleanAiText(input.summary, REVIEW_SUMMARY_MAX)
  if (summary.length < 20) return { ok: false, error: 'Rozbor je moc krátký. Vložte celý text od Claude.' }
  if (!DAY.test(input.from) || !DAY.test(input.to) || input.to < input.from) return { ok: false, error: 'Období rozboru nesedí.' }
  const hash = input.contextHash && /^[0-9a-f]{8,64}$/.test(input.contextHash) ? input.contextHash : null
  return guard<{ id: string; recommendations: number; unknownTargets: number; duplicate: boolean }>('uložení rozboru', async () => {
    const [account, items, dup] = await adminDb.batch([
      { text: `SELECT id FROM ads_accounts WHERE id = $1::uuid AND active`, params: [input.accountId] },
      {
        text: `SELECT 'campaign' AS level, external_id FROM ads_campaigns WHERE account_id = $1::uuid
               UNION ALL SELECT 'adset', external_id FROM ads_adsets WHERE account_id = $1::uuid
               UNION ALL SELECT 'ad', external_id FROM ads_ads WHERE account_id = $1::uuid`,
        params: [input.accountId],
      },
      {
        text: `SELECT id::text FROM ads_reviews WHERE account_id = $1::uuid AND source = $2 AND $3::text IS NOT NULL
                 AND context_hash = $3 AND created_at > now() - interval '2 days' ORDER BY created_at DESC LIMIT 1`,
        params: [input.accountId, input.source, hash],
      },
    ])
    if (account.length === 0) return { ok: false, error: 'Reklamní účet tu není nebo je vypnutý.' }
    if (dup[0]) return { ok: true, id: String(dup[0].id), recommendations: 0, unknownTargets: 0, duplicate: true }
    const known = new Set(items.map((r) => `${r.level}:${r.external_id}`))
    let unknownTargets = 0
    const recs = input.recommendations.map((r) => {
      let level: AdsRecTargetLevel | null = r.target?.level ?? null
      let ext = r.target?.externalId ?? null
      if (level && level !== 'account' && !(ext && EXT.test(ext) && known.has(`${level}:${ext}`))) {
        level = null
        ext = null
      }
      if (r.targetRaw && r.targetRaw.toLowerCase() !== 'ucet' && level === null) unknownTargets++
      return {
        title: cleanAiText(r.title, REC_LIMITS.title),
        reason: r.reason ? cleanAiText(r.reason, REC_LIMITS.reason) : null,
        expected_effect: r.expectedEffect ? cleanAiText(r.expectedEffect, REC_LIMITS.effect) : null,
        priority: r.priority,
        target_level: level,
        target_ext: level === 'account' ? null : ext,
      }
    })
    const [rows] = await adminDb.batch([
      {
        text: `WITH v AS (
                 INSERT INTO ads_reviews (account_id, period_from, period_to, source, summary, context_hash)
                 VALUES ($1::uuid, $2::date, $3::date, $4, $5, $6) RETURNING id
               ), recs AS (
                 INSERT INTO ads_recommendations (review_id, title, reason, expected_effect, priority, target_level, target_ext)
                 SELECT v.id, x.title, x.reason, x.expected_effect, x.priority, x.target_level, x.target_ext
                 FROM v CROSS JOIN jsonb_to_recordset($7::jsonb) AS x(
                   title text, reason text, expected_effect text, priority text, target_level text, target_ext text)
                 RETURNING 1
               )
               SELECT v.id::text AS id, (SELECT count(*)::int FROM recs) AS n FROM v`,
        params: [input.accountId, input.from, input.to, input.source, summary, hash, JSON.stringify(recs)],
      },
    ])
    return { ok: true, id: String(rows[0].id), recommendations: Number(rows[0].n), unknownTargets, duplicate: false }
  })
}

// ─── Rozhodnutí o doporučení ────────────────────────────────────────────────

export type DecideAction = 'accept' | 'reject' | 'later' | 'done' | 'reopen'

export const decideSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(['accept', 'reject', 'later', 'done', 'reopen']),
  reason: z.string().max(REC_LIMITS.rejectReason).optional(),
})

/** Stav před rozhodnutím, aby ho šlo vrátit tlačítkem Zpět. */
export interface DecisionSnapshot {
  id: string
  status: AdsRecStatus
  rejectReason: string | null
  decidedAt: string | null
}

const snapshotSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['open', 'accepted', 'done', 'rejected', 'later']),
  rejectReason: z.string().max(REC_LIMITS.rejectReason).nullable(),
  decidedAt: z.string().max(40).nullable(),
})

const NEXT_STATUS: Record<DecideAction, AdsRecStatus> = { accept: 'accepted', reject: 'rejected', later: 'later', done: 'done', reopen: 'open' }

export async function decideRecommendation(input: unknown): Promise<AdsResult<{ snapshot: DecisionSnapshot; status: AdsRecStatus }>> {
  const parsed = decideSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Důvod může mít nejvýš 500 znaků.' }
  const { id, action } = parsed.data
  const status = NEXT_STATUS[action]
  const reason = action === 'reject' ? cleanAiText(parsed.data.reason ?? '', REC_LIMITS.rejectReason) || null : null
  return guard<{ snapshot: DecisionSnapshot; status: AdsRecStatus }>('rozhodnutí o doporučení', async () => {
    const [rows] = await adminDb.batch([
      {
        text: `WITH old AS (SELECT id, status, reject_reason, decided_at FROM ads_recommendations WHERE id = $1::uuid FOR UPDATE)
               UPDATE ads_recommendations r
               SET status = $2, reject_reason = $3, decided_at = CASE WHEN $2 = 'open' THEN NULL ELSE now() END
               FROM old WHERE r.id = old.id
               RETURNING old.status AS old_status, old.reject_reason AS old_reason, old.decided_at AS old_decided`,
        params: [id, status, reason],
      },
    ])
    const r = rows[0]
    if (!r) return { ok: false, error: 'Doporučení už tu není. Obnovte stránku.' }
    return {
      ok: true,
      status,
      snapshot: {
        id,
        status: String(r.old_status) as AdsRecStatus,
        rejectReason: r.old_reason ? String(r.old_reason) : null,
        decidedAt: r.old_decided ? (r.old_decided instanceof Date ? r.old_decided.toISOString() : String(r.old_decided)) : null,
      },
    }
  })
}

export async function undoDecision(snapshot: unknown): Promise<AdsResult> {
  const parsed = snapshotSchema.safeParse(snapshot)
  if (!parsed.success) return { ok: false, error: 'Vrátit to už nejde. Obnovte stránku.' }
  const s = parsed.data
  return guard('vrácení rozhodnutí', async () => {
    const rows = await adminDb`UPDATE ads_recommendations SET status = ${s.status}, reject_reason = ${s.rejectReason},
      decided_at = ${s.decidedAt}::timestamptz WHERE id = ${s.id}::uuid RETURNING id`
    return rows.length ? { ok: true } : { ok: false, error: 'Doporučení už tu není.' }
  })
}

// ─── Smazání rozboru se Zpět ────────────────────────────────────────────────

const reviewSnapshotSchema = z.object({
  id: z.string().uuid(),
  accountId: z.string().uuid(),
  from: z.string().regex(DAY),
  to: z.string().regex(DAY),
  source: z.enum(['cloud', 'pasted', 'manual']),
  summary: z.string().min(1).max(REVIEW_SUMMARY_MAX),
  contextHash: z.string().max(64).nullable(),
  createdAt: z.string().max(40),
  recommendations: z
    .array(
      z.object({
        id: z.string().uuid(),
        title: z.string().min(1).max(REC_LIMITS.title),
        reason: z.string().max(REC_LIMITS.reason).nullable(),
        expected_effect: z.string().max(REC_LIMITS.effect).nullable(),
        priority: z.enum(['high', 'medium', 'low']),
        target_level: z.enum(['account', 'campaign', 'adset', 'ad']).nullable(),
        target_ext: z.string().regex(EXT).nullable(),
        status: z.enum(['open', 'accepted', 'done', 'rejected', 'later']),
        reject_reason: z.string().max(REC_LIMITS.rejectReason).nullable(),
        decided_at: z.string().max(40).nullable(),
        created_at: z.string().max(40),
      }),
    )
    .max(40),
})

export type ReviewSnapshot = z.infer<typeof reviewSnapshotSchema>

const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v))

export async function deleteAdsReview(id: unknown): Promise<AdsResult<{ snapshot: ReviewSnapshot }>> {
  const parsed = z.string().uuid().safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Rozbor se nepodařilo najít.' }
  return guard<{ snapshot: ReviewSnapshot }>('smazání rozboru', async () => {
    const [recs, rev] = await adminDb.batch([
      {
        text: `SELECT id::text, title, reason, expected_effect, priority, target_level, target_ext, status, reject_reason, decided_at, created_at
               FROM ads_recommendations WHERE review_id = $1::uuid`,
        params: [parsed.data],
      },
      {
        text: `DELETE FROM ads_reviews WHERE id = $1::uuid
               RETURNING id::text, account_id::text, period_from::text, period_to::text, source, summary, context_hash, created_at`,
        params: [parsed.data],
      },
    ])
    const r = rev[0]
    if (!r) return { ok: false, error: 'Rozbor už tu není.' }
    return {
      ok: true,
      snapshot: {
        id: String(r.id),
        accountId: String(r.account_id),
        from: String(r.period_from),
        to: String(r.period_to),
        source: r.source as ReviewSnapshot['source'],
        summary: String(r.summary),
        contextHash: r.context_hash ? String(r.context_hash) : null,
        createdAt: isoOrNull(r.created_at) ?? new Date().toISOString(),
        recommendations: recs.map((x) => ({
          id: String(x.id),
          title: String(x.title),
          reason: x.reason ? String(x.reason) : null,
          expected_effect: x.expected_effect ? String(x.expected_effect) : null,
          priority: x.priority as AdsRecPriority,
          target_level: (x.target_level as AdsRecTargetLevel | null) ?? null,
          target_ext: x.target_ext ? String(x.target_ext) : null,
          status: x.status as AdsRecStatus,
          reject_reason: x.reject_reason ? String(x.reject_reason) : null,
          decided_at: isoOrNull(x.decided_at),
          created_at: isoOrNull(x.created_at) ?? new Date().toISOString(),
        })),
      },
    }
  })
}

export async function restoreAdsReview(snapshot: unknown): Promise<AdsResult> {
  const parsed = reviewSnapshotSchema.safeParse(snapshot)
  if (!parsed.success) return { ok: false, error: 'Vrátit to už nejde. Obnovte stránku.' }
  const s = parsed.data
  return guard('obnovení rozboru', async () => {
    await adminDb.batch([
      {
        text: `INSERT INTO ads_reviews (id, account_id, period_from, period_to, source, summary, context_hash, created_at)
               SELECT $1::uuid, $2::uuid, $3::date, $4::date, $5, $6, $7, $8::timestamptz
               WHERE EXISTS (SELECT 1 FROM ads_accounts WHERE id = $2::uuid)
               ON CONFLICT (id) DO NOTHING`,
        params: [s.id, s.accountId, s.from, s.to, s.source, s.summary, s.contextHash, s.createdAt],
      },
      {
        text: `INSERT INTO ads_recommendations (id, review_id, title, reason, expected_effect, priority, target_level, target_ext,
                 status, reject_reason, decided_at, created_at)
               SELECT x.id, $1::uuid, x.title, x.reason, x.expected_effect, x.priority, x.target_level, x.target_ext,
                 x.status, x.reject_reason, x.decided_at, x.created_at
               FROM jsonb_to_recordset($2::jsonb) AS x(id uuid, title text, reason text, expected_effect text, priority text,
                 target_level text, target_ext text, status text, reject_reason text, decided_at timestamptz, created_at timestamptz)
               WHERE EXISTS (SELECT 1 FROM ads_reviews WHERE id = $1::uuid)
               ON CONFLICT (id) DO NOTHING`,
        params: [s.id, JSON.stringify(s.recommendations)],
      },
    ])
    return { ok: true }
  })
}

// ─── Kontext podnikání pro AI ───────────────────────────────────────────────

export const AI_CONTEXT_LIMIT = 4000

/** Uloží jen klíč `aiContext`; cíle a vypínače upozornění (RK03) zůstanou. */
export async function saveAdsAiContext(text: unknown): Promise<AdsResult> {
  const parsed = z.string().max(AI_CONTEXT_LIMIT + 200).safeParse(text)
  if (!parsed.success) return { ok: false, error: `Text může mít nejvýš ${AI_CONTEXT_LIMIT} znaků.` }
  const value = cleanAiText(parsed.data, AI_CONTEXT_LIMIT)
  return guard('uložení kontextu', async () => {
    await adminDb`
      INSERT INTO admin_settings (id, ads_settings) VALUES (true, jsonb_build_object('aiContext', ${value}::text))
      ON CONFLICT (id) DO UPDATE SET ads_settings = coalesce(admin_settings.ads_settings, '{}'::jsonb) || jsonb_build_object('aiContext', ${value}::text)`
    return { ok: true }
  })
}

// ─── Obrazovka Rozbory ──────────────────────────────────────────────────────

export interface AdsRecommendationView {
  id: string
  title: string
  reason: string | null
  expectedEffect: string | null
  priority: AdsRecPriority
  targetLevel: AdsRecTargetLevel | null
  targetExt: string | null
  targetName: string | null
  /** Stav pro čtení (přijaté a provedené v Ads Manageru = `done`). */
  status: AdsRecStatus
  /** Stav, jak je uložený (kvůli Zpět a ručnímu „Hotovo"). */
  storedStatus: AdsRecStatus
  rejectReason: string | null
  decidedAt: string | null
}

export interface AdsReviewView {
  id: string
  from: string
  to: string
  source: 'cloud' | 'pasted' | 'manual'
  summary: string
  createdAt: string
  recommendations: AdsRecommendationView[]
}

export type AdsAnalysesScreen =
  | { available: false }
  | { available: true; accounts: AdsAccountRow[]; account: AdsAccountRow | null; reviews: AdsReviewView[]; openCount: number }

const PRIORITY_ORDER: Record<AdsRecPriority, number> = { high: 0, medium: 1, low: 2 }

export async function loadAdsAnalyses(accountId: string | null, limit = 12): Promise<AdsAnalysesScreen> {
  const pick: AdminQuery = chosen(accountId)
  let rows: AdminRow[][]
  try {
    rows = await adminDb.batch([
      accountsQuery(),
      {
        text: `SELECT id::text, period_from::text, period_to::text, source, summary, created_at
               FROM ads_reviews WHERE account_id = (${pick.text}) ORDER BY created_at DESC LIMIT $2`,
        params: [...pick.params, limit],
      },
      {
        text: `SELECT r.id::text, r.review_id::text, r.title, r.reason, r.expected_effect, r.priority, r.target_level, r.target_ext,
                      r.status AS stored_status, ${REC_STATUS_SQL} AS status, r.reject_reason, r.decided_at,
                      CASE r.target_level
                        WHEN 'campaign' THEN (SELECT name FROM ads_campaigns WHERE account_id = v.account_id AND external_id = r.target_ext)
                        WHEN 'adset' THEN (SELECT name FROM ads_adsets WHERE account_id = v.account_id AND external_id = r.target_ext)
                        WHEN 'ad' THEN (SELECT name FROM ads_ads WHERE account_id = v.account_id AND external_id = r.target_ext)
                      END AS target_name
               FROM ads_recommendations r JOIN ads_reviews v ON v.id = r.review_id
               WHERE v.id IN (SELECT id FROM ads_reviews WHERE account_id = (${pick.text}) ORDER BY created_at DESC LIMIT $2)
               ORDER BY r.created_at`,
        params: [...pick.params, limit],
      },
    ])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  const accounts = rows[0].map(mapAccount)
  const account = pickAccount(accounts, accountId)
  const recsByReview = new Map<string, AdsRecommendationView[]>()
  for (const r of rows[2]) {
    const view: AdsRecommendationView = {
      id: String(r.id),
      title: String(r.title),
      reason: r.reason ? String(r.reason) : null,
      expectedEffect: r.expected_effect ? String(r.expected_effect) : null,
      priority: (r.priority as AdsRecPriority) ?? 'medium',
      targetLevel: (r.target_level as AdsRecTargetLevel | null) ?? null,
      targetExt: r.target_ext ? String(r.target_ext) : null,
      targetName: r.target_name ? String(r.target_name) : null,
      status: r.status as AdsRecStatus,
      storedStatus: r.stored_status as AdsRecStatus,
      rejectReason: r.reject_reason ? String(r.reject_reason) : null,
      decidedAt: isoOrNull(r.decided_at),
    }
    const key = String(r.review_id)
    const list = recsByReview.get(key)
    if (list) list.push(view)
    else recsByReview.set(key, [view])
  }
  const reviews: AdsReviewView[] = rows[1].map((r) => ({
    id: String(r.id),
    from: String(r.period_from),
    to: String(r.period_to),
    source: r.source as AdsReviewView['source'],
    summary: String(r.summary),
    createdAt: isoOrNull(r.created_at) ?? '',
    recommendations: (recsByReview.get(String(r.id)) ?? []).sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]),
  }))
  const openCount = reviews.reduce((n, r) => n + r.recommendations.filter((x) => x.status === 'open').length, 0)
  return { available: true, accounts, account, reviews, openCount }
}
