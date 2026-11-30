import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { adminMediaFile } from '@/lib/admin/project-media'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'

/** Obrázek zakázky pro admina (náhled v kartě Obrázky). Jen přihlášený admin. */

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string; mediaId: string }> }): Promise<NextResponse> {
  const { id, mediaId } = await props.params
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(mediaId).success) return new NextResponse(null, { status: 404 })
  if (!(await getAdminSession())) return new NextResponse(null, { status: 401 })
  const file = await adminMediaFile(id, mediaId)
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), { status: 200, headers: attachmentHeaders(file.mime, 'obrazek', bytes.length) })
}
