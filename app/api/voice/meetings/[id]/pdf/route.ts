import { NextRequest, NextResponse } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { loadMeeting } from '@/lib/admin/voice/meetings'
import { contentFromMeetingSummary, pdfFilename } from '@/lib/admin/voice/meeting-share'
import { meetingPdf } from '@/lib/admin/voice/meeting-send'
import { normalizeContent, type SummaryContent } from '@/lib/admin/client-summary/model'

/**
 * Shrnutí schůzky jako PDF ke stažení (ZakazIQ Voice, R-151). Vyrábí se při
 * otevření, neukládá se. Je to stejné PDF, jaké odchází klientovi v příloze.
 *
 * Proč **POST**: PDF nese údaje klienta a `/api` proxy nehlídá. Formulář
 * s `target="_blank"` ho otevře v nové záložce jako odkaz a shodný `Origin`
 * drží tutéž ochranu jako u odeslání faktury.
 */

export const runtime = 'nodejs'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return new URL(origin).origin === new URL(req.url).origin
  } catch {
    return false
  }
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const params = await props.params
  const session = await getAdminSession()
  if (!session) return new NextResponse('Neautorizovaný přístup', { status: 401 })
  if (!sameOrigin(req)) return new NextResponse('Neplatný požadavek', { status: 403 })
  if (!UUID.test(params.id)) return new NextResponse('Schůzka nenalezena', { status: 404 })

  // Text z karty (i neuložené úpravy) přijde jako pole formuláře; jinak uložený.
  let fromForm: SummaryContent | null = null
  try {
    const raw = (await req.formData()).get('content')
    if (typeof raw === 'string' && raw.length < 60_000) fromForm = normalizeContent(JSON.parse(raw) as Record<string, unknown>)
  } catch {
    fromForm = null
  }

  try {
    const meeting = await loadMeeting(params.id, null)
    if (!meeting) return new NextResponse('Schůzka nenalezena.', { status: 404 })
    const content = fromForm ?? meeting.clientDraft ?? (meeting.summary ? contentFromMeetingSummary(meeting.summary, meeting.startedAt) : null)
    if (!content) return new NextResponse('Schůzka zatím nemá shrnutí.', { status: 404 })
    const pdf = await meetingPdf(meeting, content)
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(pdfFilename(meeting.startedAt))}`,
        'Content-Length': String(pdf.byteLength),
        // Shrnutí jde znovu vytvořit, cache ho nesmí držet.
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    console.error('[Schůzky] PDF se nepodařilo vyrobit.', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
    return new NextResponse('PDF se nepovedlo připravit. Zkuste to prosím znovu.', { status: 503 })
  }
}
