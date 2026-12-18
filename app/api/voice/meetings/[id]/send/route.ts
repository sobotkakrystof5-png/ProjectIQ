import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { getClientIp } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { sendMeetingSummary } from '@/lib/admin/voice/meeting-send'

/**
 * Odeslání shrnutí schůzky klientovi e-mailem (ZakazIQ Voice, R-151).
 *
 * Route handler a ne server action, protože PDF příloha vzniká v Chromiu a ten
 * `next.config.mjs` stopuje jen k cestám, které ho potřebují. Přihlášení na
 * `/api` proxy nehlídá, proto je tady jediná ochrana spolu se shodným `Origin`.
 * Posílá se jen na kliknutí: text vidí Kryštof před odesláním v editoru, nebo
 * u schůzky jako hotové shrnutí (pak se pošle zpráva přesně z něj).
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Předmět a text vynechané = zpráva ze shrnutí („Poslat shrnutí klientovi" u schůzky, R-196).
const bodySchema = z.object({
  to: z.string().trim().max(254).email(),
  subject: z.string().trim().min(1).max(200).optional(),
  text: z.string().trim().min(1).max(8000).optional(),
  pdf: z.boolean(),
})

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return new URL(origin).origin === new URL(req.url).origin
  } catch {
    return false
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const params = await props.params
  const session = await getAdminSession()
  if (!session) return NextResponse.json({ error: 'Neautorizovaný přístup' }, { status: 401 })
  if (!sameOrigin(req)) return NextResponse.json({ error: 'Neplatný požadavek' }, { status: 403 })
  if (!UUID.test(params.id)) return NextResponse.json({ error: 'Schůzka nenalezena' }, { status: 404 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Neplatný požadavek' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Zkontrolujte e-mailovou adresu, předmět a text zprávy.' }, { status: 400 })
  }

  const ip = getClientIp(req)
  if (await isApiRateLimited('voice-meeting-email', ip, 10, 10)) {
    return NextResponse.json({ error: 'Moc pokusů po sobě. Zkuste to prosím za chvíli.' }, { status: 429 })
  }
  await recordApiRequest('voice-meeting-email', ip)

  try {
    const result = await sendMeetingSummary(params.id, parsed.data)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ ok: true })
  } catch (err) {
    if ((err as { code?: string })?.code === '42P01' || (err as { code?: string })?.code === '42703') {
      return NextResponse.json({ error: 'Databáze ještě nemá tabulky schůzek (migrace 139).' }, { status: 503 })
    }
    console.error('[Schůzky] Odeslání selhalo.', err instanceof Error ? err.name : 'unknown')
    return NextResponse.json({ error: 'Odeslání se nepovedlo. Zkuste to prosím znovu.' }, { status: 500 })
  }
}
