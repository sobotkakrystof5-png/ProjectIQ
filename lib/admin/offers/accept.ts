import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { upsertOfferDepositDraft, isDraftsReady } from '@/lib/admin/invoice-drafts'
import { amountForPercent } from '@/lib/admin/invoice-kinds'
import { draftsFromTemplate } from '@/lib/admin/phase-model'
import { initProjectPhases, loadServices } from '@/lib/admin/phases'
import { DEFAULT_LEAD_ORIGIN } from '@/lib/lead-origins'
import { ensurePendingSiteFromOffer } from '@/lib/admin/sites/service'
import { createNotification } from '@/lib/notifications'
import { getPragueTodayISO } from '@/lib/prague-time'
import { VARIANT_NAMES, type VariantKey } from './pricing'
import type { ProposalVariant } from './proposal-model'

/**
 * Přijatá nabídka → zakázka a koncept zálohy (R-188, NZ01).
 *
 * Volá ji jen server po výběru varianty na `/nabidka/<token>` (token, Zod
 * a limit na IP hlídá akce stránky), proto bez `requireAuth`. Klientovi nic
 * neposílá: zakázka i záloha jsou pro Kryštofa, zálohu pošle on (R-147 bod 6).
 *
 * Neon HTTP nemá interaktivní transakci, takže „jednou" drží databáze:
 * jedna zakázka na nabídku (`projects_offer_proposal_key`) a jeden koncept
 * zálohy na zakázku (`invoice_drafts_offer_accepted_key`), oboje z migrace 174.
 * Dvojí klik i dvě karty tak skončí jednou zakázkou.
 *
 * Klient smí variantu změnit, dokud záloha neodešla (D-NZ6): pak se přepíše
 * cena a popis zakázky i rozepsaný koncept. Etapy vznikají jen jednou.
 */

export type AcceptResult =
  | { ok: true; projectId: string; state: 'created' | 'updated' }
  | { ok: false; reason: 'not_ready' | 'not_found' | 'no_contact' | 'no_variant' | 'locked' }

type OfferForProject = {
  id: string
  contact_id: string | null
  company: string
  kind: 'web' | 'eshop'
  status: string
  chosen_variant: VariantKey | null
  chosen_management: boolean | null
  management_monthly: number
  deposit_percent: number
  variants: ProposalVariant[]
  sent_variants: ProposalVariant[] | null
}

const KIND_LABEL: Record<OfferForProject['kind'], string> = { web: 'Web', eshop: 'E-shop' }

let ready: boolean | null = null

/** Je migrace 174 v databázi? Bez ní platí chování před R-188 (zakázku zakládá Kryštof). */
export async function isOfferAcceptReady(): Promise<boolean> {
  if (ready) return true
  if (!(await isDraftsReady())) return false
  const rows = await adminDb<{ ok: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'offer_proposal_id'
    ) AS ok
  `
  ready = rows[0]?.ok === true
  return ready
}

/** Jen pro testy. */
export function resetOfferAcceptReadyForTests(): void {
  ready = null
}

/**
 * Smí klient u nabídky se zakázkou ještě změnit variantu? Jen když zakázka
 * vznikla z téhle nabídky, nic není zaplacené a záloha neodešla (D-NZ6).
 * Stejná podmínka jako v `chooseVariant`.
 */
export async function offerChoiceOpen(proposalId: string): Promise<boolean> {
  const rows = await adminDb<{ open: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM offer_proposals o JOIN projects pr ON pr.id = o.project_id AND pr.offer_proposal_id = o.id
       WHERE o.id = ${proposalId}
         AND NOT coalesce(pr.paid, false) AND NOT coalesce(pr.deposit_paid, false)
         AND NOT EXISTS (
           SELECT 1 FROM invoice_drafts d
            WHERE d.project_id = pr.id AND d.source = 'offer_accepted' AND d.status IN ('sending', 'issued')
         )
    ) AS open
  `
  return rows[0]?.open === true
}

/** Cena, kterou klient viděl: snímek z odeslání, u starších nabídek varianty. */
export function chosenVariant(offer: Pick<OfferForProject, 'chosen_variant' | 'variants' | 'sent_variants'>): ProposalVariant | null {
  if (!offer.chosen_variant) return null
  const list = offer.sent_variants && offer.sent_variants.length > 0 ? offer.sent_variants : offer.variants
  return list.find((v) => v.key === offer.chosen_variant) ?? null
}

/** Popis zakázky (jde i na fakturu) a poznámka s rozsahem z nabídky. */
export function projectTexts(offer: OfferForProject, variant: ProposalVariant): { description: string; notes: string } {
  const name = VARIANT_NAMES[variant.key]
  const description = `${KIND_LABEL[offer.kind]} – varianta ${name}`
  const lines = [`Z nabídky, varianta ${name}: ${variant.price.toLocaleString('cs-CZ')} Kč.`]
  if (variant.includes.length > 0) lines.push('', 'Co obsahuje:', ...variant.includes.map((i) => `• ${i}`))
  if (offer.chosen_management) {
    lines.push('', `Klient chce i správu webu za ${offer.management_monthly.toLocaleString('cs-CZ')} Kč měsíčně.`)
  }
  return { description, notes: lines.join('\n') }
}

async function loadOffer(proposalId: string): Promise<OfferForProject | null> {
  const rows = await adminDb<OfferForProject>`
    SELECT id::text, contact_id::text, company, kind, status, chosen_variant, chosen_management,
           management_monthly, deposit_percent, variants, sent_variants
      FROM offer_proposals WHERE id = ${proposalId} LIMIT 1
  `
  return rows[0] ?? null
}

/** Etapy ze šablony služby se jménem druhu nabídky (Web / E-shop). Bez šablony nic. */
async function phasesFor(kind: OfferForProject['kind']) {
  const services = await loadServices({ activeOnly: true })
  const wanted = KIND_LABEL[kind].toLowerCase()
  const service = services?.find((s) => s.name.trim().toLowerCase() === wanted)
  if (!service || service.phases.length === 0) return []
  return draftsFromTemplate(service.phases, getPragueTodayISO())
}

export async function acceptOfferToProject(proposalId: string): Promise<AcceptResult> {
  if (!(await isOfferAcceptReady())) return { ok: false, reason: 'not_ready' }
  const offer = await loadOffer(proposalId)
  if (!offer || offer.status !== 'accepted') return { ok: false, reason: 'not_found' }
  if (!offer.contact_id) return { ok: false, reason: 'no_contact' }
  const variant = chosenVariant(offer)
  if (!variant) return { ok: false, reason: 'no_variant' }

  const { description, notes } = projectTexts(offer, variant)
  const deposit = amountForPercent(variant.price, offer.deposit_percent)

  // 1. Zakázka: založit, nebo přepsat, dokud záloha neodešla a nikdo nezaplatil.
  const created = await adminDb<{ id: string }>`
    INSERT INTO projects (client_name, service_type, description, notes, status, progress, price, paid,
                          deposit_amount, deposit_paid, lead_origin, contact_id, offer_proposal_id)
    VALUES (${offer.company}, ${KIND_LABEL[offer.kind]}, ${description}, ${notes}, 'new', 0, ${variant.price}, false,
            ${deposit}, false, ${DEFAULT_LEAD_ORIGIN}, ${offer.contact_id}, ${offer.id})
    ON CONFLICT (offer_proposal_id) WHERE offer_proposal_id IS NOT NULL DO NOTHING
    RETURNING id::text
  `
  let projectId = created[0]?.id ?? null
  let state: 'created' | 'updated' = 'created'

  if (!projectId) {
    state = 'updated'
    const updated = await adminDb<{ id: string }>`
      UPDATE projects p
         SET price = ${variant.price}, description = ${description}, notes = ${notes},
             deposit_amount = ${deposit}, updated_at = now()
       WHERE p.offer_proposal_id = ${offer.id}
         AND NOT coalesce(p.paid, false) AND NOT coalesce(p.deposit_paid, false)
         AND NOT EXISTS (
           SELECT 1 FROM invoice_drafts d
            WHERE d.project_id = p.id AND d.source = 'offer_accepted' AND d.status IN ('sending', 'issued')
         )
      RETURNING p.id::text
    `
    projectId = updated[0]?.id ?? null
    if (!projectId) return { ok: false, reason: 'locked' }
  } else {
    // Etapy jen u nové zakázky. Selhání nesmí shodit zakázku — jdou přidat v detailu.
    try {
      const phases = await phasesFor(offer.kind)
      if (phases.length > 0) await initProjectPhases(projectId, phases)
    } catch (err) {
      console.error('[nabídka → zakázka] etapy se nepodařilo založit:', err instanceof Error ? err.name : 'unknown')
    }
  }

  // 2. Koncept zálohy. Selhání nechá zakázku stát; upozornění řekne, co chybí.
  let depositReady = false
  try {
    const draft = await upsertOfferDepositDraft(projectId, offer.deposit_percent)
    depositReady = draft.state === 'created' || draft.state === 'updated'
  } catch (err) {
    console.error('[nabídka → zakázka] koncept zálohy se nepodařilo připravit:', err instanceof Error ? err.name : 'unknown')
  }

  // 3. Správa webu (R-208): web čeká na spuštění u stejného kontaktu a zakázky.
  let siteReady = false
  if (offer.chosen_management) {
    try {
      siteReady =
        (await ensurePendingSiteFromOffer({
          id: offer.id,
          contactId: offer.contact_id,
          projectId,
          company: offer.company,
          monthly: offer.management_monthly,
        })) !== null
    } catch (err) {
      console.error('[nabídka → zakázka] web do Správy se nepodařilo připravit:', err instanceof Error ? err.name : 'unknown')
    }
  }

  const price = `${variant.price.toLocaleString('cs-CZ')} Kč`
  await createNotification({
    type: 'offer_accepted_project',
    title:
      state === 'created'
        ? `Klient přijal nabídku: ${offer.company.slice(0, 100)}`
        : `Klient změnil variantu: ${offer.company.slice(0, 100)}`,
    body: [
      `${VARIANT_NAMES[variant.key]}, ${price}`,
      offer.chosen_management ? (siteReady ? 'se správou webu (čeká ve Správě)' : 'se správou webu') : null,
      depositReady ? `záloha ${offer.deposit_percent} % je připravená k odeslání` : 'zálohu připravte ručně',
    ]
      .filter(Boolean)
      .join(' · '),
    link: `/dashboard/${projectId}`,
  })

  return { ok: true, projectId, state }
}
