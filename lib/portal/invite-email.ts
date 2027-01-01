/**
 * E-mail s pozvánkou do klientského prostoru (KP11, R-121). Čistá funkce bez
 * databáze, ať jde text otestovat bez sítě.
 *
 * Odchází z krystof@vizeon.cz přes Resend (`lib/admin/vizeon-mail.ts`) jako
 * osobní e-mail od Kryštofa. Heslo v něm nikdy není: klient si ho nastaví sám
 * po kliknutí na odkaz (D-K12).
 *
 * Slibuje jen to, co prostor dnes opravdu umí (postup, co se dělo, požadavky
 * textem i hlasem, zprávy). Faktury, etapy a chat přidají KP12–KP15 a teprve
 * potom smí přibýt i sem.
 */

import { SIGNATURE } from '@/lib/admin/meeting-email'
import { escapeHtml } from '@/lib/security/html'
import { mailButton, mailP, mailSignature, vizeonMail } from '@/lib/vizeon/email'

export type PortalInviteEmailInput =
  | {
      /**
       * Nový člověk v prostoru: odkaz s kódem pozvánky. `confirmed` = totéž
       * jako potvrzení poptávky, které odchází hned po kliknutí na Potvrdit (R-161).
       */
      kind: 'invite' | 'confirmed'
      projectTitle: string
      url: string
      expiresAt: Date
      /** Adresa, na kterou pozvánka zní; s ní se klient přihlašuje. */
      email?: string
    }
  | {
      /** Klient už v prostoru je, přibyla mu další zakázka. */
      kind: 'new_project'
      projectTitle: string
      url: string
    }

function pragueDate(d: Date): string {
  return new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Prague' })
    .format(d)
    .replace(/\s/g, ' ')
}

export function renderPortalInviteEmail(input: PortalInviteEmailInput): { subject: string; text: string; html: string } {
  const url = new URL(input.url)
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('Odkaz do klientského prostoru musí začínat https://.')
  }
  const title = input.projectTitle.trim().slice(0, 200)

  const invite = input.kind === 'invite' || input.kind === 'confirmed'
  const subject =
    input.kind === 'confirmed'
      ? 'Vaše poptávka je potvrzená'
      : input.kind === 'invite'
        ? 'Pozvánka do vašeho klientského prostoru'
        : 'Nová zakázka ve vašem prostoru'
  const button = input.kind === 'confirmed' ? 'Vytvořit přístup' : invite ? 'Nastavit heslo a vstoupit' : 'Otevřít zakázku'
  const intro =
    input.kind === 'confirmed'
      ? [
          'Dobrý den,',
          `děkuji za poptávku. Potvrdil jsem ji a pouštím se do zakázky „${title}“.`,
          'Všechno k ní najdete ve vašem klientském prostoru: co je hotové, co se právě dělá, a můžete mi tam kdykoli napsat nebo nadiktovat připomínky. Než do něj poprvé vstoupíte, vytvořte si přístup.',
        ]
      : input.kind === 'invite'
        ? [
            'Dobrý den,',
            `připravil jsem vám prostor, kde uvidíte, jak postupuje zakázka „${title}“. Najdete tam, co je hotové a co se právě dělá, a můžete mi tam kdykoli napsat nebo nadiktovat připomínky.`,
          ]
        : [
            'Dobrý den,',
            `do vašeho klientského prostoru jsem přidal zakázku „${title}“. Přihlaste se stejným e-mailem a heslem jako dosud.`,
          ]
  const address = input.kind === 'confirmed' ? input.email?.trim().slice(0, 320) : undefined
  const outro =
    input.kind === 'confirmed'
      ? [
          address
            ? `Přístup si vytvoříte jen s adresou ${address} a stejnou adresou se pak budete přihlašovat. Heslo si nastavíte sami a nikdo jiný ho nezná.`
            : 'Přístup si vytvoříte jen s touhle e-mailovou adresou a stejnou adresou se pak budete přihlašovat. Heslo si nastavíte sami a nikdo jiný ho nezná.',
          `Odkaz platí do ${pragueDate(input.expiresAt)}, nikomu ho prosím nepřeposílejte.`,
        ]
      : input.kind === 'invite'
        ? [
            `Heslo si nastavíte sami a nikdo jiný ho nezná. Odkaz platí do ${pragueDate(input.expiresAt)} a funguje jen pro tuhle e-mailovou adresu, takže ho prosím nikomu nepřeposílejte.`,
          ]
        : []

  const text = [
    ...intro.flatMap((line) => [line, '']),
    `${button}: ${input.url}`,
    '',
    ...outro.flatMap((line) => [line, '']),
    ...SIGNATURE,
  ].join('\n')

  const html = vizeonMail(
    intro.map((line) => mailP(escapeHtml(line))).join('') +
      `<div style="margin:24px 0">${mailButton(input.url, button)}</div>` +
      outro.map((line) => mailP(escapeHtml(line))).join('') +
      mailSignature(SIGNATURE),
  )

  return { subject, text, html }
}
