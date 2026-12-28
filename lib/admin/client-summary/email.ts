import { SIGNATURE } from '@/lib/admin/meeting-email'
import { escapeHtml, safeHttpUrl } from '@/lib/security/html'
import { mailButton, mailP, mailSignature, vizeonMail } from '@/lib/vizeon/email'
import { czDay, type SummaryContent } from './model'

/**
 * E-mail se shrnutím schůzky klientovi (KP21). Čistá funkce: předmět, prostý
 * text a HTML. Veškerý text se v HTML escapuje, odkaz projde `safeHttpUrl`.
 * Poznámky jen pro Kryštofa tu nejsou a být nemůžou.
 */

export type SummaryEmailInput = {
  content: SummaryContent
  projectName: string
  meetingAt: string | Date | null
  /** Odkaz do chatu zakázky v klientském prostoru. */
  link: string
}

const section = (title: string, items: string[]) =>
  items.length ? `${title}\n${items.map((i) => `- ${i}`).join('\n')}` : ''

export function summaryEmail(input: SummaryEmailInput): { subject: string; text: string; html: string } {
  const { content: c } = input
  const subject = (c.subject || 'Shrnutí schůzky').slice(0, 150)
  const when = input.meetingAt ? ` ze dne ${czDay(input.meetingAt)}` : ''
  const lead = `posílám shrnutí naší schůzky${when} u zakázky ${input.projectName}.`

  const text = [
    'Dobrý den,',
    '',
    lead,
    ...(c.intro ? ['', c.intro] : []),
    ...[
      section('Na čem jsme se domluvili:', c.agreements),
      section('Co udělám já:', c.mySteps),
      section('Co od vás potřebuji:', c.clientSteps),
      section('Co zůstalo otevřené:', c.openQuestions),
    ]
      .filter(Boolean)
      .flatMap((s) => ['', s]),
    '',
    `Odpovědět nebo cokoli upravit můžete rovnou v chatu: ${input.link}`,
    '',
    ...SIGNATURE,
  ].join('\n')

  const list = (title: string, items: string[]) =>
    items.length
      ? `<p style="margin:0 0 6px;font-weight:600">${escapeHtml(title)}</p><ul style="margin:0 0 18px;padding-left:20px">${items
          .map((i) => `<li style="margin:0 0 4px">${escapeHtml(i)}</li>`)
          .join('')}</ul>`
      : ''
  const introHtml = c.intro
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((para) => mailP(escapeHtml(para).replace(/\n/g, '<br>')))
    .join('')
  const href = safeHttpUrl(input.link)
  const html = vizeonMail(
    mailP('Dobrý den,') +
      mailP(escapeHtml(lead)) +
      introHtml +
      list('Na čem jsme se domluvili', c.agreements) +
      list('Co udělám já', c.mySteps) +
      list('Co od vás potřebuji', c.clientSteps) +
      list('Co zůstalo otevřené', c.openQuestions) +
      (href ? `<div style="margin:24px 0">${mailButton(href, 'Odpovědět v chatu')}</div>` : '') +
      mailSignature(SIGNATURE),
  )

  return { subject, text, html }
}
