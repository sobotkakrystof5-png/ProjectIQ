import { SIGNATURE } from '@/lib/admin/meeting-email'
import { escapeHtml, safeHttpUrl } from '@/lib/security/html'
import { czDay, type SummaryContent } from './model'

/**
 * E-mail se shrnutím schůzky klientovi (KP21). Čistá funkce: předmět, prostý
 * text a HTML. Veškerý text se v HTML escapuje, odkaz projde `safeHttpUrl`.
 * Poznámky jen pro Kryštofa tu nejsou a být nemůžou.
 */

const C = { ink: '#0c1a36', quiet: '#4a5878', navy700: '#23478b' } as const
const SANS = "'Instrument Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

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

  const p = (s: string) => `<p style="margin:0 0 14px">${s}</p>`
  const list = (title: string, items: string[]) =>
    items.length
      ? `<p style="margin:0 0 6px;font-weight:600">${escapeHtml(title)}</p><ul style="margin:0 0 14px;padding-left:20px">${items
          .map((i) => `<li style="margin:0 0 4px">${escapeHtml(i)}</li>`)
          .join('')}</ul>`
      : ''
  const introHtml = c.intro
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((para) => p(escapeHtml(para).replace(/\n/g, '<br>')))
    .join('')
  const href = safeHttpUrl(input.link)
  const html = `<!doctype html><html lang="cs"><body style="margin:0;padding:24px;background:#ffffff;font-family:${SANS};font-size:15px;line-height:1.55;color:${C.ink}">
<div style="max-width:560px">
${p('Dobrý den,')}
${p(escapeHtml(lead))}
${introHtml}
${list('Na čem jsme se domluvili', c.agreements)}
${list('Co udělám já', c.mySteps)}
${list('Co od vás potřebuji', c.clientSteps)}
${list('Co zůstalo otevřené', c.openQuestions)}
${
  href
    ? `<p style="margin:18px 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:${C.navy700};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:999px">Odpovědět v chatu</a></p>`
    : ''
}
<p style="margin-top:18px;color:${C.quiet}">${SIGNATURE.map(escapeHtml).join('<br>')}</p>
</div></body></html>`

  return { subject, text, html }
}
