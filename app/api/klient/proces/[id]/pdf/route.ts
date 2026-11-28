import { NextRequest, NextResponse } from 'next/server'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { getPortalContext } from '@/lib/portal/context'
import { loadClientProject } from '@/lib/portal/projects'
import { loadProjectWorkItems } from '@/lib/portal/process'
import { loadStudio } from '@/lib/portal/studio'
import { agreementsFilename, renderAgreementsPdf } from '@/lib/invoice-pdf/agreements'
import { getPragueTodayISO } from '@/lib/prague-time'
import { isAgreement } from '@/lib/process/model'

/**
 * PDF „Co jsme si domluvili" pro přihlášeného klienta (KP19, D-K25).
 * `proxy.ts` na `/api/klient` nesahá, takže kontrola přihlášení tady je jediná
 * ochrana. Cizí nebo neexistující zakázka je 404. Nic nezapisuje, proto GET;
 * Chromium stojí čas běhu, takže limit na člena.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ENDPOINT = 'klient_dohody_pdf'

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await props.params
  const ctx = await getPortalContext()
  if (!ctx) return new NextResponse('Přihlaste se prosím znovu.', { status: 401 })
  if (!UUID.test(id)) return new NextResponse('Zakázka nenalezena.', { status: 404 })

  const project = await loadClientProject(ctx.clientId, id)
  if (!project) return new NextResponse('Zakázka nenalezena.', { status: 404 })
  const items = await loadProjectWorkItems(ctx.clientId, id)
  if (!items.some(isAgreement)) return new NextResponse('U téhle zakázky zatím nic potvrzeného není.', { status: 404 })

  const memberEndpoint = `${ENDPOINT}:${ctx.memberId}`
  if (await isApiRateLimited(memberEndpoint, 'member', 10, 20)) {
    return new NextResponse('PDF je teď moc najednou. Zkuste to prosím za pár minut.', { status: 429 })
  }
  await recordApiRequest(memberEndpoint, 'member')

  const studio = await loadStudio(ctx.clientId).catch(() => null)
  try {
    const pdf = await renderAgreementsPdf({
      projectName: project.project.name,
      clientName: ctx.clientName,
      studioName: studio?.name ?? 'Kryštof Sobotka',
      generatedOn: getPragueTodayISO(),
      items,
    })
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(agreementsFilename(project.project.name))}`,
        'Content-Length': String(pdf.byteLength),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (err) {
    console.error('[proces] PDF dohod se nepodařilo vyrobit.', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
    return new NextResponse('PDF se nepovedlo připravit. Zkuste to prosím znovu.', { status: 503 })
  }
}
