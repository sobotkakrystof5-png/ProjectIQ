import 'server-only'

/**
 * Přístup k Marketing API Mety (R-206, RK05, plán oddíl 12). Token
 * systémového uživatele firmy Vizeon s oprávněním `ads_read` a tajný klíč
 * aplikace žijí jen na serveru (`.env.example`, Vercel Production). Bez nich
 * se sekce chová jako dřív: ukázková data mimo produkci, jinak prázdný stav.
 */

/** Verze Graph API v jedné konstantě. Meta verze ruší zhruba po dvou letech (plán oddíl 14). */
export const META_GRAPH_VERSION = 'v24.0'

export interface MetaConfig {
  token: string
  appSecret: string
}

export function metaConfig(): MetaConfig | null {
  const token = process.env.META_SYSTEM_USER_TOKEN?.trim()
  const appSecret = process.env.META_APP_SECRET?.trim()
  if (!token || !appSecret) return null
  return { token, appSecret }
}

export const metaConfigured = (): boolean => metaConfig() !== null
