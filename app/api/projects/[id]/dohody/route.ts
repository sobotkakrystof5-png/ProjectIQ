import { NextRequest, NextResponse } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { loadAdminProjectProcess } from '@/lib/admin/process'
import { loadClientContact } from '@/lib/admin/client-contact'
import { agreementsFilename, renderAgreementsPdf } from '@/lib/invoice-pdf/agreements'
import { getPragueTodayISO } from '@/lib/prague-time'
import { isAgreement } from '@/lib/process/model'

/**
 * PDF „Co jsme si domluvili" v adminu (KP19, D-K25) — tentýž dokument, jaký si
 * stáhne klient. `proxy.ts` hlídá jen `/dashboard`, takže přihlášení tady je
 * jediná ochrana. Nic nezapisuje, proto GET.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  const session = await getAdminSession()
  if (!session) return new NextResponse('Neautorizovaný přístup', { status: 401 })
  if (!UUID.test(id)) return new NextResponse('Zakázka nenalezena', { status: 404 })

  const process = await loadAdminProjectProcess(id)
  if (!process.items.some(isAgreement)) return new NextResponse('U téhle zakázky zatím nic potvrzeného není.', { status: 404 })
  const [head] = await adminDb<{ project_name: string; client_name: string }>`
    SELECT pp.name AS project_name, c.name AS client_name
    FROM portal.projects pp JOIN portal.clients c ON c.id = pp.client_id WHERE pp.id = ${id}
  `
  if (!head) return new NextResponse('Zakázka nenalezena', { status: 404 })
  const contact = await loadClientContact().catch(() => null)

  try {
    const pdf = await renderAgreementsPdf({
      projectName: head.project_name,
      clientName: head.client_name,
      studioName: contact?.name ?? 'Kryštof Sobotka',
      generatedOn: getPragueTodayISO(),
      items: process.items,
    })
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(agreementsFilename(head.project_name))}`,
        'Content-Length': String(pdf.byteLength),
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    console.error('[proces] PDF dohod se nepodařilo vyrobit.', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
    return new NextResponse('PDF se nepovedlo připravit. Zkuste to prosím znovu.', { status: 503 })
  }
}
