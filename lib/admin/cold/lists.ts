import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'

/** Nahrané seznamy pro obrazovku Importy (R-179, CC01). */

export type ColdListRow = {
  id: string
  name: string
  defaultIndustry: string | null
  fileName: string | null
  rowCount: number
  importedCount: number
  skippedCount: number
  /** Kolik firem ze seznamu ještě nikdo nevolal. */
  untouched: number
  createdAt: string
}

export type ColdImportsScreen =
  | { available: false }
  | { available: true; lists: ColdListRow[]; totalLeads: number; industries: string[] }

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))

export async function loadColdImports(): Promise<ColdImportsScreen> {
  try {
    const [lists, totals, industries] = await adminDb.batch([
      q`SELECT l.id, l.name, l.default_industry, l.file_name, l.row_count, l.imported_count, l.skipped_count, l.created_at,
               (SELECT count(*) FROM cold_leads c WHERE c.list_id = l.id AND c.status = 'new')::int AS untouched
        FROM cold_lists l
        ORDER BY l.created_at DESC
        LIMIT 200`,
      q`SELECT count(*)::int AS n FROM cold_leads`,
      q`SELECT DISTINCT industry FROM cold_leads WHERE industry IS NOT NULL ORDER BY industry LIMIT 200`,
    ])
    return {
      available: true,
      totalLeads: Number(totals[0]?.n ?? 0),
      industries: industries.map((r) => String(r.industry)),
      lists: lists.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        defaultIndustry: (r.default_industry as string | null) ?? null,
        fileName: (r.file_name as string | null) ?? null,
        rowCount: Number(r.row_count),
        importedCount: Number(r.imported_count),
        skippedCount: Number(r.skipped_count),
        untouched: Number(r.untouched),
        createdAt: iso(r.created_at),
      })),
    }
  } catch (err) {
    // Databáze bez migrace 165: sekce řekne, že čeká na nastavení, a nespadne.
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}
