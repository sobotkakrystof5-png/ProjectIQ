import { NextResponse, type NextRequest } from 'next/server'
import { recordCspViolations } from '@/lib/admin/csp-reports'
import { clientIpFromHeaders, ipRateKey } from '@/lib/security/client-ip'
import { CSP_REPORT_MAX_BODY, parseCspReports } from '@/lib/security/csp-report'
import { createMemoryLimiter } from '@/lib/security/memory-limiter'
import { readJsonLimited } from '@/lib/security/request-body'
import { errorSummary } from '@/lib/security/log-safe'

// Hlášení porušení CSP z prohlížečů (SP04). Přijímá `report-uri`
// (`application/csp-report`) i `report-to` (`application/reports+json`).
// Veřejné: prohlížeč neposílá žádný klíč. Proto tělo do 16 kB, limit na IP
// v paměti (IP se jen počítá, nikam neukládá), před tím brána v `proxy.ts`
// (cesta je pod /api/public), a do DB jde jen agregát (lib/admin/csp-reports.ts).
// Odpověď je vždy bez obsahu — útočník se nedozví, co se uložilo.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const limiter = createMemoryLimiter({ max: 30, windowMs: 60_000 })

const empty = (status: number) => new NextResponse(null, { status })

export async function POST(req: NextRequest) {
  const ip = clientIpFromHeaders(req.headers)
  if (limiter.hit(ipRateKey(ip)).limited) return empty(429)

  const body = await readJsonLimited(req, CSP_REPORT_MAX_BODY)
  if (!body.ok) return empty(body.reason === 'too-large' ? 413 : 400)

  // Neznámý tvar nebo jen hlášení z rozšíření prohlížeče: nic k uložení, ale prohlížeči je to jedno.
  const violations = parseCspReports(body.value)
  if (violations.length === 0) return empty(204)

  try {
    await recordCspViolations(violations)
  } catch (err) {
    // Chybějící tabulka (migrace 148) ani výpadek DB nesmí prohlížeč zasypat chybami.
    console.error('csp.report', errorSummary(err))
  }
  return empty(204)
}

export function GET() {
  return NextResponse.json({ success: false, error: 'Method not allowed' }, { status: 405 })
}
