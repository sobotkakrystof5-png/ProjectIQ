import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { chatFail, sameOrigin } from '@/lib/chat/http'
import { MAX_PDF_BYTES } from '@/lib/invoice-constants'
import { readFormDataLimited } from '@/lib/security/request-body'
import { createInvoice, updateInvoice } from '@/app/dashboard/finance/invoice-actions'

/**
 * Uložení faktury do archivu i s PDF (Z4, F5, audit #28). Dřív to byla server
 * action a kvůli PDF měly všechny server actions — i veřejné — strop těla 5 MB.
 * Teď mají 1 MB a PDF do 4 MB chodí sem. `proxy.ts` na `/api` nesahá, takže
 * přihlášení a shodný `Origin` jsou tady jediná ochrana.
 */

export const runtime = 'nodejs'

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return chatFail(401, 'Přihlaste se prosím znovu.')
  if (!sameOrigin(req)) return chatFail(403, 'Neplatný požadavek.')

  const body = await readFormDataLimited(req, MAX_PDF_BYTES + 256 * 1024)
  if (!body.ok) {
    return chatFail(body.reason === 'too-large' ? 413 : 400, body.reason === 'too-large' ? 'PDF je příliš velké. Největší může mít 4 MB.' : 'Nepodařilo se přečíst formulář.')
  }
  const rawId = body.form.get('id')
  const id = rawId === null || rawId === '' ? null : z.string().uuid().safeParse(rawId)
  if (id && !id.success) return chatFail(404, 'Faktura nenalezena.')

  const result = id ? await updateInvoice(id.data, body.form) : await createInvoice(body.form)
  if (result.error) return chatFail(400, result.error)
  return NextResponse.json({ success: true, id: 'id' in result ? result.id : id?.data })
}
