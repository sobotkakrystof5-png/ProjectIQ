/**
 * E-mail s pozvánkou do týmu (R-214, TM01). Čistá funkce bez databáze.
 *
 * Odchází z krystof@vizeon.cz přes Resend jako osobní e-mail od Kryštofa.
 * Heslo v něm není: člověk si ho nastaví sám po kliknutí na odkaz a pak si
 * zapne ověřovací aplikaci (D-T10). Slibuje jen to, co prostor umí.
 */

import { SIGNATURE } from '@/lib/admin/meeting-email'
import { escapeHtml } from '@/lib/security/html'

// E-mailové klienty CSS proměnné neumí — tokeny Dílků napřímo (výjimka jen pro e-maily).
const C = { ink: '#0c1a36', quiet: '#4a5878', line: '#dce7f7', navy700: '#23478b', surface: '#ffffff' } as const
const SANS = "'Instrument Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

function pragueDate(d: Date): string {
  return new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Prague' })
    .format(d)
    .replace(/\s/g, ' ')
}

export type TeamInviteEmailInput = { name: string; email: string; url: string; expiresAt: Date }

export function renderTeamInviteEmail(input: TeamInviteEmailInput): { subject: string; text: string; html: string } {
  const url = new URL(input.url)
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('Odkaz do týmu musí začínat https://.')
  }
  const first = input.name.trim().split(/\s+/)[0]?.slice(0, 60) || ''
  const email = input.email.trim().slice(0, 320)
  const subject = 'Pozvánka do týmu VIZEON'
  const button = 'Nastavit heslo a vstoupit'
  const intro = [
    first ? `Dobrý den, ${first},` : 'Dobrý den,',
    'posílám vám přístup do týmu VIZEON. Budete tam mít zakázky, které vám přidělím, a přehled své práce. Zprávy s klienty a úkoly tam přibudou postupně.',
  ]
  const outro = [
    `Heslo si nastavíte sami a nikdo jiný ho nezná. Pak si do telefonu přidáte ověřovací aplikaci, bez ní se dovnitř nedostanete. Přihlašujete se adresou ${email}.`,
    `Odkaz platí do ${pragueDate(input.expiresAt)} a funguje jen pro tuhle adresu, takže ho prosím nikomu nepřeposílejte.`,
  ]

  const text = [...intro.flatMap((l) => [l, '']), `${button}: ${input.url}`, '', ...outro.flatMap((l) => [l, '']), ...SIGNATURE].join('\n')

  const p = (s: string, quiet = false) => `<p style="margin:0 0 14px${quiet ? `;color:${C.quiet}` : ''}">${s}</p>`
  const html = `<!doctype html><html lang="cs"><body style="margin:0;padding:24px;background:${C.surface};font-family:${SANS};font-size:15px;line-height:1.55;color:${C.ink}">
<div style="max-width:560px">
${intro.map((l) => p(escapeHtml(l))).join('')}
<p style="margin:22px 0"><a href="${escapeHtml(input.url)}" style="display:inline-block;padding:13px 24px;border-radius:999px;background:${C.navy700};color:#ffffff;font-weight:bold;text-decoration:none;font-family:${SANS}">${escapeHtml(button)}</a></p>
${outro.map((l) => p(escapeHtml(l), true)).join('')}
<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid ${C.line}">${SIGNATURE.map(escapeHtml).join('<br>')}</p>
</div></body></html>`

  return { subject, text, html }
}
