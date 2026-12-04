import { nameKey } from '@/lib/contacts/normalize'

/**
 * Jednotné obory cold callingu a AI asistenta (R-179, CC05, plán oddíl 6).
 * Čisté funkce bez databáze. Klíč oboru = `nameKey` (bez diakritiky, malá
 * písmena) a pak tabulka shodných názvů: vestavěná pro obory péče o tělo
 * (R-168) a vlastní páry z tabulky `cold_industry_aliases` (Importy › Stejné obory).
 */

/** Nejdelší klíč oboru (stejný strop jako sloupec `industry_key`). */
export const INDUSTRY_KEY_MAX = 80

/** Shodné názvy: klíč zápisu → klíč oboru. Jen obory, které ZakazIQ cílí (R-168). */
export const BUILTIN_INDUSTRY_ALIASES: Readonly<Record<string, string>> = {
  kadernice: 'kadernictvi',
  kadernik: 'kadernictvi',
  'kadernicky salon': 'kadernictvi',
  'kadernicke studio': 'kadernictvi',
  'damske kadernictvi': 'kadernictvi',
  'panske kadernictvi': 'barber',
  barbershop: 'barber',
  'barber shop': 'barber',
  holicstvi: 'barber',
  holic: 'barber',
  kosmeticka: 'kosmetika',
  'kosmeticky salon': 'kosmetika',
  'kosmeticke studio': 'kosmetika',
  'nehtove studio': 'nehty',
  'nehtovy salon': 'nehty',
  manikura: 'nehty',
  'manikura a pedikura': 'nehty',
  nehtarka: 'nehty',
  rasy: 'rasy a oboci',
  'prodluzovani ras': 'rasy a oboci',
  'lash studio': 'rasy a oboci',
  'oboci a rasy': 'rasy a oboci',
  masaz: 'masaze',
  'masazni salon': 'masaze',
  'masazni studio': 'masaze',
  maser: 'masaze',
  maserka: 'masaze',
  tattoo: 'tetovani',
  'tattoo studio': 'tetovani',
  'tetovaci studio': 'tetovani',
  tetovac: 'tetovani',
  fyzioterapeut: 'fyzioterapie',
  fyzio: 'fyzioterapie',
  rehabilitace: 'fyzioterapie',
  chiropraktik: 'chiropraxe',
}

/** Klíč zápisu bez tabulky shodných názvů („Kadeřnictví" → „kadernictvi"). */
export function industryBaseKey(raw: string | null | undefined): string | null {
  const key = nameKey(String(raw ?? '').replace(/[-_/]/g, ' ')).slice(0, INDUSTRY_KEY_MAX).trim()
  return key === '' ? null : key
}

/**
 * Klíč po tabulce shodných názvů. Vlastní páry mají přednost, pak vestavěné;
 * vlastní pár smí mířit na obor, který má vestavěný pár (jeden krok navíc).
 */
export function canonicalIndustry(key: string | null, custom: Readonly<Record<string, string>> = {}): string | null {
  if (!key) return null
  const first = custom[key] ?? BUILTIN_INDUSTRY_ALIASES[key] ?? key
  return custom[first] ?? BUILTIN_INDUSTRY_ALIASES[first] ?? first
}

/** Klíč oboru pro uložení i čísla: `nameKey` + tabulka shodných názvů. */
export function industryKey(raw: string | null | undefined, custom: Readonly<Record<string, string>> = {}): string | null {
  return canonicalIndustry(industryBaseKey(raw), custom)
}

/** Vlastní pár „tenhle obor = tamten". */
export type IndustryAlias = { aliasKey: string; aliasLabel: string; canonicalKey: string; canonicalLabel: string }

/**
 * Kontrola nového páru: oba názvy musí dát klíč, nesmí být stejné a cíl nesmí
 * sám být přesměrovaný jinam (řetězy by se nedaly vrátit jedním Zpět).
 */
export function validateAlias(
  aliasRaw: string,
  canonicalRaw: string,
  existing: readonly IndustryAlias[],
): { ok: true; aliasKey: string; canonicalKey: string } | { ok: false; error: string } {
  const aliasKey = industryBaseKey(aliasRaw)
  const target = industryBaseKey(canonicalRaw)
  if (!aliasKey || !target) return { ok: false, error: 'Vyplňte oba obory.' }
  const canonicalKey = canonicalIndustry(target, Object.fromEntries(existing.map((a) => [a.aliasKey, a.canonicalKey])))
  if (!canonicalKey || canonicalKey === aliasKey) return { ok: false, error: 'Tohle je jeden a tentýž obor.' }
  if (existing.some((a) => a.canonicalKey === aliasKey)) {
    return { ok: false, error: 'Na tenhle obor už jiný obor odkazuje. Spojte je obráceně.' }
  }
  return { ok: true, aliasKey, canonicalKey }
}

export const aliasMap = (aliases: readonly IndustryAlias[]): Record<string, string> =>
  Object.fromEntries(aliases.map((a) => [a.aliasKey, a.canonicalKey]))
