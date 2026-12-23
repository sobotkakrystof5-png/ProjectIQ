import { after, NextResponse, type NextRequest } from 'next/server'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { notifyNewMessage } from '@/lib/admin/chat'
import { chatDbError, chatFail, chatFieldsSchema, readChatForm, sameOrigin } from '@/lib/chat/http'
import { chatStorageConfigured, deleteStoredFiles, prepareFiles, uploadFiles } from '@/lib/chat/storage'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { teamThreadClient } from '@/lib/team/chat'

// Zpráva člověka z týmu klientovi (R-214, TM03): text, přepsaný hlas a nejvýš
// pět obrázků nebo PDF. Člověk ze session, zakázku, limity a složku přílohy
// ověřuje `team.post_message` (jen přidělená zakázka aktivního člověka). Ke
// schválení posílá jen Kryštof (D-T3). Soubory jdou do úložiště až po kontrole
// typu podle obsahu; když zápis zprávy selže, smažou se.

export const maxDuration = 60

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 60

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  const ctx = await getTeamContext()
  if (!ctx) return chatFail(401, 'Přihlaste se prosím znovu.')

  const endpoint = `tym-zpravy:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) {
    return chatFail(429, 'Posíláte hodně zpráv za sebou. Zkuste to prosím za chvíli.')
  }
  await recordApiRequest(endpoint, 'member')

  const form = await readChatForm(req)
  if (!form) return chatFail(413, 'Zpráva nebo soubory jsou moc velké.')
  const parsed = chatFieldsSchema.safeParse(form.fields)
  if (!parsed.success) return chatFail(400, parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím zprávu.')
  const { projectId, body, replyTo } = parsed.data
  const kind = parsed.data.kind === 'voice' ? 'voice' : 'text'

  // Klient zakázky jen kvůli složce přílohy; cizí zakázka = 404 (databáze to ověří znovu).
  const clientId = await teamThreadClient(ctx.memberId, projectId)
  if (!clientId) return chatFail(404, 'Tahle zakázka nebyla nalezena.')

  const hasFiles = form.files.some((f) => typeof f !== 'string' && f.size > 0)
  if (hasFiles && !chatStorageConfigured()) return chatFail(503, 'Soubory teď poslat nejde. Napište prosím text.')
  const prepared = await prepareFiles(form.files, clientId, projectId)
  if (!prepared.ok) return chatFail(400, prepared.error)
  try {
    await uploadFiles(prepared.files)
  } catch (err) {
    console.error('[tym] nahrání souboru selhalo:', err instanceof Error ? err.message : 'unknown')
    return chatFail(502, 'Soubor se nepodařilo nahrát. Zkuste to prosím znovu.')
  }

  const attachments = prepared.files.map((f) => ({ id: f.id, path: f.path, mime: f.mime, size: f.size, filename: f.filename }))
  let id: string
  try {
    const rows = await teamDb({ memberId: ctx.memberId })<{ id: string }>`
      SELECT team.post_message(${projectId}, ${kind}, ${body}, ${replyTo ?? null}, ${JSON.stringify(attachments)}::jsonb)::text AS id
    `
    id = String(rows[0].id)
  } catch (err) {
    await deleteStoredFiles(prepared.files.map((f) => f.path)).catch(() => {})
    if ((err as { code?: string })?.code === '42501') return chatFail(401, 'Přihlaste se prosím znovu.')
    const { status, error } = chatDbError(err)
    return chatFail(status, error)
  }

  const authorName = ctx.chatName?.trim() || ctx.name
  after(() =>
    notifyNewMessage(projectId, 'team', { body, attachments: attachments.length, authorName }).catch((err: unknown) =>
      console.error('[tym] upozornění klienta selhalo:', err instanceof Error ? err.name : 'unknown'),
    ),
  )
  return NextResponse.json({ success: true, id })
}
