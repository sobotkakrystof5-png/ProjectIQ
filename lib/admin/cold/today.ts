import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { endOfPragueDay } from '@/lib/admin/cold/model'
import { coldMeetingsToConfirmQuery, mapColdMeetingsToConfirm, type ColdMeetingToConfirm } from '@/lib/admin/cold/handoff'

/**
 * Cold calling na Dnes (R-179, CC05): komu dnes zavolat znovu (i zmeškané)
 * a schůzky, u kterých chybí, jak dopadly. Jeden požadavek, zvlášť od zbytku
 * Dnes. Bez migrace 165 nebo bez čehokoli k udělání vrací `null`.
 */

export type ColdTodayCallback = { leadId: string; company: string; nextCallAt: string }
export type ColdToday = { callbacks: number; nextCallbacks: ColdTodayCallback[]; meetings: ColdMeetingToConfirm[] }

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v))

export async function loadColdToday(now: Date = new Date()): Promise<ColdToday | null> {
  const end = endOfPragueDay(now).toISOString()
  try {
    const [count, next, meetings] = await adminDb.batch([
      q`SELECT count(*)::int AS n FROM cold_leads WHERE status = 'callback' AND next_call_at < ${end}`,
      q`SELECT id::text AS id, company, next_call_at FROM cold_leads
        WHERE status = 'callback' AND next_call_at < ${end}
        ORDER BY next_call_at LIMIT 3`,
      coldMeetingsToConfirmQuery(now),
    ])
    const out: ColdToday = {
      callbacks: Number(count[0]?.n ?? 0),
      nextCallbacks: next.map((r) => ({ leadId: String(r.id), company: String(r.company), nextCallAt: iso(r.next_call_at) })),
      meetings: mapColdMeetingsToConfirm(meetings),
    }
    return out.callbacks > 0 || out.meetings.length > 0 ? out : null
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}
