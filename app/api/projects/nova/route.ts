import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { MAX_PDF_BYTES } from '@/lib/invoice-constants'
import { readFormDataLimited } from '@/lib/security/request-body'
import { createProjectRecord, type ProjectPayload } from '@/app/actions'

/**
 * Nová zakázka i s fakturou a jejím PDF (Z4, F5). Server actions mají strop
 * těla 1 MB, PDF až 4 MB, takže formulář s přiloženou fakturou chodí sem.
 * Zakázka bez faktury dál jde server actionou `createProject`.
 *
 * `payload` a `closeExtra` jsou JSON stejného tvaru jako argumenty
 * `createProject`; pole faktury jsou vedle nich ve stejném formuláři.
 */

export const runtime = 'nodejs'

const jsonObject = z.string().max(200_000).transform((text, ctx) => {
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {}
  ctx.addIssue({ code: 'custom', message: 'Neplatná data zakázky.' })
  return z.NEVER
})

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')

  const body = await readFormDataLimited(req, MAX_PDF_BYTES + 512 * 1024)
  if (!body.ok) {
    return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'PDF je příliš velké. Největší může mít 4 MB.' : 'Nepodařilo se přečíst formulář.')
  }
  const payload = jsonObject.safeParse(body.form.get('payload'))
  if (!payload.success) return chatFail(400, 'Neplatná data zakázky.')
  const rawExtra = body.form.get('closeExtra')
  const closeExtra = rawExtra ? jsonObject.safeParse(rawExtra) : null
  if (closeExtra && !closeExtra.success) return chatFail(400, 'Neplatná data zakázky.')

  const result = await createProjectRecord(
    payload.data as unknown as ProjectPayload,
    closeExtra?.data as Parameters<typeof createProjectRecord>[1],
    body.form,
  )
  if ('error' in result) return chatFail(400, result.error)
  return NextResponse.json({ success: true, id: result.id })
}
