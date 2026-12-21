import { after, NextRequest, NextResponse } from 'next/server'
import { getClientIp } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { readBodyLimited } from '@/lib/security/request-body'
import { metaConfig } from '@/lib/admin/ads/meta-config'
import { MetaApiSource } from '@/lib/admin/ads/meta-source'
import { handleLeadgenWebhook, notifyAdsLead, verifyToken } from '@/lib/admin/ads/lead-ads'

/**
 * Webhook Mety pro leady z formulářů (Lead Ads, R-206, RK06, plán oddíl 8
 * a 13). Odběr pole `leadgen` stránky nastavuje Kryštof v aplikaci Mety
 * (plán oddíl 19); aplikace v Metě nic nemění (D-R4).
 *
 * - GET: ověření odběru (`hub.mode=subscribe`, `hub.verify_token` =
 *   `META_WEBHOOK_VERIFY_TOKEN`), odpověď je `hub.challenge` jako text.
 * - POST: podpis `X-Hub-Signature-256` tajným klíčem aplikace
 *   (`META_APP_SECRET`), pak dočtení leadu z Graph API a zápis do Kontaktů,
 *   Hovorů a přiřazení k reklamě. Bez nastavení 503, špatný podpis 401,
 *   chyba při ukládání 500 (Meta doručení zopakuje, nic se nezdvojí).
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const ENDPOINT = 'ads_meta_leadgen'
const MAX_BODY = 64 * 1024

export async function GET(req: NextRequest): Promise<NextResponse> {
  const p = req.nextUrl.searchParams
  const challenge = p.get('hub.challenge') ?? ''
  if (p.get('hub.mode') !== 'subscribe' || !verifyToken(p.get('hub.verify_token'), process.env.META_WEBHOOK_VERIFY_TOKEN?.trim())) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(challenge)) return NextResponse.json({ success: false, error: 'Bad challenge' }, { status: 400 })
  return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = getClientIp(req)
  if (await isApiRateLimited(ENDPOINT, ip, 1, 120)) {
    return NextResponse.json({ success: false, error: 'Too many requests' }, { status: 429 })
  }
  await recordApiRequest(ENDPOINT, ip)

  const config = metaConfig()
  if (!config) return NextResponse.json({ success: false, error: 'Not configured' }, { status: 503 })

  const bounded = await readBodyLimited(req, MAX_BODY)
  if (!bounded.ok) return NextResponse.json({ success: false, error: 'Too large' }, { status: 413 })
  const raw = Buffer.from(bounded.bytes).toString('utf8')

  const result = await handleLeadgenWebhook(raw, req.headers.get('x-hub-signature-256'), {
    appSecret: config.appSecret,
    source: new MetaApiSource(config),
  })
  // Upozornění až po odpovědi; uložení leadu na něm nestojí.
  if (result.created.length > 0) after(async () => {
    for (const lead of result.created) await notifyAdsLead(lead)
  })
  if (result.status !== 200) {
    const error = result.status === 401 ? 'Invalid signature' : result.status === 400 ? 'Invalid body' : 'Retry later'
    return NextResponse.json({ success: false, error }, { status: result.status })
  }
  return NextResponse.json({ success: true, created: result.created.length, duplicates: result.duplicates })
}
