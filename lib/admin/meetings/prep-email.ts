import { escapeHtml, safeHttpUrl } from '@/lib/security/html'
import { formatClock, formatRelativeDay, pragueParts } from '@/lib/ws/time'
import { plural } from '@/lib/ws/plural'
import { briefingBaseUrl } from '@/lib/admin/briefing/email'
import { invoiceState, prepPath, prepToday, type MeetingPrep } from './prep-model'

/**
 * E-mail s podklady hodinu před schůzkou (R-191, D-RP5). Jen čas, s kým
 * a kolik toho v podkladech je; obsah (historie, peníze, otázky) je až za
 * přihlášením na stránce podkladů (plán, oddíl 8). Žádné telefony ani
 * e-maily klientů.
 */

function counts(prep: MeetingPrep, questions: number, now: Date): string[] {
  const today = prepToday(now)
  const unpaid = prep.invoices.filter((i) => ['overdue', 'open'].includes(invoiceState(i, today))).length
  const out: string[] = []
  if (questions > 0) out.push(`${plural(questions, ['bod', 'body', 'bodů'])} na co se zeptat`)
  if (prep.offers.length > 0) out.push(plural(prep.offers.length, ['nabídka', 'nabídky', 'nabídek']))
  if (unpaid > 0) out.push(plural(unpaid, ['nezaplacená faktura', 'nezaplacené faktury', 'nezaplacených faktur']))
  if (prep.pastMeetings.length > 0) out.push(plural(prep.pastMeetings.length, ['minulá schůzka', 'minulé schůzky', 'minulých schůzek']))
  return out
}

export function prepEmail(
  prep: MeetingPrep,
  questions: number,
  now: Date = new Date(),
  base: string = briefingBaseUrl(),
): { subject: string; html: string; text: string } {
  const start = formatClock(prep.meeting.startsAt)
  const end = formatClock(prep.meeting.endsAt)
  const rel = formatRelativeDay(pragueParts(prep.meeting.startsAt).date, prepToday(now))
  const dayLabel = `${rel.charAt(0).toUpperCase()}${rel.slice(1)}`
  const who = prep.contact ? [prep.contact.name, prep.contact.company].filter(Boolean).join(' · ') : null
  const subject = `V ${start}: ${prep.meeting.title}`
  const prepUrl = `${base}${prepPath(prep.meeting.id)}`
  const join = prep.meeting.meetUrl ? safeHttpUrl(prep.meeting.meetUrl) : null
  const inside = counts(prep, questions, now)

  const html = `<!DOCTYPE html><html lang="cs" style="color-scheme:light only;"><head><meta charset="UTF-8"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color-scheme:light only;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
<tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">
  <tr><td style="background:#1b3868;padding:28px 32px;">
    <p style="margin:0 0 6px;color:#ffffff;font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;opacity:0.75;">ZakazIQ · Podklady ke schůzce</p>
    <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:600;">${escapeHtml(prep.meeting.title)}</h1>
  </td></tr>
  <tr><td style="padding:24px 32px 32px;font-size:15px;line-height:1.6;color:#111827;">
    <p style="margin:0;"><strong>${escapeHtml(dayLabel)} ${escapeHtml(start)}–${escapeHtml(end)}</strong>${who ? ` · ${escapeHtml(who)}` : ''}</p>
    ${inside.length ? `<p style="margin:8px 0 0;color:#6b7280;font-size:14px;">V podkladech: ${escapeHtml(inside.join(', '))}.</p>` : ''}
    <p style="margin:24px 0 0;">
      <a href="${escapeHtml(prepUrl)}" style="display:inline-block;background:#1b3868;color:#fff;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:14px;font-weight:600;">Otevřít podklady →</a>
      ${join ? `<a href="${escapeHtml(join)}" style="display:inline-block;margin-left:12px;color:#1b3868;font-size:14px;font-weight:600;">Připojit se</a>` : ''}
    </p>
    <p style="margin:24px 0 0;font-size:12px;color:#9ca3af;">Podklady chodí hodinu před schůzkou s kontaktem. Vypnout je jde v Profilu.</p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`

  const text = [
    `Podklady ke schůzce: ${prep.meeting.title}`,
    `${dayLabel} ${start}–${end}${who ? ` · ${who}` : ''}`,
    inside.length ? `V podkladech: ${inside.join(', ')}.` : '',
    `Otevřít podklady: ${prepUrl}`,
    join ? `Připojit se: ${join}` : '',
    'Podklady chodí hodinu před schůzkou s kontaktem. Vypnout je jde v Profilu.',
  ]
    .filter(Boolean)
    .join('\n\n')

  return { subject, html, text }
}
