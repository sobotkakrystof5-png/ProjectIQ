import { NextRequest, NextResponse } from 'next/server'
import { getClientIp } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { buildCalendarFeed } from '@/lib/client-calendar/ics'
import { portalSystem } from '@/lib/portal/db'
import { loadClientOverview } from '@/lib/portal/overview'
import { loadClientCalendar } from '@/lib/portal/calendar'
import { feedAppUrl, hashFeedToken, isFeedConfigured, parseFeedToken } from '@/lib/portal/calendar-feed'

// Odběr kalendáře klienta (KP22, R-162, návrh N3). Kalendářová aplikace nemá
// přihlášení do prostoru, jen tajný odkaz `…/<token>.ics`. Token se ověří
// otiskem (HMAC) v databázi; zneplatněný, neznámý nebo špatně tvarovaný odkaz
// je vždy stejné 404 — neprozrazuje se, jestli někdy existoval. V kalendáři je
// jen to, co klient vidí v prostoru (konzultace, jeho termíny a události
// označené „Vidí klient"), nikdy interní popis, kontakty ani ceny.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 30

const ENDPOINT = 'klient_kalendar_cteni'
// Kalendářové aplikace se ptají jednou za několik hodin; sdílená síť (kancelář)
// jich může mít víc, proto štědřejší limit. Hlavní ochrana je 256 bitů tokenu.
const WINDOW_MINUTES = 60
const MAX_PER_WINDOW = 120

const noStore = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }
const notFound = () => new NextResponse('Kalendář neexistuje.', { status: 404, headers: noStore })

export async function GET(req: NextRequest, props: { params: Promise<{ token: string }> }): Promise<NextResponse> {
  const token = parseFeedToken((await props.params).token)
  if (!token || !isFeedConfigured()) return notFound()

  const ip = getClientIp(req)
  if (await isApiRateLimited(ENDPOINT, ip, WINDOW_MINUTES, MAX_PER_WINDOW)) {
    return new NextResponse('Zkuste to prosím za chvíli.', { status: 429, headers: { ...noStore, 'Retry-After': '600' } })
  }
  await recordApiRequest(ENDPOINT, ip)

  let owner: { client_id: string; member_id: string; client_name: string } | undefined
  try {
    const rows = await portalSystem<{ client_id: string; member_id: string; client_name: string }>`
      SELECT * FROM portal.calendar_feed_lookup(${hashFeedToken(token)})`
    owner = rows[0]
  } catch (err) {
    // Bez migrace 153 funkce není: odběr prostě neexistuje.
    console.error('[klient-kalendar] vyhledání odkazu selhalo:', err instanceof Error ? err.name : 'unknown')
    return notFound()
  }
  if (!owner) return notFound()

  const overview = await loadClientOverview(owner.client_id, owner.member_id, [])
  const calendar = await loadClientCalendar(owner.client_id, owner.member_id, overview)
  const ics = buildCalendarFeed(`ZakazIQ · ${owner.client_name}`, calendar.items, {
    baseUrl: feedAppUrl(),
    showProject: overview.projects.length > 1,
  })
  return new NextResponse(ics, {
    status: 200,
    headers: {
      ...noStore,
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="zakaziq-kalendar.ics"',
    },
  })
}
