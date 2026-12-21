import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/auth'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { readFormDataLimited } from '@/lib/security/request-body'
import { attachClientSigned } from '@/lib/admin/contracts/import'
import { IMPORT_MAX_BYTES } from '@/lib/admin/contracts/import-model'

/** Kopie smlouvy podepsaná klientem (R-205, D-SM7): PDF nebo fotka k podepsané smlouvě. */

export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')
  const { id } = await props.params
  if (!UUID.test(id)) return chatFail(404, 'Smlouva nenalezena.')

  const body = await readFormDataLimited(req, IMPORT_MAX_BYTES + 64 * 1024)
  if (!body.ok) return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'Soubor je větší než 4 MB.' : 'Nepodařilo se přečíst formulář.')
  const files = body.form.getAll('file').filter((f): f is File => typeof f !== 'string')
  if (files.length !== 1) return chatFail(400, 'Pošlete jeden soubor.')

  const res = await attachClientSigned(id, new Uint8Array(await files[0].arrayBuffer()), files[0].name.slice(0, 200))
  if (!res.ok) return chatFail(400, res.error)
  revalidatePath(`/dashboard/smlouvy/${id}`)
  return NextResponse.json({ success: true, fileId: res.fileId })
}
