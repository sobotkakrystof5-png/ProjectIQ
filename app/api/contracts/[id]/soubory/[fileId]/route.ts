import { NextResponse, type NextRequest } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { contractFileBytes } from '@/lib/admin/contracts/import'

/** Stažení souboru smlouvy (originál, kopie od klienta) jen se session adminu (R-205). */

export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SAFE_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain', 'text/markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])

export async function GET(req: NextRequest, props: { params: Promise<{ id: string; fileId: string }> }): Promise<NextResponse> {
  if (!(await getAdminSession())) return new NextResponse('Neautorizovaný přístup', { status: 401 })
  const { id, fileId } = await props.params
  if (!UUID.test(id) || !UUID.test(fileId)) return new NextResponse('Nenalezeno', { status: 404 })
  const file = await contractFileBytes(id, fileId)
  if (!file) return new NextResponse('Nenalezeno', { status: 404 })
  const mime = SAFE_MIME.has(file.mime) ? file.mime : 'application/octet-stream'
  const inline = req.nextUrl.searchParams.get('zobrazit') === '1' && (mime === 'application/pdf' || mime.startsWith('image/'))
  const name = file.name.replace(/[\r\n"]/g, '')
  return new NextResponse(Buffer.from(file.bytes), {
    headers: {
      'Content-Type': mime.startsWith('text/') ? `${mime}; charset=utf-8` : mime,
      'Content-Length': String(file.bytes.byteLength),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  })
}
