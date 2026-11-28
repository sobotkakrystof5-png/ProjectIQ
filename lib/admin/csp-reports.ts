import 'server-only'
import { q } from '@/lib/ws/db'
import { adminDb } from '@/lib/ws/admin/db'
import type { CspViolation } from '@/lib/security/csp-report'

// Zápis hlášení porušení CSP (SP04, migrace 148). Jen počítadlo po dnech
// a kombinaci direktiva × zdroj × cesta. Nová kombinace se za den založí nejvýš
// MAX_ROWS_PER_DAY krát — kdo by posílal náhodné cesty, tabulku nenafoukne;
// už známé kombinace se dál jen počítají.

export const MAX_ROWS_PER_DAY = 500

/** Pražský den `YYYY-MM-DD` (jde do parametru, ne do textu dotazu). */
export function pragueDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(now)
}

export async function recordCspViolations(items: CspViolation[], now: Date = new Date()): Promise<number> {
  if (items.length === 0) return 0
  const day = pragueDay(now)
  const queries = items.map(
    (v) => q`
      WITH up AS (
        UPDATE csp_reports SET count = count + 1, last_at = now()
        WHERE day = ${day}::date AND directive = ${v.directive} AND source = ${v.source}
          AND path = ${v.path} AND disposition = ${v.disposition}
        RETURNING 1
      )
      INSERT INTO csp_reports (day, directive, source, path, disposition)
      SELECT ${day}::date, ${v.directive}, ${v.source}, ${v.path}, ${v.disposition}
      WHERE NOT EXISTS (SELECT 1 FROM up)
        AND (SELECT count(*) FROM csp_reports WHERE day = ${day}::date) < ${MAX_ROWS_PER_DAY}
      ON CONFLICT (day, directive, source, path, disposition)
        DO UPDATE SET count = csp_reports.count + 1, last_at = now()
    `,
  )
  await adminDb.batch(queries)
  return items.length
}

/** Úklid po 90 dnech (volá denní souhrn). */
export async function purgeOldCspReports(now: Date = new Date()): Promise<void> {
  await adminDb`DELETE FROM csp_reports WHERE day < ${pragueDay(now)}::date - 90`
}
