import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { addIsoDays, getPragueTodayISO, isoToPragueDateAndTime } from '@/lib/prague-time'
import { czDate } from '@/lib/admin/invoice-email-template'
import {
  DEFAULT_REMINDER_SETTINGS,
  DEFAULT_REMINDER_TEMPLATE,
  parseReminderSettings,
  REMINDER_KIND,
  reminderPlan,
  reminderStateView,
  UPCOMING_DAYS,
  type ReminderPlan,
  type ReminderRecord,
  type ReminderSettings,
  type ReminderTone,
} from './model'
import { reminderKindLabel } from './overdue'
import type { InvoiceEmailTemplate } from '@/lib/admin/invoice-email-template'

/**
 * Připomínky splatnosti (R-194): nastavení, vypnutí u faktury a data pro
 * záložku Finance › Připomínky. Odeslání je v `send.ts`.
 *
 * Do migrace 180 nic z toho nespadne: nastavení se čte přes `to_jsonb`,
 * a bez tabulky `invoice_reminders` záložka řekne, že čeká na migraci.
 */

const UNDEFINED = new Set(['42703', '42P01'])
const missingSchema = (err: unknown) => UNDEFINED.has((err as { code?: string })?.code ?? '')

let ready: boolean | null = null

/** Jen pro testy. */
export function resetRemindersReadyForTests(): void {
  ready = null
}

/** Je migrace 180 venku? Pamatuje si jen „ano", ať běžící server migraci pozná hned. */
export async function isRemindersReady(): Promise<boolean> {
  if (ready === true) return true
  const rows = await adminDb<{ ok: boolean }>`
    SELECT to_regclass('invoice_reminders') IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'invoices' AND column_name = 'reminders_off'
       ) AS ok
  `
  ready = rows[0]?.ok === true ? true : null
  return ready === true
}

export async function loadReminderSettings(): Promise<ReminderSettings> {
  try {
    const rows = await adminDb<{ value: unknown }>`
      SELECT to_jsonb(s) -> 'invoice_reminders' AS value FROM admin_settings s WHERE s.id = true LIMIT 1
    `
    return parseReminderSettings(rows[0]?.value ?? null)
  } catch (err) {
    console.error('[Připomínky faktur] Nastavení se nepodařilo přečíst, platí výchozí.', err instanceof Error ? err.message : String(err))
    return { ...DEFAULT_REMINDER_SETTINGS, template: { ...DEFAULT_REMINDER_TEMPLATE } }
  }
}

/**
 * Uloží vypínač a text. `template: null` = výchozí text (uložený se smaže).
 */
export async function saveReminderSettings(next: {
  enabled: boolean
  template: InvoiceEmailTemplate | null
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await adminDb`
      INSERT INTO admin_settings (id, invoice_reminders, updated_at)
      VALUES (true, ${JSON.stringify(next)}::jsonb, now())
      ON CONFLICT (id) DO UPDATE SET invoice_reminders = EXCLUDED.invoice_reminders, updated_at = now()
    `
    return { ok: true }
  } catch (err) {
    if (missingSchema(err)) {
      return { ok: false, error: 'Připomínky zatím nejde nastavit: v databázi chybí migrace 180_pripominky_faktur.' }
    }
    console.error('[Připomínky faktur] Nastavení se nepodařilo uložit.', err instanceof Error ? err.message : String(err))
    return { ok: false, error: 'Nastavení se nepodařilo uložit. Zkuste to prosím znovu.' }
  }
}

/** „Nepřipomínat" u jedné faktury. Vrací číslo faktury, nebo null, když není. */
export async function setInvoiceRemindersOff(
  invoiceId: string,
  off: boolean,
): Promise<{ ok: true; number: string } | { ok: false; error: string }> {
  try {
    const rows = await adminDb<{ invoice_number: string }>`
      UPDATE invoices SET reminders_off = ${off}
       WHERE id = ${invoiceId} AND direction = 'issued'
       RETURNING invoice_number
    `
    if (!rows[0]) return { ok: false, error: 'Fakturu jsem nenašel. Obnovte prosím stránku.' }
    return { ok: true, number: rows[0].invoice_number }
  } catch (err) {
    if (missingSchema(err)) {
      return { ok: false, error: 'Zatím nejde: v databázi chybí migrace 180_pripominky_faktur.' }
    }
    console.error('[Připomínky faktur] Vypnutí u faktury se nepodařilo uložit.', err instanceof Error ? err.message : String(err))
    return { ok: false, error: 'Nepodařilo se to uložit. Zkuste to prosím znovu.' }
  }
}

/* ------------------------------------------------------------------ */
/* Data pro záložku                                                     */
/* ------------------------------------------------------------------ */

export type UpcomingReminderRow = {
  invoiceId: string
  number: string
  client: string
  amount: number
  currency: string
  dueOn: string
  dueLabel: string
  email: string | null
  plan: ReminderPlan
  remindersOff: boolean
  state: { label: string; tone: ReminderTone; hint: string | null }
  /** Jde u faktury přepnout „Nepřipomínat"? (ne u odeslané a u té, kde nedává smysl) */
  canToggle: boolean
}

export type SentReminderRow = {
  id: string
  /** „Připomínka" nebo „2. upomínka" (R-223). */
  kindLabel: string
  invoiceId: string
  number: string
  client: string
  toEmail: string | null
  dueLabel: string
  whenLabel: string
  state: { label: string; tone: ReminderTone; hint: string | null }
}

export type RemindersOverview =
  | { ready: false; settings: ReminderSettings }
  | {
      ready: true
      settings: ReminderSettings
      today: string
      upcoming: UpcomingReminderRow[]
      sent: SentReminderRow[]
    }

/** 2026-12-12 10:04:00+01 → „12. 12. 2026 v 10:04" (Praha). */
export function pragueStamp(ts: string): string {
  const normalized = ts
    .replace(' ', 'T')
    .replace(/(\.\d{3})\d+/, '$1')
    .replace(/([+-]\d{2})$/, '$1:00')
  const iso = new Date(normalized).toISOString()
  const { date, time } = isoToPragueDateAndTime(iso)
  return `${czDate(date)} v ${time.slice(0, 5).replace(/^0/, '')}`
}

type UpcomingDbRow = {
  id: string
  invoice_number: string
  client_name: string | null
  amount: number
  currency: string
  issued_on: string
  due_on: string
  email: string | null
  issued_here: boolean
  sent_at: string | null
  has_pdf: boolean
  reminders_off: boolean
  r_status: ReminderRecord['status'] | null
  r_attempts: number | null
  r_sent_at: string | null
  r_error: string | null
  r_delivery: string | null
}

type SentDbRow = {
  id: string
  kind: string
  invoice_id: string
  invoice_number: string
  client_name: string | null
  to_email: string | null
  due_on: string
  status: ReminderRecord['status']
  attempts: number
  error: string | null
  started_at: string
  sent_at: string | null
  delivery: string | null
}

/** Záložka Finance › Připomínky jedním kolem do databáze. */
export async function loadRemindersOverview(opts: { today?: string } = {}): Promise<RemindersOverview> {
  const settings = await loadReminderSettings()
  if (!(await isRemindersReady())) return { ready: false, settings }
  const today = opts.today ?? getPragueTodayISO()
  const until = addIsoDays(today, UPCOMING_DAYS)

  const [upcomingRows, sentRows] = await adminDb.batch([
    {
      // Nezaplacené platné faktury se splatností od dneška na 60 dní. Připomínka
      // k aktuální splatnosti, pokud už nějaká je, a její doručení.
      text: `
        SELECT i.id::text, i.invoice_number, i.client_name, i.amount::float AS amount, i.currency,
               i.issued_on::text, i.due_on::text,
               coalesce(nullif(i.client_email, ''), nullif(p.client_email, '')) AS email,
               (i.number_seq IS NOT NULL) AS issued_here, i.sent_at::text AS sent_at,
               (i.pdf_data IS NOT NULL) AS has_pdf, i.reminders_off,
               r.status AS r_status, r.attempts AS r_attempts, r.sent_at::text AS r_sent_at, r.error AS r_error,
               (SELECT d.status FROM email_deliveries d WHERE d.provider_id = r.provider_id) AS r_delivery
          FROM invoices i
          LEFT JOIN projects p ON p.id = i.project_id
          LEFT JOIN invoice_reminders r
            ON r.invoice_id = i.id AND r.kind = $3 AND r.due_on = i.due_on
         WHERE i.direction = 'issued' AND i.cancelled_at IS NULL AND i.paid_on IS NULL
           AND i.due_on BETWEEN $1::date AND $2::date
         ORDER BY i.due_on, i.invoice_number
         LIMIT 100
      `,
      params: [today, until, REMINDER_KIND],
    },
    {
      text: `
        SELECT r.id::text, r.kind, r.invoice_id::text, i.invoice_number, i.client_name, r.to_email, r.due_on::text,
               r.status, r.attempts, r.error, r.started_at::text, r.sent_at::text,
               (SELECT d.status FROM email_deliveries d WHERE d.provider_id = r.provider_id) AS delivery
          FROM invoice_reminders r
          JOIN invoices i ON i.id = r.invoice_id
         ORDER BY r.started_at DESC
         LIMIT 30
      `,
      params: [],
    },
  ])

  const upcoming = (upcomingRows as UpcomingDbRow[]).map((row): UpcomingReminderRow => {
    const plan = reminderPlan(
      {
        issuedOn: row.issued_on,
        dueOn: row.due_on,
        paidOn: null,
        cancelled: false,
        amount: Number(row.amount),
        remindersOff: row.reminders_off,
        email: row.email,
        issuedHere: row.issued_here,
        sentAt: row.sent_at,
        hasStoredPdf: row.has_pdf,
      },
      today,
    )
    const record: ReminderRecord | null = row.r_status
      ? {
          status: row.r_status,
          attempts: row.r_attempts ?? 1,
          sentAt: row.r_sent_at ? pragueStamp(row.r_sent_at) : null,
          error: row.r_error,
          deliveryStatus: row.r_delivery,
        }
      : null
    const togglePlans: ReminderPlan['kind'][] = ['scheduled', 'due', 'off', 'no_email', 'not_sent']
    return {
      invoiceId: row.id,
      number: row.invoice_number,
      client: row.client_name?.trim() || 'Bez jména',
      amount: Number(row.amount),
      currency: row.currency,
      dueOn: row.due_on,
      dueLabel: czDate(row.due_on),
      email: row.email,
      plan,
      remindersOff: row.reminders_off,
      state: reminderStateView(plan, record, settings.enabled),
      canToggle: !record && togglePlans.includes(plan.kind),
    }
  })

  const sent = (sentRows as SentDbRow[]).map((row): SentReminderRow => {
    const record: ReminderRecord = {
      status: row.status,
      attempts: row.attempts,
      sentAt: row.sent_at ? pragueStamp(row.sent_at) : null,
      error: row.error,
      deliveryStatus: row.delivery,
    }
    const state =
      row.status === 'failed'
        ? { label: 'Neodešla', tone: 'danger' as const, hint: row.error }
        : reminderStateView({ kind: 'due' }, record, true)
    return {
      id: row.id,
      kindLabel: reminderKindLabel(row.kind),
      invoiceId: row.invoice_id,
      number: row.invoice_number,
      client: row.client_name?.trim() || 'Bez jména',
      toEmail: row.to_email,
      dueLabel: czDate(row.due_on),
      whenLabel: pragueStamp(row.sent_at ?? row.started_at),
      state,
    }
  })

  return { ready: true, settings, today, upcoming, sent }
}
