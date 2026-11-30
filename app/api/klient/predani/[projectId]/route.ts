import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { handoverSchema } from '@/lib/admin/handover-schema'
import { renderHandoverPdf } from '@/lib/invoice-pdf/handover'
import { getPortalContext } from '@/lib/portal/context'
import { portalDb } from '@/lib/portal/db'

// Předávací dokument v klientském prostoru (KP24, R-162, N8). Jen vystavený
// (Kryštof ho stáhl v adminu), jen člen klienta, kterému zakázka patří — obsah
// vydá `portal.handover_for_member`. Přístupy v dokumentu jsou adresy, kde je
// klient najde, nikdy hesla (AD16). Čtení nic nezapisuje, proto GET.

export const runtime = 'nodejs'
export const maxDuration = 60

const WINDOW_MINUTES = 10
const MAX_REQUESTS = 20

const pragueDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))

export async function GET(_req: NextRequest, props: { params: Promise<{ projectId: string }> }): Promise<NextResponse> {
  const { projectId } = await props.params
  if (!z.string().uuid().safeParse(projectId).success) return new NextResponse(null, { status: 404 })
  const ctx = await getPortalContext()
  if (!ctx) return new NextResponse(null, { status: 401 })

  const endpoint = `klient-predani:${ctx.memberId}`
  if (await isApiRateLimited(endpoint, 'member', WINDOW_MINUTES, MAX_REQUESTS)) return new NextResponse(null, { status: 429 })
  await recordApiRequest(endpoint, 'member')

  let row: Record<string, unknown> | undefined
  try {
    const rows = await portalDb({ clientId: ctx.clientId })<Record<string, unknown>>`
      SELECT handover, title, client_name, issuer_name, issued_at FROM portal.handover_for_member(${projectId}, ${ctx.memberId})
    `
    row = rows[0]
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === 'P0002' || code === 'P0003' || code === '42883') return new NextResponse(null, { status: 404 })
    throw err
  }
  if (!row) return new NextResponse(null, { status: 404 })
  const doc = handoverSchema.safeParse(row.handover)
  if (!doc.success) return new NextResponse(null, { status: 404 })

  const issuedOn = pragueDay(String(row.issued_at))
  try {
    const pdf = await renderHandoverPdf(
      {
        projectTitle: String(row.title),
        clientName: String(row.client_name),
        issuerName: String(row.issuer_name),
        issuedOn,
        summary: doc.data.summary,
        items: doc.data.items,
        access: doc.data.access,
        maintenance: doc.data.maintenance,
        note: doc.data.note,
      },
      { name: String(row.issuer_name), logo: null },
    )
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="predani.pdf"; filename*=UTF-8''${encodeURIComponent(`predavaci-dokument-${issuedOn}.pdf`)}`,
        'Content-Length': String(pdf.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    console.error('[předání klient] PDF se nepodařilo vyrobit:', err instanceof Error ? err.name : 'unknown')
    return new NextResponse('Dokument se teď nepodařilo připravit. Zkuste to prosím za chvíli.', { status: 503 })
  }
}
