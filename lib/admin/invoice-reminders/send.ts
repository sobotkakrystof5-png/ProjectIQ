import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { addIsoDays, pragueDayOf } from '@/lib/prague-time'
import { sendInvoiceEmail } from '@/lib/email'
import { createNotification } from '@/lib/notifications'
import { renderInvoicePdf } from '@/lib/invoice-pdf/render'
import { loadIssuedInvoiceForPdf, loadIssuerProfile } from '@/lib/admin/invoice-issue'
import { invoiceEmailValues, renderInvoiceEmail } from '@/lib/admin/invoice-email-template'
import { MAX_REMINDER_ATTEMPTS, REMINDER_KIND, reminderPlan } from './model'
import { isRemindersReady, loadReminderSettings } from './store'

/**
 * Odeslání připomínek splatnosti (R-194). Volá ho denní cron
 * `/api/cron/invoice-reminders` dopoledne — **jen route, které
 * `next.config.mjs` stopuje Chromium**, jinak PDF vystavené faktury nevznikne.
 *
 * Kdy: den před splatností, a když tehdy běh neproběhl nebo e-mail neodešel,
 * ještě v den splatnosti (nejvýš tři pokusy). Nikdy po splatnosti.
 * Nejvýš jednou: řádek v `invoice_reminders` se zabírá podmíněným INSERT
 * s UNIQUE (faktura, druh, splatnost), takže dva souběžné běhy jednu
 * připomínku nepošlou dvakrát, a zaplacená nebo stornovaná faktura se
 * nezabere vůbec.
 *
 * Když běh spadne uprostřed odesílání, řádek zůstane „sending". Další běh
 * ho přepne na „unknown" a **znovu ho neposílá**: e-mail možná odešel
 * a dvě připomínky by klienta otravovaly víc než žádná. Kryštof dostane zvonek.
 */

export type ReminderRunResult = {
  ready: boolean
  enabled: boolean
  candidates: number
  sent: number
  failed: number
  skipped: number
  interrupted: number
}

type Deps = {
  now?: Date
  /** Nejvíc připomínek na jeden běh (každá = jedno PDF a jeden e-mail). */
  limit?: number
  /** Kolik ms smí běh odesílat, než nechá zbytek dalšímu. */
  budgetMs?: number
  send?: typeof sendInvoiceEmail
  render?: typeof renderInvoicePdf
  notify?: typeof createNotification
}

type CandidateRow = {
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
}

const PROVIDER_ID = /^[A-Za-z0-9-]{1,100}$/
const LINK = '/dashboard/finance?tab=pripominky'

export async function sendDueInvoiceReminders(deps: Deps = {}): Promise<ReminderRunResult> {
  const result: ReminderRunResult = {
    ready: false,
    enabled: false,
    candidates: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    interrupted: 0,
  }
  if (!(await isRemindersReady())) return result
  result.ready = true

  const notify = deps.notify ?? createNotification
  const startedAt = Date.now()
  const budgetMs = deps.budgetMs ?? 45_000
  const limit = deps.limit ?? 8

  // Přerušené odesílání z dřívějška: neposílat znovu, jen přiznat.
  const interrupted = await adminDb<{ invoice_number: string }>`
    UPDATE invoice_reminders r
       SET status = 'unknown', error = 'Odesílání se přerušilo, nevíme, jestli e-mail odešel.'
      FROM invoices i
     WHERE i.id = r.invoice_id AND r.status = 'sending'
       AND r.started_at < now() - interval '15 minutes'
    RETURNING i.invoice_number
  `
  result.interrupted = interrupted.length
  for (const row of interrupted) {
    await notify({
      type: 'invoice_reminder_failed',
      title: `Připomínka faktury ${row.invoice_number}: nevíme, jestli odešla`.slice(0, 200),
      body: 'Odesílání se přerušilo. Znovu ji neposílám, ať klient nedostane dvě. Když chcete, pošlete fakturu z detailu.',
      link: LINK,
    })
  }

  const settings = await loadReminderSettings()
  if (!settings.enabled) return result
  result.enabled = true

  const today = pragueDayOf(deps.now ?? new Date())
  const tomorrow = addIsoDays(today, 1)

  const rows = await adminDb<CandidateRow>`
    SELECT i.id::text, i.invoice_number, i.client_name, i.amount::float AS amount, i.currency,
           i.issued_on::text, i.due_on::text,
           coalesce(nullif(i.client_email, ''), nullif(p.client_email, '')) AS email,
           (i.number_seq IS NOT NULL) AS issued_here, i.sent_at::text AS sent_at,
           (i.pdf_data IS NOT NULL) AS has_pdf, i.reminders_off
      FROM invoices i
      LEFT JOIN projects p ON p.id = i.project_id
     WHERE i.direction = 'issued' AND i.cancelled_at IS NULL AND i.paid_on IS NULL
       AND NOT i.reminders_off AND i.amount > 0
       AND i.due_on BETWEEN ${today}::date AND ${tomorrow}::date
       AND NOT EXISTS (
         SELECT 1 FROM invoice_reminders r
          WHERE r.invoice_id = i.id AND r.kind = ${REMINDER_KIND} AND r.due_on = i.due_on
            AND (r.status <> 'failed' OR r.attempts >= ${MAX_REMINDER_ATTEMPTS})
       )
     ORDER BY i.due_on, i.invoice_number
     LIMIT 50
  `
  const due = rows.filter(
    (row) =>
      reminderPlan(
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
      ).kind === 'due',
  )
  result.candidates = due.length

  const sentNumbers: string[] = []
  for (const row of due) {
    if (result.sent + result.failed >= limit || Date.now() - startedAt > budgetMs) break
    const email = row.email!.trim()

    const claimed = await adminDb<{ id: string; attempts: number }>`
      INSERT INTO invoice_reminders (invoice_id, kind, due_on, status, attempts, to_email, started_at)
      SELECT i.id, ${REMINDER_KIND}, i.due_on, 'sending', 1, ${email}, now()
        FROM invoices i
       WHERE i.id = ${row.id} AND i.due_on = ${row.due_on}::date
         AND i.paid_on IS NULL AND i.cancelled_at IS NULL AND NOT i.reminders_off
      ON CONFLICT (invoice_id, kind, due_on) DO UPDATE
         SET status = 'sending', attempts = invoice_reminders.attempts + 1,
             to_email = EXCLUDED.to_email, started_at = now(), error = NULL
       WHERE invoice_reminders.status = 'failed' AND invoice_reminders.attempts < ${MAX_REMINDER_ATTEMPTS}
      RETURNING id::text, attempts
    `
    const claim = claimed[0]
    if (!claim) {
      result.skipped += 1
      continue
    }

    const outcome = await sendOne(row, email, settings.template, deps)
    if (outcome.ok) {
      const providerId = outcome.providerId && PROVIDER_ID.test(outcome.providerId) ? outcome.providerId : null
      await adminDb`
        UPDATE invoice_reminders
           SET status = 'sent', sent_at = now(), provider_id = ${providerId}, subject = ${outcome.subject.slice(0, 200)}, error = NULL
         WHERE id = ${claim.id}
      `
      result.sent += 1
      sentNumbers.push(row.invoice_number)
    } else {
      await adminDb`
        UPDATE invoice_reminders SET status = 'failed', error = ${outcome.error.slice(0, 500)} WHERE id = ${claim.id}
      `
      result.failed += 1
      // Zítra to půjde zkusit jen tehdy, když zítra ještě není po splatnosti.
      const retry = claim.attempts < MAX_REMINDER_ATTEMPTS && row.due_on > today
      await notify({
        type: 'invoice_reminder_failed',
        title: `Připomínku faktury ${row.invoice_number} se nepodařilo poslat`.slice(0, 200),
        body: (retry
          ? `${outcome.error} Zítra dopoledne to zkusím znovu.`
          : `${outcome.error} Znovu už to nezkusím, pošlete prosím fakturu z detailu.`
        ).slice(0, 500),
        link: `/dashboard/faktury/${row.id}`,
      })
    }
  }

  if (sentNumbers.length > 0) {
    await notify({
      type: 'invoice_reminder_sent',
      title: (sentNumbers.length === 1
        ? `Připomínka splatnosti odešla: faktura ${sentNumbers[0]}`
        : `Připomínky splatnosti odešly: ${sentNumbers.join(', ')}`
      ).slice(0, 200),
      body: 'Klient dostal e-mail s fakturou v příloze. Stav doručení najdete ve Financích › Připomínky.',
      link: LINK,
    })
  }
  return result
}

type SendOutcome = { ok: true; providerId: string | null; subject: string } | { ok: false; error: string }

async function sendOne(
  row: CandidateRow,
  to: string,
  template: { subject: string; body: string },
  deps: Deps,
): Promise<SendOutcome> {
  const render = deps.render ?? renderInvoicePdf
  const send = deps.send ?? sendInvoiceEmail

  let pdf: { filename: string; content: Buffer }
  let values: Parameters<typeof invoiceEmailValues>[0]
  try {
    if (row.issued_here) {
      const issued = await loadIssuedInvoiceForPdf(row.id)
      if (!issued) return { ok: false, error: 'Fakturu se nepodařilo načíst.' }
      const content = await render(issued.invoice, { name: issued.invoice.issuer.name, logo: null })
      pdf = { filename: issued.filename, content }
      values = {
        number: issued.invoice.number,
        amount: issued.invoice.amount,
        currency: issued.invoice.currency,
        dueOn: issued.invoice.dueOn,
        counterpartyName: issued.invoice.counterparty.name,
        issuerName: issued.invoice.issuer.name,
      }
    } else {
      const [stored] = await adminDb<{ b64: string | null; pdf_filename: string | null }>`
        SELECT encode(pdf_data, 'base64') AS b64, pdf_filename FROM invoices WHERE id = ${row.id} LIMIT 1
      `
      if (!stored?.b64) return { ok: false, error: 'Nahraná faktura nemá PDF.' }
      const issuer = await loadIssuerProfile()
      pdf = {
        filename: stored.pdf_filename || `faktura-${row.invoice_number}.pdf`,
        content: Buffer.from(stored.b64, 'base64'),
      }
      values = {
        number: row.invoice_number,
        amount: Number(row.amount),
        currency: row.currency,
        dueOn: row.due_on,
        counterpartyName: row.client_name?.trim() || '',
        issuerName: issuer.profile.name,
      }
    }
  } catch (err) {
    console.error(
      '[Připomínky faktur] PDF se nepodařilo připravit.',
      err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    )
    return { ok: false, error: 'PDF faktury se nepovedlo připravit, e-mail neodešel.' }
  }

  const { subject, text } = renderInvoiceEmail(template, invoiceEmailValues(values))
  try {
    const sent = await send({ to, subject, text, pdfs: [pdf] })
    if (!sent.ok) return { ok: false, error: 'E-mail se nepodařilo odeslat.' }
    return { ok: true, providerId: sent.id, subject }
  } catch (err) {
    console.error('[Připomínky faktur] Odeslání selhalo.', err instanceof Error ? err.message : String(err))
    return { ok: false, error: 'E-mail se nepodařilo odeslat.' }
  }
}
