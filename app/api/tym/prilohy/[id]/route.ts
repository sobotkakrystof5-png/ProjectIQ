import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { isMissingChat } from '@/lib/team/chat'

// Příloha chatu pro člověka z týmu (R-214, TM03). Cestu vydá jen
// `team.attachment_file` u přidělené zakázky (a stažení zapíše); cizí = 404.
// Soubor jde ven s `nosniff`, sandbox CSP a PDF jako stažení.

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 200

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!z.string().uuid().safeParse(id).success) return new NextResponse(null, { status: 404 })
  const ctx = await getTeamContext()
  if (!ctx) return new NextResponse(null, { status: 401 })

  const endpoint = `tym-prilohy:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) return new NextResponse(null, { status: 429 })
  await recordApiRequest(endpoint, 'member')

  let file: { storage_path: string; mime: string; filename: string } | undefined
  try {
    const rows = await teamDb({ memberId: ctx.memberId })<{ storage_path: string; mime: string; filename: string }>`
      SELECT storage_path, mime, filename FROM team.attachment_file(${id})
    `
    file = rows[0]
  } catch (err) {
    if (isMissingChat(err)) return new NextResponse(null, { status: 404 })
    throw err
  }
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), { status: 200, headers: attachmentHeaders(file.mime, file.filename, bytes.length) })
}
