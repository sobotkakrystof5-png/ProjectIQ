import { NextResponse, type NextRequest } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { teamActivityStamp } from '@/lib/admin/team/activity'

// Živé obnovení přehledu týmu pro Kryštofa (R-214, TM06): otevřená stránka
// Co se děje se ptá každých 5 s s If-None-Match. Beze změny 304, se změnou
// nový ETag a stránka si načte nová data. Jen přihlášený admin, nic nezapisuje.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return new NextResponse(null, { status: 401 })
  try {
    const etag = await teamActivityStamp()
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' }
    if (req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers })
    return new NextResponse(null, { status: 200, headers })
  } catch (err) {
    console.error('[tým] otisk přehledu selhal:', err instanceof Error ? err.name : 'unknown')
    return new NextResponse(null, { status: 503 })
  }
}
