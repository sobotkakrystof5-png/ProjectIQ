import { NextResponse } from 'next/server'
import { linkTarget } from '@/lib/admin/mailing/model'
import { findMessage, recordClick } from '@/lib/admin/mailing/store'
import { publicToken } from '@/lib/public-token'

// Měřený odkaz z e-mailové vlny (R-216). Cíl se čte z textu vlny v databázi,
// nikdy z požadavku, takže odkaz nejde zneužít k přesměrování jinam.

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ token: string; n: string }> }
const HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }

async function target(props: Props): Promise<{ id: string; url: string } | null> {
  const params = await props.params
  const token = publicToken(params.token)
  if (!token || !/^\d{1,2}$/.test(params.n)) return null
  const message = await findMessage(token)
  const url = message && linkTarget(message.body, message, Number(params.n))
  return message && url ? { id: message.id, url } : null
}

export async function GET(_req: Request, props: Props) {
  try {
    const found = await target(props)
    if (!found) return new NextResponse('Tenhle odkaz už neplatí.', { status: 404, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } })
    // Měření nesmí člověka zdržet ani zastavit.
    await recordClick(found.id).catch((err) => console.error('[mailing] kliknutí se nezapsalo:', err instanceof Error ? err.name : 'unknown'))
    return NextResponse.redirect(found.url, { status: 302, headers: HEADERS })
  } catch (err) {
    console.error('[mailing] odkaz selhal:', err instanceof Error ? err.name : 'unknown')
    return new NextResponse(null, { status: 503, headers: HEADERS })
  }
}

/** Kontrola odkazu poštovním serverem, ne člověk: bez zápisu. */
export async function HEAD(_req: Request, props: Props) {
  const found = await target(props).catch(() => null)
  return found ? NextResponse.redirect(found.url, { status: 302, headers: HEADERS }) : new NextResponse(null, { status: 404, headers: HEADERS })
}
