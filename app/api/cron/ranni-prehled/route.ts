import { NextRequest, NextResponse } from 'next/server'
import { verifyBearerApiKey, verifyCronSecret } from '@/lib/api-auth'
import { sendBriefingEmail } from '@/lib/email'
import { sendMorningBriefing } from '@/lib/admin/briefing/send'

// Ranní přehled Kryštofovi v 7:00 (R-190). Spouští ho úloha `pg_cron`
// `zakaziq-ranni-prehled` v Supabase (registrace v RP02,
// docs/admin/RANNI-PREHLED-PLAN.md oddíl 12), protože Vercel Hobby pustí vlastní
// cron jen jednou denně v 7:00 UTC, tedy v 8 nebo 9 h (R-006, R-137).
// Vlastní klíč `MORNING_BRIEF_SECRET`: kdyby unikl, umí jen poslat Kryštofovi
// jeho vlastní přehled, a to nejvýš jednou denně. `CRON_SECRET` projde taky.

export const dynamic = 'force-dynamic'
export const maxDuration = 30

function authorized(req: NextRequest): boolean {
  return verifyBearerApiKey(req, 'MORNING_BRIEF_SECRET') || verifyCronSecret(req)
}

async function run(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const result = await sendMorningBriefing(sendBriefingEmail)
    return NextResponse.json({ success: true, ...result })
  } catch (err) {
    console.error('[cron] ranni-prehled selhal', err instanceof Error ? err.message : String(err))
    return NextResponse.json({ success: false, error: 'Ranní přehled se nepodařilo poslat.' }, { status: 500 })
  }
}

export const GET = run
export const POST = run
