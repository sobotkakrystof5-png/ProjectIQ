import { barber, chiropraxe, fyzioterapie, kadernictvi, kosmetika, masaze, nehty, rasyOboci, tetovani } from './pece'
import type { IndustryKey, IndustryTemplate } from './types'
import { vlastni } from './vlastni'

export * from './types'
export { templateSeedQueries } from './seed'

/** Pořadí = pořadí v průvodci Nový byznys, „Jiný obor“ vždy poslední (R-168). */
export const INDUSTRY_TEMPLATES: readonly IndustryTemplate[] = [
  kadernictvi,
  barber,
  kosmetika,
  nehty,
  rasyOboci,
  masaze,
  tetovani,
  fyzioterapie,
  chiropraxe,
  vlastni,
]

/**
 * Obory z doby před R-168. Byznys si klíč v `ws.businesses.industry` nechává
 * (sloupec nemá CHECK), jen se mu ukáže nový název. Řemesla spadnou na Jiný obor.
 */
const LEGACY_KEYS: Readonly<Record<string, IndustryKey>> = {
  'kadernictvi-kosmetika': 'kadernictvi',
}

export function getIndustryTemplate(key: string): IndustryTemplate {
  const k = LEGACY_KEYS[key] ?? key
  return INDUSTRY_TEMPLATES.find((t) => t.key === k) ?? vlastni
}

export const isIndustryKey = (key: string): key is IndustryKey => INDUSTRY_TEMPLATES.some((t) => t.key === key)
