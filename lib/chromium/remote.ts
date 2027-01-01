import 'server-only'
import { appBaseUrl } from '@/lib/utils'

export type ChromiumJob = { kind: 'pdf'; html: string } | { kind: 'snapshot'; url: string }

/**
 * Pošle práci jediné funkci, která s sebou nese Chromium (70 MB).
 *
 * Vercel slučuje stránky do společných funkcí: dokud Chromium importoval sdílený
 * kód, vozila ho každá stránka včetně `/` a `/login` a studený start trval 1,7 s.
 * V produkci se volá hlavní doména: adresu nasazení může Vercel kdykoli zamknout
 * (Deployment Protection) a přestaly by vznikat faktury. Jinde adresa nasazení.
 */
export async function callChromium(job: ChromiumJob): Promise<Response> {
  const base = process.env.VERCEL_ENV === 'production' ? appBaseUrl() : `https://${process.env.VERCEL_URL}`
  const secret = process.env.CRON_SECRET
  if (!base || !secret) throw new Error('Chromium: chybí adresa aplikace nebo CRON_SECRET')
  return fetch(`${base}/api/interni/chromium`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
    body: JSON.stringify(job),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(55_000),
  })
}
