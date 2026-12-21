import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import type { AdsLeadSource } from './crm'

/**
 * „Přišel z reklamy" na kartě kontaktu (R-206, RK06, dluh z RK02). Přiřazení
 * kontaktu, jeho sloučených, jeho řádků v Hovorech a poptávek z webu, a pro
 * ruční přiřazení kampaně účtu, který se synchronizoval naposledy. Jen čte,
 * jedním požadavkem. Bez migrace 188 se karta neukáže.
 */

export interface ContactAdAttribution {
  id: string
  source: AdsLeadSource
  capturedAt: string
  campaignName: string | null
  adName: string | null
}

export interface ContactAdData {
  attributions: ContactAdAttribution[]
  /** Účet a jeho kampaně pro ruční přiřazení; `null`, když žádný účet není. */
  account: { id: string; name: string; campaigns: { externalId: string; name: string }[] } | null
}

const isSource = (v: unknown): v is AdsLeadSource => v === 'lead_form' || v === 'utm' || v === 'manual'

export async function loadContactAd(contactId: string): Promise<ContactAdData | null> {
  try {
    const [atts, camps] = await adminDb.batch([
      q`WITH fam AS (
          SELECT f.id FROM contacts f
           WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
              OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
        )
        SELECT a.id::text, a.source, a.captured_at, c.name AS campaign_name, d.name AS ad_name
        FROM ads_attributions a
        LEFT JOIN ads_campaigns c ON c.account_id = a.account_id AND c.external_id = a.campaign_ext
        LEFT JOIN ads_ads d ON d.account_id = a.account_id AND d.external_id = a.ad_ext
        WHERE a.contact_id IN (SELECT id FROM fam)
           OR a.client_lead_id IN (SELECT id FROM client_leads WHERE contact_id IN (SELECT id FROM fam))
           OR a.web_lead_id IN (SELECT id FROM projects WHERE contact_id IN (SELECT id FROM fam))
        ORDER BY a.captured_at DESC LIMIT 10`,
      q`WITH acc AS (
          SELECT id, name FROM ads_accounts WHERE active ORDER BY is_demo, last_synced_at DESC NULLS LAST LIMIT 1
        )
        SELECT acc.id::text AS account_id, acc.name AS account_name, c.external_id, c.name
        FROM acc LEFT JOIN ads_campaigns c ON c.account_id = acc.id AND c.removed_at IS NULL
        ORDER BY c.created_at_source DESC NULLS LAST, c.name LIMIT 100`,
    ])
    const first = camps[0]
    return {
      attributions: atts.map((r) => ({
        id: String(r.id),
        source: isSource(r.source) ? r.source : 'manual',
        capturedAt: r.captured_at instanceof Date ? r.captured_at.toISOString() : String(r.captured_at),
        campaignName: r.campaign_name ? String(r.campaign_name) : null,
        adName: r.ad_name ? String(r.ad_name) : null,
      })),
      account: first
        ? {
            id: String(first.account_id),
            name: String(first.account_name),
            campaigns: camps.filter((r) => r.external_id).map((r) => ({ externalId: String(r.external_id), name: String(r.name) })),
          }
        : null,
    }
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}
