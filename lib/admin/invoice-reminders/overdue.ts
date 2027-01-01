import { czDate, formatInvoiceAmount } from '@/lib/admin/invoice-email-template'

/**
 * Upomínka k faktuře po splatnosti (R-223) — čistá pravidla a text, bez
 * databáze. Na rozdíl od připomínky den předem (R-194) neodchází sama:
 * posílá ji Kryštof z detailu faktury a text si před odesláním může upravit.
 *
 * Upomínky k jedné splatnosti se číslují (`overdue_1`, `overdue_2`, …) a další
 * navazuje na předchozí. Vrácená upomínka se nepočítá, klient ji nedostal.
 */

export const MAX_OVERDUE_LEVEL = 9

const KIND = /^overdue_([1-9])$/

export function overdueKind(level: number): string {
  return `overdue_${level}`
}

/** Pořadí upomínky z druhu v databázi; `null` = není to upomínka. */
export function overdueLevel(kind: string): number | null {
  const match = KIND.exec(kind)
  return match ? Number(match[1]) : null
}

/** „Připomínka" / „2. upomínka" — pro výpisy a zvonek. */
export function reminderKindLabel(kind: string): string {
  const level = overdueLevel(kind)
  return level === null ? 'Připomínka' : `${level}. upomínka`
}

/** Stavy od Resendu, při kterých klient e-mail nedostal. */
export const UNDELIVERED = ['bounced', 'failed', 'suppressed'] as const

export function wasUndelivered(deliveryStatus: string | null): boolean {
  return (UNDELIVERED as readonly string[]).includes(deliveryStatus ?? '')
}

/** 1 den, 2 dny, 5 dní. */
export function czDays(days: number): string {
  if (days === 1) return '1 den'
  return days >= 2 && days <= 4 ? `${days} dny` : `${days} dní`
}

export type OverdueEmailInput = {
  level: number
  number: string
  amount: number
  currency: string
  dueOn: string
  daysOverdue: number
  issuerName: string
  /** Faktura už klientovi z adminu odešla → „posílám znovu". */
  alreadySent: boolean
  /** Na faktuře chybí účet → text neslibuje platební údaje v příloze. */
  missingAccount?: boolean
  /** Den předchozí doručené upomínky (ISO), u první `null`. */
  previousOn: string | null
}

/** Předvyplněný předmět a text. První je zdvořilá, další navazuje na předchozí. */
export function buildOverdueEmail(input: OverdueEmailInput): { subject: string; text: string } {
  const amount = formatInvoiceAmount(input.amount, input.currency)
  const due = czDate(input.dueOn)
  const late = czDays(input.daysOverdue)
  const attachment = `Fakturu posílám ${input.alreadySent ? 'znovu ' : ''}v příloze${input.missingAccount ? '' : ', platební údaje najdete v ní'}.`
  const sign = input.issuerName.trim()

  const paragraphs =
    input.level <= 1 || !input.previousOn
      ? [
          'Dobrý den,',
          `faktura ${input.number} na ${amount} byla splatná ${due} a platbu u sebe zatím nevidím. Dnes je ${late} po splatnosti.`,
          `Prosím o úhradu v nejbližších dnech. ${attachment}`,
          'Pokud jste ji mezitím zaplatili, děkuju a tenhle e-mail prosím neřešte. Kdyby byl s platbou problém, stačí odpovědět a domluvíme se.',
        ]
      : [
          'Dobrý den,',
          `navazuju na upomínku z ${czDate(input.previousOn)}. Faktura ${input.number} na ${amount} byla splatná ${due}, dnes je ${late} po splatnosti a platbu u sebe pořád nevidím.`,
          `Prosím o úhradu, nebo mi odpovězte, kdy platba přijde. ${attachment}`,
          'Pokud jste ji mezitím zaplatili, děkuju a tenhle e-mail prosím neřešte.',
        ]
  if (sign) paragraphs.push(sign)

  return {
    subject:
      input.level <= 1
        ? `Upomínka: faktura ${input.number} je po splatnosti`
        : `${input.level}. upomínka: faktura ${input.number} je ${late} po splatnosti`,
    text: paragraphs.join('\n\n'),
  }
}
