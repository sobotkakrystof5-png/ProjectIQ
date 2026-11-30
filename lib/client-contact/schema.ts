import { z } from 'zod'
import { normalizePhone } from '@/lib/contacts/normalize'

/**
 * Kontakt na Kryštofa pro klienty (KP18, R-162, migrace 150).
 *
 * Jeden tvar pro formulář v Profilu, uložení do `admin_settings.client_contact`
 * a čtení z `portal.studio`. Bez `server-only`, používá ho i formulář
 * v prohlížeči. Dostupnost se počítá z pražského času, ne z času prohlížeče.
 */

export const WEEKDAYS = [
  { day: 1, short: 'Po', long: 'Pondělí' },
  { day: 2, short: 'Út', long: 'Úterý' },
  { day: 3, short: 'St', long: 'Středa' },
  { day: 4, short: 'Čt', long: 'Čtvrtek' },
  { day: 5, short: 'Pá', long: 'Pátek' },
  { day: 6, short: 'So', long: 'Sobota' },
  { day: 7, short: 'Ne', long: 'Neděle' },
] as const

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
// Stejný tvar adresy jako `mailtoHref` (lib/contacts/href.ts): nic, co by šlo
// v odkazu `mailto:` vyložit jako parametr.
const EMAIL = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/

export const hoursRowSchema = z
  .object({
    day: z.number().int().min(1).max(7),
    from: z.string().regex(TIME, 'Čas pište jako 9:00.'),
    to: z.string().regex(TIME, 'Čas pište jako 17:00.'),
  })
  .refine((r) => r.from < r.to, { message: 'Konec musí být po začátku.', path: ['to'] })

export type HoursRow = z.infer<typeof hoursRowSchema>

/** Uložený a zobrazovaný tvar. Prázdné pole = údaj není. */
export interface ClientContact {
  name: string | null
  phone: string | null
  email: string | null
  whatsapp: boolean
  hours: HoursRow[]
  /** Kdy Kryštof nahrál fotku do karty (KP24); bez fotky iniciály. Jen v prostoru (portal.studio). */
  photoAt?: string | null
}

/** Čas z formuláře může přijít jako `9:00`; uloží se jako `09:00`. */
const padTime = (v: unknown) => (typeof v === 'string' && /^\d:\d\d$/.test(v.trim()) ? `0${v.trim()}` : typeof v === 'string' ? v.trim() : v)

/** Vstup z formuláře v Profilu. Telefon se převede na `+420…`. */
export const clientContactInputSchema = z
  .object({
    name: z.string().trim().max(80, 'Jméno může mít nejvýš 80 znaků.').default(''),
    phone: z.string().trim().max(40).default(''),
    email: z.string().trim().max(160, 'E-mail je moc dlouhý.').default(''),
    whatsapp: z.boolean().default(false),
    hours: z
      .array(z.object({ day: z.number(), from: z.preprocess(padTime, z.string()), to: z.preprocess(padTime, z.string()) }).pipe(hoursRowSchema))
      .max(7)
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (v.phone !== '' && normalizePhone(v.phone) === null) {
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Telefonu nerozumím. Napište ho třeba jako 777 123 456.' })
    }
    if (v.email !== '' && !EMAIL.test(v.email)) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'E-mail nevypadá správně.' })
    }
    if (v.whatsapp && v.phone === '') {
      ctx.addIssue({ code: 'custom', path: ['whatsapp'], message: 'WhatsApp potřebuje telefon.' })
    }
    const days = v.hours.map((h) => h.day)
    if (new Set(days).size !== days.length) {
      ctx.addIssue({ code: 'custom', path: ['hours'], message: 'Každý den může být jen jednou.' })
    }
  })
  .transform(
    (v): ClientContact => ({
      name: v.name || null,
      phone: v.phone ? normalizePhone(v.phone) : null,
      email: v.email ? v.email.toLowerCase() : null,
      whatsapp: v.whatsapp,
      hours: [...v.hours].sort((a, b) => a.day - b.day),
    }),
  )

export type ClientContactInput = z.input<typeof clientContactInputSchema>

/** Je v kontaktu vůbec co ukázat? */
export const hasContact = (c: ClientContact | null): c is ClientContact => Boolean(c && (c.phone || c.email || c.name))

/** Uložený záznam (admin_settings nebo portal.studio) → kontakt. Poškozený = `null`. */
export function contactFromStored(raw: unknown): ClientContact | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null)
  const phone = normalizePhone(text(r.phone, 40))
  const email = text(r.email, 160)
  const hours = z.array(hoursRowSchema).safeParse(r.hours)
  const contact: ClientContact = {
    name: text(r.name, 80),
    phone,
    email: email && EMAIL.test(email) ? email : null,
    whatsapp: r.whatsapp === true && phone !== null,
    hours: hours.success ? [...hours.data].sort((a, b) => a.day - b.day) : [],
  }
  const photoAt = typeof r.photo_at === 'string' && !Number.isNaN(Date.parse(r.photo_at)) ? new Date(r.photo_at).toISOString() : null
  if (photoAt) contact.photoAt = photoAt
  return hasContact(contact) ? contact : null
}

/** Den v týdnu (1 = pondělí) a minuty od půlnoci v Praze. */
export function pragueWeekTime(at: Date = new Date()): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/**
 * Je Kryštof teď k zastižení? Bez nastavených hodin se to neví (`unknown`)
 * a klient žádnou větu o dostupnosti nevidí.
 */
export function availability(hours: HoursRow[], now: { day: number; minutes: number }): 'available' | 'away' | 'unknown' {
  if (hours.length === 0) return 'unknown'
  const today = hours.find((h) => h.day === now.day)
  if (!today) return 'away'
  return now.minutes >= toMinutes(today.from) && now.minutes < toMinutes(today.to) ? 'available' : 'away'
}

const clock = (t: string) => t.replace(/^0(\d)/, '$1')

/** „Po–Pá 9:00–17:00, So 9:00–12:00". Po sobě jdoucí dny se stejnými hodinami se spojí. */
export function formatHours(hours: HoursRow[]): string | null {
  if (hours.length === 0) return null
  const sorted = [...hours].sort((a, b) => a.day - b.day)
  const groups: { first: number; last: number; from: string; to: string }[] = []
  for (const h of sorted) {
    const prev = groups[groups.length - 1]
    if (prev && prev.last === h.day - 1 && prev.from === h.from && prev.to === h.to) prev.last = h.day
    else groups.push({ first: h.day, last: h.day, from: h.from, to: h.to })
  }
  const short = (d: number) => WEEKDAYS[d - 1].short
  return groups
    .map((g) => {
      const days = g.first === g.last ? short(g.first) : g.last === g.first + 1 ? `${short(g.first)}, ${short(g.last)}` : `${short(g.first)}–${short(g.last)}`
      return `${days} ${clock(g.from)}–${clock(g.to)}`
    })
    .join(', ')
}

/** Iniciály pro kolečko na kartě: „Kryštof Sobotka" → „KS". */
export function initials(name: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/** Adresa fotky v kartě Kryštofa pro klienta; `v` jen kvůli obnově mezipaměti po výměně. */
export const studioPhotoUrl = (photoAt: string): string => `/api/klient/foto?v=${encodeURIComponent(photoAt)}`
/** Adresa fotky pro admina v Profilu. */
export const adminStudioPhotoUrl = (photoAt: string): string => `/api/profil/foto?v=${encodeURIComponent(photoAt)}`
