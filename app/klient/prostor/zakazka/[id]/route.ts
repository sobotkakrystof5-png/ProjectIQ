import { NextResponse, type NextRequest } from 'next/server'
import { getPortalContext, otherSpaceOfProject, rememberPortalSpace } from '@/lib/portal/context'
import { PORTAL_HOME_PATH, PORTAL_SIGN_IN_PATH, safePortalNext } from '@/lib/portal/paths'

// Odkaz na zakázku z jiné firmy, než je zrovna vybraná (Z2): typicky odkaz
// z e-mailu člověka, který je ve dvou prostorech. Prostor se neurčuje z URL,
// ale podle toho, ve kterém z vlastních prostorů zakázka je (dotaz pod RLS
// každého z nich). Když v žádném není, vede to na přehled.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await getPortalContext()
  const base = req.nextUrl.clone()
  base.search = ''
  if (!ctx) {
    base.pathname = PORTAL_SIGN_IN_PATH
    return NextResponse.redirect(base)
  }
  const clientId = await otherSpaceOfProject(id).catch(() => null)
  if (!clientId) {
    base.pathname = PORTAL_HOME_PATH
    return NextResponse.redirect(base)
  }
  await rememberPortalSpace(clientId)
  const next = safePortalNext(req.nextUrl.searchParams.get('next'))
  return NextResponse.redirect(new URL(next === PORTAL_HOME_PATH ? `/klient/projekt/${id}` : next, base))
}
