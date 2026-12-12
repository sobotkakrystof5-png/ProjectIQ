import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { MISSING, type ColdResult } from '@/lib/admin/cold/calls'
import { COLD_LIMITS, industryKey } from '@/lib/admin/cold/columns'
import { loadIndustryAliasMap } from '@/lib/admin/cold/industry-aliases'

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
  /** Kolik firem ze seznamu nemá obor (Přehled podle oborů je pak nevidí). */
  withoutIndustry: number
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
               (SELECT count(*) FROM cold_leads c WHERE c.list_id = l.id AND c.status = 'new')::int AS untouched,
               (SELECT count(*) FROM cold_leads c WHERE c.list_id = l.id AND c.industry_key IS NULL)::int AS without_industry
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
        withoutIndustry: Number(r.without_industry ?? 0),
        createdAt: iso(r.created_at),
      })),
    }
  } catch (err) {
    // Databáze bez migrace 165: sekce řekne, že čeká na nastavení, a nespadne.
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

export type ColdListIndustryOk = { listName: string; count: number; industry: string; leadIds: string[] }

/**
 * Obor pro firmy seznamu, které ho nemají (R-192): doplní ho firmám i jejich
 * hovorům (Přehled podle oborů čte obor z hovoru) a seznamu jako výchozí.
 * Firmy s oborem zůstávají, jak jsou. Vrací id změněných firem pro Zpět.
 */
export async function setColdListIndustry(listId: string, raw: string): Promise<ColdResult<ColdListIndustryOk>> {
  const industry = raw.trim().slice(0, COLD_LIMITS.industry)
  if (!industry) return { ok: false, error: 'Napište prosím obor.' }
  const key = industryKey(industry, await loadIndustryAliasMap())
  if (!key) return { ok: false, error: 'Oboru nejde rozumět. Zkuste třeba Kadeřnictví.' }
  try {
    const [leads, , list] = await adminDb.batch([
      q`UPDATE cold_leads SET industry = ${industry}, industry_key = ${key}, updated_at = now()
         WHERE list_id = ${listId} AND industry_key IS NULL
        RETURNING id::text AS id`,
      q`UPDATE cold_calls c SET industry_key = ${key}
          FROM cold_leads l
         WHERE l.id = c.lead_id AND l.list_id = ${listId} AND l.industry_key = ${key} AND c.industry_key IS NULL`,
      q`UPDATE cold_lists SET default_industry = COALESCE(default_industry, ${industry}) WHERE id = ${listId} RETURNING name`,
    ])
    if (list.length === 0) return { ok: false, error: 'Seznam nenalezen.' }
    return { ok: true, listName: String(list[0].name), count: leads.length, industry, leadIds: leads.map((r) => String(r.id)) }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/** Zpět u doplnění oboru: jen firmy, které ho od té doby nikdo nezměnil. */
export async function undoColdListIndustry(listId: string, industry: string, leadIds: string[]): Promise<ColdResult> {
  try {
    await adminDb.batch([
      q`UPDATE cold_calls c SET industry_key = NULL
          FROM cold_leads l
         WHERE l.id = c.lead_id AND l.id = ANY(${leadIds}::uuid[]) AND l.industry = ${industry} AND c.industry_key = l.industry_key`,
      q`UPDATE cold_leads SET industry = NULL, industry_key = NULL, updated_at = now()
         WHERE id = ANY(${leadIds}::uuid[]) AND list_id = ${listId} AND industry = ${industry}`,
      q`UPDATE cold_lists SET default_industry = NULL WHERE id = ${listId} AND default_industry = ${industry}`,
    ])
    return { ok: true }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}
