import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getTeamContext } from '@/lib/team/context'
import { completeTeamAuth } from '@/lib/team/google'
import { TEAM_PROFILE_PATH, TEAM_SIGN_IN_PATH } from '@/lib/team/paths'

/**
 * Návrat z přihlášení Googlu pro člověka z týmu (R-214, TM08). Kód se vymění
 * jen se shodným `state` z cookie a přihlášeným člověkem; token se uloží
 * k němu (team.save_google), nikdy k jinému. Výsledek ukáže Profil.
 */
const COOKIE = 'tg_oauth'

function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const origin = req.nextUrl.origin
  const back = (result: string) => {
    const url = new URL(TEAM_PROFILE_PATH, origin)
    url.searchParams.set('google', result)
    const res = NextResponse.redirect(url)
    res.cookies.set(COOKIE, '', { path: '/api/tym/google', maxAge: 0 })
    return res
  }

  const ctx = await getTeamContext()
  if (!ctx) return NextResponse.redirect(new URL(TEAM_SIGN_IN_PATH, origin))

  const params = req.nextUrl.searchParams
  if (params.get('error')) return back('zamitnuto')
  const code = params.get('code') ?? ''
  const state = params.get('state') ?? ''
  const [cookieState, verifier] = (req.cookies.get(COOKIE)?.value ?? '').split('.')
  if (!code || code.length > 2048 || !state || !cookieState || !verifier || !same(state, cookieState)) return back('neplatne')

  try {
    await completeTeamAuth(ctx.memberId, code, verifier, origin)
    return back('propojeno')
  } catch (err) {
    console.error('[tym/google] propojení selhalo:', err instanceof Error ? err.message.slice(0, 200) : 'unknown')
    return back('chyba')
  }
}
