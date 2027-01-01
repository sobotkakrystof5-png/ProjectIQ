import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAdminSession } from '@/lib/auth'
import { getClientIp } from '@/lib/api-auth'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { MAX_OVERDUE_LEVEL } from '@/lib/admin/invoice-reminders/overdue'
import { sendOverdueReminder } from '@/lib/admin/invoice-reminders/overdue-store'

/**
 * Upomínka k faktuře po splatnosti s PDF v příloze (R-223).
 *
 * Posílá se jen na kliknutí z detailu faktury. Route handler ze stejného
 * důvodu jako `/email`: PDF vyrábí Chromium. Stejná ochrana — přihlášení,
 * shodný `Origin` a společný strop na odeslané faktury.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const bodySchema = z.object({
  to: z.string().trim().max(254, 'Zkontrolujte e-mailovou adresu.').email('Zkontrolujte e-mailovou adresu.'),
  subject: z
    .string()
    .trim()
    .min(1, 'Doplňte předmět e-mailu.')
    .max(200, 'Předmět může mít nejvýš 200 znaků.')
    // Předmět je hlavička e-mailu, odřádkování do ní nepatří.
    .transform((value) => value.replace(/\s+/g, ' ')),
  text: z.string().trim().min(1, 'Doplňte text e-mailu.').max(4000, 'Text může mít nejvýš 4 000 znaků.'),
  /** Kolikátá upomínka to je — pojistka proti dvojkliku a staré stránce. */
  level: z.number().int().min(1).max(MAX_OVERDUE_LEVEL),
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
  if (!UUID.test(params.id)) return NextResponse.json({ error: 'Faktura nenalezena' }, { status: 404 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Neplatný požadavek' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Neplatný požadavek' }, { status: 400 })
  }

  const ip = getClientIp(req)
  if (await isApiRateLimited('invoice-email', ip, 10, 10)) {
    return NextResponse.json({ error: 'Moc pokusů po sobě. Zkuste to prosím za chvíli.' }, { status: 429 })
  }
  await recordApiRequest('invoice-email', ip)

  const result = await sendOverdueReminder(params.id, parsed.data)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ ok: true })
}
