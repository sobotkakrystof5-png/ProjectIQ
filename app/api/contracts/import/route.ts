import { NextResponse, after, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/auth'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { readFormDataLimited } from '@/lib/security/request-body'
import { importContract } from '@/lib/admin/contracts/import'
import { suggestObligations, syncDeadlineObligations } from '@/lib/admin/contracts/obligations'
import { IMPORT_MAX_BYTES } from '@/lib/admin/contracts/import-model'

/**
 * Nahrání hotové smlouvy (R-205, SM05): PDF, Word, text, Markdown nebo fotka.
 * `proxy.ts` na `/api` nesahá, takže přihlášení a shodný `Origin` jsou tady.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const optId = (v: FormDataEntryValue | null) => (typeof v === 'string' && UUID.test(v) ? v : null)

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')

  const body = await readFormDataLimited(req, IMPORT_MAX_BYTES + 64 * 1024)
  if (!body.ok) return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'Soubor je větší než 4 MB.' : 'Nepodařilo se přečíst formulář.')

  const files = body.form.getAll('file').filter((f): f is File => typeof f !== 'string')
  if (files.length !== 1) return chatFail(400, 'Pošlete jeden soubor.')
  const file = files[0]

  const result = await importContract({
    bytes: new Uint8Array(await file.arrayBuffer()),
    filename: file.name.slice(0, 200),
    alreadySigned: body.form.get('podepsana') !== '0',
    contactId: optId(body.form.get('kontakt')),
    projectId: optId(body.form.get('zakazka')),
  })
  if (!result.ok) return chatFail(400, result.error)
  if (body.form.get('podepsana') !== '0') {
    const imported = result.id
    after(async () => {
      await syncDeadlineObligations(imported).catch(() => {})
      await suggestObligations(imported).catch(() => null)
    })
  }
  revalidatePath('/dashboard/smlouvy')
  return NextResponse.json({ success: true, id: result.id, read: result.read, note: result.note })
}
