/**
 * E-mail klientovi se schůzkou (R-112): termín, odkaz na Google Meet,
 * ukázka webu a web VIZEONu. Čistá funkce — stejný text ukáže náhled
 * v okně „Domluvit schůzku" i odeslaný e-mail.
 *
 * Úvodní text píše (nebo upravuje) Kryštof; všechno ostatní doplní kód, ať
 * odkaz na schůzku nikdy nechybí a nedá se splést. Všechno, co jde do HTML,
 * se escapuje; odkazy jen https.
 */

import { escapeHtml } from '@/lib/security/html'
import {
  mailBox,
  mailButton,
  mailFact,
  mailLink,
  mailOutlineButton,
  mailP,
  mailSignature,
  vizeonMail,
} from '@/lib/vizeon/email'

export const VIZEON_WEB = 'https://vizeon.cz'
export const SIGNATURE = ['Kryštof Sobotka', 'VIZEON', 'krystof@vizeon.cz']

const PRAGUE = 'Europe/Prague'

/** „čtvrtek 20. listopadu v 15:00" */
export function meetingWhen(startsAt: string): string {
  const at = new Date(startsAt)
  const day = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, weekday: 'long', day: 'numeric', month: 'long' }).format(at)
  const time = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, hour: 'numeric', minute: '2-digit' }).format(at)
  return `${day} v ${time}`
}

export function defaultSubject(startsAt: string): string {
  return `Naše schůzka ${meetingWhen(startsAt)}`
}

/** „pondělí 17. listopadu" — den hovoru s robotem, pražský čas. */
export function callDay(at: string): string {
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(at),
  )
}

/**
 * Úvod e-mailu. Kryštof ho může přepsat; den hovoru (R-118) je v něm, ať
 * klient hned ví, na co navazujeme.
 */
export function defaultIntro(hasDemo: boolean, lastCallAt: string | null = null): string {
  // Po „Dobrý den," pokračuje věta malým písmenem.
  const opening =
    lastCallAt && !Number.isNaN(Date.parse(lastCallAt))
      ? `navazuji na náš telefonát z ${callDay(lastCallAt)}.`
      : 'děkuji za domluvu.'
  const body = hasDemo
    ? 'Jak jsme se domluvili, posílám ukázku webu, kterou jsme pro vás připravili, a odkaz na naši konzultaci.'
    : 'Posílám odkaz na naši konzultaci.'
  return ['Dobrý den,', '', `${opening} ${body}`, '', 'Těším se na vás.'].join('\n')
}

export type MeetingEmailInput = {
  intro: string
  startsAt: string
  minutes: number
  meetUrl: string
  demoUrl: string | null
  /** Věta pod odkazem, třeba že přijdou připomínky (R-137). Píše ji kód. */
  note?: string | null
  /** Odkaz „Potvrdit účast" (Z7, R-174). Bez migrace 157 null. */
  attendanceUrl?: string | null
  /** Klient už účast potvrdil — místo výzvy jen poděkování. */
  attendanceConfirmed?: boolean
}

// Den v týdnu ve 4. pádě a s předložkou: „ve čtvrtek", „ve středu", „na neděli".
const WEEKDAY_ACC: Record<string, string> = {
  pondělí: 'pondělí',
  úterý: 'úterý',
  středa: 'středu',
  čtvrtek: 'čtvrtek',
  pátek: 'pátek',
  sobota: 'sobotu',
  neděle: 'neděli',
}

function dayAndTime(startsAt: string): { weekday: string; rest: string } {
  const at = new Date(startsAt)
  const nominative = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, weekday: 'long' }).format(at)
  const date = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, day: 'numeric', month: 'long' }).format(at)
  const time = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, hour: 'numeric', minute: '2-digit' }).format(at)
  return { weekday: WEEKDAY_ACC[nominative] ?? nominative, rest: `${date} v ${time}` }
}

/** „ve čtvrtek 20. listopadu v 15:00", „v pondělí 23. listopadu v 9:00". */
export function meetingOnDay(startsAt: string): string {
  const { weekday, rest } = dayAndTime(startsAt)
  return `${weekday === 'středu' || weekday === 'čtvrtek' ? 've' : 'v'} ${weekday} ${rest}`
}

/** Po „na": „čtvrtek 20. listopadu v 15:00", „středu 19. listopadu v 15:00". */
export function meetingToDay(startsAt: string): string {
  const { weekday, rest } = dayAndTime(startsAt)
  return `${weekday} ${rest}`
}

/** Věta o připomínkách do pozvánky; bez SMS jen e-mail. */
export function remindersNote(withSms: boolean): string {
  return withSms
    ? 'Den předem a těsně před začátkem vám pošlu připomínku e-mailem a SMS.'
    : 'Den předem a hodinu před začátkem vám pošlu připomínku e-mailem.'
}

/**
 * Úvod pozvánky na schůzku založenou z kalendáře (R-137). Kryštof ho před
 * odesláním upraví; termín je v něm proto, aby šel přepsat i s ním.
 */
export function calendarIntro(startsAt: string, hasDemo: boolean): string {
  const demo = hasDemo ? ' Ukázku webu si můžete otevřít už teď, odkaz je taky níže.' : ''
  return [
    'Dobrý den,',
    '',
    `děkuji za domluvu. Schůzku máme ${meetingOnDay(startsAt)} přes Google Meet. Odkaz najdete níže, nic instalovat nemusíte.`,
    '',
    `Doporučuji připojit se z počítače, ať dobře vidíte, co budu ukazovat.${demo}`,
    '',
    'Těším se na vás.',
  ].join('\n')
}

// ─── Připomínky (R-137) ───────────────────────────────────────────────────────
// Skládají se až při odeslání z aktuálního času schůzky a z aktuálního `now`,
// takže po přesunu termínu i po zpožděném odeslání říkají pravdu.

export type ReminderKind = 'h24' | 'h1' | 'm10' | 'changed'

function pragueDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: PRAGUE }).format(d)
}

function pragueTime(d: Date): string {
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, hour: 'numeric', minute: '2-digit' }).format(d)
}

/** „dnes v 15:00", „zítra v 15:00", jinak „ve čtvrtek 20. listopadu v 15:00". */
export function relativeWhen(startsAt: string, now: Date): string {
  const at = new Date(startsAt)
  const day = pragueDay(at)
  if (day === pragueDay(now)) return `dnes v ${pragueTime(at)}`
  if (day === pragueDay(new Date(now.getTime() + 86_400_000))) return `zítra v ${pragueTime(at)}`
  return meetingOnDay(startsAt)
}

/** Krátký tvar pro SMS: „dnes v 15:00", „zítra v 15:00", „čt 20.11. v 15:00". */
function shortWhen(startsAt: string, now: Date): string {
  const rel = relativeWhen(startsAt, now)
  if (rel.startsWith('dnes') || rel.startsWith('zítra')) return rel
  const at = new Date(startsAt)
  const wd = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, weekday: 'short' }).format(at)
  const dm = new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAGUE, day: 'numeric', month: 'numeric' })
    .format(at)
    .replace(/\s/g, '')
  return `${wd} ${dm} v ${pragueTime(at)}`
}

/** „za hodinu", „za 25 minut", „právě teď" — nad 10 minut zaokrouhleno na 5. */
export function minutesUntil(startsAt: string, now: Date): string {
  const min = Math.round((new Date(startsAt).getTime() - now.getTime()) / 60_000)
  if (min >= 50) return 'za hodinu'
  if (min <= 2) return 'právě teď'
  const rounded = min < 10 ? min : Math.round(min / 5) * 5
  return `za ${rounded} minut`
}

export function reminderSubject(kind: ReminderKind, startsAt: string, now: Date): string {
  const time = pragueTime(new Date(startsAt))
  switch (kind) {
    case 'h24':
      return `Připomínka: naše schůzka ${relativeWhen(startsAt, now)}`
    case 'h1':
    case 'm10': {
      const soon = minutesUntil(startsAt, now)
      return soon === 'právě teď' ? `Začínáme (${time})` : `Začínáme ${soon} (${time})`
    }
    case 'changed':
      return `Schůzku přesouváme na ${meetingToDay(startsAt)}`
  }
}

export function reminderIntro(
  kind: ReminderKind,
  startsAt: string,
  now: Date,
  attendance: { link: boolean; confirmed: boolean } = { link: false, confirmed: false },
): string {
  switch (kind) {
    case 'h24':
      return [
        'Dobrý den,',
        '',
        `připomínám naši schůzku ${relativeWhen(startsAt, now)}. Spojíme se přes Google Meet, odkaz je níže.`,
        '',
        'Doporučuji připojit se z počítače, ať dobře vidíte, co budu ukazovat.',
        '',
        attendance.confirmed
          ? 'Děkuji, že jste účast potvrdili. Kdyby se něco změnilo, dejte mi vědět odkazem níže.'
          : attendance.link
            ? 'Dejte mi prosím vědět odkazem níže, jestli přijdete. Kdyby vám čas nevyhovoval, napište tam, co by se vám hodilo.'
            : 'Kdyby vám čas nevyhovoval, odpovězte prosím na tento e-mail a domluvíme jiný.',
      ].join('\n')
    case 'h1':
    case 'm10': {
      const soon = minutesUntil(startsAt, now)
      const lead = soon === 'právě teď' ? 'naše schůzka právě začíná' : `${soon} začíná naše schůzka`
      return ['Dobrý den,', '', `${lead}. Stačí kliknout na tlačítko níže a jste připojení.`].join('\n')
    }
    case 'changed':
      return [
        'Dobrý den,',
        '',
        `naši schůzku přesouváme na ${meetingToDay(startsAt)}. Odkaz na připojení zůstává stejný.`,
        '',
        'V příloze je soubor do kalendáře s novým časem.',
      ].join('\n')
  }
}

function plainLength(s: string): number {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').length
}

/**
 * Text SMS (diakritiku odstraní až `toSmsText`). Vybere se první varianta,
 * která se vejde do jedné SMS, ať odkaz na schůzku nikdy neusekne.
 */
export function reminderSms(kind: ReminderKind, startsAt: string, meetUrl: string, now: Date): string {
  const when = shortWhen(startsAt, now)
  const time = pragueTime(new Date(startsAt))
  const signs = ['Kryštof Sobotka, VIZEON', 'Kryštof, VIZEON', 'VIZEON']
  let bodies: string[]
  switch (kind) {
    case 'h24':
      bodies = [`Dobrý den, připomínám naši schůzku ${when} přes Google Meet: ${meetUrl}`, `Schůzka ${when}: ${meetUrl}`]
      break
    case 'h1':
    case 'm10': {
      const soon = minutesUntil(startsAt, now)
      const lead =
        soon === 'právě teď' ? `Právě začínáme (${time})` : `${soon[0].toUpperCase()}${soon.slice(1)} začínáme (${time})`
      bodies = [`${lead}. Připojte se tady: ${meetUrl}`, `${lead}: ${meetUrl}`]
      break
    }
    case 'changed':
      bodies = [
        `Dobrý den, naši schůzku přesouváme na ${when}. Odkaz zůstává: ${meetUrl}`,
        `Schůzka je nově ${when}: ${meetUrl}`,
      ]
      break
  }
  for (const body of bodies) {
    for (const sign of signs) {
      const text = `${body} ${sign}`
      if (plainLength(text) <= 160) return text
    }
  }
  return bodies[bodies.length - 1]
}

function safeHttps(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

export function renderMeetingEmail(input: MeetingEmailInput): { text: string; html: string } {
  const when = `${meetingWhen(input.startsAt)} (${input.minutes} minut)`
  const meet = safeHttps(input.meetUrl)
  if (!meet) throw new Error('Odkaz na schůzku musí začínat https://.')
  const demo = safeHttps(input.demoUrl)
  const intro = input.intro.trim()
  const note = input.note?.trim() || null
  const attend = safeHttps(input.attendanceUrl ?? null)
  const attendText = input.attendanceConfirmed ? 'Účast máte potvrzenou. Změna termínu:' : 'Přijdete? Potvrďte účast, nebo požádejte o jiný termín:'

  const text = [
    intro,
    '',
    `Kdy: ${when}`,
    `Připojit se: ${meet}`,
    'Stačí kliknout na odkaz ve správný čas.',
    ...(note ? [note] : []),
    ...(attend ? ['', `${attendText} ${attend}`] : []),
    ...(demo ? ['', `Ukázka vašeho webu: ${demo}`] : []),
    `Náš web: ${VIZEON_WEB}`,
    '',
    ...SIGNATURE,
  ].join('\n')

  const introHtml = intro
    .split(/\n{2,}/)
    .map((block) => mailP(escapeHtml(block).replace(/\n/g, '<br>')))
    .join('')

  const html = vizeonMail(
    introHtml +
      mailBox(
        mailFact('Kdy', when) +
          mailButton(meet, 'Připojit se ke schůzce') +
          `<p style="margin:14px 0 0;font-size:14px">Stačí kliknout ve správný čas. Odkaz: ${mailLink(meet, meet)}</p>` +
          (note ? `<p style="margin:8px 0 0;font-size:14px">${escapeHtml(note)}</p>` : ''),
      ) +
      (attend
        ? input.attendanceConfirmed
          ? mailP(`Účast máte potvrzenou, děkuji. Kdyby se něco změnilo: ${mailLink(attend, 'změnit termín')}`)
          : `<p style="margin:0 0 10px">Přijdete? Dejte mi prosím vědět jedním kliknutím.</p>` +
            `<p style="margin:0 0 24px">${mailOutlineButton(attend, 'Potvrdit účast nebo změnit termín')}</p>`
        : '') +
      (demo ? mailP(`Ukázka vašeho webu: ${mailLink(demo, demo)}`) : '') +
      mailP(`Náš web: ${mailLink(VIZEON_WEB, 'vizeon.cz')}`) +
      mailSignature(SIGNATURE),
  )

  return { text, html }
}

// ─── Zrušení schůzky ──────────────────────────────────────────────────────────
// Neutrální text: hodí se, ať schůzku zrušil klient, nebo Kryštof. Odkaz na
// Meet se nepřikládá — schůzka se konat nebude.

export function cancelSubject(startsAt: string, now: Date): string {
  return `Schůzku ${relativeWhen(startsAt, now)} rušíme`
}

export function cancelIntro(startsAt: string, now: Date): string {
  return [
    'Dobrý den,',
    '',
    `potvrzuji, že naši schůzku ${relativeWhen(startsAt, now)} rušíme.`,
    '',
    'Kdybyste chtěli domluvit jiný termín, stačí odpovědět na tento e-mail.',
    '',
    'V příloze je soubor, který schůzku odebere z vašeho kalendáře.',
  ].join('\n')
}

export function cancelSms(startsAt: string, now: Date): string {
  const when = shortWhen(startsAt, now)
  const signs = ['Kryštof Sobotka, VIZEON', 'Kryštof, VIZEON', 'VIZEON']
  const bodies = [
    `Dobrý den, naši schůzku ${when} rušíme. Kdybyste chtěli jiný termín, odpovězte mi.`,
    `Dobrý den, naši schůzku ${when} rušíme.`,
    `Schůzka ${when} je zrušená.`,
  ]
  for (const body of bodies) {
    for (const sign of signs) {
      const text = `${body} ${sign}`
      if (plainLength(text) <= 160) return text
    }
  }
  return bodies[bodies.length - 1]
}

/** E-mail o zrušení: úvod, web VIZEONu a podpis, bez tlačítka na připojení. */
export function renderCancelEmail(intro: string): { text: string; html: string } {
  const body = intro.trim()
  const text = [body, '', `Náš web: ${VIZEON_WEB}`, '', ...SIGNATURE].join('\n')
  const introHtml = body
    .split(/\n{2,}/)
    .map((block) => mailP(escapeHtml(block).replace(/\n/g, '<br>')))
    .join('')
  const html = vizeonMail(introHtml + mailP(`Náš web: ${mailLink(VIZEON_WEB, 'vizeon.cz')}`) + mailSignature(SIGNATURE))
  return { text, html }
}
