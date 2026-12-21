import { NextRequest, NextResponse } from 'next/server'
import { getClientIp, verifyBearerApiKey } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { loadAdsContext } from '@/lib/admin/ads/context'
import { REVIEW_FORMAT } from '@/lib/admin/ads/analysis-format'
import type { AdsPeriod } from '@/lib/admin/ads/model'

/**
 * Kontext pro týdenní rozbor reklam (R-206, RK04, plán oddíl 10). Volá ho jen
 * cloudová úloha Claude Code se skillem `zakaziq-rozbor-reklam`; klíč
 * `ADS_REVIEW_API_KEY` přidává cloudové prostředí (network secret), úloha
 * ho nevidí. Prohlížeč sem nechodí, takže žádné CORS.
 *
 * `?dni=7|30|90` (výchozí 30), `?ucet=<uuid>` (výchozí první vlastní účet).
 * Ukázkový účet se úloze nikdy nedá. Kontext nenese jména, e-maily ani
 * telefony, jen čísla, nastavení a texty reklam (plán oddíl 13).
 */
const ENDPOINT = 'ads_review_context'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PERIODS: Record<string, AdsPeriod> = { '7': '7', '30': '30', '90': '90' }

function errorResponse(status: number, error: string): NextResponse {
  return NextResponse.json({ success: false, error }, { status })
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const ip = getClientIp(req)
  if (await isApiRateLimited(ENDPOINT, ip, 1, 10)) {
    return errorResponse(429, 'Příliš mnoho požadavků. Zkuste to prosím později.')
  }
  await recordApiRequest(ENDPOINT, ip)

  // Klíč se nikdy neloguje. Bez nastavené proměnné se odmítá všechno.
  if (!verifyBearerApiKey(req, 'ADS_REVIEW_API_KEY')) {
    return errorResponse(401, 'Neplatný nebo chybějící API klíč')
  }

  const days = req.nextUrl.searchParams.get('dni') ?? '30'
  const period = PERIODS[days]
  if (!period) return errorResponse(400, 'Parametr dni smí být 7, 30 nebo 90')
  const rawAccount = req.nextUrl.searchParams.get('ucet')
  if (rawAccount !== null && !UUID.test(rawAccount)) return errorResponse(400, 'Parametr ucet musí být uuid')

  try {
    const ctx = await loadAdsContext(rawAccount, { period, includeDemo: false })
    if (!ctx.available) return errorResponse(503, 'Reklamy čekají na nastavení databáze')
    if (!ctx.account) return NextResponse.json({ success: true, ucet: null })
    return NextResponse.json({
      success: true,
      ucet: { id: ctx.account.id, nazev: ctx.account.name, mena: ctx.account.currency },
      obdobi_od: ctx.from,
      obdobi_do: ctx.to,
      otisk: ctx.hash,
      kontext: ctx.text,
      tvar: REVIEW_FORMAT,
      odevzdat: '/api/public/reklamy/rozbory',
    })
  } catch (err) {
    console.error('[reklamy] kontext pro rozbor selhal:', (err as Error)?.message?.slice(0, 120))
    return errorResponse(500, 'Kontext se nepodařilo připravit')
  }
}
