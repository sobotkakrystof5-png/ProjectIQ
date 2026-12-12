import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { normalizeEmail } from '@/lib/contacts/normalize'
import { sendPlainEmail } from '@/lib/email'
import { MISSING, type ColdResult } from '@/lib/admin/cold/calls'
import { pushColdLeadDetails } from '@/lib/admin/cold/handoff'

/**
 * Portfolio e-mailem z cold callingu (R-187). Adresát je vždy e-mail uložený
 * u firmy: e-mail napsaný v okně se nejdřív uloží k firmě (tak jako v Upravit
 * údaje) a odejde na ten. Firmě na Nevolat se nepíše.
 */

export type SendColdPortfolioInput = { leadId: string; email: string; subject: string; body: string }

export async function sendColdPortfolio(input: SendColdPortfolioInput): Promise<ColdResult<{ to: string; sentAt: string }>> {
  const email = normalizeEmail(input.email)
  if (!email) return { ok: false, error: 'E-mail nejde přečíst. Zkontrolujte ho prosím.' }

  let row: Record<string, unknown> | undefined
  try {
    // Uloží e-mail k firmě (jen když se liší) a vrátí, co je teď uložené.
    ;[[row]] = await adminDb.batch([
      q`WITH upd AS (
          UPDATE cold_leads SET email = ${email}, updated_at = now()
           WHERE id = ${input.leadId} AND status <> 'do_not_call' AND email IS DISTINCT FROM ${email}
          RETURNING id
        )
        SELECT l.status, CASE WHEN EXISTS (SELECT 1 FROM upd) THEN ${email} ELSE l.email END AS email,
               EXISTS (SELECT 1 FROM upd) AS changed, l.email AS old_email,
               l.company, l.contact_name, l.phone,
               l.client_lead_id::text AS client_lead_id, l.contact_id::text AS contact_id
          FROM cold_leads l WHERE l.id = ${input.leadId}`,
    ])
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
  if (!row) return { ok: false, error: 'Firma nenalezena.' }
  if (row.status === 'do_not_call') return { ok: false, error: 'Tahle firma si nepřeje, abyste ji kontaktovali.' }
  const to = typeof row.email === 'string' ? row.email : null
  if (!to) return { ok: false, error: 'Firma nemá e-mail.' }

  const sent = await sendPlainEmail({ to, subject: input.subject, text: input.body })
  if (!sent) return { ok: false, error: 'Nepodařilo se odeslat e-mail. Zkontrolujte prosím nastavení odesílání.' }

  // Nový e-mail firmy patří i do kontaktu a Hovorů (R-192).
  if (row.changed === true) {
    const str = (x: unknown) => (x === null || x === undefined || x === '' ? null : String(x))
    const details = { company: String(row.company), contactName: str(row.contact_name), phone: str(row.phone) }
    await pushColdLeadDetails(
      { contactId: str(row.contact_id), clientLeadId: str(row.client_lead_id) },
      { ...details, email: to },
      { ...details, email: str(row.old_email) },
    )
  }

  const sentAt = new Date().toISOString()
  // E-mail už odešel: zápis značky ani poznámky v Hovorech nesmí vrátit chybu.
  const clientLeadId = typeof row.client_lead_id === 'string' ? row.client_lead_id : null
  try {
    await adminDb.batch([
      q`UPDATE cold_leads SET portfolio_sent_at = ${sentAt}::timestamptz WHERE id = ${input.leadId}`,
      ...(clientLeadId
        ? [
            q`UPDATE client_leads SET portfolio_sent_at = ${sentAt}::timestamptz WHERE id = ${clientLeadId}::uuid`,
            q`INSERT INTO lead_notes (lead_id, content) VALUES (${clientLeadId}::uuid, ${`Odeslán e-mail „${input.subject}“.`})`,
          ]
        : []),
    ])
  } catch (err) {
    console.error('[cold calling] Odeslané portfolio se nezapsalo:', (err as Error).message?.slice(0, 160))
  }
  return { ok: true, to, sentAt }
}
