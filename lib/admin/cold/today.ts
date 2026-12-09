import 'server-only'
import { q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { endOfPragueDay } from '@/lib/admin/cold/model'
import { coldMeetingsToConfirmQuery, mapColdMeetingsToConfirm, type ColdMeetingToConfirm } from '@/lib/admin/cold/handoff'
import { queueQueries } from '@/lib/admin/cold/queue'
import { mapProgressRows, progressQueries, snapshotsFrom } from '@/lib/admin/cold/progress-load'
import { loadParts, type BatchPart } from '@/lib/admin/batch-parts'
import { adjustmentsPart } from '@/lib/admin/cold/adjustments'
import type { AdminRow } from '@/lib/admin/db'
import type { ColdProgressSnapshot } from '@/lib/admin/cold/progress'

/**
 * Cold calling na Dnes (R-179, CC05): komu dnes zavolat znovu (i zmeškané)
 * a schůzky, u kterých chybí, jak dopadly. Od R-184 i dnešní skóre proti cíli
 * a kolik firem čeká ve frontě. Jeden požadavek, zvlášť od zbytku Dnes. Bez
 * migrace 165 nebo bez čehokoli k udělání (prázdná fronta, žádný hovor dnes) `null`.
 */

export type ColdTodayCallback = { leadId: string; company: string; nextCallAt: string }
export type ColdToday = {
  callbacks: number
  nextCallbacks: ColdTodayCallback[]
  meetings: ColdMeetingToConfirm[]
  /** Dnešní skóre všech volajících dohromady (R-184). */
  snapshot: ColdProgressSnapshot
  /** Firmy, které teď čekají ve frontě volacího režimu. */
  queued: number
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v))

export async function loadColdToday(now: Date = new Date()): Promise<ColdToday | null> {
  const end = endOfPragueDay(now).toISOString()
  const queue = queueQueries({ industry: null, list: null }, now)
  const main: BatchPart<AdminRow[][] | null> = {
    queries: [
      q`SELECT count(*)::int AS n FROM cold_leads WHERE status = 'callback' AND next_call_at < ${end}`,
      q`SELECT id::text AS id, company, next_call_at FROM cold_leads
        WHERE status = 'callback' AND next_call_at < ${end}
        ORDER BY next_call_at LIMIT 3`,
      coldMeetingsToConfirmQuery(now),
      queue.count,
      ...progressQueries(now),
    ],
    map: (rows) => rows,
    onError: (err) => {
      if (isMissingSchema(err)) return null
      throw err
    },
  }
  const [rows, adjustments] = await loadParts([main, adjustmentsPart] as const)
  if (!rows) return null
  const [count, next, meetings, queued, ...progressRows] = rows
  const out: ColdToday = {
    callbacks: Number(count[0]?.n ?? 0),
    nextCallbacks: next.map((r) => ({ leadId: String(r.id), company: String(r.company), nextCallAt: iso(r.next_call_at) })),
    meetings: mapColdMeetingsToConfirm(meetings),
    snapshot: snapshotsFrom({ ...mapProgressRows(progressRows), adjustments }, now).all,
    queued: Number(queued[0]?.n ?? 0),
  }
  return out.callbacks > 0 || out.meetings.length > 0 || out.queued > 0 || out.snapshot.calls > 0 ? out : null
}
