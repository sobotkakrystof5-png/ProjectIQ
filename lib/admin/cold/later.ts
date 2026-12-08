import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { MISSING, type ColdResult } from '@/lib/admin/cold/calls'
import { callsJson, mapCalls, mapLeadCore, type ColdCallRow, type ColdLeadCore } from '@/lib/admin/cold/queue'

/**
 * Cold calling › Zavolat jindy (R-187). Firma s výsledkem Zavolat jindy čeká
 * mimo frontu. Kryštof ji vrací sám: vrácená firma dostane Zavolat znovu s termínem
 * „teď", takže jde do fronty mezi domluvené hovory podle času (`queue.ts`).
 */

/** Kolik firem ukázat najednou; víc se v praxi vracet nebude. */
const LATER_PAGE = 200
/** Kolik posledních hovorů ukázat u firmy. */
const LATER_CALLS = 3
/** Nejvíc firem vrácených jedním kliknutím. */
export const COLD_RETURN_MAX = 50

export type ColdLaterLead = ColdLeadCore & { calls: ColdCallRow[] }

export type ColdLaterScreen = { available: false } | { available: true; rows: ColdLaterLead[]; total: number }

export async function loadColdLater(): Promise<ColdLaterScreen> {
  try {
    const [rows, counted] = await adminDb.batch([
      {
        text: `SELECT l.*, lst.name AS list_name, ${callsJson(LATER_CALLS)} AS calls
               FROM cold_leads l LEFT JOIN cold_lists lst ON lst.id = l.list_id
               WHERE l.status = 'later'
               ORDER BY l.last_call_at ASC NULLS FIRST, l.id
               LIMIT ${LATER_PAGE}`,
        params: [],
      },
      q`SELECT count(*)::int AS n FROM cold_leads WHERE status = 'later'`,
    ])
    return {
      available: true,
      rows: rows.map((r) => ({ ...mapLeadCore(r), calls: mapCalls(r.calls) })),
      total: Number(counted[0]?.n ?? 0),
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

export type ColdReturnOk = { ids: string[]; at: string }

/**
 * Vrátí firmy ze Zavolat jindy do fronty. S `ids` ty vybrané, jinak `count`
 * nejdéle čekajících. Jen firmy, které pořád čekají (dvojklik nic nezdvojí).
 */
export async function returnColdLater(sel: { ids: string[] } | { count: number }, now: Date = new Date()): Promise<ColdResult<ColdReturnOk>> {
  const at = now.toISOString()
  const ids = 'ids' in sel ? sel.ids.slice(0, COLD_RETURN_MAX) : null
  const count = 'count' in sel ? Math.max(1, Math.min(COLD_RETURN_MAX, Math.floor(sel.count))) : null
  try {
    const [rows] = await adminDb.batch([
      q`WITH pick AS (
          SELECT id FROM cold_leads
           WHERE status = 'later' AND (${ids}::uuid[] IS NULL OR id = ANY(${ids}::uuid[]))
           ORDER BY last_call_at ASC NULLS FIRST, id
           LIMIT ${count ?? COLD_RETURN_MAX}
           FOR UPDATE
        )
        UPDATE cold_leads l SET status = 'callback', next_call_at = ${at}::timestamptz, updated_at = now()
          FROM pick WHERE l.id = pick.id
        RETURNING l.id::text AS id`,
    ])
    if (rows.length === 0) return { ok: false, error: 'V Zavolat jindy už nic nečeká. Obnovte prosím stránku.' }
    return { ok: true, ids: rows.map((r) => String(r.id)), at }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/** Zpět: jen firmy, které od vrácení nikdo nevolal (termín je pořád ten z vrácení). */
export async function undoReturnColdLater(ids: string[], at: string): Promise<ColdResult<{ count: number }>> {
  try {
    const [rows] = await adminDb.batch([
      q`UPDATE cold_leads SET status = 'later', next_call_at = NULL, updated_at = now()
         WHERE id = ANY(${ids.slice(0, COLD_RETURN_MAX)}::uuid[]) AND status = 'callback' AND next_call_at = ${at}::timestamptz
         RETURNING id`,
    ])
    return rows.length > 0 ? { ok: true, count: rows.length } : { ok: false, error: 'Firmy už jsou zase ve frontě, vrátit to nejde.' }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}
