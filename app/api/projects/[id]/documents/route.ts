import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { addAdminDocument } from '@/lib/admin/project-documents'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { projectPath } from '@/lib/lead-origins'
import { ADMIN_DOCUMENT_KINDS, DOCUMENT_MAX_BYTES } from '@/lib/project-documents/model'
import { readFormDataLimited } from '@/lib/security/request-body'

/**
 * Nahrání smlouvy nebo dokumentu k zakázce (KP24, R-162). `proxy.ts` hlídá
 * jen `/dashboard`, takže přihlášení a shodný `Origin` jsou tady jediná ochrana.
 * Typ souboru se pozná podle obsahu, ne podle přípony.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const fields = z.object({
  kind: z.enum(ADMIN_DOCUMENT_KINDS),
  title: z.string().max(120, 'Název může mít nejvýš 120 znaků.').default(''),
})

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  if (!z.string().uuid().safeParse(id).success) return chatFail(404, 'Zakázka nenalezena.')

  const body = await readFormDataLimited(req, DOCUMENT_MAX_BYTES + 64 * 1024)
  if (!body.ok) {
    return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'Soubor je moc velký. Největší může mít 4 MB.' : 'Nepodařilo se přečíst formulář.')
  }
  const parsed = fields.safeParse({ kind: body.form.get('kind'), title: body.form.get('title') ?? '' })
  if (!parsed.success) return chatFail(400, parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím formulář.')
  const file = body.form.get('file')
  if (!file || typeof file === 'string') return chatFail(400, 'Vyberte soubor.')

  const res = await addAdminDocument({
    projectId: id,
    kind: parsed.data.kind,
    title: parsed.data.title,
    filename: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
  })
  if (!res.ok) return chatFail(400, res.error)
  revalidatePath(projectPath(id))
  return NextResponse.json({ success: true, id: res.id })
}
