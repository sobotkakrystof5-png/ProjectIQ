import { escapeHtml, safeHttpUrl } from '@/lib/security/html'
import { formatDayLong } from '@/lib/ws/time'
import { briefingSubject, type Briefing, type BriefingLine } from './model'

/**
 * Text ranního e-mailu (R-190). Každý řádek je odkaz rovnou na věc v adminu,
 * proto vlastní HTML místo `sendBrandedEmail` (ten umí jen pole bez odkazů).
 * V e-mailu jsou jména firem a odkazy za přihlášením, žádné telefony ani
 * e-maily klientů (plán, oddíl 8).
 */

/** Adresa adminu pro odkazy v e-mailu. */
export function briefingBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://www.zakaziq.cz').replace(/\/+$/, '')
}

const absolute = (href: string, base: string): string | null => safeHttpUrl(href.startsWith('/') ? `${base}${href}` : href)

function lineHtml(line: BriefingLine, base: string): string {
  const href = absolute(line.href, base)
  const title = href
    ? `<a href="${escapeHtml(href)}" style="color:#1b3868;text-decoration:none;font-weight:600;">${escapeHtml(line.text)}</a>`
    : `<span style="font-weight:600;color:#111827;">${escapeHtml(line.text)}</span>`
  const join = line.joinUrl ? safeHttpUrl(line.joinUrl) : null
  const joinHtml = join
    ? ` <a href="${escapeHtml(join)}" style="color:#1b3868;font-size:13px;white-space:nowrap;">Připojit se</a>`
    : ''
  const detail = line.detail
    ? `<br><span style="font-size:13px;color:#6b7280;">${escapeHtml(line.detail)}</span>`
    : ''
  return `<li style="margin:0 0 10px;font-size:15px;line-height:1.5;color:#111827;">${title}${joinHtml}${detail}</li>`
}

export function briefingEmail(briefing: Briefing, base: string = briefingBaseUrl()): { subject: string; html: string; text: string } {
  const subject = briefingSubject(briefing)
  const heading = `Dnes, ${formatDayLong(briefing.today)}`

  const sectionsHtml = briefing.sections
    .map((s) => {
      const more =
        s.more > 0
          ? `<p style="margin:0 0 8px;font-size:13px;"><a href="${escapeHtml(absolute(s.href, base) ?? base)}" style="color:#1b3868;">a další ${s.more}</a></p>`
          : ''
      return `<h2 style="margin:24px 0 10px;font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:.08em;">${escapeHtml(s.title)}</h2>
<ul style="margin:0;padding:0 0 0 18px;">${s.lines.map((l) => lineHtml(l, base)).join('')}</ul>${more}`
    })
    .join('')

  const html = `<!DOCTYPE html><html lang="cs" style="color-scheme:light only;"><head><meta charset="UTF-8"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color-scheme:light only;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
<tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">
  <tr><td style="background:#1b3868;padding:28px 32px;">
    <p style="margin:0 0 6px;color:#ffffff;font-size:11px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;opacity:0.75;">ZakazIQ · Ranní přehled</p>
    <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:600;">${escapeHtml(heading)}</h1>
  </td></tr>
  <tr><td style="padding:8px 32px 32px;">
    ${sectionsHtml}
    <p style="margin:28px 0 0;"><a href="${escapeHtml(`${base}/dashboard`)}" style="display:inline-block;background:#1b3868;color:#fff;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:14px;font-weight:600;">Otevřít Dnes →</a></p>
    <p style="margin:24px 0 0;font-size:12px;color:#9ca3af;">Ranní přehled chodí v 7:00, jen když je co dělat. Vypnout ho jde v Profilu.</p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`

  const text = [
    heading,
    ...briefing.sections.map((s) =>
      [
        s.title.toUpperCase(),
        ...s.lines.map((l) => `• ${l.text}${l.detail ? ` – ${l.detail}` : ''}\n  ${absolute(l.href, base) ?? ''}`),
        ...(s.more > 0 ? [`a další ${s.more}: ${absolute(s.href, base) ?? ''}`] : []),
      ].join('\n'),
    ),
    `Otevřít Dnes: ${base}/dashboard`,
    'Ranní přehled chodí v 7:00, jen když je co dělat. Vypnout ho jde v Profilu.',
  ].join('\n\n')

  return { subject, html, text }
}
