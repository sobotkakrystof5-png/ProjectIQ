import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/auth'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { readFormDataLimited } from '@/lib/security/request-body'
import { uploadCostDocument } from '@/lib/admin/cost-docs/documents'
import { COST_DOC_FILE_ERROR, COST_DOC_MAX_BYTES, COST_DOC_SIZE_ERROR } from '@/lib/admin/cost-docs/model'

/**
 * Nahrání jednoho dokladu k nákladům (R-202, NA01). Prohlížeč posílá soubory
 * po jednom, aby se každý vešel do limitu těla na Vercelu (4,5 MB). `proxy.ts`
 * na `/api` nesahá, takže přihlášení a shodný `Origin` jsou tady jediná ochrana.
 * Přečtení modelem proběhne v témže požadavku (do ~20 s).
 */

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')

  const body = await readFormDataLimited(req, COST_DOC_MAX_BYTES + 64 * 1024)
  if (!body.ok) return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? COST_DOC_SIZE_ERROR : 'Nepodařilo se přečíst formulář.')

  const files = body.form.getAll('file').filter((f): f is File => typeof f !== 'string')
  if (files.length !== 1) return chatFail(400, 'Pošlete jeden soubor.')
  const file = files[0]
  if (file.size === 0) return chatFail(400, COST_DOC_FILE_ERROR)

  const result = await uploadCostDocument({ bytes: new Uint8Array(await file.arrayBuffer()), filename: file.name })
  if (!result.ok) return chatFail(400, result.error)
  revalidatePath('/dashboard/naklady')
  revalidatePath('/dashboard')
  return NextResponse.json({ success: true, id: result.id, sameFile: result.sameFile })
}
