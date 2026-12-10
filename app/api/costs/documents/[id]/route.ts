import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { costDocumentFile } from '@/lib/admin/cost-docs/documents'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'

/** Soubor dokladu k nákladu (R-192). Jen přihlášený admin, z privátního bucketu. */

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!z.string().uuid().safeParse(id).success) return new NextResponse(null, { status: 404 })
  if (!(await getAdminSession())) return new NextResponse(null, { status: 401 })
  const file = await costDocumentFile(id)
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: attachmentHeaders(file.mime, file.original_name ?? 'doklad', bytes.length),
  })
}
