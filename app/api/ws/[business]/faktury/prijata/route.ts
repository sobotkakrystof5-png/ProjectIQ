import { NextResponse, type NextRequest } from 'next/server'
import { readFormDataLimited } from '@/lib/security/request-body'
import { MAX_PDF_BYTES } from '@/lib/ws/money/pdf'
import { extractInvoiceAction, importInvoiceAction } from '@/app/w/[business]/faktury/actions'

/**
 * Přijatá faktura s PDF do Workspace — uložení (`?akce=ulozit`) a přepis
 * z PDF (`?akce=prepsat`). Z4, F5: server actions mají strop těla 1 MB,
 * PDF až 4 MB. Kontrolu účtu, byznysu, práva zápisu i limitu přepisu dělají
 * tytéž funkce jako dřív (`requireWorkspace`, `requireBusiness`).
 */

export const runtime = 'nodejs'
export const maxDuration = 60

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return new URL(origin).origin === new URL(req.url).origin
  } catch {
    return false
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ business: string }> }): Promise<NextResponse> {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, error: 'Neplatný požadavek.' }, { status: 403 })
  const { business } = await props.params
  const action = req.nextUrl.searchParams.get('akce')
  if (action !== 'ulozit' && action !== 'prepsat') {
    return NextResponse.json({ ok: false, error: 'Neplatný požadavek.' }, { status: 400 })
  }
  const body = await readFormDataLimited(req, MAX_PDF_BYTES + 256 * 1024)
  if (!body.ok) {
    const big = body.reason === 'too-large'
    return NextResponse.json({ ok: false, error: big ? 'Vyberte PDF do 4 MB.' : 'Formulář se nepodařilo přečíst.' }, { status: big ? 413 : 400 })
  }
  // Byznys z adresy musí sedět s formulářem — účet a byznys pak ověří akce.
  if (body.form.get('slug') !== business) {
    return NextResponse.json({ ok: false, error: 'Zkontrolujte vybraný byznys.' }, { status: 400 })
  }
  const result = action === 'ulozit' ? await importInvoiceAction(body.form) : await extractInvoiceAction(body.form)
  return NextResponse.json(result)
}
