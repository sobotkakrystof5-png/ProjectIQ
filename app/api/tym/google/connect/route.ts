import { NextRequest, NextResponse } from 'next/server'
import { googleConfigured } from '@/lib/admin/google/oauth'
import { getTeamContext } from '@/lib/team/context'
import { newTeamAuthRequest } from '@/lib/team/google'
import { TEAM_PROFILE_PATH, TEAM_SIGN_IN_PATH } from '@/lib/team/paths'

/**
 * Začátek propojení Google účtu člověka z týmu (R-214, TM08). Jako u Kryštofa
 * (`/api/google/connect`): `state` a PKCE ověřovač v HttpOnly cookie omezené
 * na `/api/tym/google` a deset minut. Proxy přihlášení nehlídá, proto tady.
 */
const COOKIE = 'tg_oauth'

export async function GET(req: NextRequest): Promise<NextResponse> {
  const profil = new URL(TEAM_PROFILE_PATH, req.nextUrl.origin)
  if (!(await getTeamContext())) return NextResponse.redirect(new URL(TEAM_SIGN_IN_PATH, req.nextUrl.origin))
  if (!googleConfigured()) {
    profil.searchParams.set('google', 'chybi-nastaveni')
    return NextResponse.redirect(profil)
  }
  const { url, state, verifier } = newTeamAuthRequest(req.nextUrl.origin)
  const res = NextResponse.redirect(url)
  res.cookies.set(COOKIE, `${state}.${verifier}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV !== 'development',
    sameSite: 'lax',
    path: '/api/tym/google',
    maxAge: 600,
  })
  return res
}
