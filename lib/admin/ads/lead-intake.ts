import 'server-only'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import type { AdsTrackingInput } from '@/types/ads-tracking'
import { adsTrackingFrom, EXT_RE } from './tracking'

/**
 * Poptávka z webu s UTM → přiřazení k reklamě (R-205, RK06, plán oddíl 8).
 *
 * Volá se z příjmu poptávek (`lib/web-leads.ts`) v `after()`, až když má
 * poptávka kontakt. Nikdy nevyhazuje: přiřazení je doplněk, poptávka už je
 * uložená. Bez migrace 188 se nic nestane.
 *
 * - Reklama podle `utm_content` (ID) → sada, kampaň a účet ze synchronizace.
 * - Jinak kampaň podle `utm_campaign` (ID nebo název bez ohledu na velikost).
 * - Jinak (jen `fbclid`, nebo reklama ještě není synchronizovaná) se uloží,
 *   co přišlo; účet dostane, je-li připojený jediný. `attributionBackfillQueries`
 *   při další synchronizaci doplní účet, sadu a kampaň podle ID reklamy.
 */

export type WebLeadAttribution = 'saved' | 'skipped' | 'failed'

export async function recordWebLeadAttribution(projectId: string, input: AdsTrackingInput | null | undefined): Promise<WebLeadAttribution> {
  const t = adsTrackingFrom(input)
  if (!t) return 'skipped'
  const campaignRaw = t.campaignRef && EXT_RE.test(t.campaignRef) ? t.campaignRef : null
  try {
    const rows = await adminDb`
      WITH p AS (SELECT id, contact_id, created_at FROM projects WHERE id = ${projectId}::uuid),
      ad AS (
        SELECT d.external_id AS ad_ext, s.external_id AS adset_ext, c.external_id AS campaign_ext, a.id AS account_id
        FROM ads_ads d JOIN ads_adsets s ON s.id = d.adset_id JOIN ads_campaigns c ON c.id = s.campaign_id
        JOIN ads_accounts a ON a.id = d.account_id
        WHERE ${t.adRef}::text IS NOT NULL AND d.external_id = ${t.adRef}::text
        ORDER BY a.is_demo, a.active DESC LIMIT 1
      ),
      camp AS (
        SELECT c.external_id AS campaign_ext, a.id AS account_id
        FROM ads_campaigns c JOIN ads_accounts a ON a.id = c.account_id
        WHERE ${t.campaignRef}::text IS NOT NULL AND (c.external_id = ${t.campaignRef}::text OR lower(c.name) = lower(${t.campaignRef}::text))
        ORDER BY a.is_demo, a.active DESC, (c.external_id = ${t.campaignRef}::text) DESC LIMIT 1
      ),
      single AS (
        SELECT (array_agg(id))[1] AS account_id FROM ads_accounts
        WHERE active AND NOT is_demo HAVING count(*) = 1
      )
      INSERT INTO ads_attributions (account_id, contact_id, web_lead_id, campaign_ext, adset_ext, ad_ext, utm, fbclid, source, captured_at)
      SELECT coalesce(ad.account_id, camp.account_id, single.account_id), p.contact_id, p.id,
             coalesce(ad.campaign_ext, camp.campaign_ext, ${campaignRaw}::text), ad.adset_ext, coalesce(ad.ad_ext, ${t.adRef}::text),
             ${JSON.stringify(t.utm)}::jsonb, ${t.fbclid}, 'utm', p.created_at
      FROM p LEFT JOIN ad ON true LEFT JOIN camp ON true LEFT JOIN single ON true
      WHERE NOT EXISTS (SELECT 1 FROM ads_attributions x WHERE x.web_lead_id = p.id)
      RETURNING id`
    return rows.length > 0 ? 'saved' : 'skipped'
  } catch (err) {
    if (isMissingSchema(err)) return 'skipped'
    console.error('[reklamy] přiřazení poptávky z webu k reklamě selhalo', err instanceof Error ? err.message.slice(0, 160) : 'chyba')
    return 'failed'
  }
}

/**
 * Doplnění přiřazení po synchronizaci účtu: podle ID reklamy celá cesta
 * (účet, sada, kampaň), když chybí účet nebo sada; jinak podle ID kampaně jen účet. Část dávky
 * synchronizace (běží ve stejné transakci po uložení struktury).
 */
export function attributionBackfillQueries(provider: string, accountExternalId: string): AdminQuery[] {
  return [
    q`UPDATE ads_attributions x
        SET account_id = m.account_id, campaign_ext = m.campaign_ext, adset_ext = coalesce(x.adset_ext, m.adset_ext)
      FROM (
        SELECT d.external_id AS ad_ext, s.external_id AS adset_ext, c.external_id AS campaign_ext, a.id AS account_id
        FROM ads_ads d JOIN ads_adsets s ON s.id = d.adset_id JOIN ads_campaigns c ON c.id = s.campaign_id
        JOIN ads_accounts a ON a.id = d.account_id
        WHERE a.provider = ${provider} AND a.external_id = ${accountExternalId}
      ) m
      WHERE (x.account_id IS NULL OR x.adset_ext IS NULL) AND x.source <> 'manual' AND x.ad_ext = m.ad_ext`,
    q`UPDATE ads_attributions x SET account_id = a.id
      FROM ads_campaigns c JOIN ads_accounts a ON a.id = c.account_id
      WHERE a.provider = ${provider} AND a.external_id = ${accountExternalId}
        AND x.account_id IS NULL AND x.source <> 'manual' AND x.ad_ext IS NULL AND x.campaign_ext = c.external_id`,
  ]
}
