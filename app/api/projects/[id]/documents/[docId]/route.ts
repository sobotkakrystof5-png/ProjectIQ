import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { adminDocumentFile } from '@/lib/admin/project-documents'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'
import { downloadName } from '@/lib/project-documents/model'

/** Dokument nebo podklad zakázky pro admina (KP24). Jen přihlášený admin. */

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string; docId: string }> }): Promise<NextResponse> {
  const { id, docId } = await props.params
  if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(docId).success) return new NextResponse(null, { status: 404 })
  if (!(await getAdminSession())) return new NextResponse(null, { status: 401 })
  const file = await adminDocumentFile(id, docId)
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: attachmentHeaders(file.mime, downloadName(file.title, file.mime), bytes.length),
  })
}
