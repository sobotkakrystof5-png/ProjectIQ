import { NextRequest, NextResponse } from 'next/server'
import { verifyCronSecret } from '@/lib/api-auth'
import { sendDueInvoiceReminders } from '@/lib/admin/invoice-reminders/send'

// Připomínky splatnosti faktur den předem (R-194). Denní cron Vercelu
// (`vercel.json`, 7:00 UTC, tedy dopoledne v Praze). Vlastní route, ne
// součást `send-reminders`: jen sem `next.config.mjs` stopuje Chromium na PDF
// faktury, a minutový spouštěč schůzek se tím nezatíží.
//
// Klientům odchází e-mail jen u nezaplacené, odeslané faktury se splatností
// zítra (po výpadku ještě dnes), nejvýš jednou na splatnost.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function run(req: NextRequest) {
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const result = await sendDueInvoiceReminders({ limit: 8, budgetMs: 45_000 })
    return NextResponse.json({ success: true, ...result })
  } catch (e) {
    console.error('cron.invoice-reminders: běh selhal', { error: e instanceof Error ? e.message : 'unknown' })
    return NextResponse.json({ success: false, error: 'Invoice reminders failed' }, { status: 500 })
  }
}

export const GET = run
export const POST = run
