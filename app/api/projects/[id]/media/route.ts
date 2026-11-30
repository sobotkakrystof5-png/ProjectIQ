import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { addGalleryImage } from '@/lib/admin/project-media'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { MEDIA_MAX_BYTES, GALLERY_KINDS } from '@/lib/project-media/model'
import { readFormDataLimited } from '@/lib/security/request-body'
import { revalidatePath } from 'next/cache'
import { projectPath } from '@/lib/lead-origins'

/**
 * Nahrání obrázku do galerie zakázky (KP23, R-162). `proxy.ts` hlídá jen
 * `/dashboard`, takže přihlášení a shodný `Origin` jsou tady jediná ochrana.
 * Typ souboru se pozná podle obsahu, ne podle přípony ani hlavičky.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const fields = z.object({
  kind: z.enum(GALLERY_KINDS),
  caption: z.string().max(200, 'Popisek může mít nejvýš 200 znaků.').default(''),
})

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  if (!z.string().uuid().safeParse(id).success) return chatFail(404, 'Zakázka nenalezena.')

  const body = await readFormDataLimited(req, MEDIA_MAX_BYTES + 64 * 1024)
  if (!body.ok) return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'Obrázek je moc velký. Největší může mít 4 MB.' : 'Nepodařilo se přečíst formulář.')
  const parsed = fields.safeParse({ kind: body.form.get('kind'), caption: body.form.get('caption') ?? '' })
  if (!parsed.success) return chatFail(400, parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím formulář.')
  const file = body.form.get('file')
  if (!file || typeof file === 'string') return chatFail(400, 'Vyberte obrázek.')

  const res = await addGalleryImage({
    projectId: id,
    kind: parsed.data.kind,
    caption: parsed.data.caption,
    bytes: new Uint8Array(await file.arrayBuffer()),
  })
  if (!res.ok) return chatFail(400, res.error)
  revalidatePath(projectPath(id))
  return NextResponse.json({ success: true, id: res.id })
}
