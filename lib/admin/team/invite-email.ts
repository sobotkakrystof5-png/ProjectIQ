/**
 * E-mail s pozvánkou do týmu (R-214, TM01). Čistá funkce bez databáze.
 *
 * Odchází z krystof@vizeon.cz přes Resend jako osobní e-mail od Kryštofa.
 * Heslo v něm není: člověk si ho nastaví sám po kliknutí na odkaz a pak si
 * zapne ověřovací aplikaci (D-T10). Slibuje jen to, co prostor umí.
 */

import { SIGNATURE } from '@/lib/admin/meeting-email'
import { escapeHtml } from '@/lib/security/html'
import { mailButton, mailP, mailSignature, vizeonMail } from '@/lib/vizeon/email'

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

  const html = vizeonMail(
    intro.map((line) => mailP(escapeHtml(line))).join('') +
      `<div style="margin:24px 0">${mailButton(input.url, button)}</div>` +
      outro.map((line) => mailP(escapeHtml(line))).join('') +
      mailSignature(SIGNATURE),
  )

  return { subject, text, html }
}
