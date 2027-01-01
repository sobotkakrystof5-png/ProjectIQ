/** Souhlas s obchodními e-maily (R-220): názvy a výchozí otázka, bez databáze. */

export const CONSENT_SOURCES = {
  call: 'V hovoru',
  meeting: 'Na schůzce',
  message: 'Zprávou nebo e-mailem',
  form: 'Ve formuláři nebo smlouvě',
} as const
export type ConsentSource = keyof typeof CONSENT_SOURCES
export const CONSENT_SOURCE_KEYS = Object.keys(CONSENT_SOURCES) as ConsentSource[]

/** `client` = výjimka pro klienty podle § 7 odst. 3 zákona 480/2004 Sb. */
export type ConsentBasis = 'consent' | 'client'

/** Otázka do hovoru. Odpověď se nepředvyplňuje, tu musí zapsat ten, kdo ji slyšel. */
export const CONSENT_QUESTION = 'Můžu vám občas poslat e-mail s tipy a nabídkou k webu?'

/** Jak dlouho po odvolání nebo odhlášení držíme doklad o souhlasu. */
export const KEEP_CONSENT_YEARS = 3

export type Consent = {
  id: string
  basis: ConsentBasis
  source: ConsentSource
  givenAt: string
  question: string | null
  answer: string
}

const czDate = (iso: string): string =>
  new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(iso))

/** „12. 12. 2026, v hovoru" nebo „klient od 12. 12. 2026". */
export function consentLabel(c: { basis: ConsentBasis; source: ConsentSource; givenAt: string }): string {
  return c.basis === 'client' ? `klient od ${czDate(c.givenAt)}` : `${czDate(c.givenAt)}, ${CONSENT_SOURCES[c.source].toLocaleLowerCase('cs-CZ')}`
}

/** Proč člověku píšeme, do patičky e-mailu. Jen to, co máme zapsané. */
export function consentReason(c: { basis: ConsentBasis; givenAt: string }): string {
  return c.basis === 'client' ? 'Píšu vám, protože jste můj klient.' : `Píšu vám, protože jste s tím ${czDate(c.givenAt)} souhlasili.`
}
