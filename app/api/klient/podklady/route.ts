import { NextResponse, after, type NextRequest } from 'next/server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { chatStorageConfigured, deleteStoredFiles, putObject } from '@/lib/chat/storage'
import { sniffDocumentMime } from '@/lib/project-documents/sniff'
import { projectPath } from '@/lib/lead-origins'
import { createNotification } from '@/lib/notifications'
import { getPortalContext } from '@/lib/portal/context'
import { portalDb } from '@/lib/portal/db'
import { cleanTitle, DOCUMENT_MAX_BYTES, UPLOAD_MAX_FILES } from '@/lib/project-documents/model'
import { readFormDataLimited } from '@/lib/security/request-body'
import { pgErrorCode } from '@/lib/ws/db'

/**
 * Klient nahraje podklady k zakázce (KP24, R-162, N2): texty v PDF, logo,
 * fotky. Typ podle obsahu (PDF, PNG, JPEG, WebP), dohromady nejvýš 4 MB na
 * jedno odeslání (limit funkce na Vercelu); fotky z telefonu zmenšuje prohlížeč.
 * Cestu v úložišti skládá databáze (`portal.add_upload`), kterou funkce
 * odmítne, soubor se hned smaže. Kryštof dostane zvonek.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 40

const fields = z.object({
  projectId: z.string().uuid(),
  note: z.string().max(500, 'Poznámka může mít nejvýš 500 znaků.').default(''),
})

const plural = (n: number) => (n === 1 ? 'soubor' : n < 5 ? 'soubory' : 'souborů')

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ctx = await getPortalContext()
  if (!ctx) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  if (!chatStorageConfigured()) return chatFail(503, 'Nahrávání teď nejde. Pošlete prosím soubory do zpráv.')

  const endpoint = `klient-podklady:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) {
    return chatFail(429, 'Teď jste toho poslali hodně naráz. Zkuste to prosím za chvíli.')
  }
  await recordApiRequest(endpoint, 'member')

  const body = await readFormDataLimited(req, DOCUMENT_MAX_BYTES + 64 * 1024)
  if (!body.ok) {
    return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'Soubory jsou dohromady moc velké. Najednou jde poslat nejvýš 4 MB.' : 'Nepodařilo se přečíst formulář.')
  }
  const parsed = fields.safeParse({ projectId: body.form.get('projectId'), note: body.form.get('note') ?? '' })
  if (!parsed.success) return chatFail(400, parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím formulář.')
  const { projectId, note } = parsed.data

  const files = body.form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0)
  if (files.length === 0) return chatFail(400, 'Vyberte aspoň jeden soubor.')
  if (files.length > UPLOAD_MAX_FILES) return chatFail(400, `Najednou jde nahrát nejvýš ${UPLOAD_MAX_FILES} souborů.`)

  // Cizí zakázka skončí tady, ještě než se cokoli nahraje (RLS vrátí jen vlastní).
  const own = await portalDb({ clientId: ctx.clientId })<{ name: string }>`
    SELECT name FROM portal.projects WHERE client_id = ${ctx.clientId} AND id = ${projectId}
  `
  if (!own[0]) return chatFail(404, 'Zakázku jsme nenašli.')

  const prepared: { id: string; mime: string; bytes: Uint8Array; title: string }[] = []
  for (const f of files) {
    if (f.size > DOCUMENT_MAX_BYTES) return chatFail(400, 'Soubor je moc velký. Největší může mít 4 MB.')
    const bytes = new Uint8Array(await f.arrayBuffer())
    const mime = sniffDocumentMime(bytes)
    if (!mime) return chatFail(400, 'Tenhle soubor neumím přijmout. Nahrát jde Word (DOCX), PDF, prostý text nebo obrázek (PNG, JPG, WebP).')
    prepared.push({ id: randomUUID(), mime, bytes, title: cleanTitle(f.name) })
  }

  const saved: string[] = []
  for (const p of prepared) {
    let path: string
    try {
      const rows = await portalDb({ clientId: ctx.clientId })<{ path: string }>`
        SELECT portal.add_upload(${projectId}, ${ctx.memberId}, ${p.id}, ${p.mime}, ${p.bytes.length}, ${p.title}, ${note}) AS path
      `
      path = rows[0].path
    } catch (err) {
      const code = pgErrorCode(err)
      if (code === 'P0429') return chatFail(429, 'Teď jste toho nahráli hodně. Zkuste to prosím za chvíli.')
      if (code === 'P0002' || code === 'P0003') return chatFail(404, 'Zakázku jsme nenašli.')
      console.error('[podklady] zápis selhal:', err instanceof Error ? err.name : 'unknown')
      return chatFail(400, saved.length ? `Nahrálo se jen ${saved.length} z ${prepared.length}. Zkuste zbytek znovu.` : 'Soubor se nepodařilo uložit. Zkuste to prosím znovu.')
    }
    try {
      await putObject(path, p.mime, p.bytes)
      saved.push(p.id)
    } catch (err) {
      console.error('[podklady] nahrání selhalo:', err instanceof Error ? err.message : 'unknown')
      // Řádek bez souboru zpátky pryč (trigger zařadí cestu do úklidu, nevadí).
      await portalDb({ clientId: ctx.clientId })`SELECT portal.delete_upload(${p.id}, ${ctx.memberId})`.catch(() => {})
      await deleteStoredFiles([path]).catch(() => {})
      return chatFail(502, saved.length ? `Nahrálo se jen ${saved.length} z ${prepared.length}. Zkuste zbytek znovu.` : 'Soubor se nepodařilo nahrát. Zkuste to prosím znovu.')
    }
  }

  after(() =>
    createNotification({
      type: 'client_upload',
      title: `Nové podklady — ${ctx.clientName} · ${own[0].name}`,
      body: `${saved.length} ${plural(saved.length)}${note.trim() ? `: ${note.trim().slice(0, 140)}` : ''}`,
      link: `${projectPath(projectId)}#dokumenty`,
    }),
  )
  revalidatePath(`/klient/projekt/${projectId}`)
  return NextResponse.json({ success: true, count: saved.length })
}
