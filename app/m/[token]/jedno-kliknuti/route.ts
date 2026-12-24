import { after, NextResponse } from 'next/server'
import { unsubscribeByToken } from '@/lib/admin/mailing/store'
import { pushSoon } from '@/lib/admin/newsletter/sync'
import { publicToken } from '@/lib/public-token'

// Odhlášení jedním klikem (RFC 8058): Gmail a Apple Mail pošlou POST bez cookies.
// Oprávnění dává náhodný token zprávy. Otevření v prohlížeči jen přejde na stránku.

export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ token: string }> }

export async function POST(_req: Request, props: Props) {
  const token = publicToken((await props.params).token)
  if (!token) return new NextResponse(null, { status: 404 })
  try {
    const ok = await unsubscribeByToken(token)
    // Odhlášení platí i pro newsletter, ať to hned ví i Ecomail (R-217).
    if (ok) after(pushSoon)
    return new NextResponse(null, { status: ok ? 200 : 404 })
  } catch (err) {
    console.error('[mailing] odhlášení selhalo:', err instanceof Error ? err.name : 'unknown')
    return new NextResponse(null, { status: 503 })
  }
}

export async function GET(req: Request, props: Props) {
  const token = publicToken((await props.params).token)
  if (!token) return new NextResponse(null, { status: 404 })
  return NextResponse.redirect(new URL(`/m/${token}/odhlasit`, req.url))
}
