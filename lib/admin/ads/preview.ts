import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { isMetaImageUrl } from './model'

/**
 * Náhled kreativy z Mety přes náš server (R-205, RK05). CSP pouští obrázky
 * jen z vlastní domény (`img-src 'self' data: blob:`), takže prohlížeč na CDN
 * Facebooku nesahá a Meta nevidí, kdo a odkud se dívá. Server stáhne jen
 * adresu uloženou u reklamy synchronizací a jen z CDN Facebooku nebo
 * Instagramu (žádná adresa od uživatele, žádné přesměrování jinam).
 */

export const PREVIEW_MAX_BYTES = 5 * 1024 * 1024
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type PreviewResult = { ok: true; bytes: Uint8Array; contentType: string } | { ok: false; status: 404 | 502 }

type Fetch = (url: string, init: RequestInit) => Promise<Response>

export async function fetchAdPreview(adId: string, fetchImpl: Fetch = (u, i) => fetch(u, i)): Promise<PreviewResult> {
  if (!UUID_RE.test(adId)) return { ok: false, status: 404 }
  let url: unknown
  try {
    const rows = await adminDb<{ url: string | null }>`SELECT creative ->> 'imageUrl' AS url FROM ads_ads WHERE id = ${adId}::uuid`
    url = rows[0]?.url
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, status: 404 }
    throw err
  }
  if (!isMetaImageUrl(url)) return { ok: false, status: 404 }

  let res: Response
  try {
    res = await fetchImpl(String(url), { method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8_000) })
  } catch {
    return { ok: false, status: 502 }
  }
  // Podepsaná adresa z Mety po pár dnech vyprší (403); další synchronizace přinese novou.
  if (!res.ok) return { ok: false, status: res.status === 403 || res.status === 404 ? 404 : 502 }
  const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!ALLOWED_TYPES.has(contentType)) return { ok: false, status: 502 }
  const declared = Number(res.headers.get('content-length') ?? 0)
  if (declared > PREVIEW_MAX_BYTES) return { ok: false, status: 502 }
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.byteLength > PREVIEW_MAX_BYTES) return { ok: false, status: 502 }
  return { ok: true, bytes, contentType }
}
