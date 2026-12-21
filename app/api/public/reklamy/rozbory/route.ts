import { NextRequest, NextResponse } from 'next/server'
import { getClientIp, verifyBearerApiKey } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { readJsonLimited } from '@/lib/security/request-body'
import { cloudReviewSchema, parseRecommendations } from '@/lib/admin/ads/analysis-format'
import { saveAdsReview } from '@/lib/admin/ads/analyses'

/**
 * Odevzdání týdenního rozboru reklam (R-206, RK04). Volá ho jen cloudová úloha
 * Claude Code s klíčem `ADS_REVIEW_API_KEY` (přidává ho prostředí).
 *
 * Tělo: `{ ucet, obdobi_od, obdobi_do, otisk?, souhrn, doporuceni: [...] }`
 * podle tvaru z `GET /api/public/reklamy/kontext`. Text je nedůvěryhodný
 * vstup: uloží se jako text, doporučení projdou Zodem a vadné se vynechá,
 * položka (`tyka_se`), která v účtu není, se zahodí. Stejný otisk do 2 dnů
 * = už uložený rozbor, nic se nezdvojí.
 */
const ENDPOINT = 'ads_review_submit'
const MAX_BODY_BYTES = 128 * 1024

function errorResponse(status: number, error: string): NextResponse {
  return NextResponse.json({ success: false, error }, { status })
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = getClientIp(req)
  if (await isApiRateLimited(ENDPOINT, ip, 1, 10)) {
    return errorResponse(429, 'Příliš mnoho požadavků. Zkuste to prosím později.')
  }
  await recordApiRequest(ENDPOINT, ip)

  if (!verifyBearerApiKey(req, 'ADS_REVIEW_API_KEY')) {
    return errorResponse(401, 'Neplatný nebo chybějící API klíč')
  }

  const read = await readJsonLimited(req, MAX_BODY_BYTES)
  if (!read.ok) {
    return read.reason === 'too-large'
      ? errorResponse(413, 'Tělo požadavku je příliš velké')
      : errorResponse(400, 'Neplatné JSON tělo požadavku')
  }
  const parsed = cloudReviewSchema.safeParse(read.value)
  if (!parsed.success) {
    return errorResponse(400, 'Tělo musí být { ucet, obdobi_od, obdobi_do, otisk?, souhrn, doporuceni } podle tvaru z kontextu')
  }
  const body = parsed.data
  const recs = parseRecommendations(body.doporuceni)

  try {
    const saved = await saveAdsReview({
      accountId: body.ucet,
      from: body.obdobi_od,
      to: body.obdobi_do,
      source: 'cloud',
      summary: body.souhrn,
      recommendations: recs.items,
      contextHash: body.otisk ?? null,
    })
    if (!saved.ok) return errorResponse(422, saved.error)
    return NextResponse.json({
      success: true,
      id: saved.id,
      doporuceni: saved.recommendations,
      vynechano: recs.skipped,
      neznama_polozka: saved.unknownTargets,
      uz_ulozeno: saved.duplicate,
    })
  } catch (err) {
    console.error('[reklamy] odevzdání rozboru selhalo:', (err as Error)?.message?.slice(0, 120))
    return errorResponse(500, 'Uložení selhalo')
  }
}
