/**
 * Efektivita (R-189): z textu úkolu vytáhne kmeny jmen, podle kterých server
 * navrhne odkaz na kontakt nebo zakázku. „Zavolat Novákovi" → „Novák".
 * Bez AI a bez databáze; výsledek je jen návrh, potvrzuje se klepnutím.
 */

/** Pádové koncovky, nejdelší první. Odtrhne se jen tehdy, když zbydou aspoň 3 znaky. */
const ENDINGS = ['ových', 'ovým', 'ovou', 'ovi', 'ové', 'ová', 'ech', 'ách', 'ami', 'ům', 'em', 'ou', 'i', 'e', 'é', 'u', 'y', 'a', 'ě', 'ů'] as const

const MIN_STEM = 3
const MAX_STEMS = 4

/** Kmen jednoho slova bez pádové koncovky („Novákovi" → „Novák", „Kovarsonu" → „Kovarson"). */
export function stemName(word: string): string {
  const lower = word.toLowerCase()
  for (const end of ENDINGS) {
    if (lower.endsWith(end) && lower.length - end.length >= MIN_STEM) return lower.slice(0, lower.length - end.length)
  }
  return lower
}

/**
 * Slova s velkým písmenem (jména, firmy) jako kmeny. První slovo věty se
 * vynechá, když vypadá jako sloveso v infinitivu („Zavolat", „Poslat").
 */
export function nameStems(text: string): string[] {
  const words = text.match(/\p{L}[\p{L}-]*/gu) ?? []
  const out: string[] = []
  words.forEach((word, index) => {
    if (word.length < MIN_STEM) return
    const first = word[0]
    if (first !== first.toUpperCase() || first === first.toLowerCase()) return
    if (index === 0 && /(?:t|ct)$/i.test(word)) return
    const stem = stemName(word)
    if (stem.length >= MIN_STEM && !out.includes(stem)) out.push(stem)
  })
  return out.slice(0, MAX_STEMS)
}

/**
 * Regulární výraz pro Postgres (`~*`): kmen na začátku slova jména nebo firmy.
 * Kmeny obsahují jen písmena a pomlčku, takže se v regexu nic nemusí escapovat.
 */
export function stemsPattern(stems: readonly string[]): string | null {
  const safe = stems.filter((s) => /^[\p{L}-]+$/u.test(s)).map((s) => s.replace(/-/g, '\\-'))
  if (safe.length === 0) return null
  return `(^|[\\s"„(/-])(${safe.join('|')})`
}
