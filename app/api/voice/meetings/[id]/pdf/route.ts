import { NextRequest, NextResponse } from 'next/server'
import { getAdminSession } from '@/lib/auth'
import { loadMeeting } from '@/lib/admin/voice/meetings'
import { durationLabel, meetingDateTime, pdfFilename } from '@/lib/admin/voice/meeting-share'
import { renderMeetingPdf } from '@/lib/invoice-pdf/meeting'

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

  try {
    const meeting = await loadMeeting(params.id, null)
    if (!meeting?.summary) return new NextResponse('Schůzka zatím nemá shrnutí.', { status: 404 })
    const s = meeting.summary
    const pdf = await renderMeetingPdf(
      {
        title: s.title,
        when: meetingDateTime(meeting.startedAt),
        duration: durationLabel(meeting.durationMs),
        clientName: meeting.contactName ?? '',
        issuerName: 'Kryštof Sobotka',
        summary: s.summary,
        agreements: s.agreements,
        mySteps: s.mySteps,
        clientSteps: s.clientSteps,
        openQuestions: s.openQuestions,
      },
      { name: 'VIZEON', logo: null },
    )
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
