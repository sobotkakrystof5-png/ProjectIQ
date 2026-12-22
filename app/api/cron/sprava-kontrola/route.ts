import { NextRequest, NextResponse } from 'next/server'
import { verifyBearerApiKey, verifyCronSecret } from '@/lib/api-auth'
import { runSiteChecks } from '@/lib/admin/sites/monitor'

// Hlídání webů ve správě (R-211, SW02). Volá ho **každých 15 minut úloha pg_cron
// `zakaziq-sprava-kontrola` v Supabase** (pg_net, klíč ve Vault jako
// `zakaziq_site_checks_secret`), protože Vercel Hobby pustí vlastní cron jen jednou
// denně (R-006). Vlastní klíč `SITE_CHECKS_SECRET`: kdyby unikl, umí jen spustit
// kontrolu webů, nic z toho, co hlídá `CRON_SECRET`. `CRON_SECRET` projde taky.
// Registrace úlohy až v SW05 se souhlasem (postup v docs/admin/AGENTS-ADMIN.md).

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function authorized(req: NextRequest): boolean {
  return verifyBearerApiKey(req, 'SITE_CHECKS_SECRET') || verifyCronSecret(req)
}

async function run(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    // Nové weby se po 45 s nezačínají (kontrola trvá nejvýš 10 s), zbytek vezme další běh.
    const summary = await runSiteChecks({ limit: 40, budgetMs: 45_000 })
    return NextResponse.json({ success: true, ready: summary !== null, ...(summary ?? {}) })
  } catch (err) {
    console.error('[cron] sprava-kontrola selhala', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ success: false, error: 'Check failed' }, { status: 500 })
  }
}

export const GET = run
export const POST = run
