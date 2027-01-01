import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { pragueDayOf } from '@/lib/prague-time'
import { daysOverdue } from '@/lib/invoice-status'
import { loadIssuerProfile } from '@/lib/admin/invoice-issue'
import { rememberRecipient } from '@/lib/admin/invoice-send'
import { sendInvoiceEmail } from '@/lib/email'
import type { renderInvoicePdf } from '@/lib/invoice-pdf/render'
import { deliveryLabel, type ReminderTone } from './model'
import { pragueStamp } from './store'
import { prepareInvoiceAttachment } from './attachment'
import { buildOverdueEmail, czDays, MAX_OVERDUE_LEVEL, overdueKind, overdueLevel, UNDELIVERED, wasUndelivered } from './overdue'

/**
 * Upomínka k faktuře po splatnosti (R-223): stav pro detail faktury
 * a odeslání na kliknutí. `sendOverdueReminder` **volat jen z route, které
 * `next.config.mjs` stopuje Chromium**, jinak PDF vystavené faktury nevznikne.
 *
 * Každá upomínka nejvýš jednou: řádek `overdue_N` se zabírá podmíněným INSERT
 * s UNIQUE (faktura, druh, splatnost), takže dvojklik ani druhé okno nepošlou
 * dvě. Znovu jde poslat jen tu, která neodešla, přerušila se, nebo se vrátila.
 */

let ready: boolean | null = null

/** Jen pro testy. */
export function resetOverdueReadyForTests(): void {
  ready = null
}

/** Je migrace 216 venku? Pamatuje si jen „ano". */
export async function isOverdueReady(): Promise<boolean> {
  if (ready === true) return true
  const rows = await adminDb<{ ok: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conname = 'invoice_reminders_kind_check' AND conrelid = to_regclass('invoice_reminders')
         AND pg_get_constraintdef(oid) LIKE '%overdue%'
    ) AS ok
  `
  ready = rows[0]?.ok === true ? true : null
  return ready === true
}

type InvoiceRow = {
  id: string
  invoice_number: string
  client_name: string | null
  amount: number
  currency: string
  due_on: string | null
  paid_on: string | null
  cancelled_at: string | null
  email: string | null
  issued_here: boolean
  sent_at: string | null
  has_pdf: boolean
  issuer_name: string | null
  issuer_bank: string | null
}

type RecordRow = {
  kind: string
  status: 'sending' | 'sent' | 'failed' | 'unknown'
  to_email: string | null
  error: string | null
  at: string
  sent_on: string | null
  delivery: string | null
  stale: boolean
}

async function loadRows(invoiceId: string): Promise<{ invoice: InvoiceRow; records: RecordRow[] } | null> {
  const [invoices, records] = await adminDb.batch([
    {
      text: `
        SELECT i.id::text, i.invoice_number, i.client_name, i.amount::float AS amount, i.currency,
               i.due_on::text, i.paid_on::text, i.cancelled_at::text,
               coalesce(nullif(i.client_email, ''), nullif(p.client_email, '')) AS email,
               (i.number_seq IS NOT NULL) AS issued_here, i.sent_at::text AS sent_at,
               (i.pdf_data IS NOT NULL) AS has_pdf,
               i.issuer ->> 'name' AS issuer_name, i.issuer ->> 'bank' AS issuer_bank
          FROM invoices i
          LEFT JOIN projects p ON p.id = i.project_id
         WHERE i.id = $1 AND i.direction = 'issued'
         LIMIT 1
      `,
      params: [invoiceId],
    },
    {
      // Jen upomínky k dnešní splatnosti: posunutá splatnost začíná od první.
      text: `
        SELECT r.kind, r.status, r.to_email, r.error,
               coalesce(r.sent_at, r.started_at)::text AS at,
               (r.sent_at AT TIME ZONE 'Europe/Prague')::date::text AS sent_on,
               (SELECT d.status FROM email_deliveries d WHERE d.provider_id = r.provider_id) AS delivery,
               (r.started_at < now() - interval '15 minutes') AS stale
          FROM invoice_reminders r
          JOIN invoices i ON i.id = r.invoice_id
         WHERE r.invoice_id = $1 AND r.due_on = i.due_on AND r.kind LIKE 'overdue%'
         ORDER BY r.kind
      `,
      params: [invoiceId],
    },
  ])
  const invoice = (invoices as InvoiceRow[])[0]
  return invoice ? { invoice, records: records as RecordRow[] } : null
}

/** Došla upomínka ke klientovi (aspoň pokud víme)? */
const counts = (r: RecordRow) => r.status === 'sent' && !wasUndelivered(r.delivery)

/** Pořadí další upomínky a den té předchozí. */
function nextStep(records: RecordRow[]): { level: number; previousOn: string | null } {
  const done = records.filter(counts)
  const last = done[done.length - 1]
  return { level: (last ? (overdueLevel(last.kind) ?? 0) : 0) + 1, previousOn: last?.sent_on ?? null }
}

export type OverdueHistoryItem = {
  label: string
  whenLabel: string
  toEmail: string | null
  state: { label: string; tone: ReminderTone }
  hint: string | null
}

export type OverduePanelState = {
  ready: boolean
  daysLabel: string
  /** Kdy faktura naposledy odešla klientovi z adminu. */
  invoiceSentLabel: string | null
  /** Vystavená tady a z adminu ještě neodeslaná. */
  neverSent: boolean
  /** Na vystavené faktuře není účet — klient nemá kam zaplatit. */
  missingAccount: boolean
  history: OverdueHistoryItem[]
  /** Právě se odesílá (jiné okno). */
  sending: boolean
  /** Další upomínka; `null` = už nejde poslat (strop, chybí PDF). */
  next: { level: number; email: string; subject: string; text: string } | null
  blocked: string | null
}

function historyItem(r: RecordRow): OverdueHistoryItem {
  const base = { label: `${overdueLevel(r.kind) ?? 1}. upomínka`, whenLabel: pragueStamp(r.at), toEmail: r.to_email }
  if (r.status === 'sent') {
    return {
      ...base,
      state: deliveryLabel(r.delivery),
      hint: wasUndelivered(r.delivery) ? 'Klient ji nedostal. Opravte adresu a pošlete ji znovu.' : null,
    }
  }
  if (r.status === 'failed') return { ...base, state: { label: 'Neodešla', tone: 'danger' }, hint: r.error }
  if (r.status === 'sending' && !r.stale) return { ...base, state: { label: 'Odesílá se', tone: 'neutral' }, hint: null }
  return {
    ...base,
    state: { label: 'Nevíme, jestli odešla', tone: 'danger' },
    hint: 'Odesílání se přerušilo. Než ji pošlete znovu, podívejte se do odeslaných e-mailů.',
  }
}

/** Stav pro detail faktury; `null` = faktura není po splatnosti, panel se neukáže. */
export async function loadOverduePanel(invoiceId: string, today: string): Promise<OverduePanelState | null> {
  if (!(await isOverdueReady())) return { ...EMPTY_PANEL }
  const data = await loadRows(invoiceId)
  if (!data) return null
  const { invoice, records } = data
  const days = daysOverdue(invoice, today)
  if (days === 0 || !(Number(invoice.amount) > 0)) return null

  const { level, previousOn } = nextStep(records)
  const blocked =
    !invoice.issued_here && !invoice.has_pdf
      ? 'K faktuře není nahrané PDF, nebylo by co přiložit. Doplňte ho přes Upravit.'
      : level > MAX_OVERDUE_LEVEL
        ? `Klient dostal už ${MAX_OVERDUE_LEVEL} upomínek. Zkuste mu raději zavolat.`
        : null
  const issuerName = invoice.issued_here ? (invoice.issuer_name ?? '') : (await loadIssuerProfile()).profile.name

  const missingAccount = invoice.issued_here && !invoice.issuer_bank?.trim()

  return {
    ready: true,
    daysLabel: czDays(days),
    invoiceSentLabel: invoice.sent_at ? pragueStamp(invoice.sent_at) : null,
    neverSent: invoice.issued_here && !invoice.sent_at,
    missingAccount,
    history: records.map(historyItem),
    sending: records.some((r) => r.status === 'sending' && !r.stale),
    next: blocked
      ? null
      : {
          level,
          email: invoice.email?.trim() ?? '',
          ...buildOverdueEmail({
            level,
            number: invoice.invoice_number,
            amount: Number(invoice.amount),
            currency: invoice.currency,
            dueOn: invoice.due_on!,
            daysOverdue: days,
            issuerName,
            alreadySent: invoice.sent_at !== null,
            missingAccount,
            previousOn,
          }),
        },
    blocked,
  }
}

const EMPTY_PANEL: OverduePanelState = {
  ready: false,
  daysLabel: '',
  invoiceSentLabel: null,
  neverSent: false,
  missingAccount: false,
  history: [],
  sending: false,
  next: null,
  blocked: null,
}

/* ------------------------------------------------------------------ */
/* Odeslání                                                             */
/* ------------------------------------------------------------------ */

export type SendOverdueResult = { ok: true; number: string; level: number } | { ok: false; error: string; status: number }

const PROVIDER_ID = /^[A-Za-z0-9-]{1,100}$/

export async function sendOverdueReminder(
  invoiceId: string,
  input: { to: string; subject: string; text: string; level: number },
  deps: { now?: Date; send?: typeof sendInvoiceEmail; render?: typeof renderInvoicePdf } = {},
): Promise<SendOverdueResult> {
  if (!(await isOverdueReady())) {
    return { ok: false, error: 'Zatím nejde: v databázi chybí migrace 216_upominka_po_splatnosti.', status: 503 }
  }
  const data = await loadRows(invoiceId)
  if (!data) return { ok: false, error: 'Fakturu jsem nenašel. Obnovte prosím stránku.', status: 404 }
  const { invoice, records } = data
  const today = pragueDayOf(deps.now ?? new Date())
  if (daysOverdue(invoice, today) === 0) {
    return { ok: false, error: 'Faktura není po splatnosti, upomínku jsem neposlal. Obnovte prosím stránku.', status: 409 }
  }
  if (input.level !== nextStep(records).level || input.level > MAX_OVERDUE_LEVEL) {
    return { ok: false, error: `${input.level}. upomínka už odešla. Obnovte prosím stránku.`, status: 409 }
  }

  const claimed = await adminDb<{ id: string }>`
    INSERT INTO invoice_reminders (invoice_id, kind, due_on, status, attempts, to_email, started_at)
    SELECT i.id, ${overdueKind(input.level)}, i.due_on, 'sending', 1, ${input.to}, now()
      FROM invoices i
     WHERE i.id = ${invoiceId} AND i.due_on < ${today}::date AND i.amount > 0
       AND i.paid_on IS NULL AND i.cancelled_at IS NULL
    ON CONFLICT (invoice_id, kind, due_on) DO UPDATE
       SET status = 'sending', attempts = least(invoice_reminders.attempts + 1, 10),
           to_email = EXCLUDED.to_email, started_at = now(), sent_at = NULL, provider_id = NULL, error = NULL
     WHERE invoice_reminders.status IN ('failed', 'unknown')
        OR (invoice_reminders.status = 'sending' AND invoice_reminders.started_at < now() - interval '15 minutes')
        OR (invoice_reminders.status = 'sent' AND EXISTS (
              SELECT 1 FROM email_deliveries d
               WHERE d.provider_id = invoice_reminders.provider_id AND d.status = ANY(${[...UNDELIVERED]}::text[])))
    RETURNING id::text
  `
  const claim = claimed[0]
  if (!claim) {
    return { ok: false, error: 'Upomínka se právě odesílá, nebo už odešla. Obnovte prosím stránku.', status: 409 }
  }

  const fail = async (error: string, status: number): Promise<SendOverdueResult> => {
    await adminDb`UPDATE invoice_reminders SET status = 'failed', error = ${error.slice(0, 500)} WHERE id = ${claim.id}`
    return { ok: false, error, status }
  }

  const prepared = await prepareInvoiceAttachment({ ...invoice, due_on: invoice.due_on! }, deps.render)
  if (!prepared.ok) return fail(prepared.error, 503)

  let sent: { ok: boolean; id: string | null }
  try {
    sent = await (deps.send ?? sendInvoiceEmail)({
      to: input.to,
      subject: input.subject,
      text: input.text,
      pdfs: [prepared.pdf],
    })
  } catch (err) {
    console.error('[Upomínky faktur] Odeslání selhalo.', err instanceof Error ? err.message : String(err))
    sent = { ok: false, id: null }
  }
  if (!sent.ok) return fail('E-mail se nepodařilo odeslat. Zkuste to prosím znovu.', 502)

  // E-mail už odešel: chyba zápisu nesmí tvrdit opak. Řádek zůstane „sending"
  // a po 15 minutách se ukáže jako „nevíme, jestli odešla".
  try {
    await adminDb`
      UPDATE invoice_reminders
         SET status = 'sent', sent_at = now(), subject = ${input.subject.slice(0, 200)},
             provider_id = ${sent.id && PROVIDER_ID.test(sent.id) ? sent.id : null}
       WHERE id = ${claim.id}
    `
  } catch (err) {
    console.error('[Upomínky faktur] Odeslání se nepodařilo zapsat.', err instanceof Error ? err.message : String(err))
  }
  await rememberRecipient(invoiceId, input.to)
  return { ok: true, number: invoice.invoice_number, level: input.level }
}
