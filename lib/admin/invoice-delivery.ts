import 'server-only'
import { adminDb } from './db'

/**
 * Doručení faktury e-mailem (R-146, migrace 170): sloupce pro výpis a detail.
 *
 * `invoices.sent_provider_id` je id e-mailu od Resendu; stav doručení zapisuje
 * webhook do `email_deliveries`. Dokud migrace 170 nedoběhne, vrací se NULL
 * a výpis se chová jako dřív. Pamatuje si jen „ano", takže běžící server
 * migraci pozná hned, ne až po restartu.
 */

let ready: boolean | null = null

/** Jen pro testy. */
export function resetInvoiceDeliveryForTests(): void {
  ready = null
}

export async function isInvoiceDeliveryReady(): Promise<boolean> {
  if (ready === true) return true
  const [rows] = await adminDb.batch([
    {
      text: `SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'invoices' AND column_name = 'sent_provider_id'
             LIMIT 1`,
      params: [],
    },
  ])
  ready = rows.length > 0 ? true : null
  return ready === true
}

/**
 * Sloupce `issued_here`, `sent_at`, `delivery_tracked`, `delivery_status`
 * pro dotaz nad `invoices i`. Do textu dotazu jde jen tohle, nic od uživatele.
 */
export function invoiceDeliveryColumns(has: boolean): string {
  if (!has) {
    return `false AS issued_here, NULL::text AS sent_at, false AS delivery_tracked, NULL::text AS delivery_status`
  }
  return `(i.number_seq IS NOT NULL) AS issued_here,
          i.sent_at::text AS sent_at,
          (i.sent_provider_id IS NOT NULL) AS delivery_tracked,
          (SELECT d.status FROM email_deliveries d WHERE d.provider_id = i.sent_provider_id) AS delivery_status`
}
