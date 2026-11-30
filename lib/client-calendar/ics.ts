import { safeHttpUrl } from '@/lib/security/html'
import type { CalendarItem } from './model'

/**
 * Soubor do kalendáře pro klienta (KP22, R-162, návrh N3): jedna událost ke
 * stažení a celý kalendář jako odběr přes tajný odkaz. Obsahuje jen to, co
 * klient vidí v prostoru — nikdy interní popis, kontakt ani ceny.
 *
 * Konzultace a události mají čas v UTC, termíny jsou celodenní. UID je pro
 * každou položku stálé, takže kalendář klienta při změně termínu přepíše
 * původní záznam místo založení druhého.
 */

const pad = (n: number) => String(n).padStart(2, '0')

function icsTime(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

/** 'YYYY-MM-DD' → 'YYYYMMDD' */
const icsDate = (day: string): string => day.replace(/-/g, '')

export function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** Řádky ICS nesmí být delší než 75 bajtů; delší se zalomí mezerou na začátku dalšího. */
export function icsFold(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line
  const parts: string[] = []
  let current = ''
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, 'utf8') > (parts.length === 0 ? 75 : 74)) {
      parts.push(current)
      current = ''
    }
    current += ch
  }
  parts.push(current)
  return parts.join('\r\n ')
}

export interface IcsOptions {
  /** Adresa aplikace bez lomítka na konci; z ní se skládají odkazy u termínů. */
  baseUrl?: string
  /** Do názvu přidat zakázku (klient jich má víc). */
  showProject?: boolean
  now?: Date
  /** Připomínka 15 minut předem u časovaných položek (jen u jednoho souboru). */
  alarm?: boolean
}

function veventLines(item: CalendarItem, options: IcsOptions): string[] {
  const now = options.now ?? new Date()
  const title = options.showProject ? `${item.title} · ${item.projectName}` : item.title
  // Odkaz na Meet jen z ověřené https adresy — do popisu ani do místa se jiný nedostane.
  const meet = safeHttpUrl(item.meetUrl, { httpsOnly: true })
  const description = [item.note, options.showProject ? null : `Zakázka: ${item.projectName}`, meet ? `Google Meet: ${meet}` : null]
    .filter(Boolean)
    .join('\n')
  const lines = ['BEGIN:VEVENT', `UID:klient-${item.key}@zakaziq.cz`, 'SEQUENCE:0', `DTSTAMP:${icsTime(now)}`]
  if (item.startsAt && item.endsAt) {
    lines.push(`DTSTART:${icsTime(new Date(item.startsAt))}`, `DTEND:${icsTime(new Date(item.endsAt))}`)
  } else {
    // Celodenní: konec je první den po termínu (RFC 5545, DTEND je výlučný).
    const [y, m, d] = item.day.split('-').map(Number)
    const next = new Date(Date.UTC(y, m - 1, d + 1))
    lines.push(
      `DTSTART;VALUE=DATE:${icsDate(item.day)}`,
      `DTEND;VALUE=DATE:${icsDate(`${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`)}`,
    )
  }
  lines.push(`SUMMARY:${icsEscape(title.slice(0, 200))}`)
  if (description) lines.push(`DESCRIPTION:${icsEscape(description.slice(0, 1000))}`)
  if (meet) lines.push(`LOCATION:${icsEscape(meet)}`, `URL:${meet}`)
  else if (options.baseUrl && item.href) {
    const link = safeHttpUrl(`${options.baseUrl}${item.href}`, { httpsOnly: true })
    if (link) lines.push(`URL:${link}`)
  }
  if (options.alarm && item.startsAt) {
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', `DESCRIPTION:${icsEscape(title.slice(0, 200))}`, 'END:VALARM')
  }
  lines.push('END:VEVENT')
  return lines
}

function wrap(name: string, body: string[], extra: string[] = []): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ZakazIQ//Klient//CS',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(name)}`,
    'X-WR-TIMEZONE:Europe/Prague',
    ...extra,
    ...body,
    'END:VCALENDAR',
    '',
  ]
  return lines.map(icsFold).join('\r\n')
}

/** Jedna událost ke stažení („Přidat do kalendáře"). */
export function buildItemIcs(item: CalendarItem, options: IcsOptions = {}): string {
  return wrap(item.title, veventLines(item, { ...options, alarm: options.alarm ?? true }))
}

/** Celý kalendář klienta jako odběr; kalendářová aplikace si ho znovu načte sama. */
export function buildCalendarFeed(name: string, items: CalendarItem[], options: IcsOptions = {}): string {
  return wrap(
    name,
    items.flatMap((item) => veventLines(item, { ...options, alarm: false })),
    ['REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'],
  )
}

/** Název souboru z názvu položky: jen písmena a číslice, aby nešlo podvrhnout hlavičku. */
export function icsFileName(item: Pick<CalendarItem, 'title'>): string {
  const ascii = item.title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^0-9A-Za-z]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return `${ascii || 'udalost'}.ics`
}
