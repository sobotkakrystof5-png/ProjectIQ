import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { createNotification } from '@/lib/notifications'

/**
 * Doručení ukázky poslané znovu z AI asistenta (migrace 178). Samostatně,
 * ať webhook Resendu nenačítá celé odesílání.
 */

const missing = (err: unknown) => ['42P01', '42703'].includes((err as { code?: string })?.code ?? '')

const UNDELIVERED_DEMO_BODY: Record<string, (to: string) => string> = {
  bounced: (to) => `Adresa ${to} e-mail s ukázkou vrátila. Opravte e-mail v Kontaktech a pošlete ukázku znovu.`,
  suppressed: (to) => `Na ${to} Resend nic nepošle, dřív se z ní e-maily vracely. Opravte e-mail a pošlete ukázku znovu.`,
  failed: (to) => `E-mail s ukázkou na ${to} se nepodařilo doručit. Zkuste ho poslat znovu.`,
}

/** Ukázka poslaná znovu nedorazila → zvonek s odkazem na detail firmy. */
export async function notifyUndeliveredDemo(
  providerId: string,
  status: string,
  notify: typeof createNotification,
): Promise<boolean> {
  let row: { outreach_lead_id: string; to_email: string; company_name: string } | undefined
  try {
    ;[row] = await adminDb<{ outreach_lead_id: string; to_email: string; company_name: string }>`
      SELECT r.outreach_lead_id::text, r.to_email, l.company_name
        FROM outreach_demo_resends r JOIN outreach_leads l ON l.id = r.outreach_lead_id
       WHERE r.provider_id = ${providerId}
       LIMIT 1`
  } catch (err) {
    // Databáze bez migrace 178 tabulku nemá; pozvánky a faktury musí fungovat dál.
    if (missing(err)) return false
    throw err
  }
  if (!row) return false
  const body = UNDELIVERED_DEMO_BODY[status] ?? UNDELIVERED_DEMO_BODY.failed
  await notify({
    type: 'demo_undelivered',
    title: `Ukázka nedorazila: ${row.company_name}`.slice(0, 200),
    body: body(row.to_email).slice(0, 500),
    link: `/dashboard/ai-asistent/kontakt/${row.outreach_lead_id}#ukazka`,
  })
  return true
}
