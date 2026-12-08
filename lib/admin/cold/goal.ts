import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { MISSING, type ColdResult } from '@/lib/admin/cold/calls'

/**
 * Denní cíl hovorů volajícího (R-184, migrace 171). Vrací předchozí hodnotu,
 * ať jde změna vrátit tlačítkem Zpět.
 */

const NO_GOAL_COLUMN = 'Denní cíl čeká na úpravu databáze (migrace 171). Do té doby platí 30 hovorů.'

export async function setColdDailyGoal(callerId: string, goal: number): Promise<ColdResult<{ previous: number }>> {
  try {
    const [rows] = await adminDb.batch([
      q`WITH old AS (SELECT id, daily_goal FROM cold_callers WHERE id = ${callerId}::uuid FOR UPDATE)
        UPDATE cold_callers c SET daily_goal = ${goal}
        FROM old WHERE c.id = old.id
        RETURNING old.daily_goal AS previous`,
    ])
    if (!rows[0]) return { ok: false, error: 'Volající nenalezen.' }
    return { ok: true, previous: Number(rows[0].previous) }
  } catch (err) {
    if ((err as { code?: string })?.code === '42703') return { ok: false, error: NO_GOAL_COLUMN }
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}
