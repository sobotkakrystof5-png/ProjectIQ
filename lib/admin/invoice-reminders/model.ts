import { z } from 'zod'
import { addIsoDays } from '@/lib/prague-time'
import { czDate, invoiceEmailTemplateSchema, type InvoiceEmailTemplate } from '@/lib/admin/invoice-email-template'

/**
 * Připomínka splatnosti faktury den předem (R-194) — čistá pravidla bez
 * databáze. Stejné funkce říkají záložce Finance › Připomínky, co se stane,
 * a cronu, co má poslat, takže se obrazovka a skutečnost nemůžou rozejít.
 *
 * Bez `server-only`: text a náhled připomínky počítá i formulář v prohlížeči.
 */

export const REMINDER_KIND = 'before_due' as const

/** Kolikrát se smí odeslání zkusit, než se to vzdá (cron běží jednou denně). */
export const MAX_REMINDER_ATTEMPTS = 3

/** Jak daleko dopředu záložka ukazuje nezaplacené faktury. */
export const UPCOMING_DAYS = 60

export const DEFAULT_REMINDER_TEMPLATE: InvoiceEmailTemplate = {
  subject: 'Připomínka: faktura {cislo} je splatná {splatnost}',
  body:
    'Dobrý den,\n\n' +
    'jen krátce připomínám, že faktura {cislo} na {castka} je splatná {splatnost}. ' +
    'Pro jistotu ji posílám znovu v příloze, platební údaje najdete v ní.\n\n' +
    'Pokud už je zaplacená, děkuju a tenhle e-mail prosím neřešte.\n\n' +
    '{dodavatel}',
}

export type ReminderSettings = {
  enabled: boolean
  template: InvoiceEmailTemplate
  /** Uložený vlastní text; `false` = výchozí. */
  custom: boolean
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: true,
  template: { ...DEFAULT_REMINDER_TEMPLATE },
  custom: false,
}

/** Rozbor uloženého `admin_settings.invoice_reminders`. Nikdy nespadne. */
export function parseReminderSettings(raw: unknown): ReminderSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_REMINDER_SETTINGS, template: { ...DEFAULT_REMINDER_TEMPLATE } }
  const value = raw as { enabled?: unknown; template?: unknown }
  const enabled = typeof value.enabled === 'boolean' ? value.enabled : true
  const parsed = invoiceEmailTemplateSchema.safeParse(value.template)
  return parsed.success
    ? { enabled, template: parsed.data, custom: true }
    : { enabled, template: { ...DEFAULT_REMINDER_TEMPLATE }, custom: false }
}

export const reminderSettingsSchema = z.object({
  enabled: z.boolean(),
  template: invoiceEmailTemplateSchema.nullable(),
})

/** Den, kdy připomínka odchází: den před splatností. */
export function reminderDay(dueOn: string): string {
  return addIsoDays(dueOn, -1)
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type ReminderInvoice = {
  issuedOn: string
  dueOn: string | null
  paidOn: string | null
  cancelled: boolean
  amount: number
  remindersOff: boolean
  email: string | null
  /** Vystavená tady (má číslo z řady), PDF se vyrobí. */
  issuedHere: boolean
  /** Vystavená tady a odeslaná klientovi z adminu. */
  sentAt: string | null
  /** Nahraný archiv s uloženým PDF. */
  hasStoredPdf: boolean
}

export type ReminderPlan =
  /** Odejde ráno daného dne. */
  | { kind: 'scheduled'; on: string }
  /** Je čas teď (den před splatností, nebo v den splatnosti po výpadku). */
  | { kind: 'due' }
  | { kind: 'paid' }
  | { kind: 'cancelled' }
  | { kind: 'no_due_date' }
  | { kind: 'nothing_to_pay' }
  | { kind: 'off' }
  | { kind: 'no_email' }
  /** Vystavená tady, ale klientovi zatím neodešla. */
  | { kind: 'not_sent' }
  /** Nahraná bez PDF — nebylo by co přiložit. */
  | { kind: 'no_pdf' }
  /** Splatnost hned den po vystavení, připomínka by přišla s fakturou. */
  | { kind: 'too_short' }
  /** Splatnost už prošla. */
  | { kind: 'passed' }

/**
 * Co se s připomínkou stane. Pořadí kontrol je zároveň pořadí, ve kterém je
 * důvod užitečný: zaplacená faktura neřeší chybějící e-mail.
 */
export function reminderPlan(inv: ReminderInvoice, today: string): ReminderPlan {
  if (inv.cancelled) return { kind: 'cancelled' }
  if (inv.paidOn) return { kind: 'paid' }
  if (!inv.dueOn) return { kind: 'no_due_date' }
  if (!(inv.amount > 0)) return { kind: 'nothing_to_pay' }
  if (inv.dueOn < today) return { kind: 'passed' }
  const day = reminderDay(inv.dueOn)
  if (inv.issuedOn >= day) return { kind: 'too_short' }
  if (inv.remindersOff) return { kind: 'off' }
  if (!inv.email || !EMAIL.test(inv.email)) return { kind: 'no_email' }
  if (inv.issuedHere && !inv.sentAt) return { kind: 'not_sent' }
  if (!inv.issuedHere && !inv.hasStoredPdf) return { kind: 'no_pdf' }
  // Den před splatností, a když tehdy cron neproběhl nebo selhal, ještě
  // v den splatnosti. Po ní už ne — to je upomínka, ne připomínka.
  if (today >= day) return { kind: 'due' }
  return { kind: 'scheduled', on: day }
}

export type ReminderRecord = {
  status: 'sending' | 'sent' | 'failed' | 'unknown'
  attempts: number
  sentAt: string | null
  error: string | null
  deliveryStatus: string | null
}

/** Smí cron připomínku (znovu) zabrat? */
export function canRetry(record: Pick<ReminderRecord, 'status' | 'attempts'> | null): boolean {
  if (!record) return true
  return record.status === 'failed' && record.attempts < MAX_REMINDER_ATTEMPTS
}

export type ReminderTone = 'outline' | 'neutral' | 'signal' | 'danger'

/**
 * Popisek stavu pro řádek v záložce. `record` je už založená připomínka
 * k téže splatnosti (odeslaná, nepovedená…), ta má přednost před plánem.
 */
export function reminderStateView(
  plan: ReminderPlan,
  record: ReminderRecord | null,
  enabled: boolean,
): { label: string; tone: ReminderTone; hint: string | null } {
  if (record?.status === 'sent') {
    const view = deliveryLabel(record.deliveryStatus)
    return { label: view.label, tone: view.tone, hint: record.sentAt ? `Odesláno ${record.sentAt}` : null }
  }
  if (record?.status === 'unknown') {
    return {
      label: 'Nevíme, jestli odešla',
      tone: 'danger',
      hint: 'Odesílání se přerušilo. Sama se znovu nepošle, ať klient nedostane dvě. Případně pošlete fakturu z detailu.',
    }
  }
  if (record?.status === 'sending') return { label: 'Odesílá se', tone: 'neutral', hint: null }
  const failed = record?.status === 'failed'
  if (failed && !canRetry(record)) {
    return { label: 'Neodešla', tone: 'danger', hint: 'Ani třetí pokus nevyšel. Pošlete fakturu z detailu.' }
  }

  switch (plan.kind) {
    case 'scheduled':
      if (!enabled) return { label: 'Připomínky jsou vypnuté', tone: 'neutral', hint: null }
      return { label: `Odejde ${czDate(plan.on)} dopoledne`, tone: 'outline', hint: null }
    case 'due':
      if (!enabled) return { label: 'Připomínky jsou vypnuté', tone: 'neutral', hint: null }
      return failed
        ? { label: 'Neodešla, zkusím znovu', tone: 'signal', hint: record?.error ?? null }
        : { label: 'Odejde při nejbližším běhu', tone: 'outline', hint: null }
    case 'off':
      return { label: 'Nepřipomínat', tone: 'neutral', hint: null }
    case 'no_email':
      return { label: 'Chybí e-mail', tone: 'signal', hint: 'Doplňte e-mail klienta u zakázky, nebo fakturu pošlete z detailu.' }
    case 'not_sent':
      return { label: 'Faktura neodešla', tone: 'signal', hint: 'Připomínka jde jen k faktuře, kterou klient dostal. Pošlete ji z detailu.' }
    case 'no_pdf':
      return { label: 'Bez PDF', tone: 'neutral', hint: 'Nahraná faktura nemá PDF, nebylo by co přiložit.' }
    case 'too_short':
      return { label: 'Bez připomínky', tone: 'neutral', hint: 'Splatnost je hned den po vystavení.' }
    case 'passed':
      return { label: 'Po splatnosti', tone: 'danger', hint: null }
    case 'nothing_to_pay':
      return { label: 'Není co platit', tone: 'neutral', hint: null }
    case 'no_due_date':
      return { label: 'Bez splatnosti', tone: 'neutral', hint: null }
    case 'paid':
      return { label: 'Zaplaceno', tone: 'outline', hint: null }
    case 'cancelled':
      return { label: 'Stornováno', tone: 'neutral', hint: null }
  }
}

/** Stav doručení od Resendu (R-146) jako štítek odeslané připomínky. */
export function deliveryLabel(status: string | null): { label: string; tone: ReminderTone } {
  switch (status) {
    case 'delivered':
      return { label: 'Doručeno', tone: 'outline' }
    case 'delayed':
      return { label: 'Zdržuje se', tone: 'signal' }
    case 'bounced':
    case 'failed':
    case 'suppressed':
      return { label: 'Nedorazila', tone: 'danger' }
    case 'complained':
      return { label: 'Ve spamu', tone: 'danger' }
    default:
      return { label: 'Odesláno', tone: 'outline' }
  }
}
