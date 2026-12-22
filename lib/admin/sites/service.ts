import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { linkProjectContact } from '@/lib/admin/project-contact'
import { loadIssuerProfile } from '@/lib/admin/invoice-issue'
import { DEFAULT_DUE_DAYS } from '@/lib/admin/invoice-issue-schema'
import { saveRecurring, setRecurringActive } from '@/lib/admin/invoice-drafts'
import type { RecurringFields } from '@/lib/admin/invoice-draft-schema'
import { getPragueTodayISO } from '@/lib/prague-time'
import { isSitesReady } from './queries'
import {
  normalizeSiteUrl,
  recurringItemLabel,
  type NewSiteInput,
  type SiteBilling,
  type SiteFields,
  type SiteStatus,
  type WorkEntryInput,
  type WorkKind,
} from './model'

/**
 * Zápisy Správy webů (R-210, SW01). Výsledek `{ ok, … }` bez výjimky do UI;
 * kolize domény (unikátní index) se převede na českou větu.
 *
 * Pravidelná faktura (R-117) jede s webem: aktivní jen u webu ve správě,
 * pozastavení i ukončení ji vypne, návrat ji zapne. Částku a interval
 * drží podle webu.
 */

export type SiteResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const NOT_READY = 'Správa webů čeká na nastavení databáze (migrace 192 a 193).'
const BAD_URL = 'Adresa webu nevypadá jako veřejný web. Napište ji třeba jako kavarna.cz.'

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === '23505'
}

function domainTaken(domain: string): string {
  return `Web ${domain} už ve správě je. Najdete ho ve Správě webů.`
}

/** Adresa z formuláře: prázdná jde jen u webu, který čeká na spuštění. */
function resolveAddress(url: string, status: SiteStatus): { url: string | null; domain: string | null } | { error: string } {
  if (url.trim() === '') {
    return status === 'pending' ? { url: null, domain: null } : { error: 'Doplňte adresu webu.' }
  }
  const address = normalizeSiteUrl(url)
  return address ?? { error: BAD_URL }
}

// ─── Založení ────────────────────────────────────────────────────────────────

/**
 * Nový web ve správě (ručně, nebo „Převést do správy" u zakázky). Kontakt:
 * vybraný, jinak kontakt zakázky (najde nebo založí ho podle e-mailu
 * a telefonu, R-199), jinak nový ze jména.
 */
export async function createSite(input: NewSiteInput, today = getPragueTodayISO()): Promise<SiteResult<{ id: string; invoiceError?: string }>> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const address = resolveAddress(input.url, 'active')
  if ('error' in address) return { ok: false, error: address.error }

  let contactId: string | null = null
  if (input.contactId) {
    const rows = await adminDb<{ id: string }>`
      SELECT coalesce(merged_into, id)::text AS id FROM contacts WHERE id = ${input.contactId}::uuid`
    contactId = rows[0]?.id ?? null
    if (!contactId) return { ok: false, error: 'Vybraný kontakt už neexistuje. Vyberte ho znovu.' }
  }
  if (!contactId && input.projectId) {
    contactId = await linkProjectContact(input.projectId, {
      name: input.contactName || null,
      email: input.contactEmail || null,
      phone: input.contactPhone || null,
    })
  }
  if (!contactId) {
    contactId = await ensureContact({
      name: input.contactName || null,
      email: input.contactEmail || null,
      phone: input.contactPhone || null,
      source: 'sprava',
    })
  }
  if (!contactId) return { ok: false, error: 'Vyberte klienta, nebo napište aspoň jeho jméno.' }

  let id: string
  try {
    const rows = await adminDb<{ id: string }>`
      INSERT INTO managed_sites
        (contact_id, project_id, name, url, domain, status, monthly_price, billing,
         included_minutes, included_articles, started_on, note, report_email)
      VALUES (${contactId}::uuid, ${input.projectId}::uuid, ${input.name}, ${address.url}, ${address.domain}, 'active',
              ${input.monthlyPrice}, ${input.billing}, ${input.includedMinutes}, ${input.includedArticles},
              ${input.startedOn ?? today}::date, ${input.note || null}, ${input.reportEmail || null})
      RETURNING id::text`
    id = rows[0].id
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, error: domainTaken(address.domain ?? input.url) }
    throw err
  }

  if (!input.createInvoice) return { ok: true, id }
  const invoice = await createSiteRecurring(id, today)
  return invoice.ok ? { ok: true, id } : { ok: true, id, invoiceError: invoice.error }
}

/**
 * Nabídka se správou (R-188, NZ): po přijetí čeká web na spuštění u stejného
 * kontaktu a zakázky. Adresa z rozboru firmy, pokud ji známe; jinak se doplní
 * při spuštění. Opakované přijetí (změna varianty) nic nezdvojí.
 */
export async function ensurePendingSiteFromOffer(offer: {
  id: string
  contactId: string
  projectId: string | null
  company: string
  monthly: number
}): Promise<string | null> {
  if (!(await isSitesReady())) return null
  const research = await adminDb<{ url: string | null }>`
    SELECT r.result->'web'->>'url' AS url
      FROM offer_proposals o LEFT JOIN offer_research r ON r.id = o.research_id
     WHERE o.id = ${offer.id}::uuid`
  const address = research[0]?.url ? normalizeSiteUrl(research[0].url) : null
  const insert = (withAddress: boolean) => adminDb<{ id: string }>`
    INSERT INTO managed_sites (contact_id, project_id, offer_proposal_id, name, url, domain, status, monthly_price)
    VALUES (${offer.contactId}::uuid, ${offer.projectId}::uuid, ${offer.id}::uuid, ${offer.company.slice(0, 160)},
            ${withAddress ? (address?.url ?? null) : null}, ${withAddress ? (address?.domain ?? null) : null}, 'pending',
            ${offer.monthly > 0 ? offer.monthly : 999})
    ON CONFLICT (offer_proposal_id) WHERE offer_proposal_id IS NOT NULL
    DO UPDATE SET project_id = coalesce(managed_sites.project_id, EXCLUDED.project_id), updated_at = now()
    RETURNING id::text`
  try {
    return (await insert(true))[0]?.id ?? null
  } catch (err) {
    // Doména už je ve správě (jiný záznam): web počká bez adresy, doplní se při spuštění.
    if (isUniqueViolation(err)) return (await insert(false))[0]?.id ?? null
    throw err
  }
}

// ─── Úpravy ──────────────────────────────────────────────────────────────────

export async function updateSite(id: string, fields: SiteFields): Promise<SiteResult> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const current = await adminDb<{ status: SiteStatus }>`SELECT status FROM managed_sites WHERE id = ${id}::uuid`
  const status = current[0]?.status
  if (!status) return { ok: false, error: 'Web nenalezen.' }
  const address = resolveAddress(fields.url, status)
  if ('error' in address) return { ok: false, error: address.error }
  try {
    await adminDb`
      UPDATE managed_sites SET
        name = ${fields.name}, url = ${address.url}, domain = ${address.domain},
        monthly_price = ${fields.monthlyPrice}, billing = ${fields.billing},
        included_minutes = ${fields.includedMinutes}, included_articles = ${fields.includedArticles},
        started_on = ${fields.startedOn}::date, note = ${fields.note || null}, report_email = ${fields.reportEmail || null},
        updated_at = now()
      WHERE id = ${id}::uuid`
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, error: domainTaken(address.domain ?? fields.url) }
    throw err
  }
  await syncRecurring(id)
  return { ok: true }
}

export type StatusSnapshot = {
  status: SiteStatus
  startedOn: string | null
  endedOn: string | null
  recurringActive: boolean | null
}

/**
 * Změna stavu webu. Pravidelná faktura běží jen u webu ve správě. Vrací
 * předchozí stav, aby šel vrátit (Zpět).
 */
export async function setSiteStatus(
  id: string,
  status: SiteStatus,
  today = getPragueTodayISO(),
): Promise<SiteResult<{ previous: StatusSnapshot }>> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const rows = await adminDb<{
    status: SiteStatus
    started_on: string | null
    ended_on: string | null
    url: string | null
    recurring_id: string | null
    recurring_active: boolean | null
  }>`
    SELECT s.status, to_char(s.started_on, 'YYYY-MM-DD') AS started_on, to_char(s.ended_on, 'YYYY-MM-DD') AS ended_on,
           s.url, s.invoice_recurring_id::text AS recurring_id, r.active AS recurring_active
      FROM managed_sites s LEFT JOIN invoice_recurring r ON r.id = s.invoice_recurring_id
     WHERE s.id = ${id}::uuid`
  const cur = rows[0]
  if (!cur) return { ok: false, error: 'Web nenalezen.' }
  const previous: StatusSnapshot = {
    status: cur.status,
    startedOn: cur.started_on,
    endedOn: cur.ended_on,
    recurringActive: cur.recurring_active,
  }
  if (status !== 'pending' && !cur.url) return { ok: false, error: 'Doplňte adresu webu (Upravit), pak správu spusťte.' }

  const startedOn = status === 'active' ? (cur.started_on ?? today) : cur.started_on
  const endedOn = status === 'ended' ? today : null
  try {
    await adminDb`
      UPDATE managed_sites SET status = ${status}, started_on = ${startedOn}::date, ended_on = ${endedOn}::date, updated_at = now()
       WHERE id = ${id}::uuid`
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, error: 'Stejný web už ve správě je pod jiným záznamem. Ten ukončete, pak tenhle obnovte.' }
    throw err
  }
  if (cur.recurring_id) await setRecurringActive(cur.recurring_id, status === 'active')
  return { ok: true, previous }
}

/** Zpět po změně stavu: vrátí stav, data i pravidelnou fakturu. */
export async function restoreSiteStatus(id: string, previous: StatusSnapshot): Promise<SiteResult> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  try {
    const rows = await adminDb<{ recurring_id: string | null }>`
      UPDATE managed_sites SET status = ${previous.status}, started_on = ${previous.startedOn}::date,
             ended_on = ${previous.endedOn}::date, updated_at = now()
       WHERE id = ${id}::uuid
      RETURNING invoice_recurring_id::text AS recurring_id`
    const recurringId = rows[0]?.recurring_id
    if (recurringId && previous.recurringActive !== null) await setRecurringActive(recurringId, previous.recurringActive)
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, error: 'Stejný web už ve správě je pod jiným záznamem.' }
    throw err
  }
  return { ok: true }
}

// ─── Pravidelná faktura ──────────────────────────────────────────────────────

type SiteForInvoice = {
  domain: string | null
  name: string
  status: SiteStatus
  monthly_price: number
  billing: SiteBilling
  started_on: string | null
  report_email: string | null
  project_id: string | null
  invoice_recurring_id: string | null
  c_name: string
  c_company: string | null
  c_email: string | null
  c_address: string | null
  c_ico: string | null
  c_dic: string | null
}

async function loadForInvoice(siteId: string): Promise<SiteForInvoice | null> {
  const rows = await adminDb<SiteForInvoice>`
    SELECT s.domain, s.name, s.status, s.monthly_price::float AS monthly_price, s.billing,
           to_char(s.started_on, 'YYYY-MM-DD') AS started_on, s.report_email, s.project_id::text,
           s.invoice_recurring_id::text,
           c.display_name AS c_name, c.company AS c_company, c.email AS c_email,
           c.address AS c_address, c.ico AS c_ico, c.dic AS c_dic
      FROM managed_sites s JOIN contacts c ON c.id = s.contact_id
     WHERE s.id = ${siteId}::uuid`
  return rows[0] ?? null
}

/**
 * Den a měsíc pravidelné faktury: podle začátku správy, den nejvýš 28.
 * Roční začatá po 28. dni jde až od 1. příštího měsíce, aby rok nepřeskočila.
 */
export function recurringSchedule(start: string, billing: SiteBilling): { dayOfMonth: number; monthOfYear: number | null } {
  const month = Number(start.slice(5, 7))
  const day = Number(start.slice(8, 10))
  if (billing === 'monthly') return { dayOfMonth: Math.min(day, 28), monthOfYear: null }
  if (day <= 28) return { dayOfMonth: day, monthOfYear: month }
  return { dayOfMonth: 1, monthOfYear: (month % 12) + 1 }
}

function recurringItems(site: SiteForInvoice, vatPayer: boolean): RecurringFields['items'] {
  const label = recurringItemLabel(site.domain ?? site.name, site.billing)
  return [
    {
      description: label.slice(0, 200),
      quantity: site.billing === 'yearly' ? 12 : 1,
      unitPrice: site.monthly_price,
      vatRate: vatPayer ? 21 : 0,
    },
  ]
}

/**
 * Pravidelná faktura pro web: odběratel z kontaktu, cena z tarifu, měsíčně
 * nebo ročně. Koncepty pak chodí ke schválení (R-117), nic neodchází samo.
 */
export async function createSiteRecurring(siteId: string, today = getPragueTodayISO()): Promise<SiteResult<{ recurringId: string }>> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const site = await loadForInvoice(siteId)
  if (!site) return { ok: false, error: 'Web nenalezen.' }
  if (site.invoice_recurring_id) return { ok: true, recurringId: site.invoice_recurring_id }

  const issuer = await loadIssuerProfile()
  const schedule = recurringSchedule(site.started_on ?? today, site.billing)
  const fields: RecurringFields = {
    label: `Správa webu ${site.domain ?? site.name}`.slice(0, 160),
    projectId: site.project_id,
    counterparty: {
      name: (site.c_company?.trim() || site.c_name).slice(0, 160),
      address: (site.c_address ?? '').slice(0, 400),
      ico: /^\d{8}$/.test(site.c_ico ?? '') ? (site.c_ico as string) : '',
      dic: (site.c_dic ?? '').slice(0, 20),
    },
    email: (site.report_email || site.c_email || '').slice(0, 254),
    items: recurringItems(site, issuer.profile.vatPayer),
    currency: 'CZK',
    dueDays: DEFAULT_DUE_DAYS,
    dayOfMonth: schedule.dayOfMonth,
    everyMonths: site.billing === 'yearly' ? 12 : 1,
    monthOfYear: schedule.monthOfYear,
  }
  let recurringId: string
  try {
    recurringId = await saveRecurring(null, fields)
  } catch (err) {
    console.error('[správa] pravidelnou fakturu se nepodařilo založit:', err instanceof Error ? err.message : 'unknown')
    return { ok: false, error: 'Pravidelnou fakturu se nepodařilo připravit. Zkuste to v záložce Platby.' }
  }
  await adminDb`UPDATE managed_sites SET invoice_recurring_id = ${recurringId}::uuid, updated_at = now() WHERE id = ${siteId}::uuid`
  if (site.status !== 'active') await setRecurringActive(recurringId, false)
  return { ok: true, recurringId }
}

/** Po změně tarifu: položka a interval pravidelné faktury podle webu (odběratel a e-mail zůstávají). */
async function syncRecurring(siteId: string): Promise<void> {
  const site = await loadForInvoice(siteId)
  if (!site?.invoice_recurring_id) return
  const issuer = await loadIssuerProfile()
  const items = recurringItems(site, issuer.profile.vatPayer)
  const current = await adminDb<{ every_months: number }>`
    SELECT every_months FROM invoice_recurring WHERE id = ${site.invoice_recurring_id}::uuid`
  const every = site.billing === 'yearly' ? 12 : 1
  if (current[0] && Number(current[0].every_months) !== every) {
    const schedule = recurringSchedule(site.started_on ?? getPragueTodayISO(), site.billing)
    await adminDb`
      UPDATE invoice_recurring SET items = ${JSON.stringify(items)}::jsonb, every_months = ${every},
             month_of_year = ${schedule.monthOfYear}, day_of_month = ${schedule.dayOfMonth}, updated_at = now()
       WHERE id = ${site.invoice_recurring_id}::uuid`
    return
  }
  await adminDb`
    UPDATE invoice_recurring SET items = ${JSON.stringify(items)}::jsonb, updated_at = now()
     WHERE id = ${site.invoice_recurring_id}::uuid`
}

// ─── Deník prací ─────────────────────────────────────────────────────────────

export async function addWork(siteId: string, entry: WorkEntryInput): Promise<SiteResult<{ id: string }>> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const rows = await adminDb<{ id: string }>`
    INSERT INTO site_work_log (site_id, done_on, kind, text, minutes, visible_to_client)
    SELECT s.id, ${entry.doneOn}::date, ${entry.kind}, ${entry.text}, ${entry.kind === 'article' ? 0 : entry.minutes}, ${entry.visibleToClient}
      FROM managed_sites s WHERE s.id = ${siteId}::uuid
    RETURNING id::text`
  const id = rows[0]?.id
  return id ? { ok: true, id } : { ok: false, error: 'Web nenalezen.' }
}

export type DeletedWork = {
  id: string
  siteId: string
  doneOn: string
  kind: WorkKind
  text: string
  minutes: number
  visibleToClient: boolean
}

/** Smaže záznam a vrátí ho celý, aby šel vrátit (Zpět). */
export async function deleteWork(id: string): Promise<SiteResult<{ deleted: DeletedWork }>> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const rows = await adminDb<{
    id: string
    site_id: string
    done_on: string
    kind: WorkKind
    text: string
    minutes: number
    visible_to_client: boolean
  }>`
    DELETE FROM site_work_log WHERE id = ${id}::uuid
    RETURNING id::text, site_id::text, to_char(done_on, 'YYYY-MM-DD') AS done_on, kind, text, minutes, visible_to_client`
  const r = rows[0]
  if (!r) return { ok: false, error: 'Záznam už neexistuje.' }
  return {
    ok: true,
    deleted: {
      id: r.id,
      siteId: r.site_id,
      doneOn: r.done_on,
      kind: r.kind,
      text: r.text,
      minutes: Number(r.minutes),
      visibleToClient: r.visible_to_client,
    },
  }
}

export async function restoreWork(entry: DeletedWork): Promise<SiteResult> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const rows = await adminDb`
    INSERT INTO site_work_log (id, site_id, done_on, kind, text, minutes, visible_to_client)
    SELECT ${entry.id}::uuid, s.id, ${entry.doneOn}::date, ${entry.kind}, ${entry.text}, ${entry.minutes}, ${entry.visibleToClient}
      FROM managed_sites s WHERE s.id = ${entry.siteId}::uuid
    ON CONFLICT (id) DO NOTHING
    RETURNING id`
  return rows.length > 0 ? { ok: true } : { ok: false, error: 'Záznam už vrátit nejde.' }
}

/** Ukázat nebo skrýt záznam před klientem (měsíční zpráva, SW04). */
export async function setWorkVisibility(id: string, visible: boolean): Promise<SiteResult> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const rows = await adminDb`UPDATE site_work_log SET visible_to_client = ${visible} WHERE id = ${id}::uuid RETURNING id`
  return rows.length > 0 ? { ok: true } : { ok: false, error: 'Záznam nenalezen.' }
}

/** SMS při výpadku zapnout nebo vypnout (cena SMS, plán oddíl 8). Zvonek chodí vždy. */
export async function setSiteSms(id: string, on: boolean): Promise<SiteResult> {
  if (!(await isSitesReady())) return { ok: false, error: NOT_READY }
  const rows = await adminDb`UPDATE managed_sites SET monitor_sms = ${on}, updated_at = now() WHERE id = ${id}::uuid RETURNING id`
  return rows.length > 0 ? { ok: true } : { ok: false, error: 'Web nenalezen.' }
}
