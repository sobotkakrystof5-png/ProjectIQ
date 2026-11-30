import 'server-only'
import { createHash } from 'node:crypto'
import { absorbIntoContact } from '@/lib/admin/contact-sync'
import { hasClientBody, sendError, type SummaryContent } from '@/lib/admin/client-summary/model'
import {
  createSummary,
  loadSummaryForMeeting,
  portalProjectsForContact,
  saveSummaryContent,
  sendSummaryNow,
} from '@/lib/admin/client-summary/store'
import { renderMeetingPdf } from '@/lib/invoice-pdf/meeting'
import { sendVizeonMail, vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import { durationLabel, emailHtml, emailText, meetingDateTime, pdfFilename } from './meeting-share'
import { loadMeeting, recordMeetingShare, saveMeetingClientDraft, type MeetingDetail } from './meetings'

/**
 * Shrnutí schůzky klientovi jedním kliknutím (R-167 + KP21): e-mail s PDF
 * a/nebo zpráva v chatu zakázky v klientském prostoru s položkami Procesu.
 *
 * **Volat jen z route handleru**, kterému `next.config.mjs` stopuje Chromium
 * (PDF). Posílá se jen na kliknutí; „Zpět" je v kartě před odesláním. Přepis
 * ani poznámky „Jen pro mě" klientovi nejdou nikdy.
 */

const BRAND = { name: 'VIZEON', logo: null } as const

export type SendMeetingInput = {
  content: SummaryContent
  email: { to: string; pdf: boolean } | null
  portal: { projectId: string } | null
}

export type SendMeetingResult =
  | { ok: true; email: boolean; portal: 'sent' | 'failed' | null; warning: string | null }
  | { ok: false; error: string; status: number }

export function meetingPdf(meeting: MeetingDetail, c: SummaryContent): Promise<Buffer> {
  return renderMeetingPdf(
    {
      title: meeting.summary?.title ?? meeting.title ?? c.subject,
      when: meetingDateTime(meeting.startedAt),
      duration: durationLabel(meeting.durationMs),
      clientName: meeting.contactName ?? '',
      issuerName: 'Kryštof Sobotka',
      summary: c.intro,
      agreements: c.agreements,
      mySteps: c.mySteps,
      clientSteps: c.clientSteps,
      openQuestions: c.openQuestions,
    },
    BRAND,
  )
}

export async function sendMeetingSummary(id: string, input: SendMeetingInput): Promise<SendMeetingResult> {
  const c = input.content
  if (!input.email && !input.portal) return { ok: false, error: 'Vyberte, kam shrnutí poslat.', status: 400 }
  if (!c.subject) return { ok: false, error: 'Doplňte předmět.', status: 400 }
  if (!hasClientBody(c)) return { ok: false, error: 'Napište aspoň krátké shrnutí nebo jednu dohodu, ať má klient co číst.', status: 400 }
  if (input.portal) {
    const invalid = sendError(c)
    if (invalid) return { ok: false, error: invalid, status: 400 }
  }
  if (input.email && !vizeonMailConfigured()) {
    return { ok: false, error: 'E-maily nejsou nastavené (chybí VIZEON_RESEND_API_KEY).', status: 503 }
  }

  const meeting = await loadMeeting(id, null)
  if (!meeting) return { ok: false, error: 'Schůzka nenalezena.', status: 404 }

  // Prostor: ověřit dřív, než něco odejde, ať se neposílá napůl.
  let portalSummaryId: string | null = null
  if (input.portal) {
    if (!meeting.contactId) return { ok: false, error: 'Schůzka nemá přiřazený kontakt.', status: 400 }
    const existing = await loadSummaryForMeeting(meeting.id)
    if (existing && existing.status !== 'draft') {
      return { ok: false, error: 'Do klientského prostoru už shrnutí odešlo. Odškrtněte prostor, nebo pošlete jen e-mail.', status: 409 }
    }
    if (existing) {
      if (existing.projectId !== input.portal.projectId) return { ok: false, error: 'Shrnutí patří k jiné zakázce.', status: 400 }
      portalSummaryId = existing.id
    } else {
      const projects = await portalProjectsForContact(meeting.contactId)
      if (!projects.some((p) => p.id === input.portal!.projectId)) {
        return { ok: false, error: 'Tahle zakázka není v klientském prostoru tohoto klienta.', status: 400 }
      }
    }
  }

  // 1) E-mail s PDF. Když selže, nic dalšího se neodešle.
  if (input.email) {
    const attachments: { filename: string; content: Buffer; contentType: string }[] = []
    if (input.email.pdf) {
      try {
        attachments.push({ filename: pdfFilename(meeting.startedAt), content: await meetingPdf(meeting, c), contentType: 'application/pdf' })
      } catch (err) {
        console.error('[Schůzky] PDF se nepodařilo vyrobit.', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
        return { ok: false, error: 'PDF se nepovedlo připravit, nic jsem neposlal.', status: 503 }
      }
    }
    const key = createHash('sha256').update(`${id}|${input.email.to}|${JSON.stringify(c)}|${input.email.pdf}`).digest('hex').slice(0, 32)
    const sent = await sendVizeonMail({
      to: input.email.to,
      subject: c.subject,
      text: emailText(c, input.email.pdf),
      html: emailHtml(c, input.email.pdf),
      idempotencyKey: `voice-meeting-${key}`,
      attachments,
    })
    if (!sent.ok) {
      console.error('[Schůzky] E-mail se nepodařilo odeslat.', sent.error)
      return { ok: false, error: 'E-mail se nepodařilo odeslat. Zkuste to prosím znovu.', status: 502 }
    }
    try {
      await recordMeetingShare(id, { at: new Date().toISOString(), to: input.email.to, pdf: input.email.pdf })
    } catch (err) {
      console.error('[Schůzky] Odeslání se nepodařilo zapsat.', err instanceof Error ? err.message : String(err))
    }
    // Klient bez e-mailu v kontaktu: adresa zadaná při odeslání se tam uloží (R-141).
    if (meeting.contactId && !meeting.contactEmail) {
      await absorbIntoContact(meeting.contactId, { email: input.email.to, phone: null }).catch((err: unknown) =>
        console.error('[Schůzky] E-mail se nepodařilo uložit do kontaktu.', err instanceof Error ? err.message : String(err)),
      )
    }
  }

  // Text se pamatuje u schůzky, ať se po odeslání ukáže to, co odešlo.
  await saveMeetingClientDraft(id, c).catch(() => false)

  // 2) Klientský prostor: zpráva v chatu zakázky a zaškrtnuté položky Procesu.
  let portal: 'sent' | 'failed' | null = null
  if (input.portal) {
    try {
      if (portalSummaryId) {
        await saveSummaryContent(portalSummaryId, c)
      } else {
        portalSummaryId = (
          await createSummary({
            projectId: input.portal.projectId,
            source: 'voice',
            voiceMeetingId: meeting.id,
            meetingAt: meeting.startedAt,
            content: c,
          })
        ).id
      }
      // E-mail s PDF už klient dostal; členům prostoru se znovu nepíše.
      const outcome = await sendSummaryNow(portalSummaryId, { skipEmail: Boolean(input.email) })
      portal = outcome === 'sent' ? 'sent' : 'failed'
    } catch (err) {
      console.error('[Schůzky] Odeslání do prostoru selhalo.', err instanceof Error ? err.name : 'unknown')
      portal = 'failed'
    }
  }

  const warning =
    portal === 'failed'
      ? input.email
        ? 'E-mail odešel, ale do klientského prostoru se shrnutí nedostalo. Zkuste to znovu jen s prostorem.'
        : 'Do klientského prostoru se shrnutí nedostalo. Zkuste to prosím znovu.'
      : null
  if (!input.email && portal === 'failed') return { ok: false, error: warning!, status: 502 }
  return { ok: true, email: Boolean(input.email), portal, warning }
}
