import 'server-only'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import type { ColdOption } from '@/lib/admin/cold/queue'
import { mapLeadRows } from '@/lib/admin/cold/overview'
import { coldMetrics, coldPeriodStart, type ColdMetrics, type ColdPeriod, type MetricsCall } from '@/lib/admin/cold/metrics'
import {
  isWarmOutcome,
  meetingAttempts,
  outcomeCounts,
  warmFunnel,
  warmVsCold,
  type AttemptStep,
  type OutcomeCount,
  type WarmVsColdRow,
} from '@/lib/admin/warm/model'

/**
 * Přehled Warm Calls (R-219): tatáž matematika jako cold calling
 * (`coldMetrics`), jen nad hovory s ohřátými lidmi. Jeden požadavek.
 */

const MAX_CALLS = 50_000

export type WarmOverviewScreen =
  | { available: false }
  | {
      available: true
      metrics: ColdMetrics
      truncated: boolean
      outcomes: OutcomeCount[]
      attempts: AttemptStep[]
      versus: WarmVsColdRow[]
      /** Studených hovorů za období; bez nich se srovnání neukáže. */
      coldCalls: number
      /** Kolik lidí v období do Warm Calls přibylo. */
      added: number
      total: number
      lists: ColdOption[]
    }

export function overviewQueries(from: Date | null): AdminQuery[] {
  const f = from ? from.toISOString() : null
  return [
    q`SELECT lead_id, called_at, outcome, caller_id, attempt FROM (
        SELECT lead_id, called_at, outcome, caller_id, attempt FROM warm_calls
         WHERE ${f}::timestamptz IS NULL OR called_at >= ${f}::timestamptz
         ORDER BY called_at DESC LIMIT ${MAX_CALLS + 1}) x ORDER BY called_at`,
    q`SELECT w.id, w.list_id, NULL AS industry_key, w.owner_caller_id, w.status, w.meeting_booked_at, w.meeting_at, w.meeting_outcome, p.price AS won_value
        FROM warm_leads w LEFT JOIN projects p ON p.id = w.won_project_id
       WHERE ${f}::timestamptz IS NULL OR w.meeting_booked_at >= ${f}::timestamptz OR w.meeting_at >= ${f}::timestamptz
          OR EXISTS (SELECT 1 FROM warm_calls c WHERE c.lead_id = w.id AND c.called_at >= ${f}::timestamptz)`,
    q`SELECT id::text AS id, name FROM cold_callers ORDER BY created_at, name`,
    q`SELECT id::text AS id, name FROM warm_lists ORDER BY created_at, name`,
    q`SELECT count(*)::int AS total,
             count(*) FILTER (WHERE ${f}::timestamptz IS NULL OR created_at >= ${f}::timestamptz)::int AS added FROM warm_leads`,
    q`SELECT count(*)::int AS calls,
             count(*) FILTER (WHERE outcome NOT IN ('no_answer', 'bad_number', 'later'))::int AS reached_calls,
             count(DISTINCT lead_id) FILTER (WHERE outcome NOT IN ('no_answer', 'bad_number', 'later'))::int AS reached_firms,
             count(DISTINCT lead_id) FILTER (WHERE outcome = 'meeting')::int AS meetings
        FROM cold_calls WHERE ${f}::timestamptz IS NULL OR called_at >= ${f}::timestamptz`,
  ]
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())

export async function loadWarmOverview(period: ColdPeriod, list: string | null, now: Date = new Date()): Promise<WarmOverviewScreen> {
  const from = coldPeriodStart(period, now)
  try {
    const [callRows, leadRows, callers, lists, totals, cold] = await adminDb.batch(overviewQueries(from))
    const truncated = callRows.length > MAX_CALLS
    const leads = mapLeadRows(leadRows)
    const inList = new Set(leads.filter((l) => !list || l.listId === list).map((l) => l.id))
    const calls = (truncated ? callRows.slice(1) : callRows).flatMap((r): (MetricsCall & { attempt: number })[] =>
      isWarmOutcome(r.outcome) && inList.has(String(r.lead_id))
        ? [
            {
              leadId: String(r.lead_id),
              calledAt: iso(r.called_at),
              outcome: r.outcome,
              callerId: r.caller_id ? String(r.caller_id) : null,
              industryKey: null,
              attempt: Number(r.attempt ?? 1),
            },
          ]
        : [],
    )
    const names = (rows: Record<string, unknown>[]) => Object.fromEntries(rows.map((r) => [String(r.id), String(r.name)]))
    const base = coldMetrics({
      calls,
      leads,
      from,
      now,
      filter: { caller: null, list },
      labels: { industries: {}, lists: names(lists), callers: names(callers) },
    })
    const metrics: ColdMetrics = { ...base, industries: [], funnel: warmFunnel(base.totals) }
    const c = cold[0] ?? {}
    const n = (v: unknown) => Number(v ?? 0)
    return {
      available: true,
      metrics,
      truncated,
      outcomes: outcomeCounts(calls),
      attempts: meetingAttempts(calls),
      versus: warmVsCold(metrics.totals, { calls: n(c.calls), reachedCalls: n(c.reached_calls), reachedFirms: n(c.reached_firms), meetings: n(c.meetings) }),
      coldCalls: n(c.calls),
      added: n(totals[0]?.added),
      total: n(totals[0]?.total),
      lists: lists.map((r) => ({ value: String(r.id), label: String(r.name) })),
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}
