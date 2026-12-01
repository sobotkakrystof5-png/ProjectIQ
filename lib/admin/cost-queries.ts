import 'server-only'
import { requireAuth } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { withLedger } from '@/lib/admin/ledger'
import type { Cost } from '@/lib/types'

const COST_COLUMNS = `
  id::text, name, amount::float AS amount, cost_type, category, description,
  project_id::text, source_finance_transaction_id::text, created_at::text
`

/**
 * Náklady pro přehled ve Financích. Strop 500 je v praxi „všechno" (nákladů
 * jsou desítky) — jen aby v adminu nezůstal výpis, který roste bez konce (AD07).
 * Obrazovka Náklady si bere stránky přes `lib/admin/costs.ts`.
 *
 * Archivovaný náklad (AD13) ve výpisu není: už neběží, ale jeho historie
 * v ledgeru zůstává.
 */
export async function getCosts(): Promise<Cost[]> {
  await requireAuth()
  const [rows] = await withLedger((L) =>
    adminDb.batch([
      {
        text: `
          SELECT ${COST_COLUMNS}
          FROM costs
          WHERE ${L.costsActive()}
          ORDER BY cost_type, created_at DESC
          LIMIT 500
        `,
        params: [],
      },
    ]),
  )
  return rows as unknown as Cost[]
}

/**
 * Náklady jedné zakázky — pro panel na detailu zakázky. Zdroj pravdy pro
 * Náklady u probíhajících zakázek (na rozdíl od `estimated_costs`, což
 * je jen orientační odhad při zakládání).
 */
export async function getProjectCosts(projectId: string): Promise<Cost[]> {
  await requireAuth()
  const [rows] = await withLedger((L) =>
    adminDb.batch([
      {
        text: `
          SELECT ${COST_COLUMNS}
          FROM costs
          WHERE project_id = $1 AND ${L.costsActive()}
          ORDER BY created_at DESC
        `,
        params: [projectId],
      },
    ]),
  )
  return rows as unknown as Cost[]
}
