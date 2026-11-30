import { NextRequest, NextResponse } from 'next/server'
import { buildItemIcs, icsFileName } from '@/lib/client-calendar/ics'
import { getPortalContext } from '@/lib/portal/context'
import { loadClientCalendarItem } from '@/lib/portal/calendar'
import { feedAppUrl } from '@/lib/portal/calendar-feed'

/**
 * Jedna konzultace nebo událost jako soubor `.ics` pro přihlášeného klienta
 * („Přidat do mého kalendáře", KP22). `proxy.ts` na `/api/klient` nesahá,
 * takže kontrola přihlášení je tady jediná ochrana. Cizí nebo neexistující
 * záznam je vždy 404. Název souboru se skládá z názvu bez diakritiky a jiných
 * znaků než písmen a číslic, aby jím nešlo podvrhnout hlavičku.
 */

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const notFound = () => new NextResponse('Událost neexistuje.', { status: 404 })

export async function GET(_req: NextRequest, props: { params: Promise<{ typ: string; id: string }> }): Promise<NextResponse> {
  const { typ, id } = await props.params
  const ctx = await getPortalContext()
  if (!ctx) return new NextResponse('Přihlaste se prosím znovu.', { status: 401 })
  if (typ !== 'konzultace' && typ !== 'udalost') return notFound()

  const item = await loadClientCalendarItem(ctx.clientId, typ, id)
  if (!item) return notFound()

  return new NextResponse(buildItemIcs(item, { baseUrl: feedAppUrl() }), {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${icsFileName(item)}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
