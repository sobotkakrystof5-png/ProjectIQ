import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/auth'
import { loadClientPhotoFile, setClientPhoto } from '@/lib/admin/client-contact'
import { attachmentHeaders, chatStorageConfigured, deleteStoredFiles, downloadFile, putObject, sniffMime } from '@/lib/chat/storage'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { readFormDataLimited } from '@/lib/security/request-body'

/**
 * Fotka Kryštofa do karty kontaktu v klientském prostoru (KP24, R-162).
 * `proxy.ts` hlídá jen `/dashboard`, takže přihlášení a shodný `Origin` jsou
 * tady jediná ochrana. Jen PNG, JPEG a WebP podle obsahu, do 2 MB (prohlížeč
 * větší fotku předem zmenší).
 */

export const runtime = 'nodejs'
export const maxDuration = 30

const MAX_BYTES = 2 * 1024 * 1024
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const

export async function GET(): Promise<NextResponse> {
  if (!(await getAdminSession())) return new NextResponse(null, { status: 401 })
  const file = await loadClientPhotoFile()
  if (!file) return new NextResponse(null, { status: 404 })
  const bytes = await downloadFile(file.path)
  if (!bytes) return new NextResponse(null, { status: 404 })
  return new NextResponse(Buffer.from(bytes), { status: 200, headers: attachmentHeaders(file.mime, 'foto', bytes.length) })
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  if (!chatStorageConfigured()) return chatFail(503, 'Úložiště souborů není nastavené (SUPABASE_SERVICE_ROLE_KEY).')

  const body = await readFormDataLimited(req, MAX_BYTES + 64 * 1024)
  if (!body.ok) return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'Fotka je moc velká. Největší může mít 2 MB.' : 'Nepodařilo se přečíst formulář.')
  const file = body.form.get('file')
  if (!file || typeof file === 'string' || file.size === 0) return chatFail(400, 'Vyberte fotku.')
  if (file.size > MAX_BYTES) return chatFail(413, 'Fotka je moc velká. Největší může mít 2 MB.')

  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = sniffMime(bytes)
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') return chatFail(400, 'Fotka musí být PNG, JPG nebo WebP.')

  const path = `studio/foto-${randomUUID()}.${EXT[mime]}`
  try {
    await putObject(path, mime, bytes)
  } catch (err) {
    console.error('[Profil] nahrání fotky selhalo:', err instanceof Error ? err.message : 'unknown')
    return chatFail(502, 'Fotku se nepodařilo nahrát. Zkuste to prosím znovu.')
  }
  const res = await setClientPhoto({ path, mime })
  if (!res.ok) {
    await deleteStoredFiles([path]).catch(() => {})
    return chatFail(400, res.error)
  }
  revalidatePath('/dashboard/profil')
  return NextResponse.json({ success: true })
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  const res = await setClientPhoto(null)
  if (!res.ok) return chatFail(400, res.error)
  revalidatePath('/dashboard/profil')
  return NextResponse.json({ success: true })
}
