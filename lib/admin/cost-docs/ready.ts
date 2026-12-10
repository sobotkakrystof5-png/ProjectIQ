import 'server-only'
import { adminDb } from '@/lib/admin/db'

/**
 * Je migrace 179 (doklady k nákladům, R-192)? Pamatuje si jen „ano", takže
 * běžící server migraci pozná hned, ne až po restartu.
 */

let ready: boolean | null = null

/** Jen pro testy. */
export function resetCostDocsReadyForTests(): void {
  ready = null
}

export async function isCostDocsReady(): Promise<boolean> {
  if (ready === true) return true
  const [rows] = await adminDb.batch([
    {
      text: `SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'costs' AND column_name = 'document_id'
             LIMIT 1`,
      params: [],
    },
  ])
  ready = rows.length > 0 ? true : null
  return ready === true
}

/** Měna nákladu a poslední doklad k němu pro výpis nad `costs c`. Jen kód, nic od uživatele. */
export function costDocColumns(has: boolean): string {
  if (!has) return `'CZK'::text AS currency, NULL::text AS document_file_id`
  return `c.currency,
          (SELECT d.id::text FROM cost_documents d WHERE d.cost_id = c.id ORDER BY d.confirmed_at DESC NULLS LAST LIMIT 1) AS document_file_id`
}

/** Částka do korunových součtů: náklad v eurech se nepřičte (měny se nesčítají, D-NA8). */
export function costCzkAmount(has: boolean): string {
  return has ? `CASE WHEN c.currency = 'CZK' THEN c.amount END` : 'c.amount'
}
