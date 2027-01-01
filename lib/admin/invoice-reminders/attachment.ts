import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { renderInvoicePdf } from '@/lib/invoice-pdf/render'
import { loadIssuedInvoiceForPdf, loadIssuerProfile } from '@/lib/admin/invoice-issue'
import type { invoiceEmailValues } from '@/lib/admin/invoice-email-template'

/**
 * PDF faktury do přílohy připomínky (R-194) i upomínky (R-223) a údaje do
 * textu. Vystavená tady se vyrobí (Chromium — volat jen z route, které ho
 * `next.config.mjs` stopuje), nahraná jde s uloženým souborem.
 */

export type AttachmentInvoice = {
  id: string
  invoice_number: string
  client_name: string | null
  amount: number
  currency: string
  due_on: string
  issued_here: boolean
}

export type PreparedAttachment =
  | { ok: true; pdf: { filename: string; content: Buffer }; values: Parameters<typeof invoiceEmailValues>[0] }
  | { ok: false; error: string }

export async function prepareInvoiceAttachment(
  row: AttachmentInvoice,
  render: typeof renderInvoicePdf = renderInvoicePdf,
): Promise<PreparedAttachment> {
  try {
    if (row.issued_here) {
      const issued = await loadIssuedInvoiceForPdf(row.id)
      if (!issued) return { ok: false, error: 'Fakturu se nepodařilo načíst.' }
      const content = await render(issued.invoice, { name: issued.invoice.issuer.name, logo: null })
      return {
        ok: true,
        pdf: { filename: issued.filename, content },
        values: {
          number: issued.invoice.number,
          amount: issued.invoice.amount,
          currency: issued.invoice.currency,
          dueOn: issued.invoice.dueOn,
          counterpartyName: issued.invoice.counterparty.name,
          issuerName: issued.invoice.issuer.name,
        },
      }
    }
    const [stored] = await adminDb<{ b64: string | null; pdf_filename: string | null }>`
      SELECT encode(pdf_data, 'base64') AS b64, pdf_filename FROM invoices WHERE id = ${row.id} LIMIT 1
    `
    if (!stored?.b64) return { ok: false, error: 'Nahraná faktura nemá PDF.' }
    const issuer = await loadIssuerProfile()
    return {
      ok: true,
      pdf: {
        filename: stored.pdf_filename || `faktura-${row.invoice_number}.pdf`,
        content: Buffer.from(stored.b64, 'base64'),
      },
      values: {
        number: row.invoice_number,
        amount: Number(row.amount),
        currency: row.currency,
        dueOn: row.due_on,
        counterpartyName: row.client_name?.trim() || '',
        issuerName: issuer.profile.name,
      },
    }
  } catch (err) {
    console.error(
      '[Připomínky faktur] PDF se nepodařilo připravit.',
      err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    )
    return { ok: false, error: 'PDF faktury se nepovedlo připravit, e-mail neodešel.' }
  }
}
