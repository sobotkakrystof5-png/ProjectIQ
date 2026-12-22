import { NextResponse, type NextRequest } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { costExportYears, exportCsv, exportZipPart, loadCostsExport, summarizeExport } from '@/lib/admin/cost-docs/export'
import { parseExportYear } from '@/lib/admin/cost-docs/export-model'
import { getPragueTodayISO } from '@/lib/prague-time'

/**
 * Export nákladů za rok (R-202, NA02). Jen přihlášený admin, jen čtení.
 *   ?co=prehled[&rok=2026]      JSON pro dialog (roky, počty, části ZIP)
 *   ?co=csv&rok=2026            přehled výdajů v CSV
 *   ?co=doklady&rok=2026&cast=1 jedna část ZIP s doklady (do 4 MB, strop Vercelu 4,5 MB)
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }

function fail(status: number, error: string): NextResponse {
  return NextResponse.json({ success: false, error }, { status, headers: NO_STORE })
}

function download(body: Uint8Array | string, mime: string, filename: string): NextResponse {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      ...NO_STORE,
      'Content-Type': mime,
      'Content-Length': String(bytes.length),
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!(await getAdminSession())) return fail(401, 'Přihlaste se prosím znovu.')

  const params = req.nextUrl.searchParams
  const what = params.get('co') ?? 'prehled'
  const currentYear = Number(getPragueTodayISO().slice(0, 4))
  const asked = parseExportYear(params.get('rok'), currentYear)
  if (params.get('rok') && !asked) return fail(400, 'Neplatný rok.')

  if (what === 'prehled') {
    const years = await costExportYears()
    const year = asked ?? years[0] ?? currentYear
    const data = await loadCostsExport(year)
    return NextResponse.json({ success: true, ...summarizeExport(data, years) }, { headers: NO_STORE })
  }

  if (!asked) return fail(400, 'Vyberte rok.')
  const data = await loadCostsExport(asked)
  if (!data.ready) return fail(503, 'Půjde po nasazení databázové změny (migrace 179).')

  if (what === 'csv') return download(exportCsv(data), 'text/csv; charset=utf-8', `naklady-${asked}.csv`)

  if (what === 'doklady') {
    const index = Number(params.get('cast') ?? '1')
    if (!Number.isInteger(index) || index < 1) return fail(400, 'Neplatná část.')
    const zip = await exportZipPart(data, index)
    if (!zip) return fail(404, 'Tahle část neexistuje.')
    const suffix = data.parts.length > 1 ? `-cast-${index}-z-${data.parts.length}` : ''
    return download(zip, 'application/zip', `doklady-${asked}${suffix}.zip`)
  }

  return fail(400, 'Neznámý druh exportu.')
}
