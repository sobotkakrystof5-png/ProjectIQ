import { portalDb } from './db'
import type { ProductNewsLite } from './dashboard'

// Novinky ZakazIQ pro klientský prostor (R-195): co je v prostoru nového,
// stejné pro všechny klienty. Do schématu ws portal_app nevidí, novinky vydá
// jen funkce portal.product_news (migrace 183).

/** Databáze bez migrace 183 (nebo bez práva) novinky nemá: Přehled jede dál bez nich. */
const MISSING = new Set(['42883', '42P01'])

const codeOf = (err: unknown): string | undefined =>
  typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined

export async function loadProductNews(clientId: string, limit = 5): Promise<ProductNewsLite[]> {
  try {
    const rows = await portalDb({ clientId })`SELECT id, title, body, published_at FROM portal.product_news(${limit})`
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      body: String(r.body),
      publishedAt: new Date(r.published_at as string).toISOString(),
    }))
  } catch (err) {
    const code = codeOf(err)
    if (code && MISSING.has(code)) console.warn('portal.product_news chybí (migrace 183)', { code })
    else console.error('portal.product_news', { code, error: err instanceof Error ? err.message : 'unknown' })
    return []
  }
}
