import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'
import { getPortalContext } from '@/lib/portal/context'
import { portalDb } from '@/lib/portal/db'

// Podepsaná smlouva pro klienta (SM07, D-SM13). Cestu k PDF vydá jen
// `portal.contract_pdf` po kontrole klienta, zakázky a člena; koncept, skrytá
// nebo cizí smlouva je 404 i při znalosti id. PDF jde ven s `nosniff` a sandbox CSP.

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 100

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!z.string().uuid().safeParse(id).success) return new NextResponse(null, { status: 404 })
  const ctx = await getPortalContext()
  if (!ctx) return new NextResponse(null, { status: 401 })

  const endpoint = `klient-smlouva:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) return new NextResponse(null, { status: 429 })
  await recordApiRequest(endpoint, 'member')

  let file: { storage_path: string; mime: string; file_name: string } | undefined
  try {
    const rows = await portalDb({ clientId: ctx.clientId })<{ storage_path: string; mime: string; file_name: string }>`
      SELECT storage_path, mime, file_name FROM portal.contract_pdf(${id}, ${ctx.memberId})
    `
    file = rows[0]
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === 'P0002' || code === '42883') return new NextResponse(null, { status: 404 })
    throw err
  }
  if (!file || !file.storage_path.startsWith('smlouvy/')) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: attachmentHeaders('application/pdf', file.file_name, bytes.length),
  })
}
