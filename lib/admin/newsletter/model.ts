/**
 * Newsletter z vizeon.cz (R-215): čisté funkce bez databáze. Názvy míst, stav
 * slíbeného hovoru, CSV pro Ecomail a čtení záložního e-mailu z webu.
 */

import { TRANSFER_SOURCES } from './transfer-model'

/** Od kolika odběratelů má smysl začít rozesílat v Ecomailu (Kryštof 2026-12-24). */
export const ECOMAIL_FROM = 50
/** Slíbená délka hovoru v minutách. Stejné číslo je na webu (`MINUT_HOVORU`). */
export const CALL_MINUTES = 20
/** Jak dlouho po odhlášení zůstává záznam o souhlasu (zásady na vizeon.cz/gdpr). */
export const KEEP_AFTER_UNSUBSCRIBE_YEARS = 3
/** Jak dlouho držíme, co kdo otevřel a na co klikl (zásady na vizeon.cz/gdpr). */
export const KEEP_EVENTS_MONTHS = 24
export const KEEP_EVENTS_AFTER_UNSUBSCRIBE_DAYS = 30

/** Místa na webu. Názvy jsou shodné s `MISTA` v repu webu, podle nich se čte záložní e-mail. */
export const SOURCES: Record<string, string> = {
  homepage: 'Homepage, pruh dole',
  weby: 'Tvorba webů, pruh dole',
  reklama: 'Reklama, pruh dole',
  blog: 'Článek na blogu, pruh dole',
  skore: 'Skóre webu, políčko',
  'skore-weby': 'Tvorba webů, měření webu',
}
/** Místo na webu, nebo odkud jsme kontakt převedli (R-222). */
export const sourceLabel = (key: string): string => SOURCES[key] ?? (TRANSFER_SOURCES as Record<string, string>)[key] ?? key

// ─── Pohledy a hovor ─────────────────────────────────────────────────────────

export const NEWSLETTER_VIEWS = ['odebiraji', 'hovor', 'odhlaseni'] as const
export type NewsletterView = (typeof NEWSLETTER_VIEWS)[number]
export const VIEW_LABEL: Record<NewsletterView, string> = {
  odebiraji: 'Odebírají',
  hovor: 'Čekají na hovor',
  odhlaseni: 'Odhlášení',
}
export const parseView = (value: string | undefined): NewsletterView =>
  NEWSLETTER_VIEWS.find((v) => v === value) ?? 'odebiraji'

/** `none` = hovor jsme neslíbili, `waiting` = čeká na termín. */
export type CallState = 'none' | 'waiting' | 'planned' | 'done'

/** Úvod pozvánky na slíbený hovor. Kryštof ho před odesláním upraví, termín a odkaz doplní e-mail. */
export function callIntro(website: string | null, promised = true): string {
  return [
    'Dobrý den,',
    '',
    `děkuji, že odebíráte náš newsletter. ${promised ? 'Jak jsme slíbili, projdeme' : 'Pokud budete chtít, projdeme'} spolu zdarma váš web${website ? ` ${website}` : ''} a ukážu vám, co ho brzdí a na čem zapracovat. Bude to trvat ${CALL_MINUTES} minut přes Google Meet, nic instalovat nemusíte.`,
    '',
    'Doporučuji připojit se z počítače, ať dobře vidíte, co budu ukazovat. Kdyby se vám termín nehodil, odpovězte na tento e-mail a najdeme jiný.',
    '',
    'Těším se na vás.',
  ].join('\n')
}

// ─── Ecomail ─────────────────────────────────────────────────────────────────

/** `pending` = Ecomail o změně ještě neví, `error` = odmítl ji. */
export type EcomailState = 'pending' | 'synced' | 'error'
/** Odkud přišlo odhlášení: od nás, odkazem v e-mailu, nebo označil e-mail jako spam. */
export type UnsubscribedVia = 'admin' | 'ecomail' | 'spam'
export const VIA_LABEL: Record<UnsubscribedVia, string> = {
  admin: 'odhlásili jsme ho my',
  ecomail: 'odhlásil se v e-mailu',
  spam: 'označil e-mail jako spam',
}

// ─── CSV ─────────────────────────────────────────────────────────────────────

export type ExportRow = { email: string; website: string | null; source: string; confirmedAt: string }

/** Hodnota začínající =, +, - nebo @ je v Excelu vzorec, ne text; apostrof ji udrží textem. */
const cell = (value: string): string => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`

/** Sloupce pro import do Ecomailu: e-mail povinný, ostatní jako vlastní pole. */
export function subscribersCsv(rows: ExportRow[]): string {
  return [
    ['email', 'web', 'zdroj', 'souhlas_potvrzen'],
    ...rows.map((r) => [r.email, r.website ?? '', sourceLabel(r.source), r.confirmedAt.slice(0, 10)]),
  ]
    .map((row) => row.map(cell).join(','))
    .join('\r\n')
}

// ─── Záložní e-mail z webu ───────────────────────────────────────────────────

/**
 * Když ZakazIQ odběratele nepřevezme (výpadek), pošle ho web e-mailem na info@.
 * Tady se z vloženého textu toho e-mailu přečtou údaje i s důkazem souhlasu.
 * Vrací neověřený objekt pro `newsletterSubscriberSchema`, nebo `null`.
 */
export function parseFallbackMail(text: string): Record<string, unknown> | null {
  const lines = text.slice(0, 20_000).split(/\r?\n/).map((l) => l.trim())
  const read = (label: string): string | null => {
    const at = lines.findIndex((l) => l === label || l === `${label}:` || l.startsWith(`${label}:`) || l.startsWith(`${label}\t`))
    if (at === -1) return null
    const rest = lines[at].slice(label.length).replace(/^[:\t ]+/, '').trim()
    // Z tabulky v HTML e-mailu se hodnota může zkopírovat až na další řádek.
    return rest || lines.slice(at + 1).find((l) => l !== '') || null
  }
  const email = read('E-mail')
  const from = read('Odkud')
  if (!email || !from) return null
  const website = read('Web')
  return {
    email,
    website: website === 'neuvedl' ? null : website,
    source: Object.keys(SOURCES).find((key) => SOURCES[key] === from) ?? 'jinde',
    callPromised: read('Slíbený hovor')?.toLowerCase().startsWith('ano') ?? false,
    consentVersion: read('Verze souhlasu'),
    consentText: read('Znění souhlasu'),
    requestedAt: read('Přihlášeno'),
    confirmedAt: read('Potvrzeno'),
  }
}
