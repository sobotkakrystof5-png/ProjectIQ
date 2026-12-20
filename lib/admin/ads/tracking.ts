import type { AdsTrackingInput } from '@/types/ads-tracking'

/**
 * Značky z odkazu reklamy (R-205, RK06, plán oddíl 8, zdroj 2). Čisté funkce,
 * aby šly použít v prohlížeči (Nastavení, panel reklamy) i v testech.
 *
 * Poptávka z webu se k reklamě přiřadí, když přišla se značkou z Mety
 * (`utm_source` meta, facebook, instagram…) nebo s `fbclid`, který Meta
 * přidává k odkazům sama. `utm_content` = ID reklamy, `utm_campaign` = ID
 * kampaně (nebo její název, když si ho Kryštof do značek dal místo ID).
 */

/** Co vložit do „Parametrů adresy URL" u reklamy v Ads Manageru. */
export const ADS_URL_TAGS = 'utm_source=meta&utm_medium=paid&utm_campaign={{campaign.id}}&utm_content={{ad.id}}'

const META_SOURCES = /^(meta|facebook|fb|instagram|ig|messenger|an)$/i
/** ID objektu v Metě: jen číslice. */
const META_ID = /^\d{5,32}$/
/** Co se smí uložit do `campaign_ext` / `ad_ext` (stejně jako v migraci 188). */
export const EXT_RE = /^[A-Za-z0-9_-]{1,64}$/

export interface AdsTracking {
  /** Uložené značky (jen vyplněné, ořezané). */
  utm: Record<string, string>
  fbclid: string | null
  /** ID nebo název kampaně z `utm_campaign`. */
  campaignRef: string | null
  /** ID reklamy z `utm_content` (jen číselné). */
  adRef: string | null
}

// Řídicí znaky ven, mezery sjednotit. Text pak jde do databáze jako parametr.
const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  return t === '' ? null : t
}

/** Značky z poptávky; `null`, když poptávka z reklamy Mety nepřišla. */
export function adsTrackingFrom(input: AdsTrackingInput | null | undefined): AdsTracking | null {
  if (!input) return null
  const utm: Record<string, string> = {}
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const) {
    const v = clean(input[key], 200)
    if (v) utm[key.slice(4)] = v
  }
  const fbclid = clean(input.fbclid, 500)
  const fromMeta = (utm.source !== undefined && META_SOURCES.test(utm.source)) || fbclid !== null
  if (!fromMeta) return null
  return {
    utm,
    fbclid,
    campaignRef: utm.campaign ?? null,
    adRef: utm.content && META_ID.test(utm.content) ? utm.content : null,
  }
}

export type UrlTagsState = 'ok' | 'partial' | 'missing'

/**
 * Má odkaz reklamy značky, podle kterých se poptávka z webu přiřadí? `ok` =
 * zdroj z Mety a ID reklamy, `partial` = něco chybí (přiřadí se jen ke kampani
 * nebo vůbec), `missing` = žádné.
 */
export function urlTagsState(urlTags: string | null | undefined): UrlTagsState {
  const t = (urlTags ?? '').trim()
  if (t === '') return 'missing'
  let params: URLSearchParams
  try {
    params = new URLSearchParams(t.replace(/^\?/, ''))
  } catch {
    return 'partial'
  }
  const source = params.get('utm_source') ?? ''
  const content = params.get('utm_content') ?? ''
  return META_SOURCES.test(source) && /\{\{\s*ad\.id\s*\}\}/.test(content) ? 'ok' : 'partial'
}
