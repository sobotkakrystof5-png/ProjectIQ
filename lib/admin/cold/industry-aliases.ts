import 'server-only'
import { adminDb, batchTolerant, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { aliasMap, industryKey, validateAlias, type IndustryAlias } from '@/lib/admin/cold/industry'
import type { ColdResult } from '@/lib/admin/cold/calls'

/**
 * Vlastní shodné obory (R-179, CC05, migrace 166): Importy › Stejné obory.
 * Nový pár přepíše `industry_key` u firem a hovorů cold callingu, aby filtr
 * oborů i čísla viděly jeden obor. Data robota se nemění (D-C8): jeho obory se
 * sjednocují až při čtení. Bez migrace 166 platí jen vestavěné páry.
 */

const MISSING = 'Stejné obory čekají na nastavení databáze (migrace 166).'
const LABEL_MAX = 80

export const aliasesQuery = (): AdminQuery =>
  q`SELECT alias_key, alias_label, canonical_key, canonical_label FROM cold_industry_aliases ORDER BY canonical_label, alias_label`

export function mapAliases(rows: AdminRow[]): IndustryAlias[] {
  return rows.map((r) => ({
    aliasKey: String(r.alias_key),
    aliasLabel: String(r.alias_label),
    canonicalKey: String(r.canonical_key),
    canonicalLabel: String(r.canonical_label),
  }))
}

/** Vlastní páry; bez migrace 166 prázdné. */
export async function loadIndustryAliases(): Promise<IndustryAlias[]> {
  try {
    const [rows] = await adminDb.batch([aliasesQuery()])
    return mapAliases(rows)
  } catch (err) {
    if (isMissingSchema(err)) return []
    throw err
  }
}

export async function loadIndustryAliasMap(): Promise<Record<string, string>> {
  return aliasMap(await loadIndustryAliases())
}

/**
 * Stejné obory pro Importy: vlastní páry a názvy oborů k nabídce ve formuláři
 * (z cold callingu i od AI asistenta, jen čtení). Jeden požadavek; chybějící
 * tabulka (migrace 166 nebo robot) nechá svou část prázdnou.
 */
export async function loadSameIndustries(): Promise<{ aliases: IndustryAlias[]; names: string[] }> {
  const [aliases, ...nameRows] = await batchTolerant([
    aliasesQuery(),
    q`SELECT DISTINCT industry AS name FROM cold_leads WHERE industry IS NOT NULL LIMIT 300`,
    q`SELECT DISTINCT industry AS name FROM outreach_leads WHERE industry IS NOT NULL LIMIT 300`,
    q`SELECT DISTINCT industry AS name FROM outreach_calls WHERE industry IS NOT NULL LIMIT 300`,
  ])
  const out = new Map<string, string>()
  for (const rows of nameRows) {
    for (const r of rows) {
      const name = String(r.name).trim().slice(0, LABEL_MAX)
      const key = industryKey(name)
      if (key && !out.has(key)) out.set(key, name)
    }
  }
  return { aliases: mapAliases(aliases), names: [...out.values()].sort((x, y) => x.localeCompare(y, 'cs')) }
}

export type AliasAdded = { alias: IndustryAlias; leads: number }

/** Spojí obor `aliasRaw` s oborem `canonicalRaw` a přepíše klíče firem a hovorů. */
export async function addIndustryAlias(aliasRaw: string, canonicalRaw: string): Promise<ColdResult<AliasAdded>> {
  const aliasLabel = aliasRaw.trim().slice(0, LABEL_MAX)
  const canonicalLabel = canonicalRaw.trim().slice(0, LABEL_MAX)
  try {
    const existing = await loadIndustryAliases()
    const v = validateAlias(aliasLabel, canonicalLabel, existing)
    if (!v.ok) return v
    if (existing.some((a) => a.aliasKey === v.aliasKey)) return { ok: false, error: 'Tenhle obor už je s jiným spojený. Nejdřív ho odpojte.' }
    const [, leads] = await adminDb.batch([
      q`INSERT INTO cold_industry_aliases (alias_key, alias_label, canonical_key, canonical_label)
        VALUES (${v.aliasKey}, ${aliasLabel}, ${v.canonicalKey}, ${canonicalLabel})`,
      q`UPDATE cold_leads SET industry_key = ${v.canonicalKey}, updated_at = now() WHERE industry_key = ${v.aliasKey} RETURNING id`,
      q`UPDATE cold_calls SET industry_key = ${v.canonicalKey} WHERE industry_key = ${v.aliasKey}`,
    ])
    return { ok: true, alias: { aliasKey: v.aliasKey, aliasLabel, canonicalKey: v.canonicalKey, canonicalLabel }, leads: leads.length }
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') return { ok: false, error: 'Tenhle obor už je s jiným spojený. Nejdřív ho odpojte.' }
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/**
 * Odpojí pár. Firmám spojeného oboru se klíč spočítá znovu z jejich názvu oboru
 * (bez odebraného páru) a hovorům se srovná podle firmy.
 */
export async function removeIndustryAlias(aliasKey: string): Promise<ColdResult<{ alias: IndustryAlias }>> {
  try {
    const existing = await loadIndustryAliases()
    const alias = existing.find((a) => a.aliasKey === aliasKey)
    if (!alias) return { ok: false, error: 'Tohle spojení už neexistuje.' }
    const rest = aliasMap(existing.filter((a) => a.aliasKey !== aliasKey))
    const [rows] = await adminDb.batch([
      q`SELECT id, industry FROM cold_leads WHERE industry_key = ${alias.canonicalKey} AND industry IS NOT NULL`,
    ])
    const moved = rows
      .map((r) => ({ id: String(r.id), key: industryKey(String(r.industry), rest) }))
      .filter((r) => r.key && r.key !== alias.canonicalKey)
    await adminDb.batch([
      q`DELETE FROM cold_industry_aliases WHERE alias_key = ${aliasKey}`,
      q`UPDATE cold_leads l SET industry_key = m.key, updated_at = now()
        FROM jsonb_to_recordset(${JSON.stringify(moved)}::jsonb) AS m(id uuid, key text)
        WHERE l.id = m.id`,
      q`UPDATE cold_calls c SET industry_key = l.industry_key
        FROM cold_leads l
        WHERE c.lead_id = l.id AND c.industry_key = ${alias.canonicalKey} AND l.industry_key IS DISTINCT FROM ${alias.canonicalKey}`,
    ])
    return { ok: true, alias }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}
