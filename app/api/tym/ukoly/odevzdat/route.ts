import { randomUUID } from 'node:crypto'
import { after, NextResponse, type NextRequest } from 'next/server'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { notifyTaskSubmitted } from '@/lib/admin/team/tasks'
import { CHAT_MAX_REQUEST_BYTES, chatFail, sameOrigin } from '@/lib/chat/http'
import { chatStorageConfigured, deleteStoredFiles, safeFilename, sniffMime, uploadFiles, type PreparedFile } from '@/lib/chat/storage'
import { CHAT_MAX_FILE_BYTES, CHAT_MAX_FILES, CHAT_MAX_TOTAL_BYTES } from '@/lib/chat/types'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { taskDbError } from '@/lib/team/tasks'
import { parseLinks, submitTaskSchema } from '@/lib/team/tasks-model'

// Odevzdání úkolu (R-214, TM04): co jsem udělal, jak, odkazy https a nejvýš pět
// obrázků nebo PDF. Člověk ze session; že je úkol jeho, stav a limity ověří
// `team.submit_task`. Soubory jdou do úložiště až po kontrole typu podle obsahu
// do složky úkolu; když zápis selže, smažou se. Kryštofovi pak zvonek a e-mail.

export const maxDuration = 60

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 30

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  const ctx = await getTeamContext()
  if (!ctx) return chatFail(401, 'Přihlaste se prosím znovu.')

  const endpoint = `tym-ukoly:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) {
    return chatFail(429, 'Odevzdáváte hodně za sebou. Zkuste to prosím za chvíli.')
  }
  await recordApiRequest(endpoint, 'member')

  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > CHAT_MAX_REQUEST_BYTES) return chatFail(413, 'Soubory jsou moc velké.')
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return chatFail(413, 'Soubory jsou moc velké.')
  }
  const field = (name: string) => {
    const v = form.get(name)
    return typeof v === 'string' ? v : ''
  }
  const parsed = submitTaskSchema.safeParse({
    taskId: field('taskId'),
    what: field('what'),
    how: field('how'),
    links: parseLinks(field('links')),
  })
  if (!parsed.success) return chatFail(400, parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím, co jste vyplnili.')
  const { taskId, what, how, links } = parsed.data

  const blobs = form.getAll('soubor').filter((e): e is File => typeof e !== 'string' && e.size > 0)
  if (blobs.length > CHAT_MAX_FILES) return chatFail(400, `Najednou jde přiložit nejvýš ${CHAT_MAX_FILES} souborů.`)
  if (blobs.reduce((s, b) => s + b.size, 0) > CHAT_MAX_TOTAL_BYTES) return chatFail(400, 'Soubory jsou dohromady moc velké, nejvýš 4 MB.')
  if (blobs.length > 0 && !chatStorageConfigured()) return chatFail(503, 'Soubory teď přiložit nejde. Odevzdejte prosím jen text a odkazy.')
  const files: PreparedFile[] = []
  for (const blob of blobs) {
    if (blob.size > CHAT_MAX_FILE_BYTES) return chatFail(400, 'Soubor je moc velký. Největší může mít 4 MB.')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const mime = sniffMime(bytes)
    if (!mime) return chatFail(400, 'Přiložit jde jen obrázek (PNG, JPG, WebP) nebo PDF.')
    const id = randomUUID()
    files.push({ id, path: `tym-ukoly/${taskId}/${id}`, mime, size: bytes.length, filename: safeFilename(blob.name, mime), bytes })
  }

  // Cizí úkol se pozná dřív, než se cokoli nahraje (databáze to ověří znovu).
  const mine = await teamDb({ memberId: ctx.memberId })<{ id: string }>`SELECT id::text FROM team.task(${taskId})`.catch(() => [])
  if (!mine[0]) return chatFail(404, 'Tenhle úkol nebyl nalezen.')

  try {
    await uploadFiles(files)
  } catch (err) {
    console.error('[tym/ukoly] nahrání souboru selhalo:', err instanceof Error ? err.message : 'unknown')
    return chatFail(502, 'Soubor se nepodařilo nahrát. Zkuste to prosím znovu.')
  }

  const meta = files.map((f) => ({ id: f.id, path: f.path, mime: f.mime, size: f.size, filename: f.filename }))
  try {
    await teamDb({ memberId: ctx.memberId })`
      SELECT team.submit_task(${taskId}, ${what}, ${how || null}, ${JSON.stringify(links)}::jsonb, ${JSON.stringify(meta)}::jsonb)
    `
  } catch (err) {
    await deleteStoredFiles(files.map((f) => f.path)).catch(() => {})
    const code = (err as { code?: string })?.code
    const status = code === 'P0002' ? 404 : code === 'P0409' ? 409 : code === 'P0429' ? 429 : code === '42501' ? 401 : code === 'P0001' ? 400 : 500
    return chatFail(status, taskDbError(err))
  }

  after(() =>
    notifyTaskSubmitted(taskId).catch((err: unknown) =>
      console.error('[tym/ukoly] upozornění Kryštofa selhalo:', err instanceof Error ? err.name : 'unknown'),
    ),
  )
  return NextResponse.json({ success: true })
}
