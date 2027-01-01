import 'server-only'
import { sql } from '@/lib/db'
import { adminDb } from '@/lib/admin/db'
import { loadIssuedInvoiceForPdf } from '@/lib/admin/invoice-issue'
import { loadHandoverForPdf } from '@/lib/admin/handover'
import { renderInvoicePdf } from '@/lib/invoice-pdf/render'
import { renderHandoverPdf } from '@/lib/invoice-pdf/handover'
import { sendInvoiceEmail } from '@/lib/email'
import { rememberAddresses } from '@/lib/admin/contact-network'
import { ensureContact } from '@/lib/admin/contacts'
import { loadInvoiceEmailTemplate } from '@/lib/admin/invoice-email-settings'
import { invoiceEmailValues, renderInvoiceEmail } from '@/lib/admin/invoice-email-template'

/**
 * Odeslání vystavené faktury klientovi s PDF v příloze.
 *
 * Společné pro tlačítko „Poslat e-mailem" u faktury (AD12) i pro
 * „Schválit a poslat" u konceptu (R-117). **Volat jen z route handleru**,
 * kterému `next.config.mjs` stopuje Chromium — jinde PDF nevznikne.
 *
 * Nic neposílá samo: volá se jen na kliknutí. Jediné, co jde klientovi
 * bez kliknutí, je připomínka splatnosti den předem (R-194,
 * `lib/admin/invoice-reminders/send.ts`) — a tu jde vypnout.
 */

export type SendInvoiceResult =
  | { ok: true; number: string }
  | { ok: false; error: string; status: number }

export async function sendIssuedInvoice(
  invoiceId: string,
  opts: { to: string; subject?: string; text?: string; predani?: boolean },
): Promise<SendInvoiceResult> {
  const issued = await loadIssuedInvoiceForPdf(invoiceId)
  if (!issued) return { ok: false, error: 'Poslat jde jen fakturu vystavenou tady.', status: 404 }
  if (issued.invoice.cancelled) {
    return { ok: false, error: 'Stornovanou fakturu neposílejte — vystavte novou.', status: 400 }
  }

  let pdf: Buffer
  try {
    pdf = await renderInvoicePdf(issued.invoice, { name: issued.invoice.issuer.name, logo: null })
  } catch (err) {
    console.error('[Faktury] PDF k e-mailu se nepodařilo vyrobit.', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
    return { ok: false, error: 'PDF se nepovedlo připravit, e-mail jsem neposlal.', status: 503 }
  }

  // Text e-mailu je šablona z Údajů dodavatele (R-139); bez uložené šablony je
  // to dosavadní výchozí text. Předmět a text zadané přímo v volání mají přednost.
  const { template } = await loadInvoiceEmailTemplate()
  const rendered = renderInvoiceEmail(
    template,
    invoiceEmailValues({
      number: issued.invoice.number,
      amount: issued.invoice.amount,
      currency: issued.invoice.currency,
      dueOn: issued.invoice.dueOn,
      counterpartyName: issued.invoice.counterparty.name,
      issuerName: issued.invoice.issuer.name,
    }),
  )
  const subject = opts.subject || rendered.subject
  const text = opts.text || rendered.text

  // Předávací dokument se přikládá jen na výslovné zaškrtnutí a jen když
  // u zakázky je vyplněný. Když se nepodaří, e-mail se **neodešle** —
  // klient by dostal fakturu bez soupisu, o kterém si myslíte, že ho má.
  const attachments = [{ filename: issued.filename, content: pdf }]
  if (opts.predani === true) {
    const projectRows = await adminDb<{ project_id: string | null }>`
      SELECT project_id::text AS project_id FROM invoices WHERE id = ${invoiceId} LIMIT 1
    `
    const projectId = projectRows[0]?.project_id ?? null
    const handover = projectId === null ? null : await loadHandoverForPdf(projectId)
    if (!handover) {
      return { ok: false, error: 'Předávací dokument u téhle zakázky zatím není vyplněný.', status: 400 }
    }
    try {
      const handoverPdf = await renderHandoverPdf(
        {
          projectTitle: handover.projectTitle,
          clientName: handover.clientName,
          issuerName: handover.issuerName,
          issuedOn: handover.issuedOn,
          summary: handover.doc.summary,
          items: handover.doc.items,
          access: handover.doc.access,
          maintenance: handover.doc.maintenance,
          note: handover.doc.note,
        },
        { name: handover.issuerName, logo: null },
      )
      attachments.push({ filename: handover.filename, content: handoverPdf })
    } catch (err) {
      console.error('[Faktury] Předávací dokument se nepodařilo vyrobit.', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
      return { ok: false, error: 'Předávací dokument se nepovedlo připravit, e-mail jsem neposlal.', status: 503 }
    }
  }

  const sent = await sendInvoiceEmail({ to: opts.to, subject, text, pdfs: attachments })
  if (!sent.ok) return { ok: false, error: 'E-mail se nepodařilo odeslat. Zkuste to prosím znovu.', status: 502 }

  // `sent_provider_id` (id e-mailu od Resendu, podle něj webhook zapíše doručení)
  // přidala migrace 170, `client_email` migrace 117. Na starší databázi se
  // zapíše, co jde — e-mail už odešel, chyba zápisu nesmí tvrdit opak.
  const providerId = sent.id && /^[A-Za-z0-9-]{1,100}$/.test(sent.id) ? sent.id : null
  try {
    await sql`
      UPDATE invoices
         SET sent_at = now(), client_email = ${opts.to}, sent_provider_id = ${providerId}
       WHERE id = ${invoiceId}
    `
  } catch (err) {
    if ((err as { code?: string })?.code !== '42703') {
      console.error('[Faktury] Odeslání se nepodařilo zapsat.', err instanceof Error ? err.message : String(err))
    } else {
      try {
        await sql`UPDATE invoices SET sent_at = now(), client_email = ${opts.to} WHERE id = ${invoiceId}`
      } catch (inner) {
        if ((inner as { code?: string })?.code === '42703') {
          await sql`UPDATE invoices SET sent_at = now() WHERE id = ${invoiceId}`
        } else {
          console.error('[Faktury] Odeslání se nepodařilo zapsat.', inner instanceof Error ? inner.message : String(inner))
        }
      }
    }
  }
  await rememberRecipient(invoiceId, opts.to)
  return { ok: true, number: issued.invoice.number }
}

/**
 * Adresa, kam faktura odešla, patří do sítě kontaktů (R-199): u zakázky
 * s kontaktem se zapamatuje u něj, jinak se kontakt odběratele najde nebo
 * založí. E-mail už odešel, takže chyba tady jde jen do logu.
 */
export async function rememberRecipient(invoiceId: string, to: string): Promise<void> {
  try {
    const rows = await adminDb<{ contact_id: string | null; client_name: string | null }>`
      SELECT p.contact_id::text AS contact_id, i.client_name
        FROM invoices i LEFT JOIN projects p ON p.id = i.project_id
       WHERE i.id = ${invoiceId} LIMIT 1
    `
    const row = rows[0]
    if (!row) return
    if (row.contact_id) await rememberAddresses(row.contact_id, { email: to }, 'faktura')
    else await ensureContact({ name: row.client_name, email: to, source: 'faktura' })
  } catch (err) {
    console.error('[Faktury] adresu odběratele se nepovedlo uložit do Kontaktů', (err as { code?: string })?.code ?? 'unknown')
  }
}
