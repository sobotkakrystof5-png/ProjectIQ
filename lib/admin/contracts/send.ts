import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { cancelDeferred } from '@/lib/admin/deferred'
import { sendInvoiceEmail } from '@/lib/email'
import { createNotification } from '@/lib/notifications'
import { exportFilename } from './document'
import { signedPdfBytes } from './sign'
import type { ContractResult } from './store'

/**
 * Odeslání podepsané smlouvy klientovi (R-205, D-SM7): e-mail z krystof@vizeon.cz
 * s PDF v příloze. Jde přes frontu `admin_deferred` s odkladem na Zpět (15 s):
 * `sent_to` = čeká na odeslání, `sent_at` = odešlo. Klient v systému nepodepisuje.
 */

export const CONTRACT_SEND_DELAY_MS = 15_000

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Označí smlouvu k odeslání. Vlastní odeslání udělá fronta po odkladu. */
export async function markContractForSend(contractId: string, to: string): Promise<ContractResult> {
  const email = to.trim()
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, error: 'E-mail klienta nevypadá správně.' }
  const rows = await adminDb`
    UPDATE contracts SET sent_to = ${email}, sent_at = NULL, sent_provider_id = NULL, updated_at = now()
     WHERE id = ${contractId} AND status IN ('signed', 'active') RETURNING id
  `
  return rows[0] ? { ok: true } : { ok: false, error: 'Poslat jde jen podepsanou smlouvu.' }
}

/** Zpět: zruší záměr a smaže značku „čeká na odeslání“ (už odeslanou zprávu vrátit nejde). */
export async function cancelContractSend(contractId: string): Promise<ContractResult<{ stopped: boolean }>> {
  await cancelDeferred('contract_send', contractId)
  const rows = await adminDb`
    UPDATE contracts SET sent_to = NULL, updated_at = now() WHERE id = ${contractId} AND sent_at IS NULL AND sent_to IS NOT NULL RETURNING id
  `
  return { ok: true, stopped: rows.length > 0 }
}

export function contractEmailText(input: { title: string; number: string | null; senderName: string; clientSpace: boolean }): {
  subject: string
  text: string
} {
  const name = input.number ? `${input.title} (č. ${input.number})` : input.title
  const lines = [
    'Dobrý den,',
    '',
    `v příloze posílám podepsanou smlouvu ${name}.`,
    'Prosím o kontrolu. Pokud s ní souhlasíte, stačí mi ji poslat zpátky podepsanou, třeba jako sken nebo fotku.',
  ]
  if (input.clientSpace) lines.push('', 'Smlouvu najdete i ve svém klientském prostoru u zakázky.')
  lines.push('', 'Děkuji a jsem k dispozici, kdybyste měli otázky.', '', input.senderName || 'Kryštof Sobotka')
  return { subject: `Smlouva: ${input.title}`.slice(0, 200), text: lines.join('\n') }
}

/** Obsluha fronty: pošle, jen když smlouva pořád čeká na odeslání. */
export async function sendContractNow(contractId: string): Promise<'sent' | 'cancelled' | 'failed'> {
  const rows = await adminDb`
    SELECT c.title, c.number, c.sent_to, c.signed_version_id::text AS version_id, c.client_visible, c.project_id,
           coalesce(c.our_party->>'name', '') AS sender
      FROM contracts c
     WHERE c.id = ${contractId} AND c.status IN ('signed', 'active') AND c.sent_at IS NULL AND c.sent_to IS NOT NULL
  `
  const c = rows[0]
  if (!c || !c.version_id) return 'cancelled'
  const pdf = await signedPdfBytes(contractId, String(c.version_id))
  if (!pdf) {
    await createNotification({
      type: 'deferred_failed',
      title: 'Smlouva klientovi neodešla',
      body: 'Podepsané PDF se nepodařilo načíst z úložiště. Zkuste ji poslat znovu.',
      link: `/dashboard/smlouvy/${contractId}`,
    })
    return 'failed'
  }
  const sender = String(c.sender).replace(/\s*\(.*\)\s*$/, '')
  const mail = contractEmailText({
    title: String(c.title),
    number: c.number ? String(c.number) : null,
    senderName: sender,
    clientSpace: c.client_visible === true && c.project_id !== null,
  })
  const res = await sendInvoiceEmail({
    to: String(c.sent_to),
    subject: mail.subject,
    text: mail.text,
    pdfs: [{ filename: exportFilename({ heading: String(c.title) }, c.number ? String(c.number) : null, 'pdf'), content: Buffer.from(pdf) }],
  })
  if (!res.ok) throw new Error('Resend smlouvu nepřijal.')
  await adminDb`
    UPDATE contracts SET sent_at = now(), sent_provider_id = ${res.id}, updated_at = now() WHERE id = ${contractId} AND sent_at IS NULL
  `
  return 'sent'
}
