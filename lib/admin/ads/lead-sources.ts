import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { appBaseUrl } from '@/lib/utils'
import { metaConfigured } from './meta-config'
import { urlTagsState } from './tracking'

/**
 * Reklamy › Nastavení › Odkud se berou leady (R-205, RK06). Stav tří zdrojů
 * přiřazení: formuláře Mety (webhook), web se značkami z odkazu a ruční.
 * Jen čte, jedním požadavkem.
 */

export interface AdsLeadSourceStat {
  /** Za posledních 30 dní. */
  count: number
  last: string | null
}

export interface AdsLeadSources {
  available: boolean
  webhookUrl: string
  /** Na serveru je token, tajný klíč i ověřovací token webhooku. */
  webhookReady: boolean
  stats: Record<'lead_form' | 'utm' | 'manual', AdsLeadSourceStat>
  /** Běžící reklamy, jejichž odkaz nemá značky (nebo je má neúplné). */
  adsWithoutTags: Array<{ externalId: string; name: string; state: 'partial' | 'missing' }>
  runningAds: number
}

const EMPTY_STAT: AdsLeadSourceStat = { count: 0, last: null }

export async function loadAdsLeadSources(accountId: string | null): Promise<AdsLeadSources> {
  const base: AdsLeadSources = {
    available: false,
    webhookUrl: `${appBaseUrl().replace(/\/$/, '') || 'https://www.zakaziq.cz'}/api/public/reklamy/meta-leady`,
    webhookReady: metaConfigured() && Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN?.trim()),
    stats: { lead_form: { ...EMPTY_STAT }, utm: { ...EMPTY_STAT }, manual: { ...EMPTY_STAT } },
    adsWithoutTags: [],
    runningAds: 0,
  }
  try {
    const [stats, ads] = await adminDb.batch([
      q`SELECT source, count(*) FILTER (WHERE captured_at >= now() - interval '30 days')::int AS n, max(captured_at) AS last
        FROM ads_attributions GROUP BY source`,
      q`SELECT d.external_id, d.name, d.creative ->> 'urlTags' AS url_tags
        FROM ads_ads d JOIN ads_accounts a ON a.id = d.account_id
        WHERE a.active AND d.removed_at IS NULL AND coalesce(d.effective_status, d.status) = 'ACTIVE'
          AND (${accountId}::uuid IS NULL OR a.id = ${accountId}::uuid)
        ORDER BY d.name LIMIT 200`,
    ])
    for (const r of stats) {
      const key = String(r.source)
      if (key === 'lead_form' || key === 'utm' || key === 'manual') {
        base.stats[key] = { count: Number(r.n ?? 0), last: r.last instanceof Date ? r.last.toISOString() : r.last ? String(r.last) : null }
      }
    }
    base.runningAds = ads.length
    for (const r of ads) {
      const state = urlTagsState(r.url_tags ? String(r.url_tags) : null)
      if (state !== 'ok') base.adsWithoutTags.push({ externalId: String(r.external_id), name: String(r.name), state })
    }
    return { ...base, available: true }
  } catch (err) {
    if (isMissingSchema(err)) return base
    throw err
  }
}
