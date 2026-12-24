import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { adminDeliveryFile } from '@/lib/admin/team/tasks'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'

/** Soubor z odevzdání úkolu týmu pro Kryštofa (R-214, TM04). Jen přihlášený admin. */

export const runtime = 'nodejs'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!z.string().uuid().safeParse(id).success) return new NextResponse(null, { status: 404 })
  if (!(await getAdminSession())) return new NextResponse(null, { status: 401 })
  const file = await adminDeliveryFile(id)
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), { status: 200, headers: attachmentHeaders(file.mime, file.filename, bytes.length) })
}
