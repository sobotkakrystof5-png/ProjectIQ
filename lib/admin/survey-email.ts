/**
 * E-mail s dotazníkem spokojenosti (R-119). Čistá funkce bez databáze.
 *
 * První otázka je přímo v e-mailu: řada čísel 0–10, každé je odkaz
 * `/h/<token>?znamka=N`. Kliknutí otevře formulář s už vybranou známkou.
 * Samotné otevření odkazu **nic neukládá** (GET nezapisuje): ukládá až
 * formulář v prohlížeči, takže robot, který odkazy v e-mailech projíždí,
 * známku nevyrobí.
 *
 * Odchází z krystof@vizeon.cz přes Resend (`lib/admin/vizeon-mail.ts`) jako
 * osobní e-mail od Kryštofa, ne jako upozornění systému.
 */

import { SIGNATURE } from '@/lib/admin/meeting-email'
import { escapeHtml } from '@/lib/security/html'
import { mailBox, mailP, mailSignature, vizeonMail, VZ_MAIL, VZ_SANS, VZ_SERIF } from '@/lib/vizeon/email'

export const SURVEY_QUESTION = 'Doporučili byste mě známému, který potřebuje něco podobného?'

export type SurveyEmailInput = {
  /** Název zakázky (popis, nebo jméno klienta). */
  title: string
  /** Adresa dotazníku `https://…/h/<token>`. */
  surveyUrl: string
  reminder: boolean
}

/** Odkaz s předvybranou známkou. */
export function scoreUrl(surveyUrl: string, score: number): string {
  const url = new URL(surveyUrl)
  url.searchParams.set('znamka', String(score))
  return url.toString()
}

export function surveySubject(reminder: boolean): string {
  return reminder ? 'Ještě ta jedna otázka k zakázce' : 'Jak se vám se mnou pracovalo?'
}

function introLines(input: SurveyEmailInput): string[] {
  const title = input.title.trim()
  return input.reminder
    ? [
        'Dobrý den,',
        `před týdnem jsem vám poslal jednu otázku k zakázce „${title}“. Kdybyste měli chvilku, stačí kliknout na číslo níž. Pokud odpovídat nechcete, nic se neděje a víc už vám s tím psát nebudu.`,
      ]
    : [
        'Dobrý den,',
        `zakázka „${title}“ je hotová a moc vám děkuji za spolupráci. Mám jednu otázku a odpověď zabere jedno kliknutí.`,
      ]
}

export function renderSurveyEmail(input: SurveyEmailInput): { subject: string; text: string; html: string } {
  const url = new URL(input.surveyUrl)
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('Odkaz na dotazník musí začínat https://.')
  }
  const intro = introLines(input)
  const scores = Array.from({ length: 11 }, (_, n) => n)

  const text = [
    ...intro.flatMap((line) => [line, '']),
    SURVEY_QUESTION,
    '0 znamená určitě ne, 10 určitě ano.',
    '',
    ...scores.map((n) => `${n}: ${scoreUrl(input.surveyUrl, n)}`),
    '',
    'Po kliknutí se otevře krátký formulář. Napsat můžete víc, ale nemusíte.',
    '',
    ...SIGNATURE,
  ].join('\n')

  const cell = (n: number) =>
    `<td align="center" style="padding:0 2px"><a href="${escapeHtml(scoreUrl(input.surveyUrl, n))}" ` +
    `style="display:block;min-width:24px;padding:12px 0;border:1px solid ${VZ_MAIL.quiet};border-radius:6px;` +
    `background:${VZ_MAIL.surface};color:${VZ_MAIL.ink};font-weight:600;font-size:15px;text-decoration:none;` +
    `font-family:${VZ_SANS}">${n}</a></td>`

  const html = vizeonMail(
    intro.map((line) => mailP(escapeHtml(line))).join('') +
      mailBox(
        `<p style="margin:0 0 16px;font-family:${VZ_SERIF};font-size:22px;line-height:1.3;font-weight:500">${escapeHtml(SURVEY_QUESTION)}</p>` +
          `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed"><tr>${scores.map(cell).join('')}</tr></table>` +
          '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin-top:8px"><tr>' +
          '<td style="font-size:14px">Určitě ne</td><td align="right" style="font-size:14px">Určitě ano</td></tr></table>',
      ) +
      mailP('Po kliknutí se otevře krátký formulář. Napsat můžete víc, ale nemusíte.') +
      mailSignature(SIGNATURE),
  )

  return { subject: surveySubject(input.reminder), text, html }
}
