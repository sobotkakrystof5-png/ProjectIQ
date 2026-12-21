import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { loadIssuerProfile } from '@/lib/admin/invoice-issue'
import { loadProjectPhases } from '@/lib/admin/phases'
import { VARIANT_NAMES, type VariantKey } from '@/lib/admin/offers/pricing'
import type { ProposalVariant } from '@/lib/admin/offers/proposal-model'
import type { PrefillContact, PrefillData, PrefillIssuer, PrefillOffer, PrefillProject } from './prefill-model'

/**
 * Načtení zdrojů pro předvyplnění smlouvy (R-205): kontakt, zakázka, nabídka
 * a Údaje dodavatele. Vazby se dohledají: nabídka zná kontakt a zakázku,
 * zakázka kontakt. Skládání hodnot je v `prefill-model.ts`.
 */

export type PrefillIds = { contactId: string | null; projectId: string | null; offerId: string | null }

const str = (v: unknown) => (v === null || v === undefined ? null : String(v))
const day = (v: unknown): string | null => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null)

export async function resolveIds(ids: PrefillIds): Promise<PrefillIds> {
  let { contactId, projectId } = ids
  const { offerId } = ids
  if (offerId) {
    const rows = await adminDb<{ contact_id: string | null; project_id: string | null }>`
      SELECT contact_id::text AS contact_id, project_id::text AS project_id FROM offer_proposals WHERE id = ${offerId}
    `
    contactId ??= rows[0]?.contact_id ?? null
    projectId ??= rows[0]?.project_id ?? null
    if (!projectId) {
      // Přijatá nabídka (R-188) založila zakázku s odkazem na sebe.
      const pr = await adminDb<{ id: string }>`SELECT id::text AS id FROM projects WHERE offer_proposal_id = ${offerId} LIMIT 1`.catch(() => [])
      projectId = pr[0]?.id ?? null
    }
  }
  if (projectId && !contactId) {
    const rows = await adminDb<{ contact_id: string | null }>`SELECT contact_id::text AS contact_id FROM projects WHERE id = ${projectId}`
    contactId = rows[0]?.contact_id ?? null
  }
  return { contactId, projectId, offerId }
}

export async function loadPrefillData(ids: PrefillIds): Promise<PrefillData> {
  const [contactRows, projectRows, offerRows] = await adminDb.batch([
    q`SELECT display_name, company, email, ico, dic, address FROM contacts WHERE id = ${ids.contactId}::uuid`,
    q`SELECT client_name, client_email, description, service_type, notes, price, deadline, project_url
        FROM projects WHERE id = ${ids.projectId}::uuid`,
    q`SELECT company, kind, chosen_variant, chosen_management, management_monthly, deposit_percent, variants, sent_variants
        FROM offer_proposals WHERE id = ${ids.offerId}::uuid`,
  ])

  const c = contactRows[0]
  const contact: PrefillContact | null = c
    ? {
        displayName: String(c.display_name ?? ''),
        company: str(c.company),
        email: str(c.email),
        ico: str(c.ico),
        dic: str(c.dic),
        address: str(c.address),
      }
    : null

  const p = projectRows[0]
  let project: PrefillProject | null = null
  if (p && ids.projectId) {
    const phases = (await loadProjectPhases(ids.projectId).catch(() => null)) ?? []
    project = {
      clientName: String(p.client_name ?? ''),
      clientEmail: str(p.client_email),
      description: str(p.description),
      serviceType: str(p.service_type),
      notes: str(p.notes),
      price: p.price === null || p.price === undefined ? null : Number(p.price),
      deadline: day(p.deadline),
      url: str(p.project_url),
      phases: phases.map((ph) => ({ name: ph.name, dueDate: ph.dueDate })),
    }
  }

  const o = offerRows[0]
  let offer: PrefillOffer | null = null
  if (o) {
    const list = (Array.isArray(o.sent_variants) && o.sent_variants.length > 0 ? o.sent_variants : o.variants) as ProposalVariant[]
    const key = (o.chosen_variant as VariantKey | null) ?? null
    const variant = key && Array.isArray(list) ? (list.find((v) => v.key === key) ?? null) : null
    offer = {
      company: String(o.company ?? ''),
      kind: o.kind === 'eshop' ? 'eshop' : 'web',
      variantName: variant ? VARIANT_NAMES[variant.key] : null,
      price: variant ? Number(variant.price) : null,
      includes: variant ? variant.includes : [],
      management: o.chosen_management === null || o.chosen_management === undefined ? null : o.chosen_management === true,
      managementMonthly: Number(o.management_monthly ?? 0),
      depositPercent: Number(o.deposit_percent ?? 0),
    }
  }

  const settings = await loadIssuerProfile().catch(() => null)
  const issuer: PrefillIssuer | null =
    settings && settings.configured
      ? {
          name: settings.profile.name,
          tradeName: settings.profile.tradeName ?? '',
          ico: settings.profile.ico,
          dic: settings.profile.dic,
          address: settings.profile.address,
          registry: settings.profile.registry ?? '',
          email: settings.profile.email,
          vatPayer: settings.profile.vatPayer,
        }
      : null

  return { contact, project, offer, issuer }
}
