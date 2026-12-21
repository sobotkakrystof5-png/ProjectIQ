/**
 * Zprávy o schůzce přes WhatsApp, které posílá Kryštof sám ze svého
 * WhatsAppu (R-208). Admin text připraví a `wa.me` ho otevře v aplikaci
 * s předvyplněným číslem klienta; odeslání je ruční, takže nic nestojí
 * a zpráva přijde z Kryštofova čísla. WhatsApp Business API se nepoužívá
 * (placené za zprávu).
 *
 * Čistý modul bez serveru: stejný text skládá panel schůzky v prohlížeči
 * i řádek na Dnes na serveru. Čas se počítá z aktuálního termínu schůzky
 * a `now`, takže po přesunu říká pravdu.
 */

import { meetingOnDay, meetingToDay, minutesUntil, relativeWhen, SIGNATURE } from '@/lib/admin/meeting-email'
import { whatsappHref } from '@/lib/contacts/href'

export type WhatsappKind = 'invite' | 'h24' | 'soon' | 'moved' | 'cancelled'

export const WHATSAPP_KIND_LABELS: Record<WhatsappKind, string> = {
  invite: 'Pozvánka',
  h24: 'Připomínka',
  soon: 'Začínáme',
  moved: 'Přesun',
  cancelled: 'Zrušení',
}

/** Volby v panelu schůzky (zrušení se nabízí až po zrušení). */
export const WHATSAPP_PANEL_KINDS: WhatsappKind[] = ['invite', 'h24', 'soon', 'moved']

export type WhatsappMeeting = {
  startsAt: string
  meetUrl: string | null
  /** Odkaz „Potvrdit účast" hosta (R-174), když ho máme. */
  attendanceUrl?: string | null
  /** Konzultace z klientského prostoru se jmenuje jinak. */
  consultation?: boolean
}

const SIGN = `${SIGNATURE[0]}, ${SIGNATURE[1]}`

function safeHttps(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** Text zprávy. Odkazy jen https; chybí-li odkaz na Meet, věta o připojení vypadne. */
export function whatsappMessage(kind: WhatsappKind, m: WhatsappMeeting, now: Date = new Date()): string {
  const what = m.consultation ? 'konzultaci' : 'schůzku'
  const What = m.consultation ? 'Konzultaci' : 'Schůzku'
  const meet = safeHttps(m.meetUrl)
  const attendance = safeHttps(m.attendanceUrl)
  const lines: string[] = ['Dobrý den,']

  switch (kind) {
    case 'invite':
      lines.push(`děkuji za domluvu. ${What} máme ${meetingOnDay(m.startsAt)} přes Google Meet.`)
      if (meet) lines.push('', `Připojíte se tady: ${meet}`)
      if (attendance) lines.push('', `Účast mi prosím potvrďte tady: ${attendance}`)
      lines.push('', 'Těším se na vás.')
      break
    case 'h24':
      lines.push(`připomínám naši ${what} ${relativeWhen(m.startsAt, now)} přes Google Meet.`)
      if (meet) lines.push('', `Připojíte se tady: ${meet}`)
      lines.push(
        '',
        attendance
          ? `Dejte mi prosím vědět, jestli přijdete: ${attendance}`
          : 'Kdyby vám čas nevyhovoval, napište mi a domluvíme jiný.',
      )
      break
    case 'soon': {
      const soon = minutesUntil(m.startsAt, now)
      const start = m.consultation ? 'začíná naše konzultace' : 'začíná naše schůzka'
      lines.push(soon === 'právě teď' ? `právě ${start}.` : `${soon} ${start}.`)
      if (meet) lines.push('', `Připojte se tady: ${meet}`)
      break
    }
    case 'moved':
      lines.push(`naši ${what} přesouváme na ${meetingToDay(m.startsAt)}.`)
      if (meet) lines.push('', `Odkaz na připojení zůstává stejný: ${meet}`)
      lines.push('', 'Kdyby vám nový čas nevyhovoval, napište mi.')
      break
    case 'cancelled':
      lines.push(
        `naši ${what} ${relativeWhen(m.startsAt, now)} rušíme.`,
        '',
        'Kdybyste chtěli domluvit jiný termín, stačí mi odepsat.',
      )
      break
  }
  lines.push('', SIGN)
  return lines.join('\n')
}

/**
 * Kterou zprávu nabídnout: těsně před začátkem „Začínáme", do 36 hodin
 * připomínku, jinak pozvánku. Po začátku nic.
 */
export function suggestedWhatsappKind(startsAt: string, now: Date = new Date()): WhatsappKind | null {
  const min = (Date.parse(startsAt) - now.getTime()) / 60_000
  if (!Number.isFinite(min) || min < -5) return null
  if (min <= 120) return 'soon'
  if (min <= 36 * 60) return 'h24'
  return 'invite'
}

/** Odkaz `wa.me` s hotovou zprávou, nebo `null`, když telefon nejde přečíst. */
export function whatsappMeetingHref(
  phone: string | null | undefined,
  kind: WhatsappKind,
  m: WhatsappMeeting,
  now: Date = new Date(),
): string | null {
  return whatsappHref(phone, whatsappMessage(kind, m, now))
}
