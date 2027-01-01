'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { linkProjectContact } from '@/lib/admin/project-contact'
import { requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { getPublicUrl } from '@/lib/utils'
import { sendBrandedEmail } from '@/lib/email'
import { STATUS_LABELS, STATUS_ORDER, type ProjectStatus, type ProjectType } from '@/lib/types'
import { createNotification } from '@/lib/notifications'
import { SURVEY_SEND_DELAY_MS } from '@/lib/admin/surveys'
import { cancelDeferred } from '@/lib/admin/deferred'
import { deferAfterUndo } from '@/lib/admin/deferred-jobs'
import { sendProjectChangeEmail } from '@/lib/admin/project-email'
import {
  LEAD_ORIGINS, LEADS_INBOX_PATH, DEFAULT_LEAD_ORIGIN, adminEmail, projectPath, toLeadOrigin,
  type LeadOrigin,
} from '@/lib/lead-origins'
import { parseInvoiceForm, insertInvoice, type InvoiceInput, type InvoicePdf } from '@/lib/invoices'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { ledgerSql } from '@/lib/admin/ledger'
import {
  EXTRA_DEPOSIT_CATEGORY, extraDepositsSql, invoicePaymentsSql,
} from '@/lib/admin/project-payments'
import { getPragueTodayISO, isIsoDate } from '@/lib/prague-time'
import { phaseDraftsSchema, type PhaseDraft } from '@/lib/admin/phase-model'
import { initProjectPhases, projectHasPhases } from '@/lib/admin/phases'
import { inviteEmailSchema, inviteProjectToClientSpace } from '@/lib/portal/client-space-invite'
import { isAdminEmail } from '@/lib/supabase/config'

/** Seznam zakázek — jedna sekce adminu po sloučení byznysů (AD02, R-088). */
const PROJECTS_PATH = '/dashboard/zakazky'

/** Cizí adresa nemá skončit chybou typu z Postgresu (`22P02`) a stavem 500. */
const PROJECT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function clampProgress(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

export type ProjectPayload = {
  client_name: string
  client_email: string | null
  client_phone: string | null
  service_type: string | null
  description: string | null
  focus: string | null
  project_url: string | null
  status: ProjectStatus
  progress: number
  price: number | null
  paid: boolean
  deadline: string | null
  notes: string | null
  estimated_costs: number | null
  deposit_amount: number | null
  deposit_paid: boolean
  /**
   * Kdy peníze dorazily (AD13). Prázdné = dnes. Příjem se dřív zapisoval
   * s datem zápisu v UTC, takže platba z prosince zapsaná v lednu spadla
   * do jiného daňového roku.
   */
  paid_on?: string | null
  deposit_paid_on?: string | null
  /** Fakturováno na IČO — příjmy z této zakázky patří do přiznané linie */
  invoiced_on_ico: boolean
  /**
   * Etapy nové zakázky ze služby (KP12). Kopie šablony upravená ve formuláři;
   * ověřuje se tady, ne v prohlížeči. Úprava zakázky je ignoruje.
   */
  phases?: PhaseDraft[]
  /**
   * Kontakt vybraný v našeptávači u Klienta (R-199). `undefined` = formulář
   * ho neposlal (najde se podle telefonu a e-mailu), `null` = odpojit.
   */
  contact_id?: string | null
}

/**
 * Příjem ze zakázky do ledgeru. Jedno místo pro všechny čtyři cesty
 * (záloha a doplatek, při zakládání i při úpravě zakázky).
 *
 * Datum je den platby, jinak pražský dnešek — `now()::date` je v UTC a po
 * půlnoci o den vedle; u 31. 12. o celý daňový rok (AD13).
 *
 * `income_origin = 'project'` říká, že řádek založila zakázka. Od migrace 109
 * na něm stojí index, který zakázce nedovolí mít dva zálohové nebo dva
 * doplatkové příjmy — dřív to hlídala jen dvojice „zjisti a pak vlož".
 */
/**
 * Datum platby na zakázku. Samostatný dotaz schválně: sloupce jsou z migrace
 * 109 a dokud nedoběhne, zakázka se ukládá úplně jako dřív.
 */
async function saveProjectPaymentDates(
  projectId: string,
  paidOn: string | null | undefined,
  depositPaidOn: string | null | undefined,
): Promise<void> {
  const L = await ledgerSql()
  if (!L.has) return
  const den = (value: string | null | undefined) => (value && isIsoDate(value) ? value : null)
  await adminDb.batch([
    {
      text: `UPDATE projects SET paid_on = $2::date, deposit_paid_on = $3::date WHERE id = $1`,
      params: [projectId, den(paidOn), den(depositPaidOn)],
    },
  ])
}

async function insertProjectIncome(input: {
  projectId: string
  amount: number
  note: string
  date: string | null
  deposit: boolean
  declared: boolean
}): Promise<void> {
  const L = await ledgerSql()
  const den = input.date && isIsoDate(input.date) ? input.date : getPragueTodayISO()
  await adminDb.batch([
    {
      text: `
        INSERT INTO finance_transactions
          (amount, type, category, note, date, user_id, source_project_id, deposit_transaction, declared${L.has ? ', income_origin' : ''})
        VALUES ($1, 'income', 'zakázka', $2, $3::date, NULL, $4, $5, $6${L.has ? `, 'project'` : ''})
      `,
      params: [input.amount, input.note, den, input.projectId, input.deposit, input.declared],
    },
  ])
}

export async function notifyClientOfProjectChange(
  project: {
    client_name: string
    client_email: string | null
    status: ProjectStatus
    progress: number
    project_url: string | null
    public_token: string
  },
  changeType: 'created' | 'updated'
) {
  // Exportovaná 'use server' funkce je vždy volatelná napřímo (server action
  // endpoint), bez ohledu na to, že interní volající (createProject apod.)
  // už requireAuth() zavolali — bez vlastní kontroly by šlo tuto funkci
  // zneužít jako neautentizovaný email-relay.
  await requireAuth()
  if (!project.client_email) return
  // Klient dostane e-mail, až když je uložení odpovězené (AD08). Gmail SMTP
  // trvá stovky milisekund až sekundy a uložení zakázky na něj čekalo —
  // `after()` ho pustí po odeslání odpovědi. `sendBrandedEmail` nikdy
  // nevyhodí výjimku (vrací false a loguje), takže se nemá co ztratit.
  after(() => sendProjectChangeEmail(project, changeType))
}

/** Zakázka se zakládá rovnou jako uzavřená (AD11) — dřív to byla kopie v Dokončených. */
type CloseExtra = {
  project_type: ProjectType
  closed_on: string
  difficulty: number
  time_invested: number | null
}

export async function createProject(
  payload: ProjectPayload,
  closeExtra?: CloseExtra,
  /** Volitelná faktura přiložená rovnou při zakládání zakázky (pole z `InvoiceFields`) */
  invoiceForm?: FormData,
  /**
   * Odkud zakázka přišla. Ruční zakázka web nemá, proto výchozí zdroj —
   * `source = 'manual'` ji od poptávky z webu odliší (AD02, R-088).
   */
  leadOrigin: LeadOrigin = DEFAULT_LEAD_ORIGIN
): Promise<{ error?: string } | void> {
  const result = await createProjectRecord(payload, closeExtra, invoiceForm, leadOrigin)
  if ('error' in result) return { error: result.error }
  redirect(PROJECTS_PATH)
}

/**
 * Založení zakázky bez přesměrování. Zakázka s PDF faktury jde přes route
 * handler `/api/projects/nova` (Z4, F5): server actions mají strop těla 1 MB,
 * PDF až 4 MB.
 */
export async function createProjectRecord(
  payload: ProjectPayload,
  closeExtra?: CloseExtra,
  invoiceForm?: FormData,
  leadOrigin: LeadOrigin = DEFAULT_LEAD_ORIGIN
): Promise<{ error: string } | { id: string }> {
  await requireAuth()

  // Fakturu ověřit dřív, než vznikne zakázka. Kdyby se validovala až po
  // vložení, zůstala by po chybě viset zakázka bez faktury a uživatel by
  // dostal jen hlášku, že se nic neuložilo — což by nebyla pravda.
  let invoice: { data: InvoiceInput; pdf: InvoicePdf | null } | null = null
  if (invoiceForm) {
    const parsed = await parseInvoiceForm(invoiceForm)
    if ('error' in parsed) return { error: parsed.error }
    const clash = await sql`
      SELECT 1 FROM invoices WHERE invoice_number = ${parsed.data.invoice_number} LIMIT 1
    `
    if ((clash as unknown[]).length > 0) return { error: 'Faktura s tímhle číslem už v archivu je' }
    invoice = { data: parsed.data, pdf: parsed.pdf }
  }

  let phases: PhaseDraft[] = []
  if (payload.phases && payload.phases.length > 0) {
    const parsed = phaseDraftsSchema.safeParse(payload.phases)
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Zkontrolujte etapy.' }
    phases = parsed.data
  }

  const progress = clampProgress(payload.progress)
  const rows = await sql`
    INSERT INTO projects (client_name, client_email, client_phone, service_type, description, focus, project_url, status, progress, price, paid, deadline, notes, estimated_costs, deposit_amount, deposit_paid, lead_origin, invoiced_on_ico)
    VALUES (
      ${payload.client_name},
      ${payload.client_email},
      ${payload.client_phone},
      ${payload.service_type},
      ${payload.description},
      ${payload.focus},
      ${payload.project_url},
      ${payload.status},
      ${progress},
      ${payload.price},
      ${payload.paid},
      ${payload.deadline},
      ${payload.notes},
      ${payload.estimated_costs},
      ${payload.deposit_amount},
      ${payload.deposit_paid},
      ${leadOrigin},
      ${payload.invoiced_on_ico}
    )
    RETURNING id, public_token
  `
  const newProjectId = (rows[0] as { id: string; public_token: string }).id
  const publicToken = (rows[0] as { id: string; public_token: string }).public_token

  await saveProjectPaymentDates(newProjectId, payload.paid_on, payload.deposit_paid_on)
  // Kontakt klienta (R-199): vybraný, nebo podle telefonu a e-mailu. Neshodí zakázku.
  await linkProjectContact(newProjectId, {
    contactId: payload.contact_id,
    name: payload.client_name,
    email: payload.client_email,
    phone: payload.client_phone,
  })

  // Etapy ze služby (KP12). Postup v % od teď počítá databáze z hotových etap.
  // Selhání nesmí shodit založenou zakázku — etapy jdou přidat v detailu.
  if (phases.length > 0) {
    try {
      await initProjectPhases(newProjectId, phases)
    } catch (err) {
      console.error('[zakázka] etapy se nepodařilo uložit:', err instanceof Error ? err.name : 'unknown')
    }
  }

  // Záloha zaplacena při vytvoření → okamžitě zapsat do financí
  if (payload.deposit_paid && payload.deposit_amount && payload.deposit_amount > 0) {
    const note = payload.client_name + (payload.description ? ' — ' + payload.description : '') + ' (záloha)'
    await insertProjectIncome({
      projectId: newProjectId,
      amount: payload.deposit_amount,
      note,
      date: payload.deposit_paid_on ?? null,
      deposit: true,
      declared: payload.invoiced_on_ico,
    })
  }
  // Projekt vytvořen rovnou jako zaplacený → zapsat zbývající část
  if (payload.paid && payload.price && payload.price > 0) {
    const depositAlreadyPaid = payload.deposit_paid && payload.deposit_amount && payload.deposit_amount > 0
    const remaining = depositAlreadyPaid ? payload.price - (payload.deposit_amount ?? 0) : payload.price
    if (remaining > 0) {
      const note = payload.client_name + (payload.description ? ' — ' + payload.description : '')
      await insertProjectIncome({
        projectId: newProjectId,
        amount: remaining,
        note,
        date: payload.paid_on ?? null,
        deposit: false,
        declared: payload.invoiced_on_ico,
      })
    }
  }
  await notifyClientOfProjectChange(
    { client_name: payload.client_name, client_email: payload.client_email, status: payload.status, progress, project_url: payload.project_url, public_token: publicToken },
    'created'
  )
  // Zakázka zapsaná rovnou jako hotová se uzavře na místě. Dřív se vedle ní
  // zakládal druhý řádek v Dokončených s vlastní cenou (AD11, R-090).
  if (closeExtra) {
    await sql`
      UPDATE projects SET
        closed_at       = ${closeExtra.closed_on}::date,
        status          = CASE WHEN status = 'paid' THEN 'paid' ELSE 'done' END,
        project_type    = ${closeExtra.project_type},
        difficulty      = ${closeExtra.difficulty},
        time_invested   = ${closeExtra.time_invested}
      WHERE id = ${newProjectId}
    `
    revalidatePath('/dashboard/profil')
  }

  // Až za příjmovými transakcemi ze zakázky — `syncInvoiceTransaction` pak
  // může existující příjem převzít místo toho, aby založil druhý.
  if (invoice) {
    await insertInvoice({ ...invoice.data, project_id: newProjectId }, invoice.pdf)
    revalidatePath('/dashboard/finance')
  }

  revalidatePath(PROJECTS_PATH)
  return { id: newProjectId }
}

export async function updateProject(
  id: string,
  payload: ProjectPayload,
  progressUpdate?: { from: number; description: string }
) {
  await requireAuth()
  // Čtení předem jedním kolem: starý stav (co se přepnulo), etapy a migrace 109.
  // Zakázka s etapami má postup z etap (D-K14) — formulář ho nesmí přepsat
  // starou hodnotou, kterou si držel od načtení stránky.
  const [hasPhases, oldRows, L] = await Promise.all([
    projectHasPhases(id),
    adminDb`SELECT status, paid, deposit_paid, invoiced_on_ico FROM projects WHERE id = ${id} LIMIT 1`,
    ledgerSql(),
  ])
  const progress = hasPhases ? null : clampProgress(payload.progress)
  type OldProject = { status: string; paid: boolean; deposit_paid: boolean; invoiced_on_ico: boolean }
  const old = oldRows[0] as OldProject | undefined
  const oldStatus = old?.status
  const wasPaid = old?.paid ?? false
  const wasDepositPaid = old?.deposit_paid ?? false
  const wasInvoicedOnIco = old?.invoiced_on_ico ?? false
  const den = (value: string | null | undefined) => (value && isIsoDate(value) ? value : null)
  const note = payload.client_name + (payload.description ? ' — ' + payload.description : '')
  const origin = L.has ? ', income_origin' : ''
  const originValue = L.has ? `, 'project'` : ''

  // Všechny zápisy v jedné dávce = jedné transakci na Neonu (audit #25, G3).
  // Dřív to bylo 5–11 požadavků za sebou: když spadl pozdější krok, zakázka
  // zůstala uložená a příjem v ledgeru chyběl. Příjmy se vkládají jen
  // `INSERT … SELECT … WHERE NOT EXISTS`, takže opakované uložení nic nezdvojí,
  // a `ON CONFLICT DO NOTHING` zbytek pojistí proti indexu z migrace 109.
  const writes: AdminQuery[] = [
    {
      text: `
        UPDATE projects SET
          client_name = $2, client_email = $3, client_phone = $4, service_type = $5,
          description = $6, focus = $7, project_url = $8, status = $9,
          progress = coalesce($10::int, progress),
          price = $11, paid = $12, deadline = $13, notes = $14, estimated_costs = $15,
          deposit_amount = $16, deposit_paid = $17, invoiced_on_ico = $18,
          ${L.has ? 'paid_on = $19::date, deposit_paid_on = $20::date,' : ''}
          updated_at = now()
        WHERE id = $1
        RETURNING public_token, progress
      `,
      params: [
        id, payload.client_name, payload.client_email, payload.client_phone, payload.service_type,
        payload.description, payload.focus, payload.project_url, payload.status, progress,
        payload.price, payload.paid, payload.deadline, payload.notes, payload.estimated_costs,
        payload.deposit_amount, payload.deposit_paid, payload.invoiced_on_ico,
        ...(L.has ? [den(payload.paid_on), den(payload.deposit_paid_on)] : []),
      ],
    },
  ]
  if (progressUpdate && progress !== null && progressUpdate.from !== progress) {
    writes.push(q`
      INSERT INTO progress_updates (project_id, progress_from, progress_to, description)
      VALUES (${id}, ${progressUpdate.from}, ${progress}, ${progressUpdate.description})
    `)
  }
  // Přepnutí „fakturováno na IČO" musí přerovnat i příjmy, které ze zakázky
  // už vznikly — jinak by zakázka byla v jedné linii a její peníze v druhé.
  // Příjem z vystavené faktury (vlastní i převzatý) drží synchronizace
  // faktury na `declared = true` — daňový doklad do nepřiznané linie
  // nepatří (audit 2026-11-24, #5).
  const declaredChanged = wasInvoicedOnIco !== payload.invoiced_on_ico
  if (declaredChanged) {
    writes.push(q`
      UPDATE finance_transactions
      SET declared = ${payload.invoiced_on_ico}
      WHERE source_project_id = ${id} AND type = 'income'
        AND source_invoice_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.finance_transaction_id = finance_transactions.id)
    `)
  }
  // Záloha zaplacena → zapsat do financí. Zálohy zapsané ručně z Podnikání
  // (R-110) se nepočítají — jsou to jiné peníze než vlastní záloha zakázky.
  if (!wasDepositPaid && payload.deposit_paid && payload.deposit_amount && payload.deposit_amount > 0) {
    writes.push({
      text: `
        INSERT INTO finance_transactions
          (amount, type, category, note, date, user_id, source_project_id, deposit_transaction, declared${origin})
        SELECT $1, 'income', 'zakázka', $2, $3::date, NULL, $4, true, $5${originValue}
        WHERE NOT EXISTS (
          SELECT 1 FROM finance_transactions
          WHERE source_project_id = $4 AND deposit_transaction = true
            AND category IS DISTINCT FROM $6
        )
        ON CONFLICT DO NOTHING
      `,
      params: [
        payload.deposit_amount, note + ' (záloha)', den(payload.deposit_paid_on) ?? getPragueTodayISO(),
        id, payload.invoiced_on_ico, EXTRA_DEPOSIT_CATEGORY,
      ],
    })
  }
  // Přechod na zaplaceno → zapsat zbývající část: cena − vlastní záloha −
  // zálohy z Podnikání (R-110) − zaplacené faktury (R-125), spočítané v téže
  // transakci až po zápisu zálohy výš. Když je všechno zaplacené, doplatek
  // nevznikne. Jen vlastní doplatek zakázky: příjem, který si založila
  // zaplacená faktura (`source_invoice_id`), je jiné peníze (audit #3).
  if (!wasPaid && payload.paid && payload.price && payload.price > 0) {
    writes.push(remainderIncomeQuery(id, note, den(payload.paid_on) ?? getPragueTodayISO(), payload.invoiced_on_ico, L.has))
  }
  // Odškrtnuté „Peníze dorazily" → doplatek z ledgeru pryč (R-171, R1).
  if (wasPaid && !payload.paid) writes.push(removeRemainderIncomeQuery(id))
  const [rows] = await adminDb.batch(writes)
  await linkProjectContact(id, {
    contactId: payload.contact_id,
    name: payload.client_name,
    email: payload.client_email,
    phone: payload.client_phone,
  })

  const saved = rows[0] as { public_token: string; progress: number }
  const publicToken = saved.public_token
  const changeMail = {
    client_name: payload.client_name, client_email: payload.client_email, status: payload.status,
    progress: Number(saved.progress), project_url: payload.project_url, public_token: publicToken,
  }
  // Dokončení přes formulář posílá dotazník stejně jako rychlá změna stavu
  // a uzavření (R-119) — dřív odešla jen zpráva „projekt byl aktualizován".
  // Po odkladu na „Zpět" se stav čte znovu; když dotazník neodejde (už
  // odešel, vlastní projekt, bez e-mailu), pošle se obvyklá zpráva.
  // Záměr se zapíše do fronty (Z6), takže zprávu doručí i minutový spouštěč,
  // když `after()` nedoběhne.
  const finishing =
    (payload.status === 'done' || payload.status === 'paid') && oldStatus !== 'done' && oldStatus !== 'paid'
  if (finishing) {
    await deferAfterUndo({ kind: 'project_email', refId: id, delayMs: SURVEY_SEND_DELAY_MS, payload: { mode: 'update' } })
  } else {
    await notifyClientOfProjectChange(changeMail, 'updated')
  }

  if (oldStatus && oldStatus !== payload.status && payload.status === 'done') {
    await deferAfterUndo({ kind: 'invoice_draft_done', refId: id, delayMs: STAGE_EMAIL_DELAY_MS })
  }

  if (oldStatus && oldStatus !== payload.status) {
    // `void` promise může skončit s odpovědí dřív, než se zápis dokončí —
    // `after()` ji dožene po odeslání odpovědi (AD08).
    after(() => createNotification({
      type: 'project_status_changed',
      title: `Stav zakázky změněn — ${payload.client_name}`,
      body: `${STATUS_LABELS[oldStatus as ProjectStatus] ?? oldStatus} → ${STATUS_LABELS[payload.status]}`,
      link: projectPath(id),
    }))
  }

  revalidatePath(PROJECTS_PATH)
  revalidatePath(projectPath(id))
  revalidatePath('/dashboard/finance')
}

/**
 * Smaže zakázku, která nemá fakturu ani zapsané peníze. S nimi nejde: vazby
 * mají `ON DELETE SET NULL`, takže by faktury a příjmy zůstaly bez zakázky
 * a ta by zmizela z Dokončených i z výkonnosti. Podmínka je přímo v příkazu,
 * ať mezi kontrolou a smazáním nestihne přibýt faktura.
 */
export async function deleteProject(id: string): Promise<{ error: string }> {
  await requireAuth()
  const deleted = await sql`
    DELETE FROM projects p
    WHERE p.id = ${id}
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.project_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM finance_transactions t WHERE t.source_project_id = p.id)
    RETURNING p.id
  `
  if (deleted.length === 0) {
    const left = await sql`SELECT 1 FROM projects WHERE id = ${id}`
    if (left.length > 0) {
      return { error: 'Zakázka má fakturu nebo zapsanou platbu, proto ji nejde smazat. Uzavřete ji, zůstane v Dokončených.' }
    }
  }
  revalidatePath(PROJECTS_PATH)
  redirect(PROJECTS_PATH)
}

export async function addClientMessage(
  projectId: string,
  publicToken: string,
  content: string
) {
  await requireAuth()
  if (!content.trim()) return
  await sql`INSERT INTO client_messages (project_id, content) VALUES (${projectId}, ${content.trim()})`
  revalidatePath(projectPath(projectId))
  revalidatePath(`/p/${publicToken}`)
}

export async function deleteClientMessage(
  messageId: string,
  projectId: string,
  publicToken: string
) {
  await requireAuth()
  await sql`DELETE FROM client_messages WHERE id = ${messageId} AND project_id = ${projectId}`
  revalidatePath(projectPath(projectId))
  revalidatePath(`/p/${publicToken}`)
}

// Potvrzení a pending-gate jsou schválně v jednom atomickém UPDATE (místo
// dřívějšího SELECT + samostatný UPDATE bez gate) — dva souběžné pokusy o
// potvrzení stejné poptávky by jinak oba prošly select kontrolou a poslaly
// duplicitní potvrzovací e-mail. Takhle vyhraje jen ten UPDATE, jehož WHERE
// ještě sedí; druhý vrátí 0 řádků.
//
// Po sloučení inboxů (AD02) je podmínka jediná: `lead_pending` v databázi.
// Čas potvrzení i staré příznaky dopíše trigger z migrace 102.

/**
 * Co potvrzení poptávky udělalo s klientským prostorem (R-161):
 * `invited` = klient dostal e-mail s pozvánkou vázanou na e-mail z poptávky,
 * `linked` = zakázka přibyla do prostoru, kde klient už je,
 * `known` = e-mail už patří do prostoru jiné zakázky, připojit ho smí jen admin v detailu,
 * `no_email` = poptávka nemá použitelný e-mail, `unavailable` = pozvánku nešlo připravit.
 */
export type WebLeadConfirmResult = {
  portal: 'invited' | 'linked' | 'known' | 'no_email' | 'unavailable'
  clientName?: string
}

/**
 * Potvrdí poptávku z kteréhokoli webu a přesune ji do zakázek.
 *
 * Od R-161 zároveň založí klientovi prostor a pošle pozvánku vázanou na e-mail
 * z poptávky: přístup si klient vytvoří jen s tímhle e-mailem a stejným se pak
 * přihlašuje (hook Supabase, `portal.redeem_invite`, `portal.member_lookup`).
 * Tenhle e-mail nahrazuje dřívější potvrzení s odkazem na `/p/<token>`.
 */
export async function confirmWebLead(projectId: string): Promise<WebLeadConfirmResult> {
  await requireAuth()
  const rows = await sql`
    UPDATE projects
    SET lead_confirmed = true, status = 'in_progress', updated_at = now()
    WHERE id = ${projectId} AND lead_pending
    RETURNING client_name, client_email, service_type, description, public_token, project_url, lead_origin
  `
  if (!rows.length) throw new Error('Poptávka nenalezena nebo už je potvrzená')
  const p = rows[0] as {
    client_name: string
    client_email: string | null
    service_type: string | null
    description: string | null
    public_token: string
    project_url: string | null
    lead_origin: string | null
  }
  const cfg = LEAD_ORIGINS[toLeadOrigin(p.lead_origin)]
  const serviceType = p.service_type ?? cfg.defaultServiceType

  // E-mail přišel z veřejného formuláře, proto se na prostor nikdy nepřipojí
  // potichu: zná-li ho už jiný prostor, rozhodne admin v detailu zakázky.
  const email = inviteEmailSchema.safeParse(p.client_email ?? '')
  let result: WebLeadConfirmResult = { portal: 'no_email' }
  let inviteUrl: string | null = null
  let invitationSent = false
  if (email.success && !isAdminEmail(email.data)) {
    const res = await inviteProjectToClientSpace(
      projectId,
      { email: email.data, company: p.client_name },
      { variant: 'confirmed', delayMs: 0, projectTitle: serviceType },
    )
    if (res.success) {
      result = { portal: res.mode === 'invite' ? 'invited' : 'linked' }
      // Pozvánku z krystof@vizeon.cz naplánovalo pozvání. Bez Resendu sama
      // neodejde; pak odkaz nese záložní potvrzení níž.
      invitationSent = res.emailScheduled
      if (!res.emailScheduled && res.mode === 'invite') inviteUrl = res.url
    } else if (res.confirmClient) {
      result = { portal: 'known', clientName: res.confirmClient.name }
    } else {
      result = { portal: 'unavailable' }
    }
  }

  const to = adminEmail()
  const portalUrl = getPublicUrl(p.public_token)

  // Oba e-maily po odpovědi (AD08): potvrzení poptávky se tím z „dvě SMTP
  // kola za sebou" stane okamžitou akcí. Pořadí (klient, pak admin) zůstává.
  after(async () => {
    if (p.client_email && !invitationSent) {
      await sendBrandedEmail({
        to: p.client_email,
        subject: 'Váš projekt byl oficiálně potvrzen – ZakazIQ',
        heading: 'Váš projekt je oficiálně zahájen',
        intro: inviteUrl
          ? `Dobrý den, ${p.client_name}! Vaši poptávku jsem potvrdil a podle vašeho zadání začínám pracovat. Všechno k projektu najdete ve vašem klientském prostoru. Přístup si vytvoříte jen s touhle e-mailovou adresou a stejnou adresou se pak budete přihlašovat. Odkaz prosím nikomu nepřeposílejte.`
          : `Dobrý den, ${p.client_name}! S radostí vám oznamuji, že váš projekt byl oficiálně potvrzen a podle vašeho zadání nyní začínám pracovat. Jakmile bude první ukázka hotová, pošlu vám odkaz, kde uvidíte aktuální stav projektu — budete ho moci ohodnotit, napsat zpětnou vazbu, nebo si se mnou rovnou rezervovat konzultaci a vše osobně probrat.`,
        fields: [
          { label: 'Typ projektu', value: serviceType },
          { label: 'Stav', value: 'V řešení' },
        ],
        ctas: [
          inviteUrl
            ? { label: 'Vytvořit přístup', href: inviteUrl }
            : { label: 'Sledovat stav projektu', href: portalUrl },
        ],
      })
    }

    if (to) {
      await sendBrandedEmail({
        to,
        subject: `Poptávka potvrzena – ${p.client_name}`,
        heading: 'Poptávka přesunuta do zakázek',
        intro: `Poptávka od klienta ${p.client_name} byla úspěšně potvrzena a přesunuta do aktivních zakázek.`,
        fields: [
          { label: 'Klient', value: p.client_name },
          ...(cfg.domain ? [{ label: 'Zdroj', value: cfg.domain }] : []),
          ...(p.service_type ? [{ label: 'Typ projektu', value: p.service_type }] : []),
          ...(p.description ? [{ label: 'Popis', value: p.description }] : []),
        ],
        ctas: [{ label: 'Otevřít zakázku', href: `${process.env.NEXTAUTH_URL ?? ''}${projectPath(projectId)}` }],
      })
    }
  })

  revalidatePath(LEADS_INBOX_PATH)
  revalidatePath(PROJECTS_PATH)
  return result
}

/** Odmítne poptávku z kteréhokoli webu — smaže jen dosud nepotvrzenou. */
export async function deleteWebLead(projectId: string) {
  await requireAuth()
  await sql`DELETE FROM projects WHERE id = ${projectId} AND lead_pending`
  revalidatePath(LEADS_INBOX_PATH)
}

/**
 * Změna stavu zakázky jedním klikem, se „Zpět" (AD11).
 *
 * `AGENTS-ADMIN.md` dřív říkalo, že to nejde: `updateProject` pošle klientovi
 * e-mail a „Zpět" by ho poslal podruhé. Řeší to odklad — e-mail odchází
 * v `after()` se zpožděním a těsně před odesláním se **znovu přečte stav
 * v databázi**. Když ho „Zpět" vrátil, e-mail neodejde.
 *
 * Kontrola v databázi (ne příznak v paměti) je tu proto, že „Zpět" může
 * doletět na jinou instanci funkce než původní změna; sdílená paměť mezi nimi
 * neexistuje, ale databáze ano.
 */
const STAGE_EMAIL_DELAY_MS = 15_000

/**
 * Doplatek zakázky do ledgeru: cena − vlastní záloha − zálohy z Podnikání
 * (R-110) − zaplacené faktury (R-125), spočítaný v téže transakci. Jen vlastní
 * doplatek zakázky (`category 'zakázka'`, bez faktury); když je zaplaceno
 * všechno, nevznikne nic. Sdílí ho formulář i rychlá změna stavu (R-171, R1).
 */
function remainderIncomeQuery(
  id: string,
  note: string,
  date: string,
  declared: boolean,
  hasOrigin: boolean,
): AdminQuery {
  const remaining = `GREATEST(
      COALESCE(p.price, 0)
      - CASE WHEN p.deposit_paid THEN COALESCE(p.deposit_amount, 0) ELSE 0 END
      - ${extraDepositsSql('p')}
      - ${invoicePaymentsSql('p')}, 0)`
  return {
    text: `
      INSERT INTO finance_transactions
        (amount, type, category, note, date, user_id, source_project_id, deposit_transaction, declared${hasOrigin ? ', income_origin' : ''})
      SELECT ROUND((${remaining})::numeric, 2), 'income', 'zakázka', $2, $3::date, NULL, p.id, false, $4${hasOrigin ? ", 'project'" : ''}
      FROM projects p
      WHERE p.id = $1
        AND ${remaining} > 0
        AND NOT EXISTS (
          SELECT 1 FROM finance_transactions
          WHERE source_project_id = p.id AND (deposit_transaction = false OR deposit_transaction IS NULL)
            AND category = 'zakázka' AND source_invoice_id IS NULL
        )
      ON CONFLICT DO NOTHING
    `,
    params: [id, note, date, declared],
  }
}

/**
 * Odškrtnuté „Peníze dorazily" → vlastní doplatek zakázky z ledgeru pryč
 * (R-171, R1), ať stav a peníze neříkají dvě různé věci. Zálohy, příjmy
 * z faktur a doplatek, který si převzala faktura, zůstávají.
 */
function removeRemainderIncomeQuery(id: string): AdminQuery {
  return q`
    DELETE FROM finance_transactions ft
    WHERE ft.source_project_id = ${id} AND ft.type = 'income'
      AND ft.category = 'zakázka'
      AND (ft.deposit_transaction = false OR ft.deposit_transaction IS NULL)
      AND ft.source_invoice_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.finance_transaction_id = ft.id)
  `
}

export async function setProjectStatus(
  projectId: string,
  status: ProjectStatus,
): Promise<{ previousStatus: ProjectStatus; previousPaid: boolean }> {
  await requireAuth()
  if (!PROJECT_UUID.test(projectId)) throw new Error('Zakázka nenalezena')
  if (!STATUS_ORDER.includes(status)) throw new Error('Neznámý stav zakázky.')

  const rows = await sql`
    SELECT status, client_name, client_email, progress, project_url, public_token,
           paid, price, description, invoiced_on_ico
    FROM projects WHERE id = ${projectId} LIMIT 1
  `
  if (!rows.length) throw new Error('Zakázka nenalezena')
  const p = rows[0] as {
    status: ProjectStatus
    client_name: string
    client_email: string | null
    progress: number
    project_url: string | null
    public_token: string
    paid: boolean | null
    price: number | string | null
    description: string | null
    invoiced_on_ico: boolean | null
  }
  const previousPaid = Boolean(p.paid)
  if (p.status === status) return { previousStatus: p.status, previousPaid }

  // „Zaplaceno" jedním klikem = i „Peníze dorazily" a doplatek v ledgeru
  // (R-171, R1), jinak by stav a peníze říkaly dvě různé věci. Jedna dávka.
  if (status === 'paid' && !previousPaid) {
    const L = await ledgerSql()
    const note = p.client_name + (p.description ? ' — ' + p.description : '')
    const today = getPragueTodayISO()
    const writes: AdminQuery[] = [
      L.has
        ? q`UPDATE projects SET status = ${status}, paid = true, paid_on = COALESCE(paid_on, ${today}::date), updated_at = now() WHERE id = ${projectId}`
        : q`UPDATE projects SET status = ${status}, paid = true, updated_at = now() WHERE id = ${projectId}`,
    ]
    if (Number(p.price ?? 0) > 0) {
      writes.push(remainderIncomeQuery(projectId, note, today, Boolean(p.invoiced_on_ico), L.has))
    }
    await adminDb.batch(writes)
  } else {
    await sql`UPDATE projects SET status = ${status}, updated_at = now() WHERE id = ${projectId}`
  }

  // Hotová zakázka → koncept faktury na doplatek ve Fakturách › Ke schválení
  // (R-117). Až po odkladu, aby ho „Zpět" stihlo nezaložit; nic neodchází.
  if (status === 'done') await deferAfterUndo({ kind: 'invoice_draft_done', refId: projectId, delayMs: STAGE_EMAIL_DELAY_MS })

  after(() => createNotification({
    type: 'project_status_changed',
    title: `Stav zakázky změněn — ${p.client_name}`,
    body: `${STATUS_LABELS[p.status]} → ${STATUS_LABELS[status]}`,
    link: projectPath(projectId),
  }))

  // „Hotovo" a „Zaplaceno" jsou konec práce — tam místo zprávy o změně
  // stavu odchází děkovný e-mail s dotazníkem (AD16). Dvě zprávy během
  // patnácti vteřin by byly jen hluk; když dotazník neodejde (už odešel,
  // vlastní projekt, zakázka bez e-mailu), pošle se obvyklá zpráva. Záměr
  // jde do fronty (Z6); doručení si stav přečte znovu a po „Zpět" mlčí.
  if (p.client_email) {
    await deferAfterUndo({ kind: 'project_email', refId: projectId, delayMs: STAGE_EMAIL_DELAY_MS, payload: { mode: 'stage', status } })
  }

  revalidatePath(PROJECTS_PATH)
  revalidatePath(projectPath(projectId))
  return { previousStatus: p.status, previousPaid }
}

/** „Zpět" ke změně stavu. Vrácení stavu zároveň zruší odložený e-mail. */
export async function undoProjectStatus(projectId: string, previousStatus: ProjectStatus, previousPaid?: boolean) {
  await requireAuth()
  if (!PROJECT_UUID.test(projectId)) throw new Error('Zakázka nenalezena')
  if (!STATUS_ORDER.includes(previousStatus)) throw new Error('Neznámý stav zakázky.')
  if (previousPaid === false) {
    // „Zpět" po „Zaplaceno" jedním klikem: i „Peníze dorazily" a doplatek zpátky (R1).
    await adminDb.batch([
      q`UPDATE projects SET status = ${previousStatus}, paid = false, updated_at = now() WHERE id = ${projectId} AND paid`,
      removeRemainderIncomeQuery(projectId),
      q`UPDATE projects SET status = ${previousStatus}, updated_at = now() WHERE id = ${projectId}`,
    ])
  } else {
    await sql`UPDATE projects SET status = ${previousStatus}, updated_at = now() WHERE id = ${projectId}`
  }
  // Odložený e-mail i koncept faktury se zruší rovnou ve frontě (Z6).
  await cancelDeferred('project_email', projectId)
  await cancelDeferred('invoice_draft_done', projectId)
  revalidatePath(PROJECTS_PATH)
  revalidatePath(projectPath(projectId))
}
