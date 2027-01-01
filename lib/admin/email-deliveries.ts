import 'server-only'
import { overdueLevel, reminderKindLabel } from '@/lib/admin/invoice-reminders/overdue'
import { adminDb } from '@/lib/admin/db'
import { isUndelivered, parseResendEvent, type DeliveryEvent } from '@/lib/admin/email-delivery'
import { createNotification } from '@/lib/notifications'
import { notifyUndeliveredDemo } from '@/lib/admin/outreach-demo-delivery'

/**
 * Zápis doručení e-mailů z adminu podle webhooku Resendu (R-146, migrace 135).
 * Čistá část (rozbor události, štítek) je v `email-delivery.ts`.
 */

export type DeliveryResult = 'ignored' | 'recorded' | 'stale'

/**
 * Uloží stav e-mailu. Novější událost přepíše starší (podle času od Resendu,
 * ne podle pořadí příchodu), jen „zdržuje se" nikdy nepřepíše konečný stav —
 * Resend může zprávu o zdržení poslat i po doručení.
 *
 * Vrací stav před a po. `after` je null, když byla událost starší než uložená.
 * Opakovaný webhook (Resend zkouší znovu) tak vrátí stejný stav před i po.
 */
export async function recordDelivery(e: DeliveryEvent): Promise<{ before: string | null; after: string | null }> {
  const [row] = await adminDb<{ before: string | null; after: string | null }>`
    WITH prev AS (
      SELECT status FROM email_deliveries WHERE provider_id = ${e.providerId}
    ), up AS (
      INSERT INTO email_deliveries (provider_id, status, event_at, bounce_type)
      VALUES (${e.providerId}, ${e.status}, ${e.eventAt.toISOString()}, ${e.bounceType})
      ON CONFLICT (provider_id) DO UPDATE
         SET status = EXCLUDED.status, event_at = EXCLUDED.event_at,
             bounce_type = EXCLUDED.bounce_type, updated_at = now()
       WHERE (EXCLUDED.status <> 'delayed' AND email_deliveries.status = 'delayed')
          OR ((EXCLUDED.status = 'delayed') = (email_deliveries.status = 'delayed')
              AND EXCLUDED.event_at >= email_deliveries.event_at)
      RETURNING status
    )
    SELECT (SELECT status FROM prev) AS before, (SELECT status FROM up) AS after
  `
  return { before: row?.before ?? null, after: row?.after ?? null }
}

const UNDELIVERED_BODY: Record<string, (to: string) => string> = {
  bounced: (to) => `Adresa ${to} pozvánku vrátila. Opravte e-mail u kontaktu a v kalendáři pošlete pozvánku znovu.`,
  suppressed: (to) =>
    `Na ${to} Resend nic nepošle, dřív se z ní e-maily vracely. Opravte e-mail u kontaktu a pošlete pozvánku znovu.`,
  failed: (to) => `Pozvánku na ${to} se nepodařilo doručit. V kalendáři ji můžete poslat znovu.`,
}

/** Pozvánka na nadcházející schůzku nedorazila → upozornění do zvonku. */
async function notifyUndeliveredInvite(
  providerId: string,
  status: string,
  notify: typeof createNotification,
): Promise<boolean> {
  const [event] = await adminDb<{ title: string; invite_to: string | null }>`
    SELECT title, invite_to FROM calendar_events
     WHERE invite_provider_id = ${providerId} AND invite_status = 'sent' AND ends_at > now()
     LIMIT 1
  `
  if (!event) return false
  const body = UNDELIVERED_BODY[status] ?? UNDELIVERED_BODY.failed
  await notify({
    type: 'meeting_invite_undelivered',
    title: `Pozvánka na schůzku nedorazila: ${event.title}`.slice(0, 200),
    body: body(event.invite_to ?? 'klienta').slice(0, 500),
    link: '/dashboard/calendar',
  })
  return true
}

const UNDELIVERED_INVOICE_BODY: Record<string, (to: string) => string> = {
  bounced: (to) => `Adresa ${to} fakturu vrátila. Opravte e-mail a pošlete ji znovu z detailu faktury.`,
  suppressed: (to) =>
    `Na ${to} Resend nic nepošle, dřív se z ní e-maily vracely. Opravte e-mail a pošlete fakturu znovu.`,
  failed: (to) => `Fakturu na ${to} se nepodařilo doručit. Pošlete ji znovu z detailu faktury.`,
}

/** Faktura nedorazila → upozornění do zvonku s odkazem na detail (migrace 170). */
async function notifyUndeliveredInvoice(
  providerId: string,
  status: string,
  notify: typeof createNotification,
): Promise<boolean> {
  let invoice: { id: string; invoice_number: string; client_email: string | null } | undefined
  try {
    ;[invoice] = await adminDb<{ id: string; invoice_number: string; client_email: string | null }>`
      SELECT id::text, invoice_number, client_email FROM invoices
       WHERE sent_provider_id = ${providerId} AND cancelled_at IS NULL
       LIMIT 1
    `
  } catch (err) {
    // Databáze bez migrace 170 sloupec nemá — pozvánky musí fungovat dál.
    if (['42703', '42P01'].includes((err as { code?: string })?.code ?? '')) return false
    throw err
  }
  if (!invoice) return false
  const body = UNDELIVERED_INVOICE_BODY[status] ?? UNDELIVERED_INVOICE_BODY.failed
  await notify({
    type: 'invoice_undelivered',
    title: `Faktura ${invoice.invoice_number} nedorazila`.slice(0, 200),
    body: body(invoice.client_email ?? 'klienta').slice(0, 500),
    link: `/dashboard/faktury/${invoice.id}`,
  })
  return true
}

const UNDELIVERED_REMINDER_BODY: Record<string, (to: string) => string> = {
  bounced: (to) => `Adresa ${to} připomínku vrátila. Opravte e-mail u zakázky a fakturu pošlete z detailu.`,
  suppressed: (to) =>
    `Na ${to} Resend nic nepošle, dřív se z ní e-maily vracely. Opravte e-mail u zakázky a fakturu pošlete z detailu.`,
  failed: (to) => `Připomínku na ${to} se nepodařilo doručit. Fakturu můžete poslat z detailu.`,
}

/** Připomínka splatnosti nedorazila → upozornění do zvonku (R-194, migrace 180). */
async function notifyUndeliveredReminder(
  providerId: string,
  status: string,
  notify: typeof createNotification,
): Promise<boolean> {
  let reminder: { kind: string; invoice_id: string; invoice_number: string; to_email: string | null } | undefined
  try {
    ;[reminder] = await adminDb<{ kind: string; invoice_id: string; invoice_number: string; to_email: string | null }>`
      SELECT r.kind, r.invoice_id::text, i.invoice_number, r.to_email
        FROM invoice_reminders r JOIN invoices i ON i.id = r.invoice_id
       WHERE r.provider_id = ${providerId}
       LIMIT 1
    `
  } catch (err) {
    // Databáze bez migrace 180 tabulku nemá — ostatní upozornění musí jet dál.
    if (['42703', '42P01'].includes((err as { code?: string })?.code ?? '')) return false
    throw err
  }
  if (!reminder) return false
  const overdue = overdueLevel(reminder.kind) !== null
  const body = overdue
    ? (to: string) => `Upomínka na ${to} nedorazila. Opravte adresu a pošlete ji znovu z detailu faktury.`
    : (UNDELIVERED_REMINDER_BODY[status] ?? UNDELIVERED_REMINDER_BODY.failed)
  await notify({
    type: 'invoice_undelivered',
    title: `${reminderKindLabel(reminder.kind)} faktury ${reminder.invoice_number} nedorazila`.slice(0, 200),
    body: body(reminder.to_email ?? 'klienta').slice(0, 500),
    link: `/dashboard/faktury/${reminder.invoice_id}`,
  })
  return true
}

export async function handleAdminResendEvent(
  evt: unknown,
  deps: { notify?: typeof createNotification; now?: Date } = {},
): Promise<DeliveryResult> {
  const delivery = parseResendEvent(evt, deps.now)
  if (!delivery) return 'ignored'
  const { before, after } = await recordDelivery(delivery)
  if (after === null) return 'stale'
  // Jen při změně na „nedorazila" — opakovaný webhook ani druhá zpráva o témž
  // vrácení upozornění nezdvojí.
  if (isUndelivered(after) && !isUndelivered(before)) {
    const notify = deps.notify ?? createNotification
    if (
      !(await notifyUndeliveredInvite(delivery.providerId, after, notify)) &&
      !(await notifyUndeliveredInvoice(delivery.providerId, after, notify)) &&
      !(await notifyUndeliveredReminder(delivery.providerId, after, notify))
    ) {
      await notifyUndeliveredDemo(delivery.providerId, after, notify)
    }
  }
  return 'recorded'
}
