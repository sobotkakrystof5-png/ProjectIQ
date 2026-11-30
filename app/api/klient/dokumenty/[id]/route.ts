import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'
import { getPortalContext } from '@/lib/portal/context'
import { portalDb } from '@/lib/portal/db'
import { downloadName } from '@/lib/project-documents/model'

// Dokument nebo podklad zakázky pro klienta (KP24, R-162). Cestu k souboru vydá
// jen `portal.document_file` po kontrole klienta a člena; cizí nebo skrytý
// dokument je 404 i při znalosti id. Soubor jde ven s `nosniff` a sandbox CSP.

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 200

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!z.string().uuid().safeParse(id).success) return new NextResponse(null, { status: 404 })
  const ctx = await getPortalContext()
  if (!ctx) return new NextResponse(null, { status: 401 })

  const endpoint = `klient-dokument:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) return new NextResponse(null, { status: 429 })
  await recordApiRequest(endpoint, 'member')

  let file: { storage_path: string; mime: string; title: string } | undefined
  try {
    const rows = await portalDb({ clientId: ctx.clientId })<{ storage_path: string; mime: string; title: string }>`
      SELECT storage_path, mime, title FROM portal.document_file(${id}, ${ctx.memberId})
    `
    file = rows[0]
  } catch (err) {
    if ((err as { code?: string })?.code === 'P0002') return new NextResponse(null, { status: 404 })
    throw err
  }
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: attachmentHeaders(file.mime, downloadName(file.title, file.mime), bytes.length),
  })
}
