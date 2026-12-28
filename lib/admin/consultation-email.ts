import { meetingWhen, SIGNATURE } from '@/lib/admin/meeting-email'
import { escapeHtml } from '@/lib/security/html'
import { mailBox, mailButton, mailFact, mailLink, mailP, mailSignature, vizeonMail } from '@/lib/vizeon/email'

/**
 * Potvrzení konzultace klientovi (KP14, R-126) — po rezervaci i po přesunu.
 * Odchází z krystof@vizeon.cz přes Resend (R-114, R-116).
 *
 * Čistá funkce. Text tématu napsal klient, takže se v HTML escapuje; odkazy
 * jen `https:` nebo `tel:` (WhatsApp, Teams a telefon z odkazu `/p`).
 */

export type ConsultationEmailInput = {
  kind: 'booked' | 'moved'
  startsAt: string
  minutes: number
  topic: string
  /** Odkaz na připojení: Google Meet, WhatsApp, Teams nebo `tel:`. */
  joinUrl: string | null
  /** Jak se spojíme, když odkaz není („Google Meet", „Klasický hovor"…). */
  channelLabel: string
  /** Kde jde konzultaci přesunout nebo zrušit (klientský prostor). */
  manageUrl: string | null
}

export function safeJoinUrl(url: string | null): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'tel:' ? url : null
  } catch {
    return null
  }
}

export function consultationSubject(kind: 'booked' | 'moved', startsAt: string): string {
  return kind === 'moved'
    ? `Konzultace je přesunutá na ${meetingWhen(startsAt)}`
    : `Konzultace ${meetingWhen(startsAt)}`
}

export function renderConsultationEmail(input: ConsultationEmailInput): { subject: string; text: string; html: string } {
  const when = `${meetingWhen(input.startsAt)} (${input.minutes} minut)`
  const join = safeJoinUrl(input.joinUrl)
  const manage = safeJoinUrl(input.manageUrl)?.startsWith('https:') ? input.manageUrl : null
  const topic = input.topic.trim()
  const opening =
    input.kind === 'moved'
      ? 'konzultace je přesunutá na nový čas. Tady je všechno pohromadě.'
      : 'děkuji za rezervaci konzultace. Tady je všechno pohromadě.'
  const joinLine = join
    ? `Připojit se: ${join}`
    : input.channelLabel === 'Google Meet'
      ? 'Odkaz na Google Meet vám pošlu ještě před začátkem.'
      : `Spojíme se přes: ${input.channelLabel}`
  const manageLine = manage
    ? `Přesunout nebo zrušit ji můžete nejpozději 24 hodin předem tady: ${manage}`
    : 'Kdybyste potřebovali termín změnit, odpovězte prosím na tenhle e-mail.'

  const text = [
    'Dobrý den,',
    '',
    opening,
    '',
    `Kdy: ${when}`,
    joinLine,
    ...(topic ? [`O čem: ${topic}`] : []),
    '',
    manageLine,
    '',
    ...SIGNATURE,
  ].join('\n')

  const html = vizeonMail(
    mailP('Dobrý den,') +
      mailP(escapeHtml(opening)) +
      mailBox(
        mailFact('Kdy', when) +
          (join ? mailButton(join, 'Připojit se ke konzultaci') : `<p style="margin:0">${escapeHtml(joinLine)}</p>`) +
          (topic
            ? `<p style="margin:18px 0 0;font-size:14px">O čem</p><p style="margin:4px 0 0;white-space:pre-wrap">${escapeHtml(topic)}</p>`
            : ''),
      ) +
      (manage
        ? mailP(`Přesunout nebo zrušit ji můžete nejpozději 24 hodin předem ${mailLink(manage, 've vašem prostoru')}.`)
        : mailP(escapeHtml(manageLine))) +
      mailSignature(SIGNATURE),
  )

  return { subject: consultationSubject(input.kind, input.startsAt), text, html }
}

/**
 * Pozvánka na konzultaci jako na schůzku (R-177, D-S5, SC04). Termín, tlačítko
 * Připojit se, `.ics` a odkaz na potvrzení účasti doplní `renderMeetingEmail`;
 * tady je jen předmět a úvod. Úvod termín neopakuje, ať po přesunu nelže.
 * Téma napsal klient — v HTML ho escapuje `renderMeetingEmail`.
 */
export function consultationInvite(input: { startsAt: string; topic: string; manageUrl: string | null }): {
  subject: string
  intro: string
} {
  const topic = input.topic.trim().slice(0, 1000)
  const manage = safeJoinUrl(input.manageUrl)?.startsWith('https:') ? input.manageUrl : null
  return {
    subject: consultationSubject('booked', input.startsAt),
    intro: [
      'Dobrý den,',
      '',
      'děkuji za rezervaci konzultace. Spojíme se přes Google Meet, odkaz najdete níže a nic instalovat nemusíte.',
      ...(topic ? ['', `O čem: ${topic}`] : []),
      '',
      manage
        ? `Přesunout nebo zrušit ji můžete nejpozději 24 hodin předem ve vašem prostoru: ${manage}`
        : 'Kdybyste potřebovali termín změnit, dejte mi prosím vědět.',
      '',
      'Těším se na vás.',
    ].join('\n'),
  }
}
