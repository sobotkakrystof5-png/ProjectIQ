import 'server-only'
import { createHash } from 'node:crypto'
import { absorbIntoContact } from '@/lib/admin/contact-sync'
import { renderMeetingPdf } from '@/lib/invoice-pdf/meeting'
import { sendVizeonMail, vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import {
  durationLabel,
  emailHtml,
  emailText,
  meetingDateTime,
  pdfFilename,
} from './meeting-share'
import { loadMeeting, recordMeetingShare } from './meetings'

/**
 * ZakazIQ Voice — odeslání shrnutí schůzky klientovi e-mailem (R-151).
 *
 * **Volat jen z route handleru**, kterému `next.config.mjs` stopuje Chromium
 * (PDF). Posílá se jen na kliknutí a Kryštof předtím vidí celý text. Přepis
 * ani poznámky „Jen pro mě" v e-mailu ani v PDF nejsou nikdy.
 */

const BRAND = { name: 'VIZEON', logo: null } as const

export type SendMeetingCode = 'MAIL_NOT_CONFIGURED' | 'NOT_FOUND' | 'NO_SUMMARY' | 'PDF_FAILED' | 'SEND_FAILED'
export type SendMeetingResult = { ok: true } | { ok: false; error: string; status: number; code: SendMeetingCode }

/**
 * `subject` a `text` vynechané = zpráva ze shrnutí, jak ji ukazuje editor
 * (tlačítko „Poslat shrnutí klientovi" u schůzky, R-196).
 */
export async function sendMeetingSummary(
  id: string,
  opts: { to: string; subject?: string; text?: string; pdf: boolean },
): Promise<SendMeetingResult> {
  if (!vizeonMailConfigured()) {
    return { ok: false, error: 'E-maily nejsou nastavené (chybí VIZEON_RESEND_API_KEY).', status: 503, code: 'MAIL_NOT_CONFIGURED' }
  }
  const meeting = await loadMeeting(id, null)
  if (!meeting) return { ok: false, error: 'Schůzka nenalezena.', status: 404, code: 'NOT_FOUND' }
  const s = meeting.summary
  if (!s || !meeting.share) return { ok: false, error: 'Schůzka zatím nemá shrnutí. Nejdřív ho vytvořte.', status: 400, code: 'NO_SUMMARY' }
  const subject = opts.subject?.trim() || meeting.share.subject
  const body = opts.text?.trim() || meeting.share.body

  const attachments: { filename: string; content: Buffer; contentType: string }[] = []
  if (opts.pdf) {
    try {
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
        BRAND,
      )
      attachments.push({ filename: pdfFilename(meeting.startedAt), content: pdf, contentType: 'application/pdf' })
    } catch (err) {
      console.error('[Schůzky] PDF se nepodařilo vyrobit.', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
      // Bez PDF by klient dostal e-mail, který na přílohu odkazuje. Radši nic.
      return { ok: false, error: 'PDF se nepovedlo připravit, e-mail jsem neposlal.', status: 503, code: 'PDF_FAILED' }
    }
  }

  // Stejný text a adresa podruhé nic neodešle (dvojklik); změněný text ano.
  const key = createHash('sha256').update(`${id}|${opts.to}|${subject}|${body}|${opts.pdf}`).digest('hex').slice(0, 32)
  const sent = await sendVizeonMail({
    to: opts.to,
    subject,
    text: emailText(body, opts.pdf),
    html: emailHtml(body, opts.pdf),
    idempotencyKey: `voice-meeting-${key}`,
    attachments,
  })
  if (!sent.ok) {
    console.error('[Schůzky] E-mail se nepodařilo odeslat.', sent.error)
    return { ok: false, error: 'E-mail se nepodařilo odeslat. Zkuste to prosím znovu.', status: 502, code: 'SEND_FAILED' }
  }

  // E-mail už odešel: chyby zápisu níž ho nesmí vrátit, jen se zalogují.
  try {
    await recordMeetingShare(id, { at: new Date().toISOString(), to: opts.to, pdf: opts.pdf })
  } catch (err) {
    console.error('[Schůzky] Odeslání se nepodařilo zapsat.', err instanceof Error ? err.message : String(err))
  }
  // Klient bez e-mailu v kontaktu: adresa zadaná při odeslání se tam uloží (R-141).
  if (meeting.contactId && !meeting.contactEmail) {
    try {
      await absorbIntoContact(meeting.contactId, { email: opts.to, phone: null }, undefined, 'voice')
    } catch (err) {
      console.error('[Schůzky] E-mail se nepodařilo uložit do kontaktu.', err instanceof Error ? err.message : String(err))
    }
  }
  return { ok: true }
}
