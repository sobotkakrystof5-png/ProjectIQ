import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getClientIp, verifyBearerApiKey } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { readJsonLimited } from '@/lib/security/request-body'
import { chatStorageConfigured } from '@/lib/chat/storage'
import { uploadCostDocument } from '@/lib/admin/cost-docs/documents'
import { COST_DOC_EMAIL_MAX_BYTES, COST_DOC_FILE_ERROR, sniffCostDocMime } from '@/lib/admin/cost-docs/model'

/**
 * Doklad k nákladu přeposlaný e-mailem (R-202, NA02). Volá ho n8n: štítek
 * „Náklady" v Gmailu → příloha v base64 sem. Doklad skončí v Nákladech
 * Ke kontrole stejně jako nahraný ručně; náklad vzniká až po potvrzení
 * člověkem (D-NA1). Stejný soubor podruhé vrátí ten první (podle sha256).
 *
 * Bearer `COSTS_API_KEY`, limit požadavků na IP, strop těla, typ souboru
 * podle obsahu, ne podle `mime` z požadavku.
 */

export const runtime = 'nodejs'
// Přečtení dokladu modelem se do výchozích 10 s nevejde.
export const maxDuration = 60

const ENDPOINT = 'public_costs'
const RATE_LIMIT_WINDOW_MINUTES = 1
const RATE_LIMIT_MAX_REQUESTS = 20
// n8n může base64 zalomit po 76 znacích (\r\n), proto rezerva 3 %.
const MAX_BASE64_CHARS = Math.ceil(Math.ceil(COST_DOC_EMAIL_MAX_BYTES / 3) * 4 * 1.03)
const MAX_BODY_BYTES = MAX_BASE64_CHARS + 16 * 1024
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/

const payloadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  /** Jen pro přehled v n8n; typ se pozná z obsahu souboru. */
  mime: z.string().max(100).optional(),
  file_base64: z.string().min(1).max(MAX_BASE64_CHARS),
})

function errorResponse(status: number, error: string, code: string): NextResponse {
  return NextResponse.json({ success: false, error, code }, { status })
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = getClientIp(req)
  if (await isApiRateLimited(ENDPOINT, ip, RATE_LIMIT_WINDOW_MINUTES, RATE_LIMIT_MAX_REQUESTS)) {
    return errorResponse(429, 'Příliš mnoho požadavků. Zkuste to prosím později.', 'RATE_LIMITED')
  }
  await recordApiRequest(ENDPOINT, ip)

  if (!verifyBearerApiKey(req, 'COSTS_API_KEY')) {
    return errorResponse(401, 'Neplatný nebo chybějící API klíč', 'UNAUTHORIZED')
  }

  const read = await readJsonLimited(req, MAX_BODY_BYTES)
  if (!read.ok) {
    return read.reason === 'too-large'
      ? errorResponse(413, 'Soubor je moc velký. E-mailem jde nejvýš 3 MB, větší nahrajte v Nákladech ručně.', 'TOO_LARGE')
      : errorResponse(400, 'Neplatné JSON tělo požadavku', 'INVALID_BODY')
  }
  const parsed = payloadSchema.safeParse(read.value)
  if (!parsed.success) {
    const tooLong = parsed.error.issues.some((i) => i.path[0] === 'file_base64' && i.code === 'too_big')
    return tooLong
      ? errorResponse(413, 'Soubor je moc velký. E-mailem jde nejvýš 3 MB, větší nahrajte v Nákladech ručně.', 'TOO_LARGE')
      : errorResponse(400, parsed.error.issues[0]?.message ?? 'Neplatná data', 'VALIDATION_ERROR')
  }

  const base64 = parsed.data.file_base64.replace(/\s+/g, '')
  if (!BASE64_RE.test(base64) || base64.length % 4 === 1) {
    return errorResponse(400, 'file_base64 není platný base64', 'INVALID_FILE')
  }
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'))
  if (bytes.length === 0) return errorResponse(400, 'Soubor je prázdný.', 'INVALID_FILE')
  if (bytes.length > COST_DOC_EMAIL_MAX_BYTES) {
    return errorResponse(413, 'Soubor je moc velký. E-mailem jde nejvýš 3 MB, větší nahrajte v Nákladech ručně.', 'TOO_LARGE')
  }
  if (!sniffCostDocMime(bytes)) return errorResponse(415, COST_DOC_FILE_ERROR, 'UNSUPPORTED_FILE')
  if (!chatStorageConfigured()) return errorResponse(503, 'Úložiště souborů není nastavené.', 'NOT_READY')

  const result = await uploadCostDocument({ bytes, filename: parsed.data.filename, source: 'email' })
  if (!result.ok) return errorResponse(503, result.error, 'NOT_READY')

  revalidatePath('/dashboard/naklady')
  revalidatePath('/dashboard')
  return NextResponse.json({ success: true, id: result.id, duplicate: result.sameFile }, { status: result.sameFile ? 200 : 201 })
}
