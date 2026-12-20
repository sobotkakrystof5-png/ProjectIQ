import { NextResponse, type NextRequest } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { fetchAdPreview } from '@/lib/admin/ads/preview'

/**
 * Náhled reklamy z Mety (R-205, RK05) pro přihlášeného admina. `proxy.ts`
 * na `/api` nesahá, přihlášení se proto ověřuje tady. Co se stahuje, určuje
 * jen záznam reklamy v databázi (`lib/admin/ads/preview.ts`).
 */

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  if (!(await getAdminSession())) return new NextResponse(null, { status: 401 })
  const { id } = await params
  const result = await fetchAdPreview(id)
  if (!result.ok) return new NextResponse(null, { status: result.status, headers: { 'Cache-Control': 'no-store' } })
  return new NextResponse(Buffer.from(result.bytes), {
    status: 200,
    headers: {
      'Content-Type': result.contentType,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}
