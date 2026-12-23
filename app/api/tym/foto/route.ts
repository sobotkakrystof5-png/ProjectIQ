import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { attachmentHeaders, chatStorageConfigured, deleteStoredFiles, downloadFile, putObject, sniffMime } from '@/lib/chat/storage'
import { readFormDataLimited } from '@/lib/security/request-body'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'

// Vlastní fotka člověka z týmu (R-214, TM02). Cestu drží jen team.members
// a zapíše ji jen `team.set_photo` (cesta musí začínat tym/<jeho id>/). Typ
// podle prvních bajtů, jen PNG, JPEG a WebP do 2 MB.

const WINDOW_MINUTES = 10
const MAX_READS = 200
const MAX_WRITES = 20
export const TEAM_PHOTO_MAX_BYTES = 2 * 1024 * 1024
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const

async function limited(endpoint: string, max: number): Promise<boolean> {
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, max)) return true
  await recordApiRequest(endpoint, 'member')
  return false
}

export async function GET(): Promise<NextResponse> {
  const ctx = await getTeamContext()
  if (!ctx) return new NextResponse(null, { status: 401 })
  if (await limited(`tym-foto:${ctx.memberId}`, MAX_READS)) return new NextResponse(null, { status: 429 })

  const rows = await teamDb({ memberId: ctx.memberId })<{ storage_path: string; mime: string }>`
    SELECT storage_path, mime FROM team.my_photo()
  `
  const file = rows[0]
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.storage_path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), { status: 200, headers: attachmentHeaders(file.mime, 'foto', bytes.length) })
}

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status })

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ctx = await getTeamContext()
  if (!ctx) return fail('Přihlaste se znovu.', 401)
  if (await limited(`tym-foto-zapis:${ctx.memberId}`, MAX_WRITES)) return fail('Moc pokusů za sebou. Zkuste to za pár minut.', 429)
  if (!chatStorageConfigured()) return fail('Nahrávání fotek teď nejde. Zkuste to později.', 503)

  const body = await readFormDataLimited(req, TEAM_PHOTO_MAX_BYTES + 64 * 1024)
  if (!body.ok) {
    return body.reason === 'too-large' ? fail('Fotka je moc velká. Nahrajte menší než 2 MB.', 413) : fail('Fotku se nepodařilo přečíst.', 400)
  }
  const value = body.form.get('foto')
  const file = typeof value === 'string' ? null : value
  if (!file || file.size === 0) return fail('Vyberte fotku.', 400)
  if (file.size > TEAM_PHOTO_MAX_BYTES) return fail('Fotka je moc velká. Nahrajte menší než 2 MB.', 413)

  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = sniffMime(bytes)
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
    return fail('Nahrajte fotku ve formátu JPG, PNG nebo WebP.', 415)
  }

  const path = `tym/${ctx.memberId}/foto-${randomBytes(12).toString('hex')}.${EXT[mime]}`
  await putObject(path, mime, bytes)
  let old: string | null = null
  try {
    const rows = await teamDb({ memberId: ctx.memberId })<{ old: string | null }>`
      SELECT team.set_photo(${path}, ${mime}) AS old
    `
    old = rows[0]?.old ?? null
  } catch (err) {
    await deleteStoredFiles([path]).catch((cleanupErr: unknown) => console.error('[tym/foto] úklid po chybě', cleanupErr))
    throw err
  }
  if (old && old !== path) {
    await deleteStoredFiles([old]).catch((err: unknown) => console.error('[tym/foto] smazání staré fotky', err))
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(): Promise<NextResponse> {
  const ctx = await getTeamContext()
  if (!ctx) return fail('Přihlaste se znovu.', 401)
  if (await limited(`tym-foto-zapis:${ctx.memberId}`, MAX_WRITES)) return fail('Moc pokusů za sebou. Zkuste to za pár minut.', 429)
  const rows = await teamDb({ memberId: ctx.memberId })<{ old: string | null }>`
    SELECT team.set_photo(NULL, NULL) AS old
  `
  const old = rows[0]?.old ?? null
  if (old) await deleteStoredFiles([old]).catch((err: unknown) => console.error('[tym/foto] smazání fotky', err))
  return NextResponse.json({ ok: true })
}
