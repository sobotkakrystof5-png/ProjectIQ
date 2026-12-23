import { NextResponse, type NextRequest } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { safeTeamNext, TEAM_FORGOT_PATH } from '@/lib/team/paths'

// Odkaz z e-mailu Supabase (změna hesla) pro tým (R-214). Vymění jednorázový
// kód za session a pošle dál, jen v rámci /tym.

export const dynamic = 'force-dynamic'

const OTP_TYPES: ReadonlySet<string> = new Set(['recovery', 'email'])

export async function GET(req: NextRequest): Promise<NextResponse> {
  const url = req.nextUrl
  const next = safeTeamNext(url.searchParams.get('next'))
  const code = url.searchParams.get('code')
  const tokenHash = url.searchParams.get('token_hash')
  const type = url.searchParams.get('type')

  const supabase = await createSupabaseServerClient()
  let ok = false
  if (code && code.length <= 200) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error
  } else if (tokenHash && tokenHash.length <= 200 && type && OTP_TYPES.has(type)) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as EmailOtpType })).error
  }

  return NextResponse.redirect(new URL(ok ? next : TEAM_FORGOT_PATH, url.origin))
}
