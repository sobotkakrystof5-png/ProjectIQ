import { nameKey, normalizeEmail, normalizeIco, normalizePhone, trimOrNull } from '@/lib/contacts/normalize'

/**
 * Sloupce seznamu pro cold calling (R-179, plán oddíl 5): automatické přiřazení
 * podle hlaviček a převod řádku na firmu. Čisté funkce bez databáze.
 */

export const COLD_FIELDS = ['company', 'contact_name', 'phone', 'email', 'website', 'industry', 'city', 'ico', 'note'] as const
export type ColdField = (typeof COLD_FIELDS)[number]

export const COLD_FIELD_LABELS: Record<ColdField, string> = {
  company: 'Firma',
  contact_name: 'Jméno',
  phone: 'Telefon',
  email: 'E-mail',
  website: 'Web',
  industry: 'Obor',
  city: 'Město',
  ico: 'IČO',
  note: 'Poznámka',
}

/** Index sloupce pro každé pole, nebo `null`, když se pole nečte. */
export type ColumnMapping = Record<ColdField, number | null>

export const EMPTY_MAPPING: ColumnMapping = {
  company: null,
  contact_name: null,
  phone: null,
  email: null,
  website: null,
  industry: null,
  city: null,
  ico: null,
  note: null,
}

/** Délky odpovídají CHECK v migraci 165. */
export const COLD_LIMITS = { company: 200, contact_name: 120, email: 254, website: 300, industry: 80, city: 120, note: 2000 } as const

/** Hlavičky, jak je lidé píšou (bez diakritiky, malými písmeny). */
const ALIASES: Record<ColdField, string[]> = {
  company: ['firma', 'nazev', 'nazev firmy', 'spolecnost', 'obchodni jmeno', 'organizace', 'company', 'company name', 'business', 'subjekt'],
  contact_name: ['jmeno', 'kontakt', 'kontaktni osoba', 'osoba', 'jmeno a prijmeni', 'majitel', 'jednatel', 'contact', 'contact name', 'name'],
  phone: ['telefon', 'tel', 'mobil', 'cislo', 'telefonni cislo', 'tel cislo', 'phone', 'phone number', 'mobile'],
  email: ['email', 'e mail', 'mail', 'e mailova adresa'],
  website: ['web', 'www', 'website', 'url', 'stranky', 'webove stranky', 'web stranky'],
  industry: ['obor', 'kategorie', 'segment', 'odvetvi', 'cinnost', 'industry', 'category'],
  city: ['mesto', 'obec', 'lokalita', 'misto', 'city', 'town'],
  ico: ['ico', 'ic', 'ico firmy', 'identifikacni cislo', 'company id'],
  note: ['poznamka', 'poznamky', 'popis', 'note', 'notes', 'komentar'],
}

/** Hlavička na porovnání: bez diakritiky, interpunkce a teček. */
export function headerKey(raw: string): string {
  return nameKey(raw.replace(/[-_/]/g, ' ')).replace(/\./g, '').trim()
}

/**
 * Přiřazení podle hlaviček: nejdřív přesná shoda, pak hlavička, která alias obsahuje
 * („Telefon firmy"). Každý sloupec dostane nejvýš jedno pole.
 */
export function guessMapping(headers: string[]): { mapping: ColumnMapping; matched: number } {
  const keys = headers.map(headerKey)
  const mapping: ColumnMapping = { ...EMPTY_MAPPING }
  const used = new Set<number>()
  let matched = 0
  for (const pass of ['exact', 'contains'] as const) {
    for (const field of COLD_FIELDS) {
      if (mapping[field] !== null) continue
      const idx = keys.findIndex((key, i) => {
        if (used.has(i) || key === '') return false
        return ALIASES[field].some((alias) =>
          pass === 'exact' ? key === alias : alias.length >= 3 && (` ${key} `).includes(` ${alias} `),
        )
      })
      if (idx >= 0) {
        mapping[field] = idx
        used.add(idx)
        matched++
      }
    }
  }
  return { mapping, matched }
}

/**
 * Přiřazení podle obsahu pro tabulku bez hlavičky: sloupec, kde je většina
 * hodnot telefon (e-mail, web), dostane to pole. Ostatní volí Kryštof.
 */
export function guessByContent(rows: string[][]): ColumnMapping {
  const mapping: ColumnMapping = { ...EMPTY_MAPPING }
  const sample = rows.slice(0, 50)
  const width = Math.max(0, ...sample.map((r) => r.length))
  const share = (col: number, test: (v: string) => boolean) => {
    const values = sample.map((r) => r[col] ?? '').filter((v) => v !== '')
    return values.length === 0 ? 0 : values.filter(test).length / values.length
  }
  const used = new Set<number>()
  const pick = (field: ColdField, test: (v: string) => boolean) => {
    for (let col = 0; col < width; col++) {
      if (!used.has(col) && share(col, test) >= 0.6) {
        mapping[field] = col
        used.add(col)
        return
      }
    }
  }
  pick('email', (v) => normalizeEmail(v) !== null)
  pick('phone', (v) => normalizePhone(v) !== null && v.replace(/\D/g, '').length >= 9)
  pick('website', (v) => normalizeWebsite(v) !== null && !v.includes('@'))
  // První textový sloupec, který nic jiného není, je nejspíš firma.
  for (let col = 0; col < width; col++) {
    if (!used.has(col) && share(col, (v) => /[a-zA-Zá-žÁ-Ž]/.test(v)) >= 0.6) {
      mapping.company = col
      break
    }
  }
  return mapping
}

/** Web jen `http(s)`; bez schématu se doplní `https://`. Jinak `null`. */
export function normalizeWebsite(raw: string | null | undefined): string | null {
  const text = trimOrNull(raw)
  if (!text || /\s/.test(text) || text.includes('@')) return null
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`
  try {
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!url.hostname.includes('.')) return null
    const out = url.toString()
    return out.length <= COLD_LIMITS.website ? out : null
  } catch {
    return null
  }
}

/** Klíč oboru pro čísla a srovnání (CC05 přidá tabulku shodných názvů). */
export function industryKey(raw: string | null | undefined): string | null {
  const key = nameKey(raw).slice(0, COLD_LIMITS.industry).trim()
  return key === '' ? null : key
}

export type ColdRow = {
  company: string
  contact_name: string | null
  phone: string
  email: string | null
  website: string | null
  ico: string | null
  city: string | null
  industry: string | null
  industry_key: string | null
  note: string | null
}

export type RowSkip = 'no_phone' | 'bad_phone' | 'no_name'

/** Proč se řádek nenahraje: chyba v řádku, nebo firmu už známe (D-C1). */
export type SkipReason = RowSkip | 'in_file' | 'do_not_call' | 'cold' | 'calls' | 'contact' | 'assistant'

export const SKIP_LABELS: Record<SkipReason, string> = {
  no_phone: 'bez telefonu',
  bad_phone: 'telefon, kterému nejde rozumět',
  no_name: 'bez názvu firmy i jména',
  in_file: 'dvakrát v souboru',
  do_not_call: 'na seznamu Nevolat',
  cold: 'už v cold callingu',
  calls: 'už v Hovorech',
  contact: 'už v Kontaktech',
  assistant: 'už u AI asistenta',
}

const cut = (value: string | null, max: number): string | null => (value === null ? null : value.slice(0, max).trim() || null)

/** Řádek tabulky → firma, nebo důvod, proč se přeskočí. */
export function normalizeRow(
  cells: string[],
  mapping: ColumnMapping,
  defaultIndustry: string | null = null,
): { ok: true; row: ColdRow } | { ok: false; reason: RowSkip } {
  const get = (field: ColdField): string | null => {
    const idx = mapping[field]
    return idx === null ? null : trimOrNull(cells[idx])
  }
  const rawPhone = get('phone')
  if (!rawPhone) return { ok: false, reason: 'no_phone' }
  const phone = normalizePhone(rawPhone)
  if (!phone) return { ok: false, reason: 'bad_phone' }

  const contactName = cut(get('contact_name'), COLD_LIMITS.contact_name)
  const company = cut(get('company'), COLD_LIMITS.company) ?? contactName
  if (!company) return { ok: false, reason: 'no_name' }

  const industry = cut(get('industry') ?? trimOrNull(defaultIndustry), COLD_LIMITS.industry)
  const ico = normalizeIco(get('ico'))
  return {
    ok: true,
    row: {
      company,
      contact_name: contactName,
      phone,
      email: (() => {
        const e = normalizeEmail(get('email'))
        return e && e.length <= COLD_LIMITS.email ? e : null
      })(),
      website: normalizeWebsite(get('website')),
      ico: ico && /^[0-9]{8,10}$/.test(ico) ? ico : null,
      city: cut(get('city'), COLD_LIMITS.city),
      industry,
      industry_key: industryKey(industry),
      note: cut(get('note'), COLD_LIMITS.note),
    },
  }
}
