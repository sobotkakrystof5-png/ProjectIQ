/**
 * Zprávy o schůzce přes WhatsApp (R-208, R-209).
 *
 * Text je šablona schválená v Metě: WhatsApp Business API dovolí první
 * zprávu klientovi poslat jen jako předem schválenou šablonu, ve které se
 * mění jen proměnné `{{1}}`, `{{2}}`… (termín, odkazy). Stejné znění proto
 * slouží třem věcem: náhledu v adminu, odeslání přes API (`whatsappApiParams`)
 * a ruční zprávě přes `wa.me` (`whatsappMessage`), kterou si Kryštof může
 * upravit a poslat ze svého čísla.
 *
 * **Když se tu změní text šablony, musí se stejně změnit i v Metě** (a znovu
 * schválit), jinak Meta odeslání odmítne. Znění pro Metu je v
 * `docs/admin/WHATSAPP-API.md`.
 *
 * Čistý modul bez serveru: používá ho panel v prohlížeči i server.
 */

import { meetingOnDay, meetingToDay, minutesUntil, relativeWhen, SIGNATURE } from '@/lib/admin/meeting-email'
import { whatsappHref } from '@/lib/contacts/href'

export type WhatsappKind = 'invite' | 'h24' | 'soon' | 'moved' | 'cancelled'

export const WHATSAPP_KINDS: WhatsappKind[] = ['invite', 'h24', 'soon', 'moved', 'cancelled']

export const WHATSAPP_KIND_LABELS: Record<WhatsappKind, string> = {
  invite: 'Pozvánka',
  h24: 'Připomínka',
  soon: 'Začínáme',
  moved: 'Přesun',
  cancelled: 'Zrušení',
}

/** Volby v panelu schůzky (zrušení se nabízí až po zrušení). */
export const WHATSAPP_PANEL_KINDS: WhatsappKind[] = ['invite', 'h24', 'soon', 'moved']

const SIGN = `${SIGNATURE[0]}, ${SIGNATURE[1]}`

/** Šablony v Metě: název a tělo s proměnnými. Jazyk `cs`, kategorie Utility. */
export const WHATSAPP_TEMPLATES: Record<WhatsappKind, { name: string; body: string }> = {
  invite: {
    name: 'schuzka_pozvanka',
    body: [
      'Dobrý den,',
      'děkuji za domluvu. Schůzku máme {{1}} přes Google Meet.',
      '',
      'Připojíte se tady: {{2}}',
      '',
      'Účast mi prosím potvrďte tady: {{3}}',
      '',
      'Těším se na vás.',
      SIGN,
    ].join('\n'),
  },
  h24: {
    name: 'schuzka_pripominka',
    body: [
      'Dobrý den,',
      'připomínám naši schůzku {{1}} přes Google Meet.',
      '',
      'Připojíte se tady: {{2}}',
      '',
      'Kdyby vám čas nevyhovoval, napište mi a domluvíme jiný.',
      SIGN,
    ].join('\n'),
  },
  soon: {
    name: 'schuzka_zaciname',
    body: ['Dobrý den,', 'naše schůzka začíná {{1}}.', '', 'Připojte se tady: {{2}}', SIGN].join('\n'),
  },
  moved: {
    name: 'schuzka_presun',
    body: [
      'Dobrý den,',
      'naši schůzku přesouváme na {{1}}.',
      '',
      'Odkaz na připojení zůstává stejný: {{2}}',
      '',
      'Kdyby vám nový čas nevyhovoval, napište mi.',
      SIGN,
    ].join('\n'),
  },
  cancelled: {
    name: 'schuzka_zruseni',
    body: [
      'Dobrý den,',
      'naši schůzku {{1}} rušíme.',
      '',
      'Kdybyste chtěli domluvit jiný termín, stačí mi odepsat.',
      SIGN,
    ].join('\n'),
  },
}

export type WhatsappMeeting = {
  startsAt: string
  meetUrl: string | null
  /** Odkaz „Potvrdit účast" hosta (R-174); pozvánka bez něj přes API nejde. */
  attendanceUrl?: string | null
}

function safeHttps(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** Hodnoty proměnných šablony; `null` = chybí (odkaz jen https). */
export function whatsappParams(kind: WhatsappKind, m: WhatsappMeeting, now: Date = new Date()): (string | null)[] {
  const meet = safeHttps(m.meetUrl)
  switch (kind) {
    case 'invite':
      return [meetingOnDay(m.startsAt), meet, safeHttps(m.attendanceUrl)]
    case 'h24':
      return [relativeWhen(m.startsAt, now), meet]
    case 'soon':
      return [minutesUntil(m.startsAt, now), meet]
    case 'moved':
      return [meetingToDay(m.startsAt), meet]
    case 'cancelled':
      return [relativeWhen(m.startsAt, now)]
  }
}

/** Proměnné pro API, nebo `null`, když některá chybí (pak jen ruční zpráva). */
export function whatsappApiParams(kind: WhatsappKind, m: WhatsappMeeting, now: Date = new Date()): string[] | null {
  const params = whatsappParams(kind, m, now)
  return params.every((p): p is string => typeof p === 'string' && p.length > 0) ? params : null
}

/**
 * Text zprávy: šablona s doplněnými proměnnými. Řádek s chybějící
 * proměnnou (třeba bez odkazu na účast) vypadne i s prázdným řádkem před ním.
 */
export function whatsappMessage(kind: WhatsappKind, m: WhatsappMeeting, now: Date = new Date()): string {
  const params = whatsappParams(kind, m, now)
  const out: string[] = []
  for (const line of WHATSAPP_TEMPLATES[kind].body.split('\n')) {
    const missing = [...line.matchAll(/\{\{(\d+)\}\}/g)].some((x) => !params[Number(x[1]) - 1])
    if (missing) {
      if (out.length > 0 && out[out.length - 1] === '') out.pop()
      continue
    }
    out.push(line.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1] as string))
  }
  return out.join('\n')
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

/** Poslední zpráva přes API u hosta (panel schůzky). */
export type WhatsappSent = { kind: WhatsappKind; at: string; ok: boolean; error: string | null }
