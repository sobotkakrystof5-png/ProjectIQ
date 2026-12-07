import 'server-only'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { adminDb, type AdminQuery } from '@/lib/admin/db'
import { invoiceColumns, INCOME_JOIN, OTHER_INCOME_COUNT, toInvoiceItem, toInvoiceRegistryItem, type InvoiceRow, type InvoiceRegistryRow } from '@/lib/invoices'
import { DEFAULT_LEAD_ORIGIN, LEAD_ORIGINS, toLeadOrigin } from '@/lib/lead-origins'
import { getPragueTodayISO } from '@/lib/prague-time'
import { isInvoiceOutstanding, isInvoiceOverdue, invoiceSql } from '@/lib/invoice-status'
import { isIssuingReady, loadIssuerProfile, type IssuerSettings } from '@/lib/admin/invoice-issue'
import { isInvoiceKind, type InvoiceKind, type ProjectBilling } from '@/lib/admin/invoice-kinds'
import { loadProjectBilling } from '@/lib/admin/project-billing'
import { loadInvoiceEmailTemplate } from '@/lib/admin/invoice-email-settings'
import { ledgerSql, withLedger } from '@/lib/admin/ledger'
import { invoiceDeliveryColumns, isInvoiceDeliveryReady } from '@/lib/admin/invoice-delivery'
import type { InvoiceAiExtract } from '@/lib/types'

export interface InvoiceListItem {
  id: string
  invoice_number: string
  project_id: string | null
  /** Jméno klienta z faktury; když chybí, dotáhne se ze zakázky */
  client_name: string | null
  client_ico: string | null
  client_dic: string | null
  issued_on: string
  due_on: string | null
  paid_on: string | null
  amount: number
  currency: string
  note: string | null
  pdf_filename: string | null
  pdf_size: number | null
  has_pdf: boolean
  /** Storno (AD12): doklad zůstává v evidenci kvůli souvislé řadě, ale neplatí. */
  cancelled_at: string | null
  /**
   * Kdy člověk rozhodl, jestli příjem zakázky patří téhle faktuře (AD13).
   * `null` = ještě se neptal; po rozhodnutí se varování o dvojím započtení
   * neukazuje. Před migrací 109 je vždy `null`.
   */
  payment_reviewed_at: string | null
  /** Odkaz na zakázku v adminu — null u faktury bez zakázky */
  project_href: string | null
  project_client_name: string | null
  /**
   * Zakázka má v ledgeru vlastní příjem, který tahle faktura nezastupuje.
   * Nemusí to být chyba (záloha + doplatek), ale je to jediné místo, kde
   * může vzniknout dvojí započtení — proto se to uživateli ukazuje.
   */
  duplicate_risk: boolean
}

export interface InvoiceArchiveData {
  year: number
  availableYears: number[]
  /** Zaplacené faktury vybraného roku — podle data zaplacení, ne vystavení */
  paid: InvoiceListItem[]
  /** Pohledávky napříč roky — dokud peníze nedorazí, nepatří žádnému roku */
  outstanding: InvoiceListItem[]
  paidTotal: number
  outstandingTotal: number
  overdueCount: number
}

type Row = InvoiceRow

const toItem = toInvoiceItem

/**
 * Strop archivu faktur ve Financích a na zakázce. Je to daňový pohled na
 * jeden rok (nebo jednu zakázku), takže se v praxi nenaplní — ale žádný
 * výpis v adminu nesmí růst bez konce (AD07). Evidence s vlastním
 * stránkováním je `lib/admin/invoices.ts`.
 */
const ARCHIVE_LIMIT = 500

export async function getInvoices(year: number): Promise<InvoiceArchiveData> {
  await requireAuth()

  const [paidRows, outstandingRows, yearRows] = await withLedger((L) => adminDb.batch([
    {
      text: `
        SELECT ${invoiceColumns(L)}, ${OTHER_INCOME_COUNT}
        FROM invoices i
        LEFT JOIN projects p ON p.id = i.project_id
        ${INCOME_JOIN}
        WHERE ${invoiceSql.paid()} AND EXTRACT(YEAR FROM i.paid_on) = $1
        ORDER BY i.paid_on DESC, i.created_at DESC
        LIMIT ${ARCHIVE_LIMIT}
      `,
      params: [year],
    },
    {
      text: `
        SELECT ${invoiceColumns(L)}, 0 AS other_income_count
        FROM invoices i
        LEFT JOIN projects p ON p.id = i.project_id
        WHERE ${invoiceSql.outstanding()}
        ORDER BY COALESCE(i.due_on, i.issued_on) ASC
        LIMIT ${ARCHIVE_LIMIT}
      `,
      params: [],
    },
    {
      text: `
        SELECT DISTINCT EXTRACT(YEAR FROM paid_on)::int AS year
        FROM invoices WHERE paid_on IS NOT NULL
        ORDER BY year DESC
      `,
      params: [],
    },
  ]))

  const paid = (paidRows as unknown as Row[]).map(toItem)
  const outstanding = (outstandingRows as unknown as Row[]).map(toItem)

  // Pražský dnešek, ne UTC: po pražské půlnoci vrací UTC ještě včerejší
  // datum, takže by se faktura po splatnosti na hodinu zatajila (AD13).
  const today = getPragueTodayISO()
  const overdueCount = outstanding.filter(i => isInvoiceOverdue(i, today)).length

  const currentYear = new Date().getFullYear()
  const years = (yearRows as unknown as { year: number }[]).map(r => r.year)

  return {
    year,
    availableYears: Array.from(new Set([currentYear, year, ...years])).sort((a, b) => b - a),
    paid,
    outstanding,
    paidTotal: paid.reduce((s, i) => s + i.amount, 0),
    outstandingTotal: outstanding.reduce((s, i) => s + i.amount, 0),
    overdueCount,
  }
}

/**
 * Faktury jedné zakázky — pro kartu na detailu zakázky. Bez filtru roku:
 * na zakázce chceš vidět všechny její doklady, ne výsek jednoho roku.
 */
export async function getProjectInvoices(projectId: string): Promise<InvoiceArchiveData> {
  await requireAuth()

  const [rows] = await withLedger((L) => adminDb.batch([
    {
      text: `
        SELECT ${invoiceColumns(L)}, ${OTHER_INCOME_COUNT}
        FROM invoices i
        LEFT JOIN projects p ON p.id = i.project_id
        ${INCOME_JOIN}
        WHERE i.project_id = $1
        ORDER BY i.issued_on DESC, i.created_at DESC
        LIMIT ${ARCHIVE_LIMIT}
      `,
      params: [projectId],
    },
  ]))

  const today = getPragueTodayISO()
  const all = (rows as unknown as Row[]).map(toItem)
  const paid = all.filter(i => i.paid_on !== null)
  // Stornovaný doklad není pohledávka — nikdo ho nevymáhá (AD12).
  const outstanding = all.filter(i => isInvoiceOutstanding(i, today))

  return {
    year: new Date().getFullYear(),
    availableYears: [],
    paid,
    outstanding,
    paidTotal: paid.reduce((s, i) => s + i.amount, 0),
    outstandingTotal: outstanding.reduce((s, i) => s + i.amount, 0),
    overdueCount: outstanding.filter(i => isInvoiceOverdue(i, today)).length,
  }
}

export interface InvoiceProjectOption {
  id: string
  client_name: string
  description: string | null
  /** Doména webu, odkud poptávka přišla; null u výchozího zdroje a ručních zakázek. */
  origin_label: string | null
}

export async function getInvoiceProjectOptions(): Promise<InvoiceProjectOption[]> {
  await requireAuth()
  const [rows] = await adminDb.batch([projectOptionsQuery()])
  return (rows as unknown as Parameters<typeof toProjectOption>[0][]).map(toProjectOption)
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Faktura v evidenci. Proti `InvoiceListItem` navíc nese popis zakázky —
 * v evidenci je „jméno zakázky" hlavní orientační bod, samotné jméno klienta
 * u opakovaných zakázek nestačí.
 */
export interface InvoiceRegistryItem extends InvoiceListItem {
  project_description: string | null
  /** Odběratel je plátce DPH (migrace 168); `null` = nevíme nebo migrace chybí. */
  client_vat_payer: boolean | null
  /** Doručení e-mailem (migrace 170); bez migrace false/null. */
  issued_here?: boolean
  sent_at?: string | null
  delivery_tracked?: boolean
  delivery_status?: string | null
}

type RegistryRow = InvoiceRegistryRow

const toRegistryItem = toInvoiceRegistryItem

const projectOptionsQuery = (): AdminQuery => ({
  text: `
    SELECT id::text, client_name, description, lead_origin
    FROM projects
    ORDER BY created_at DESC
    LIMIT 200
  `,
  params: [],
})

const toProjectOption = (r: { id: string; client_name: string; description: string | null; lead_origin: string }): InvoiceProjectOption => {
  const origin = toLeadOrigin(r.lead_origin)
  return {
    id: r.id,
    client_name: r.client_name,
    description: r.description,
    origin_label: origin === DEFAULT_LEAD_ORIGIN ? null : LEAD_ORIGINS[origin].domain ?? LEAD_ORIGINS[origin].name,
  }
}

export interface InvoiceLedgerEntry {
  id: string
  amount: number
  date: string
  category: string
  note: string | null
  /** true = transakci založila tahle faktura; false = převzala ji po zakázce */
  owned_by_invoice: boolean
}

/**
 * Faktura vystavená v adminu (AD12). U nahraného dokladu je `null` — archiv
 * položky ani dodavatele nemá, a dokud nedoběhne migrace 107, nemá je nikdo.
 */
export interface IssuedInvoiceDetail {
  items: { description: string; quantity: number; unitPrice: number; vatRate: number }[]
  issuer: { name: string; address: string; ico: string; dic: string; bank: string; vatPayer: boolean }
  client_address: string | null
  supplied_on: string | null
  vat_total: number | null
  cancelled_at: string | null
  sent_at: string | null
  /** Druh dokladu (R-143); null u faktur před R-143. */
  kind: InvoiceKind | null
  percent: number | null
}

export interface InvoiceDetail extends InvoiceRegistryItem {
  ai_extracted: InvoiceAiExtract | null
  created_at: string
  updated_at: string | null
  ledger: InvoiceLedgerEntry | null
  /** Kontakt ze zakázky (AD10) — nezaplacenou fakturu jde urgovat odsud. */
  project_client_phone: string | null
  project_client_email: string | null
  /** Vyplněné jen u faktury vystavené tady; nahraný archiv má `null` (AD12). */
  issued: IssuedInvoiceDetail | null
}

export async function getInvoiceDetail(id: string): Promise<InvoiceDetail | null> {
  await requireAuth()
  if (!UUID_RE.test(id)) return null

  // Sloupce faktury jsou na jednom místě (`invoiceColumns` v `lib/invoices.ts`) —
  // stejný seznam, jaký používá evidence i archiv. Dřív tu byla čtvrtá kopie
  // osmnácti sloupců a dvě další kola do databáze (ledger a vystavená část);
  // od AD13 je to jedna dávka.
  const [issuingReady, deliveryReady] = await Promise.all([isIssuingReady(), isInvoiceDeliveryReady()])
  const L = await ledgerSql()
  const [rows, issuedRows] = await adminDb.batch([
    {
      text: `
        SELECT ${invoiceColumns(L)},
          i.ai_extracted,
          i.created_at::text, i.updated_at::text,
          i.finance_transaction_id::text,
          p.description AS project_description,
          p.client_phone AS project_client_phone,
          -- Adresa, kam faktura šla (migrace 117), jinak e-mail ze zakázky.
          -- to_jsonb(i) proto, aby detail nespadl na databázi bez 117.
          coalesce(nullif(to_jsonb(i) ->> 'client_email', ''), p.client_email) AS project_client_email,
          t.id::text AS ledger_id,
          t.amount::float AS ledger_amount,
          t.date::text AS ledger_date,
          t.category AS ledger_category,
          t.note AS ledger_note,
          (t.source_invoice_id IS NOT NULL AND t.source_invoice_id = i.id) AS ledger_owned_by_invoice,
          ${OTHER_INCOME_COUNT},
          ${invoiceDeliveryColumns(deliveryReady)}
        FROM invoices i
        LEFT JOIN projects p ON p.id = i.project_id
        LEFT JOIN finance_transactions t ON t.id = i.finance_transaction_id
        ${INCOME_JOIN}
        WHERE i.id = $1
        LIMIT 1
      `,
      params: [id],
    },
    ...(issuingReady ? [issuedQuery(id)] : []),
  ])

  const row = rows[0] as
    | (RegistryRow & {
        ai_extracted: InvoiceAiExtract | null
        created_at: string
        updated_at: string | null
        finance_transaction_id: string | null
        project_client_phone: string | null
        project_client_email: string | null
        ledger_id: string | null
        ledger_amount: number | null
        ledger_date: string | null
        ledger_category: string | null
        ledger_note: string | null
        ledger_owned_by_invoice: boolean | null
      })
    | undefined
  if (!row) return null

  const {
    ai_extracted, created_at, updated_at, finance_transaction_id,
    project_client_phone, project_client_email,
    ledger_id, ledger_amount, ledger_date, ledger_category, ledger_note, ledger_owned_by_invoice,
    ...registryRow
  } = row

  const ledger: InvoiceLedgerEntry | null =
    ledger_id !== null
      ? {
          id: ledger_id,
          amount: Number(ledger_amount ?? 0),
          date: String(ledger_date),
          category: String(ledger_category),
          note: ledger_note,
          owned_by_invoice: ledger_owned_by_invoice === true,
        }
      : null

  return {
    ...toRegistryItem(registryRow),
    ai_extracted, created_at, updated_at, ledger,
    project_client_phone, project_client_email,
    issued: toIssuedPart(issuedRows?.[0]),
  }
}

/**
 * Část dokladu, kterou má jen faktura vystavená tady. Samostatný dotaz
 * schválně: dokud nedoběhne migrace 107, ty sloupce v databázi nejsou
 * a hlavní dotaz by na nich spadl (AD12). Od AD13 jede ve stejné dávce.
 */
function issuedQuery(id: string): AdminQuery {
  return {
    text: `
      SELECT items, issuer, client_address, supplied_on::text,
             vat_total::float AS vat_total, cancelled_at::text, sent_at::text,
             to_jsonb(i)->>'invoice_kind' AS invoice_kind, (to_jsonb(i)->>'share_percent')::float AS share_percent
      FROM invoices i
      WHERE id = $1 AND number_seq IS NOT NULL
      LIMIT 1
    `,
    params: [id],
  }
}

function toIssuedPart(row: unknown): IssuedInvoiceDetail | null {
  if (!row) return null
  const r = row as IssuedInvoiceDetail & { items: unknown; issuer: unknown; invoice_kind: unknown; share_percent: number | null }
  return {
    kind: isInvoiceKind(r.invoice_kind) ? r.invoice_kind : null,
    percent: r.share_percent ?? null,
    items: (r.items as IssuedInvoiceDetail['items']) ?? [],
    issuer: r.issuer as IssuedInvoiceDetail['issuer'],
    client_address: r.client_address,
    supplied_on: r.supplied_on,
    vat_total: r.vat_total,
    cancelled_at: r.cancelled_at,
    sent_at: r.sent_at,
  }
}

/**
 * Příjem zakázky, který nezastupuje žádný doklad — tedy možná tytéž peníze
 * jako tahle faktura.
 *
 * Do AD13 si faktura brala takový příjem **sama**, jen podle přesné rovnosti
 * částky, a první podle data. U zálohy a doplatku stejné výše tím mohla
 * převzít ten špatný, a při zaokrouhlení nebo částečné platbě nepřevzala nic
 * a vložila druhý příjem — tytéž peníze ležely v ledgeru dvakrát.
 *
 * Nově si bere jen jednoznačného kandidáta (jeden, stejná částka i měna).
 * Zbytek rozhodne člověk tady.
 */
export interface PaymentCandidate {
  id: string
  amount: number
  currency: string
  date: string
  note: string | null
  category: string
  /** Záloha zakázky (`deposit_transaction`). */
  deposit: boolean
  declared: boolean
  /** Příjem je ze uzavřeného roku — převzetí změní loňský daňový základ. */
  closedYear: boolean
}

export async function getPaymentCandidates(invoiceId: string): Promise<PaymentCandidate[]> {
  await requireAuth()
  if (!UUID_RE.test(invoiceId)) return []

  const L = await ledgerSql()
  const [rows] = await adminDb.batch([
    {
      text: `
        SELECT t.id::text, t.amount::float AS amount, t.date::text, t.note, t.category,
               t.deposit_transaction AS deposit, t.declared,
               ${L.currency('t')} AS currency
        FROM finance_transactions t
        JOIN invoices i ON i.id = $1
        WHERE t.source_project_id = i.project_id
          AND t.type = 'income'
          AND t.user_id IS NULL
          AND t.source_invoice_id IS NULL
          AND (i.finance_transaction_id IS NULL OR t.id <> i.finance_transaction_id)
          AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.finance_transaction_id = t.id)
        ORDER BY t.date DESC
        LIMIT 20
      `,
      params: [invoiceId],
    },
  ])

  const letos = Number(getPragueTodayISO().slice(0, 4))
  return (rows as unknown as (Omit<PaymentCandidate, 'closedYear'> & { date: string })[]).map((r) => ({
    ...r,
    amount: Number(r.amount),
    closedYear: Number(String(r.date).slice(0, 4)) < letos,
  }))
}

export async function getIssuerSettings(): Promise<IssuerSettings> {
  await requireAuth()
  return loadIssuerProfile()
}

export async function getInvoiceEmailTemplate() {
  await requireAuth()
  return loadInvoiceEmailTemplate()
}

/**
 * Rozpis ceny zakázky pro formulář faktury (R-143) — když se ve formuláři
 * vybere jiná zakázka, než se kterou se otevřel.
 */
export async function getProjectBilling(projectId: string, excludeInvoiceId: string | null = null): Promise<ProjectBilling | null> {
  await requireAuth()
  if (!UUID_RE.test(projectId)) return null
  // Při opravě (R-148) se opravovaná faktura do rozpisu nepočítá.
  const exclude = excludeInvoiceId !== null && UUID_RE.test(excludeInvoiceId) ? excludeInvoiceId : null
  return loadProjectBilling(projectId, exclude)
}
