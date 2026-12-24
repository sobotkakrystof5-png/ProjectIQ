import { NextRequest, NextResponse, after } from 'next/server'
import { verifyApiKey, visitorRateIp } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { readJsonLimited } from '@/lib/security/request-body'
import { newsletterSubscriberSchema } from '@/types/newsletter-subscriber'
import { isNewsletterReady, saveSubscriber } from '@/lib/admin/newsletter/store'
import { announceSubscriber } from '@/lib/admin/newsletter/announce'
import { pushSoon } from '@/lib/admin/newsletter/sync'

// Potvrzený odběratel newsletteru z vizeon.cz (R-215). Volá jen server webu
// (www.zakaziq.cz, apex by hlavičku s klíčem přesměrováním zahodil), bez CORS.
//
// Vlastní klíč `VIZEON_NEWSLETTER_SECRET`, ne ten na poptávky ani na rezervace:
// kdyby unikl, jde s ním jen přidat odběratele, ne číst ani zakládat termíny.
//
// Stejný odběratel podruhé nevadí, web po výpadku požadavek opakuje. Jiná
// odpověď než 200 znamená pro web „pošli to e-mailem", proto bez migrací 207 a 209 je 503.

const ENDPOINT = 'vizeon_newsletter'
const MAX_BODY_BYTES = 16 * 1024
const WINDOW_MINUTES = 1
const MAX_REQUESTS = 10

const fail = (status: number, error: string, code: string) => NextResponse.json({ success: false, error, code }, { status })

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Podpis, pak limit (počítá se i neplatný podpis, podle IP spojení), pak 401.
  const keyOk = verifyApiKey(req, 'VIZEON_NEWSLETTER_SECRET', 'x-vizeon-newsletter-signature')
  const ip = visitorRateIp(req, keyOk)
  if (await isApiRateLimited(ENDPOINT, ip, WINDOW_MINUTES, MAX_REQUESTS)) {
    return fail(429, 'Příliš mnoho požadavků. Zkuste to prosím později.', 'RATE_LIMITED')
  }
  await recordApiRequest(ENDPOINT, ip)
  if (!keyOk) return fail(401, 'Neplatný nebo chybějící podpis', 'UNAUTHORIZED')

  const read = await readJsonLimited(req, MAX_BODY_BYTES)
  if (!read.ok) {
    return read.reason === 'too-large'
      ? fail(413, 'Tělo požadavku je příliš velké', 'TOO_LARGE')
      : fail(400, 'Neplatné JSON tělo požadavku', 'INVALID_BODY')
  }
  const parsed = newsletterSubscriberSchema.safeParse(read.value)
  if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? 'Neplatná data', 'VALIDATION_ERROR')

  try {
    if (!(await isNewsletterReady())) return fail(503, 'Příjem odběratelů čeká na nastavení', 'NOT_READY')
    const saved = await saveSubscriber(parsed.data)
    // Web na upozornění ani na Ecomail nečeká, odběratel už je zapsaný.
    after(() => Promise.all([announceSubscriber(parsed.data, saved), pushSoon()]))
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[newsletter] odběratel se nezapsal:', (err as { code?: string })?.code ?? 'unknown')
    return fail(500, 'Chyba serveru. Zkuste to prosím znovu.', 'SERVER_ERROR')
  }
}
