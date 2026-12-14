'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { adminDb } from '@/lib/admin/db'
import { parseInvoiceForm, insertInvoice, updateInvoiceRow, deleteInvoiceRow, invoiceSyncQueries } from '@/lib/invoices'
import { isIsoDate } from '@/lib/prague-time'
import { cancelInvoiceQuery, issueCorrection, issueInvoice, issueErrorMessage, loadIssueDraft, loadIssuerProfile, prepareKindIssue, rememberCounterpartyOnContact, rememberCounterpartyWithoutProject, saveIssuerProfile, type IssueDraft } from '@/lib/admin/invoice-issue'
import { issueInvoiceSchema, issuerProfileSaveSchema } from '@/lib/admin/invoice-issue-schema'
import { issueKindSchema } from '@/lib/admin/invoice-kinds'
import { invoiceEmailTemplateSchema } from '@/lib/admin/invoice-email-template'
import { saveInvoiceEmailTemplate } from '@/lib/admin/invoice-email-settings'
import { lookupIco } from '@/lib/ares'
import { ledgerSql } from '@/lib/admin/ledger'
import { UUID_RE, getPaymentCandidates } from '@/lib/admin/invoice-queries'

/**
 * Archiv faktur. Faktura je doklad, ne příjem — do ledgeru vstupuje až
 * vyplněním `paid_on`, což řeší `syncInvoiceTransaction` v `lib/invoices.ts`.
 *
 * Všechno pod `requireAuth()`: faktury nesou údaje klientů (IČO, DIČ, adresy
 * v PDF) a nikdy nesmí být veřejné.
 */

// Mapování řádku faktury žije v `lib/invoices.ts` — používá ho i evidence (AD07).

/** Zakázky pro výběr ve formuláři — ze všech zdrojů, je to jedno IČO a jedno přiznání. */

function revalidateInvoicePaths(projectId: string | null) {
  revalidatePath('/dashboard/finance')
  revalidatePath('/dashboard/faktury')
  if (projectId) {
    revalidatePath(`/dashboard/${projectId}`)
  }
}

export async function createInvoice(formData: FormData): Promise<{ error?: string; id?: string }> {
  try {
    await requireAuth()
    const parsed = await parseInvoiceForm(formData)
    if ('error' in parsed) return { error: parsed.error }

    const { id } = await insertInvoice(parsed.data, parsed.pdf)
    revalidateInvoicePaths(parsed.data.project_id)
    return { id }
  } catch (err) {
    return { error: invoiceErrorMessage(err) }
  }
}

export async function updateInvoice(id: string, formData: FormData): Promise<{ error?: string }> {
  try {
    await requireAuth()
    const parsed = await parseInvoiceForm(formData)
    if ('error' in parsed) return { error: parsed.error }

    await updateInvoiceRow(id, parsed.data, parsed.pdf, parsed.removePdf)
    revalidateInvoicePaths(parsed.data.project_id)
    return {}
  } catch (err) {
    return { error: invoiceErrorMessage(err) }
  }
}

/**
 * Označení faktury za zaplacenou (nebo vrácení zpět) jedním kliknutím — AD08.
 *
 * Nepřidává **žádnou** peněžní logiku: nastaví `paid_on` a pustí tutéž
 * `syncInvoiceTransaction`, kterou volá i formulář. Ochrana proti dvojímu
 * započtení (převzetí existujícího příjmu zakázky místo založení druhého)
 * sedí uvnitř té funkce, takže se tady nemá co rozejít.
 *
 * `paidOn = null` fakturu vrátí mezi pohledávky a `syncInvoiceTransaction`
 * přitom smaže jen transakci, kterou sama založila — převzatý příjem zakázky
 * zůstane.
 */
export async function setInvoicePaid(id: string, paidOn: string | null): Promise<{ error?: string }> {
  try {
    await requireAuth()
    if (!UUID_RE.test(id)) return { error: 'Faktura nenalezena' }
    if (paidOn !== null && !isIsoDate(paidOn)) return { error: 'Neplatné datum zaplacení' }

    // Stornovaný doklad se neplatí — jinak by storno zrušený příjem
    // (`cancelInvoiceQuery`) vzniknul znovu jedním kliknutím ve výpisu.
    //
    // Zaplacení a srovnání ledgeru jdou jednou dávkou (AD13): mezi nimi
    // nesmí nic spadnout, jinak by faktura byla zaplacená bez příjmu.
    const [rows] = await adminDb.batch([
      {
        text: `
          UPDATE invoices SET paid_on = $2
          WHERE id = $1 AND cancelled_at IS NULL
          RETURNING project_id::text
        `,
        params: [id, paidOn],
      },
      ...invoiceSyncQueries(await ledgerSql(), id),
    ])
    if (!rows.length) {
      const existuje = await sql`SELECT cancelled_at FROM invoices WHERE id = ${id} LIMIT 1`
      return { error: existuje.length ? 'Stornovaná faktura se nedá označit jako zaplacená.' : 'Faktura nenalezena' }
    }

    revalidateInvoicePaths((rows[0] as { project_id: string | null }).project_id)
    return {}
  } catch (err) {
    return { error: invoiceErrorMessage(err) }
  }
}

export async function deleteInvoice(id: string): Promise<{ error?: string }> {
  try {
    await requireAuth()
    const rows = await sql`SELECT project_id::text, number_seq IS NOT NULL AS issued FROM invoices WHERE id = ${id} LIMIT 1`
    const row = rows[0] as { project_id: string | null; issued: boolean } | undefined
    // Vystavená faktura jde vlastní cestou: zaplacená se nemaže, nezaplacená
    // případně vrátí číslo do řady (R-178).
    if (row?.issued) {
      const result = await deleteIssuedInvoice(id)
      return result.error ? { error: result.error } : {}
    }

    await deleteInvoiceRow(id)
    revalidateInvoicePaths(row?.project_id ?? null)
    return {}
  } catch (err) {
    // Pojistka z migrace 108/161: zaplacený doklad z vlastní řady se nemaže.
    const zprava = err instanceof Error ? err.message : ''
    if (zprava.includes('admin_invoice_undeletable')) {
      return { error: 'Zaplacenou fakturu smazat nejde. Použijte Zrušit fakturu a vystavte novou.' }
    }
    return { error: 'Nepodařilo se smazat fakturu' }
  }
}

/** Unikátní index na `invoice_number` je jediná chyba, kterou má smysl přeložit do češtiny. */
function invoiceErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code
  if (code === '23505') return 'Faktura s tímhle číslem už v archivu je'
  return 'Nepodařilo se uložit fakturu'
}

// ─── Evidence faktur (/dashboard/faktury) ────────────────────────────────────

/** Příjem v ledgeru, který fakturu zastupuje — na detailu ať je vidět, co doklad udělal s daněmi. */

/** Faktura se vším, co je o ní uloženo — včetně surového AI přepisu a vazby na ledger. */

// ─── „Je tohle ta platba?" (AD13) ────────────────────────────────────────────

/**
 * „Ano, je to tahle platba." Faktura převezme vybraný příjem zakázky
 * a vlastní vložený příjem zmizí — tytéž peníze zůstanou v ledgeru jednou.
 *
 * Daňová pojistka: převzetí nastaví `declared = true`, takže mění daňový
 * základ. Když platba spadá do uzavřeného roku, akce bez výslovného
 * potvrzení neprojde — tichá změna loňska je tiché přepsání přiznání.
 */
export async function adoptPayment(
  invoiceId: string,
  transactionId: string,
  options: { confirmClosedYear?: boolean } = {},
): Promise<{ error?: string; needsConfirm?: string }> {
  await requireAuth()
  if (!UUID_RE.test(invoiceId) || !UUID_RE.test(transactionId)) return { error: 'Platba nenalezena' }

  const kandidati = await getPaymentCandidates(invoiceId)
  const vybrany = kandidati.find((k) => k.id === transactionId)
  if (!vybrany) return { error: 'Tahle platba už k faktuře přiřadit nejde. Otevřete fakturu znovu.' }
  if (vybrany.closedYear && options.confirmClosedYear !== true) {
    return { needsConfirm: String(vybrany.date).slice(0, 4) }
  }

  const L = await ledgerSql()
  try {
    const [, linked] = await adminDb.batch([
      // Vlastní příjem faktury zmizí — jinak by tytéž peníze zůstaly dvakrát.
      {
        text: `
          DELETE FROM finance_transactions t
          USING invoices i
          WHERE i.id = $1 AND t.source_invoice_id = i.id
        `,
        params: [invoiceId],
      },
      {
        text: `
          WITH oznaceni AS (
            UPDATE finance_transactions SET declared = true
            WHERE id = $2
              AND type = 'income'
              AND user_id IS NULL
              AND source_invoice_id IS NULL
              AND source_project_id = (SELECT project_id FROM invoices WHERE id = $1)
            RETURNING id
          )
          UPDATE invoices
          SET finance_transaction_id = (SELECT id FROM oznaceni)${L.has ? `, payment_origin = 'adopted', payment_reviewed_at = now()` : ''}
          WHERE id = $1 AND paid_on IS NOT NULL AND EXISTS (SELECT 1 FROM oznaceni)
          RETURNING project_id::text
        `,
        params: [invoiceId, transactionId],
      },
    ])

    if (!linked.length) return { error: 'Platbu se nepodařilo přiřadit. Zkuste to prosím znovu.' }
    revalidateInvoicePaths((linked[0] as { project_id: string | null }).project_id)
    return {}
  } catch {
    return { error: 'Platbu se nepodařilo přiřadit. Zkuste to prosím znovu.' }
  }
}

/**
 * „Ne, byly to jiné peníze." Oba příjmy zůstanou a varování o dvojím
 * započtení zmizí — rozhodl o tom člověk, ne odhad podle částky.
 */
export async function keepPaymentsSeparate(invoiceId: string): Promise<{ error?: string }> {
  await requireAuth()
  if (!UUID_RE.test(invoiceId)) return { error: 'Faktura nenalezena' }
  const L = await ledgerSql()
  if (!L.has) return { error: 'Tohle půjde až po nasazení migrace 109.' }

  const [rows] = await adminDb.batch([
    {
      text: `UPDATE invoices SET payment_reviewed_at = now() WHERE id = $1 RETURNING project_id::text`,
      params: [invoiceId],
    },
  ])
  if (!rows.length) return { error: 'Faktura nenalezena' }
  revalidateInvoicePaths((rows[0] as { project_id: string | null }).project_id)
  return {}
}

// ─── Vystavování faktur (AD12) ───────────────────────────────────────────────

/**
 * Vystavení je **oddělená cesta** od archivu: nejde přes `parseInvoiceForm`
 * ani `insertInvoice`, protože doklad vzniká v databázi (`admin_invoice_issue`)
 * i s číslem z řady. Archiv cizích PDF, AI přepis a `syncInvoiceTransaction`
 * se tím nemění ani o řádek.
 *
 * Příjem z vystavené faktury vzniká až zaplacením (`setInvoicePaid` výš) —
 * daňová evidence jede na hotovostním principu (R-011).
 */

export async function saveIssuer(raw: unknown): Promise<{ error?: string }> {
  await requireAuth()
  const parsed = issuerProfileSaveSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Údaje dodavatele nejsou úplné.' }
  try {
    await saveIssuerProfile(parsed.data)
    revalidatePath('/dashboard/faktury')
    return {}
  } catch {
    return { error: 'Profil se nepodařilo uložit. Zkuste to prosím znovu.' }
  }
}

/** Text e-mailu, kterým faktura odchází klientovi (R-139). */

export async function saveInvoiceEmail(raw: unknown): Promise<{ error?: string }> {
  await requireAuth()
  const parsed = invoiceEmailTemplateSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Text e-mailu nesedí.' }
  const saved = await saveInvoiceEmailTemplate(parsed.data)
  if (!saved.ok) return { error: saved.error }
  revalidatePath('/dashboard/faktury/dodavatel')
  return {}
}

export async function issueNewInvoice(
  raw: unknown,
  /** Kam fakturu později poslat (R-117). Na doklad se netiskne, jen předvyplní odeslání. */
  clientEmail?: string,
  /**
   * Oprava (R-148): tahle faktura se v témže příkazu stornuje. Jde jen
   * u platné nezaplacené faktury vystavené tady.
   */
  replacesId?: string | null,
  /**
   * Co formulář sám předvyplnil (R-153). Když kontakt pořád drží tuhle
   * hodnotu a na faktuře je jiná, byla to oprava a kontakt ji převezme.
   */
  prefilled?: unknown,
  /** Kontakt odběratele z našeptávače (R-199); u faktury se zakázkou rozhoduje kontakt zakázky. */
  contactId?: unknown,
): Promise<{ error?: string; id?: string; number?: string }> {
  await requireAuth()
  const replaces = replacesId ?? null
  if (replaces !== null && !UUID_RE.test(replaces)) return { error: 'Opravovaná faktura nenalezena.' }

  // Druh faktury je povinný (R-143): před každou fakturou se rozhoduje,
  // jestli je za celé dílo, zálohová, částečná, nebo finální.
  const kind = issueKindSchema.safeParse(raw)
  if (!kind.success) return { error: kind.error.issues[0]?.message ?? 'Vyberte, o jakou fakturu jde.' }
  const parsed = issueInvoiceSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Něco ve faktuře nesedí.' }
  const email = z.string().trim().max(254).email().safeParse(clientEmail ?? '')
  // Adresa, kam faktura odchází, je i ta vytištěná (R-153), pokud formulář neposlal jinou.
  const input = {
    ...parsed.data,
    counterparty: { ...parsed.data.counterparty, email: parsed.data.counterparty.email || (email.success ? email.data : '') },
  }

  const { profile, configured } = await loadIssuerProfile()
  if (!configured) return { error: 'Nejdřív vyplňte údaje dodavatele v Profilu dodavatele.' }
  if (!profile.vatPayer && parsed.data.items.some(i => i.vatRate !== 0)) {
    return { error: 'Nejste plátce DPH, takže položky musí mít sazbu 0 %.' }
  }

  try {
    const prepared = await prepareKindIssue(input, kind.data, profile, replaces)
    if (!prepared.ok) return { error: prepared.error }
    let issued: { id: string; number: string }
    if (replaces === null) {
      issued = await issueInvoice(prepared.input, profile, prepared.plan)
    } else {
      const oldRows = await sql`SELECT project_id::text FROM invoices WHERE id = ${replaces} LIMIT 1`
      const corrected = await issueCorrection(replaces, prepared.input, profile, prepared.plan)
      if (!corrected) {
        return { error: 'Původní fakturu mezitím někdo zaplatil nebo stornoval. Opravu jsem nevystavil.' }
      }
      issued = corrected
      // Stará faktura nezaplacená nebyla, takže v ledgeru nic nemá. Srovnání
      // je tu pro jistotu, stejně jako u ručního storna.
      await adminDb.batch(invoiceSyncQueries(await ledgerSql(), replaces))
      revalidateInvoicePaths((oldRows[0] as { project_id: string | null } | undefined)?.project_id ?? null)
      revalidatePath(`/dashboard/faktury/${replaces}`)
    }
    if (email.success) await rememberClientEmail(issued.id, email.data)
    const before = prefilledSchema.safeParse(prefilled ?? null)
    if (input.projectId) {
      await rememberOnContact(input.projectId, input.counterparty, before.success ? before.data : null)
    } else {
      const picked = z.string().uuid().safeParse(contactId)
      try {
        await rememberCounterpartyWithoutProject(picked.success ? picked.data : null, input.counterparty, before.success ? before.data : null)
        revalidatePath('/dashboard/kontakty', 'layout')
      } catch (err) {
        console.error('[faktury] odběratel se do Kontaktů nezapsal', err instanceof Error ? err.message : 'neznámá chyba')
      }
    }
    revalidateInvoicePaths(parsed.data.projectId)
    return issued
  } catch (err) {
    return { error: issueErrorMessage(err) }
  }
}

const prefilledText = (max: number) => z.string().max(max).default('')
const prefilledSchema = z
  .object({
    name: prefilledText(160),
    address: prefilledText(400),
    ico: prefilledText(20),
    dic: prefilledText(20),
    email: prefilledText(254),
    phone: prefilledText(40),
  })
  .nullable()

/**
 * Údaje z faktury do kontaktu zakázky a odtud dál (R-153). Faktura je
 * v tu chvíli vystavená, takže chyba tady nesmí vrátit chybu vystavení.
 */
async function rememberOnContact(
  projectId: string,
  issued: Parameters<typeof rememberCounterpartyOnContact>[1],
  prefilled: Parameters<typeof rememberCounterpartyOnContact>[2],
): Promise<void> {
  try {
    await rememberCounterpartyOnContact(projectId, issued, prefilled)
    revalidatePath('/dashboard/kontakty', 'layout')
  } catch (err) {
    console.error('[faktury] IČO a DIČ se do kontaktu nezapsaly', err instanceof Error ? err.message : 'neznámá chyba')
  }
}

/**
 * E-mail odběratele na faktuře (migrace 117). Bez migrace se nezapíše nic —
 * faktura je vystavená a adresa se při odeslání napíše ručně jako dřív.
 */
async function rememberClientEmail(id: string, email: string): Promise<void> {
  try {
    await sql`UPDATE invoices SET client_email = ${email} WHERE id = ${id}`
  } catch (err) {
    if ((err as { code?: string })?.code !== '42703') {
      console.error('[Faktury] E-mail odběratele se nepodařilo uložit.', err instanceof Error ? err.message : String(err))
    }
  }
}

/**
 * Všechno, co formulář po výběru zakázky doplní (R-153): odběratel včetně
 * sídla z rejstříku, e-mail, položky z minula a platby zakázky.
 */
export async function getProjectIssueDraft(projectId: string, excludeInvoiceId: string | null = null): Promise<IssueDraft | null> {
  await requireAuth()
  if (!UUID_RE.test(projectId)) return null
  const exclude = excludeInvoiceId !== null && UUID_RE.test(excludeInvoiceId) ? excludeInvoiceId : null
  return loadIssueDraft(projectId, { registry: true, excludeInvoiceId: exclude })
}

/** Storno: vystavený doklad se nepřepisuje, opravuje se novou fakturou. */
export async function cancelIssuedInvoice(id: string): Promise<{ error?: string }> {
  await requireAuth()
  if (!UUID_RE.test(id)) return { error: 'Faktura nenalezena' }
  try {
    const rows = await sql`SELECT project_id::text FROM invoices WHERE id = ${id} AND number_seq IS NOT NULL LIMIT 1`
    if (!rows.length) return { error: 'Stornovat jde jen fakturu vystavenou tady.' }
    // Storno a úklid ledgeru jednou dávkou (AD13): stornovaná faktura nesmí
    // zůstat v ledgeru jako příjem ani na okamžik. `paid_on` je pryč, takže
    // sync smaže transakci, kterou faktura založila, a převzatý příjem
    // zakázky jen rozváže.
    await adminDb.batch([cancelInvoiceQuery(id), ...invoiceSyncQueries(await ledgerSql(), id)])
    revalidateInvoicePaths((rows[0] as { project_id: string | null }).project_id)
    return {}
  } catch (err) {
    return { error: issueErrorMessage(err) }
  }
}

/**
 * Smazání nezaplacené vystavené faktury (R-178, migrace 161). Zaplacená je
 * v daních a maže ji jen storno a nová faktura — to hlídá i trigger.
 *
 * Číslo: poslední faktura roku, která nikomu neodešla, vrátí počítadlo o jedna
 * a číslo dostane další faktura. Jinak číslo v řadě zůstane vynechané
 * (`numberFreed: false`). Smazání i počítadlo jedním příkazem.
 */
export async function deleteIssuedInvoice(id: string): Promise<{ error?: string; numberFreed?: boolean }> {
  await requireAuth()
  if (!UUID_RE.test(id)) return { error: 'Faktura nenalezena' }
  try {
    const rows = await sql`
      SELECT paid_on::text FROM invoices WHERE id = ${id} AND number_seq IS NOT NULL LIMIT 1
    `
    if (!rows.length) return { error: 'Faktura nenalezena' }
    if ((rows[0] as { paid_on: string | null }).paid_on !== null) {
      return { error: 'Zaplacenou fakturu smazat nejde. Použijte Zrušit fakturu a vystavte novou.' }
    }

    const [, result] = await adminDb.batch([
      // Nezaplacená faktura příjem mít nemá; kdyby nějaký zbyl, patří jí.
      {
        text: `DELETE FROM finance_transactions t USING invoices i
                WHERE t.source_invoice_id = i.id AND i.id = $1::uuid
                  AND i.number_seq IS NOT NULL AND i.paid_on IS NULL`,
        params: [id],
      },
      {
        text: `WITH gone AS (
                 DELETE FROM invoices
                  WHERE id = $1::uuid AND number_seq IS NOT NULL AND paid_on IS NULL
              RETURNING number_seq, sent_at, project_id
               ), freed AS (
                 UPDATE admin_settings s
                    SET invoice_sequences = jsonb_set(
                          s.invoice_sequences,
                          ARRAY[(g.number_seq / 1000)::text],
                          to_jsonb(g.number_seq % 1000 - 1)
                        ),
                        updated_at = now()
                   FROM gone g
                  WHERE s.id = true AND g.sent_at IS NULL
                    AND (s.invoice_sequences ->> ((g.number_seq / 1000)::text))::int = g.number_seq % 1000
              RETURNING 1
               )
               SELECT g.project_id::text AS project_id, (SELECT count(*) FROM freed)::int AS freed
                 FROM gone g`,
        params: [id],
      },
    ])

    const gone = result[0] as { project_id: string | null; freed: number } | undefined
    if (!gone) return { error: 'Fakturu se nepodařilo smazat. Obnovte stránku a zkuste to znovu.' }
    revalidateInvoicePaths(gone.project_id)
    return { numberFreed: gone.freed > 0 }
  } catch (err) {
    const zprava = err instanceof Error ? err.message : ''
    if (zprava.includes('admin_invoice_undeletable')) {
      return { error: 'Zaplacenou fakturu smazat nejde. Použijte Zrušit fakturu a vystavte novou.' }
    }
    return { error: 'Fakturu se nepodařilo smazat' }
  }
}

/**
 * Odběratel podle IČO z ARES (R-086). Selhání nikdy neblokuje fakturu —
 * vrátí se hláška a formulář zůstane vyplnitelný ručně.
 */
export async function lookupCompany(ico: string): Promise<{
  subject?: { name: string; address: string; ico: string; dic: string }
  error?: string
}> {
  await requireAuth()
  const result = await lookupIco(typeof ico === 'string' ? ico : '')
  if (result.status === 'ok') return { subject: result.subject }
  if (result.status === 'invalid') return { error: 'Tohle IČO neexistuje — zkontrolujte číslice.' }
  if (result.status === 'not_found') return { error: 'V rejstříku jsem firmu s tímhle IČO nenašel.' }
  return { error: 'Rejstřík teď neodpovídá. Vyplňte odběratele ručně.' }
}
