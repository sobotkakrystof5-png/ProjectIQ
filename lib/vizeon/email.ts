import { escapeHtml, linkifyHtml, safeHttpUrl } from '@/lib/security/html'

/**
 * Vzhled e-mailů, které odcházejí klientům z krystof@vizeon.cz (R-221,
 * docs/vizeon/DESIGN.md → E-maily). Jedna kostra pro všechny: logo na teplé
 * bílé, bílý list s textem a nejvýš jedno oranžové tlačítko.
 *
 * E-mailové klienty CSS proměnné ani webová písma neumí spolehlivě, proto jsou
 * hodnoty značky zapsané napřímo (jen tady) a písmo má systémovou zálohu.
 * Volající posílá do `p`, `box` a `vizeonMail` už escapované HTML.
 */

export const VZ_MAIL = {
  bg: '#F7F6F2',
  surface: '#FFFFFF',
  ink: '#1B1C1A',
  quiet: '#504F49',
  line: '#E2E0D8',
  orange: '#F4875A',
  cta: '#F69973',
  onCta: '#4A2414',
  tint: '#FEF3ED',
} as const

export const VZ_SANS = "'Hanken Grotesk', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"
export const VZ_SERIF = "Newsreader, Georgia, 'Times New Roman', serif"

/** Logo se načítá z produkce: e-mail se čte měsíce po odeslání, i když vznikl jinde. */
export const VZ_LOGO_URL = 'https://www.zakaziq.cz/vizeon/logo-email.png'

export const mailLinkStyle = `color:${VZ_MAIL.ink};text-decoration:underline;`

/** Odstavec z už escapovaného HTML. */
export const mailP = (html: string): string => `<p style="margin:0 0 16px">${html}</p>`

export const mailLink = (href: string, label: string): string =>
  `<a href="${escapeHtml(href)}" style="${mailLinkStyle}">${escapeHtml(label)}</a>`

/** Hlavní tlačítko, v e-mailu nejvýš jedno. Tabulka kvůli Outlooku, který u odkazu ignoruje odsazení. */
export function mailButton(href: string, label: string): string {
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0"><tr>' +
    `<td style="border-radius:6px;background:${VZ_MAIL.cta}">` +
    `<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 22px;border-radius:6px;color:${VZ_MAIL.onCta};` +
    `font-family:${VZ_SANS};font-size:16px;line-height:20px;font-weight:600;text-decoration:none">${escapeHtml(label)}</a></td></tr></table>`
  )
}

/** Vedlejší tlačítko: jen obrys. */
export function mailOutlineButton(href: string, label: string): string {
  return (
    `<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 20px;border:1px solid ${VZ_MAIL.ink};border-radius:6px;` +
    `color:${VZ_MAIL.ink};font-family:${VZ_SANS};font-size:15px;line-height:20px;font-weight:600;text-decoration:none">${escapeHtml(label)}</a>`
  )
}

/** Oddělená část s důležitým údajem: linka se čtverečkem z loga, pod ní obsah. */
export function mailBox(html: string): string {
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:24px 0"><tr>' +
    `<td width="8" height="8" style="width:8px;height:8px;background:${VZ_MAIL.orange};font-size:0;line-height:0">&nbsp;</td>` +
    `<td style="font-size:0;line-height:0"><div style="height:1px;background:${VZ_MAIL.line};font-size:0;line-height:0">&nbsp;</div></td></tr>` +
    `<tr><td colspan="2" style="padding:18px 0 22px;border-bottom:1px solid ${VZ_MAIL.line}">${html}</td></tr></table>`
  )
}

/** Popisek a velká hodnota (termín schůzky). */
export function mailFact(label: string, value: string): string {
  return (
    `<p style="margin:0 0 4px;font-size:14px">${escapeHtml(label)}</p>` +
    `<p style="margin:0 0 18px;font-family:${VZ_SERIF};font-size:24px;line-height:1.25;font-weight:500">${escapeHtml(value)}</p>`
  )
}

export const mailSignature = (lines: readonly string[]): string =>
  `<p style="margin:28px 0 0">${lines.map((l, i) => (i === 0 ? `<strong style="font-weight:600">${escapeHtml(l)}</strong>` : escapeHtml(l))).join('<br>')}</p>`

/** Celý e-mail kolem obsahu z už escapovaného HTML. */
export function vizeonMail(contentHtml: string): string {
  return `<!doctype html><html lang="cs" style="color-scheme:light only"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head>
<body style="margin:0;padding:0;background:${VZ_MAIL.bg};color-scheme:light only">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${VZ_MAIL.bg}"><tr><td align="center" style="padding:32px 16px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="padding:0 0 20px"><img src="${VZ_LOGO_URL}" width="130" height="36" alt="VIZEON" style="display:block;border:0;font-family:${VZ_SANS};font-size:20px;font-weight:600;color:${VZ_MAIL.ink}"></td></tr>
<tr><td style="padding:32px 28px;background:${VZ_MAIL.surface};border:1px solid ${VZ_MAIL.line};border-radius:14px;font-family:${VZ_SANS};font-size:16px;line-height:1.6;color:${VZ_MAIL.ink}">
${contentHtml}
</td></tr></table>
</td></tr></table>
</body></html>`
}

/**
 * Popisek tlačítka pro odkaz na vlastní stránku. Jen přesně tyhle adresy:
 * cizí odkaz v dopise zůstane vypsaný, ať je vidět, kam vede.
 */
export function letterButtonLabel(raw: string): string | null {
  const href = safeHttpUrl(raw)
  if (href === null) return null
  const url = new URL(href)
  if (url.protocol !== 'https:') return null
  if (url.hostname === 'navrhy.vizeon.cz') return 'Otevřít ukázku webu'
  if (url.hostname !== 'www.zakaziq.cz' && url.hostname !== 'zakaziq.cz') return null
  if (/^\/nabidka\/[0-9a-f-]{36}\/?$/i.test(url.pathname)) return 'Otevřít nabídku'
  if (/^\/zprava\/[\w-]+\/?$/.test(url.pathname)) return 'Otevřít zprávu'
  return null
}

/**
 * Osobní dopis z prostého textu (nabídka, faktura, ukázka webu). Odstavec, který
 * končí odkazem na nabídku, ukázku nebo zprávu, dostane místo adresy tlačítko;
 * první je hlavní, další obrysové. Textová podoba e-mailu nese adresu dál.
 */
export function vizeonLetter(text: string): string {
  let buttons = 0
  const blocks = text.split(/\n{2,}/).map((block) => {
    const match = /^([\s\S]*?)(https:\/\/[^\s<>"']+)$/.exec(block.trimEnd())
    const label = match ? letterButtonLabel(match[2]) : null
    if (!match || label === null) {
      return `<p style="margin:0 0 16px;white-space:pre-line">${linkifyHtml(block, mailLinkStyle)}</p>`
    }
    const lead = match[1].trimEnd()
    const button = buttons++ === 0 ? mailButton(match[2], label) : mailOutlineButton(match[2], label)
    return (
      (lead ? `<p style="margin:0 0 14px;white-space:pre-line">${linkifyHtml(lead, mailLinkStyle)}</p>` : '') +
      `<div style="margin:0 0 24px">${button}</div>`
    )
  })
  return vizeonMail(blocks.join('\n'))
}
