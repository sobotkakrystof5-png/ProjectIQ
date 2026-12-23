import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { attachmentHeaders, downloadFile } from '@/lib/chat/storage'
import { downloadName } from '@/lib/project-documents/model'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'

// Dokument nebo podklad přidělené zakázky pro člověka z týmu (R-214, TM02).
// Cestu vydá jen `team.document_file` po kontrole člověka a přidělení (a zapíše
// stažení do team.audit); cizí, skrytý dokument nebo smlouva = 404 i při znalosti id.

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 200

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!z.string().uuid().safeParse(id).success) return new NextResponse(null, { status: 404 })
  const ctx = await getTeamContext()
  if (!ctx) return new NextResponse(null, { status: 401 })

  const endpoint = `tym-dokument:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) return new NextResponse(null, { status: 429 })
  await recordApiRequest(endpoint, 'member')

  let rows: { storage_path: string; mime: string; title: string }[]
  try {
    rows = await teamDb({ memberId: ctx.memberId })<{ storage_path: string; mime: string; title: string }>`
      SELECT storage_path, mime, title FROM team.document_file(${id})
    `
  } catch (err) {
    // Tabulka dokumentů nebo obrázků ještě v databázi není (migrace 154, 155): soubor neexistuje.
    const code = (err as { code?: string })?.code
    if (code === '42P01' || code === '42883') return new NextResponse(null, { status: 404 })
    throw err
  }
  const file = rows[0]
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: attachmentHeaders(file.mime, downloadName(file.title, file.mime), bytes.length),
  })
}
