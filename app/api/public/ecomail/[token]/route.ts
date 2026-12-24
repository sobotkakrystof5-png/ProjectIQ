import { timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse, after } from 'next/server'
import { getClientIp } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { ecomailHookToken } from '@/lib/admin/newsletter/ecomail'
import { isNewsletterReady } from '@/lib/admin/newsletter/store'
import { noteHook, syncNewsletter } from '@/lib/admin/newsletter/sync'

// Oznámení z Ecomailu (R-217): někdo otevřel, klikl, odhlásil se. Ecomail je
// nepodepisuje, proto slouží jen jako zvonek. Tělo se schválně vůbec nečte: je
// v něm IP adresa a poloha čtenáře, které nechceme, a podvrhnout by ho mohl kdokoli.
// Data si ZakazIQ stáhne sám přes klíč (`syncNewsletter`, nejvýš jednou za minutu).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const ENDPOINT = 'ecomail_hook'

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }): Promise<NextResponse> {
  const expected = ecomailHookToken()
  if (!expected) return NextResponse.json({ success: false, error: 'Not configured' }, { status: 503 })
  const given = Buffer.from((await params).token)
  const wanted = Buffer.from(expected)
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    // Počítá se jen špatná adresa: Ecomail po velké rozesílce volá často a odmítnout ho nesmíme.
    const ip = getClientIp(req)
    if (await isApiRateLimited(ENDPOINT, ip, 1, 10)) return NextResponse.json({ success: false, error: 'Too many requests' }, { status: 429 })
    await recordApiRequest(ENDPOINT, ip)
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    if (await isNewsletterReady()) {
      await noteHook()
      after(() => syncNewsletter().catch((err) => console.error('[newsletter] synchronizace po oznámení selhala:', err instanceof Error ? err.name : 'chyba')))
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    // 500 = Ecomail to zkouší znovu až 8 hodin.
    console.error('[newsletter] oznámení z Ecomailu:', (err as { code?: string })?.code ?? 'unknown')
    return NextResponse.json({ success: false, error: 'Retry' }, { status: 500 })
  }
}
