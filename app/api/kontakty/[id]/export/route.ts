import { NextRequest, NextResponse } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { exportContactData } from '@/lib/admin/contact-gdpr'

/**
 * Stažení všech údajů kontaktu jako JSON (GDPR čl. 15 a 20, plán Z3).
 * `proxy.ts` na `/api` nesahá, takže kontrola přihlášení tady je jediná ochrana.
 * Jen čte; obsah nikdy necachovat.
 */
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await ctx.params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const data = await exportContactData(id)
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const day = data.exportedAt.slice(0, 10)
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="udaje-kontaktu-${day}.json"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
