import type { BlockReason } from '@/lib/admin/mailing/model'

/** Převod kontaktů do Newsletteru (R-222): názvy a věty, bez databáze. */

export const TRANSFER_SOURCES = {
  kontakty: 'Převedený z Kontaktů',
  hovory: 'Převedený z Hovorů',
  'ai-asistent': 'Převedený od AI asistenta',
} as const
export type TransferSource = keyof typeof TRANSFER_SOURCES
export const TRANSFER_SOURCE_KEYS = Object.keys(TRANSFER_SOURCES) as TransferSource[]

/** Verze souhlasu u převedených. Stejný text má trigger v migraci 215. */
export const RECORDED_CONSENT = 'zapsany-souhlas'
/** Kolik lidí jde převést najednou. */
export const TRANSFER_LIMIT = 200

/** Jak na tom adresa v Newsletteru je. Kdo tam není, značku nemá. */
export type NewsletterMark = 'odebira' | 'ceka' | 'odhlaseny'
export const MARK_LABEL: Record<NewsletterMark, string> = {
  odebira: 'Odebírá newsletter',
  ceka: 'Newsletter: čeká na souhlas',
  odhlaseny: 'Odhlášený z newsletteru',
}

/** Kontakt, který v Newsletteru je, ale bez souhlasu mu nic nechodí. */
export type WaitingContact = {
  contactId: string
  name: string
  company: string | null
  email: string | null
  source: TransferSource
  addedAt: string
  blocked: BlockReason | null
}

export type TransferResult = {
  /** Kontakty přidané právě teď, pro „Zpět". */
  added: string[]
  /** Kolik z nich rovnou odebírá (mají zapsaný souhlas) a kolik na souhlas čeká. */
  subscribed: number
  waiting: number
  /** Koho jsme nechali být: bez e-mailu, se zákazem nebo odmítnutím, nebo už v Newsletteru je. */
  noEmail: number
  blocked: number
  already: number
}

const count = (n: number, one: string, few: string, many: string): string => `${n} ${n === 1 ? one : n > 1 && n < 5 ? few : many}`

/** Věta do oznámení: co se stalo a koho jsme vynechali. */
export function transferSummary(r: TransferResult): { title: string; description: string | undefined } {
  const people = count(r.added.length, 'kontakt', 'kontakty', 'kontaktů')
  const verb = r.added.length === 1 ? 'přibyl' : r.added.length < 5 ? 'přibyly' : 'přibylo'
  const title = r.added.length === 0 ? 'Nikdo nový nepřibyl' : `Do Newsletteru ${verb} ${people}`
  const parts = [
    r.subscribed > 0 && count(r.subscribed, 'už odebírá', 'už odebírají', 'už odebírá'),
    r.waiting > 0 && `${count(r.waiting, 'čeká', 'čekají', 'čeká')} na souhlas`,
    r.already > 0 && count(r.already, 'tam už byl', 'tam už byli', 'tam už bylo'),
    r.blocked > 0 && count(r.blocked, 'e-maily odmítl nebo se odhlásil', 'e-maily odmítli nebo se odhlásili', 'e-maily odmítlo nebo se odhlásilo'),
    r.noEmail > 0 && `${r.noEmail} bez e-mailu`,
  ].filter((p): p is string => Boolean(p))
  return { title, description: parts.length > 0 ? `${parts.join(', ')}.` : undefined }
}
