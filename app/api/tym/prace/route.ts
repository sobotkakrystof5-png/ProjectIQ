import { randomUUID } from 'node:crypto'
import { after, NextResponse, type NextRequest } from 'next/server'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { notifyWorkReview } from '@/lib/admin/team/work'
import { CHAT_MAX_REQUEST_BYTES, chatFail, sameOrigin } from '@/lib/chat/http'
import { chatStorageConfigured, deleteStoredFiles, safeFilename, sniffMime, uploadFiles, type PreparedFile } from '@/lib/chat/storage'
import { CHAT_MAX_FILE_BYTES, CHAT_MAX_TOTAL_BYTES } from '@/lib/chat/types'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { workDbError } from '@/lib/team/work'
import { stopTimerSchema, WORK_LOG_MAX_FILES, workLogSchema } from '@/lib/team/work-model'

// Zápis práce (R-214, TM05): co, jak, kde, odkaz, obrázky a čas, nebo
// zastavení stopek se zápisem (`stopky=1`). Člověk ze session; zakázku, úkol,
// položku, den a limity ověří `team.add_work_log` / `team.stop_timer`.
// Soubory se kontrolují podle obsahu a jdou do složky zápisu; když zápis
// selže, smažou se. S „Poslat klientovi ke schválení" dostane Kryštof zvonek
// a e-mail; klient nic neuvidí, dokud to Kryštof neschválí (D-T3).

export const maxDuration = 60

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 60

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  const ctx = await getTeamContext()
  if (!ctx) return chatFail(401, 'Přihlaste se prosím znovu.')

  const endpoint = `tym-prace:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) {
    return chatFail(429, 'Zapisujete hodně za sebou. Zkuste to prosím za chvíli.')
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
  const stop = field('stopky') === '1'
  const common = {
    what: field('what'),
    how: field('how'),
    place: field('place'),
    link: field('link'),
    review: field('review') === '1',
  }
  const stopParsed = stop ? stopTimerSchema.safeParse(common) : null
  const logParsed = stop
    ? null
    : workLogSchema.safeParse({
        ...common,
        projectId: field('projectId'),
        taskId: field('taskId'),
        itemId: field('itemId'),
        day: field('day'),
        minutes: field('minutes'),
      })
  const bad = stopParsed?.success === false ? stopParsed : logParsed?.success === false ? logParsed : null
  if (bad) return chatFail(400, bad.error.issues[0]?.message ?? 'Zkontrolujte prosím, co jste vyplnili.')
  const log = logParsed?.success ? logParsed.data : null
  const base = stopParsed?.success ? stopParsed.data : log
  if (!base) return chatFail(400, 'Zkontrolujte prosím, co jste vyplnili.')

  const logId = randomUUID()
  const blobs = form.getAll('soubor').filter((e): e is File => typeof e !== 'string' && e.size > 0)
  if (blobs.length > WORK_LOG_MAX_FILES) return chatFail(400, `Najednou jde přiložit nejvýš ${WORK_LOG_MAX_FILES} souborů.`)
  if (blobs.reduce((s, b) => s + b.size, 0) > CHAT_MAX_TOTAL_BYTES) return chatFail(400, 'Soubory jsou dohromady moc velké, nejvýš 4 MB.')
  if (blobs.length > 0 && !chatStorageConfigured()) return chatFail(503, 'Obrázky teď přiložit nejde. Zapište prosím práci bez nich.')
  const files: PreparedFile[] = []
  for (const blob of blobs) {
    if (blob.size > CHAT_MAX_FILE_BYTES) return chatFail(400, 'Soubor je moc velký. Největší může mít 4 MB.')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const mime = sniffMime(bytes)
    if (!mime) return chatFail(400, 'Přiložit jde jen obrázek (PNG, JPG, WebP) nebo PDF.')
    const id = randomUUID()
    files.push({ id, path: `tym-prace/${logId}/${id}`, mime, size: bytes.length, filename: safeFilename(blob.name, mime), bytes })
  }

  const db = teamDb({ memberId: ctx.memberId })
  // Cizí zakázka se pozná dřív, než se cokoli nahraje (databáze to ověří znovu).
  if (files.length > 0) {
    const projectId = log?.projectId ?? null
    const ok = stop
      ? (await db`SELECT id FROM team.my_timer()`.catch(() => [])).length > 0
      : projectId === null || (await db`SELECT id FROM team.project(${projectId})`.catch(() => [])).length > 0
    if (!ok) return chatFail(404, stop ? 'Stopky už neběží. Obnovte prosím stránku.' : 'Tuhle zakázku už nemáte na starost.')
    try {
      await uploadFiles(files)
    } catch (err) {
      console.error('[tym/prace] nahrání souboru selhalo:', err instanceof Error ? err.message : 'unknown')
      return chatFail(502, 'Obrázek se nepodařilo nahrát. Zkuste to prosím znovu.')
    }
  }

  const meta = JSON.stringify(files.map((f) => ({ id: f.id, path: f.path, mime: f.mime, size: f.size, filename: f.filename })))
  let itemId: string | null = null
  let minutes: number | null = null
  try {
    if (log) {
      await db`
        SELECT team.add_work_log(${logId}, ${log.projectId}, ${log.taskId}, ${log.itemId}, ${log.day}::date, ${log.what}, ${log.how},
                                 ${log.place}, ${log.link}, ${log.minutes}, ${meta}::jsonb, ${log.review})
      `
      itemId = log.itemId
      minutes = log.minutes
    } else {
      const rows = await db<{ minutes: number; item: string | null }>`
        SELECT team.stop_timer(${logId}, ${base.what}, ${base.how}, ${base.place}, ${base.link}, ${meta}::jsonb, ${base.review}) AS minutes
      `
      minutes = Number(rows[0]?.minutes ?? 0)
      const item = await db<{ item: string | null }>`SELECT work_item_id::text AS item FROM team.work_log_list(NULL) WHERE id = ${logId}`
      itemId = item[0]?.item ?? null
    }
  } catch (err) {
    if (files.length > 0) await deleteStoredFiles(files.map((f) => f.path)).catch(() => {})
    const code = (err as { code?: string })?.code
    const status = code === 'P0002' ? 404 : code === 'P0409' ? 409 : code === 'P0429' ? 429 : code === '42501' ? 401 : code === 'P0001' ? 400 : 500
    return chatFail(status, workDbError(err))
  }

  if (base.review && itemId) {
    const reviewItem = itemId
    after(() =>
      notifyWorkReview(reviewItem).catch((err: unknown) =>
        console.error('[tym/prace] upozornění Kryštofa selhalo:', err instanceof Error ? err.name : 'unknown'),
      ),
    )
  }
  return NextResponse.json({ success: true, logId, minutes })
}
