import 'server-only'
import { q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { loadParts, type BatchPart } from '@/lib/admin/batch-parts'
import { adjustmentsPart } from '@/lib/admin/cold/adjustments'
import type { ColdAdjustment } from '@/lib/admin/cold/adjustments-model'
import { isColdOutcome } from '@/lib/admin/cold/model'
import type { MetricsFilter } from '@/lib/admin/cold/metrics'
import {
  COLD_DEFAULT_GOAL,
  PROGRESS,
  coldSnapshot,
  type ColdProgressSnapshot,
  type ColdSnapshots,
  type DayCallRow,
  type DayLeadRow,
  type HourCallRow,
  type HourLeadRow,
} from '@/lib/admin/cold/progress'

export type { ColdSnapshots }

/**
 * Data pro výkon v cold callingu (R-184). Sčítá se v databázi: hovory a schůzky
 * po pražském dni za celou historii (pár řádků na den) a po hodině jen za
 * posledních 70 dní (srovnání „do stejné doby" a odhad do další schůzky).
 * Cíl volajících se čte přes `to_jsonb`, takže databáze bez migrace 171 dá 30.
 */

export type ColdCallerGoal = { id: string; active: boolean; goal: number }

export type ProgressRows = {
  callDays: DayCallRow[]
  callHours: HourCallRow[]
  leadDays: DayLeadRow[]
  leadHours: HourLeadRow[]
  callers: ColdCallerGoal[]
  /** Ruční úpravy (migrace 173), načtené zvlášť (`adjustmentsPart`). */
  adjustments?: ColdAdjustment[]
}

// Formát pro `to_char` (jde do dotazu jako parametr).
const DAY = 'YYYY-MM-DD'
const HOUR = 'YYYY-MM-DD"T"HH24:00:00"Z"'

export function progressQueries(now: Date): AdminQuery[] {
  const since = new Date(now.getTime() - PROGRESS.hourWindowDays * 86_400_000).toISOString()
  return [
    q`SELECT to_char((c.called_at AT TIME ZONE 'Europe/Prague')::date, ${DAY}) AS day,
             c.outcome, c.caller_id, l.list_id, count(*)::int AS n
      FROM cold_calls c LEFT JOIN cold_leads l ON l.id = c.lead_id
      GROUP BY 1, 2, 3, 4`,
    q`SELECT to_char(date_trunc('hour', c.called_at AT TIME ZONE 'UTC'), ${HOUR}) AS hour,
             c.outcome, c.caller_id, l.list_id, count(*)::int AS n
      FROM cold_calls c LEFT JOIN cold_leads l ON l.id = c.lead_id
      WHERE c.called_at >= ${since}::timestamptz
      GROUP BY 1, 2, 3, 4`,
    q`SELECT day, owner_caller_id, list_id, sum(booked)::int AS booked, sum(won)::int AS won, sum(held)::int AS held
      FROM (
        SELECT to_char((meeting_booked_at AT TIME ZONE 'Europe/Prague')::date, ${DAY}) AS day, owner_caller_id, list_id,
               1 AS booked, CASE WHEN status = 'won' THEN 1 ELSE 0 END AS won, 0 AS held
        FROM cold_leads WHERE meeting_booked_at IS NOT NULL
        UNION ALL
        SELECT to_char((meeting_at AT TIME ZONE 'Europe/Prague')::date, ${DAY}), owner_caller_id, list_id, 0, 0, 1
        FROM cold_leads WHERE meeting_at IS NOT NULL AND meeting_outcome = 'held'
      ) x
      GROUP BY 1, 2, 3`,
    q`SELECT to_char(date_trunc('hour', meeting_booked_at AT TIME ZONE 'UTC'), ${HOUR}) AS hour,
             owner_caller_id, list_id, count(*)::int AS n
      FROM cold_leads
      WHERE meeting_booked_at >= ${since}::timestamptz
      GROUP BY 1, 2, 3`,
    q`SELECT c.id, c.active, to_jsonb(c) ->> 'daily_goal' AS daily_goal FROM cold_callers c ORDER BY c.created_at, c.name`,
  ]
}

const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function mapProgressRows([callDays, callHours, leadDays, leadHours, callers]: AdminRow[][]): ProgressRows {
  return {
    callDays: callDays.flatMap((r) =>
      isColdOutcome(r.outcome) ? [{ day: String(r.day), outcome: r.outcome, callerId: str(r.caller_id), listId: str(r.list_id), n: num(r.n) }] : [],
    ),
    callHours: callHours.flatMap((r) =>
      isColdOutcome(r.outcome) ? [{ hour: String(r.hour), outcome: r.outcome, callerId: str(r.caller_id), listId: str(r.list_id), n: num(r.n) }] : [],
    ),
    leadDays: leadDays.map((r) => ({
      day: String(r.day),
      callerId: str(r.owner_caller_id),
      listId: str(r.list_id),
      booked: num(r.booked),
      won: num(r.won),
      held: num(r.held),
    })),
    leadHours: leadHours.map((r) => ({ hour: String(r.hour), callerId: str(r.owner_caller_id), listId: str(r.list_id), n: num(r.n) })),
    callers: callers.map((r) => {
      const g = Number(r.daily_goal)
      return { id: String(r.id), active: r.active !== false, goal: Number.isInteger(g) && g > 0 ? g : COLD_DEFAULT_GOAL }
    }),
  }
}

/** Cíl výběru: jednoho volajícího, jinak součet aktivních (bez nikoho 30). */
export function goalFor(callers: ColdCallerGoal[], caller: string | null): number {
  if (caller) return callers.find((c) => c.id === caller)?.goal ?? COLD_DEFAULT_GOAL
  const active = callers.filter((c) => c.active)
  return active.length ? active.reduce((s, c) => s + c.goal, 0) : COLD_DEFAULT_GOAL
}

export function snapshotsFrom(rows: ProgressRows, now: Date): ColdSnapshots {
  const input = (caller: string | null) => ({ ...rows, goal: goalFor(rows.callers, caller), now, filter: { caller, list: null } satisfies MetricsFilter })
  const byCaller: Record<string, ColdProgressSnapshot> = {}
  for (const c of rows.callers) if (c.active) byCaller[c.id] = coldSnapshot(input(c.id))
  return { all: coldSnapshot(input(null)), byCaller }
}

/** Výkon jako část dávky; bez migrace 165 `null`. */
export function progressPart(now: Date): BatchPart<ProgressRows | null> {
  return {
    queries: progressQueries(now),
    map: mapProgressRows,
    onError: (err) => {
      if (isMissingSchema(err)) return null
      throw err
    },
  }
}

/** Souhrny samostatně (volací režim); bez migrace 165 `null`. */
export async function loadColdSnapshots(now: Date = new Date()): Promise<ColdSnapshots | null> {
  const [rows, adjustments] = await loadParts([progressPart(now), adjustmentsPart] as const)
  return rows ? snapshotsFrom({ ...rows, adjustments }, now) : null
}
