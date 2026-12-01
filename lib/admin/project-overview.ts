import 'server-only'
import { constPart, loadParts } from '@/lib/admin/batch-parts'
import { handoverAvailable, handoverPart } from '@/lib/admin/handover'
import { factsPart } from '@/lib/admin/memory/facts'
import { listMemoryPart, memoryAvailable } from '@/lib/admin/memory/store'
import { loadProjectPhasesPart, loadServicesPart } from '@/lib/admin/phases'
import { loadAdminDocumentsPart, loadProjectPinsPart } from '@/lib/admin/project-documents'
import { loadAdminMediaPart } from '@/lib/admin/project-media'
import { loadProjectWebLeadsPart } from '@/lib/client-web/keys'
import { loadProjectPortalAccessPart } from '@/lib/portal/project-access'

/**
 * Data záložky Přehled v detailu zakázky (Z4, G2, audit #24) — jedním
 * požadavkem do databáze. Dřív každá karta (prostor, etapy, služby, poptávky
 * z webu, obrázky, dokumenty, špendlíky, paměť, předávací dokument) četla
 * sama: přes deset požadavků ve třech vlnách.
 *
 * `contactId` je kontakt zakázky z první dávky stránky (`contactOfProjectQuery`).
 * Příznaky migrací 111 a 112 se zjišťují jednou za běh procesu a drží v paměti.
 */
export async function loadProjectOverview(project: { id: string; project_type?: string | null }, contactId: string | null) {
  // Vlastní projekt nemá koho zvát ani komu ukazovat obrázky a dokumenty.
  const personal = project.project_type === 'personal'
  const [memoryReady, handoverReady] = await Promise.all([memoryAvailable(), handoverAvailable()])
  const [portalAccess, phases, services, webLeads, media, documents, mediaPins, facts, rows, aboutContact, handover] =
    await loadParts([
      personal ? constPart(null) : loadProjectPortalAccessPart(project.id),
      // Etapy (KP12). `null` = migrace 121 ještě neběžela — karta se neukáže.
      loadProjectPhasesPart(project.id),
      loadServicesPart(),
      // Poptávky z webu klienta (KP17). `null` = migrace 126 ještě neběžela.
      personal ? constPart(null) : loadProjectWebLeadsPart(project.id),
      // Obrázky projektu (KP23). `null` = migrace 154 ještě neběžela.
      personal ? constPart(null) : loadAdminMediaPart(project.id),
      // Dokumenty a podklady (KP24). `null` = migrace 155 ještě neběžela.
      personal ? constPart(null) : loadAdminDocumentsPart(project.id),
      personal ? constPart([]) : loadProjectPinsPart(project.id),
      // Paměť (AD15): fakta za klienta zakázky, věty zakázky a věty o klientovi.
      factsPart(contactId),
      listMemoryPart('project', project.id, memoryReady),
      contactId ? listMemoryPart('contact', contactId, memoryReady) : constPart([]),
      handoverPart(project.id, handoverReady),
    ] as const)

  return {
    portalAccess,
    phases,
    services,
    webLeads,
    media,
    documents,
    mediaPins,
    handover,
    memory: { contactId, facts, rows, aboutContact, available: memoryReady },
  }
}
