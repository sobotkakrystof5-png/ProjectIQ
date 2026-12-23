import { NextResponse, type NextRequest } from 'next/server'
import { getTeamContext } from '@/lib/team/context'
import { isMissingChat, teamChatStamp } from '@/lib/team/chat'

// Živé obnovení chatu v prostoru Tým (R-214, TM03): otevřená stránka se sem
// ptá každých 10 s s If-None-Match. Beze změny 304 bez těla, se změnou nový
// ETag a prohlížeč si stránku načte znovu. Nic nezapisuje.

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest): Promise<NextResponse> {
  const ctx = await getTeamContext()
  if (!ctx) return new NextResponse(null, { status: 401 })
  try {
    const etag = await teamChatStamp(ctx.memberId)
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' }
    if (req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers })
    return new NextResponse(null, { status: 200, headers })
  } catch (err) {
    if (!isMissingChat(err)) console.error('[tym] otisk chatu selhal:', err instanceof Error ? err.name : 'unknown')
    return new NextResponse(null, { status: 503 })
  }
}
