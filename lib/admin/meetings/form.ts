/**
 * Logika formuláře schůzky (R-177, SC02) bez Reactu, ať jde otestovat.
 * Běží v prohlížeči i na serveru; nic tu nesahá do databáze.
 */

/** Host ve formuláři: vybraný z Kontaktů (`contactId`), nebo nově napsaný. */
export type GuestDraft = {
  key: string
  contactId: string | null
  name: string
  email: string
  phone: string
}

/** Co jde na server: kontakt podle id, nebo údaje pro nový kontakt. */
export type GuestPayload = { contactId: string } | { name: string | null; email: string | null; phone: string | null }

/** Délky schůzky (15 minut až 12 hodin, služba víc nepustí). */
export const MEETING_DURATIONS = [15, 20, 30, 45, 60, 90, 120, 180, 240, 480, 720] as const

/** Nejbližší nabízená délka (termín z objednávky může mít třeba 50 minut). */
export function nearestDuration(minutes: number | null | undefined, fallback = 30): number {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return fallback
  return MEETING_DURATIONS.reduce((best, m) => (Math.abs(m - minutes) < Math.abs(best - minutes) ? m : best), MEETING_DURATIONS[0])
}

export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} minut`
  const hours = minutes / 60
  if (hours === 1) return '1 hodina'
  const text = Number.isInteger(hours) ? String(hours) : String(hours).replace('.', ',')
  return hours < 5 ? `${text} hodiny` : `${text} hodin`
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function looksLikeEmail(value: string): boolean {
  return EMAIL.test(value.trim())
}

/** Hosté, kterým může odejít pozvánka (mají e-mail). */
export function invitableGuests(guests: GuestDraft[]): GuestDraft[] {
  return guests.filter((g) => looksLikeEmail(g.email))
}

/** „Poslat pozvánku" dává smysl, jen když aspoň jeden host má e-mail. */
export function canSendInvites(guests: GuestDraft[]): boolean {
  return invitableGuests(guests).length > 0
}

/** Stejný kontakt nebo stejný e-mail dvakrát = jeden host. */
export function hasGuest(guests: GuestDraft[], candidate: Pick<GuestDraft, 'contactId' | 'email'>): boolean {
  const email = candidate.email.trim().toLowerCase()
  return guests.some(
    (g) =>
      (candidate.contactId !== null && g.contactId === candidate.contactId) ||
      (email !== '' && g.email.trim().toLowerCase() === email),
  )
}

export function guestPayload(guests: GuestDraft[]): GuestPayload[] {
  return guests.map((g) =>
    g.contactId
      ? { contactId: g.contactId }
      : { name: g.name.trim() || null, email: g.email.trim() || null, phone: g.phone.trim() || null },
  )
}

/** Výchozí název podle prvního hosta. */
export function defaultMeetingTitle(guests: GuestDraft[]): string {
  const first = guests[0]?.name.trim()
  return first ? `Schůzka: ${first}`.slice(0, 120) : 'Schůzka'
}

export type MeetingFormState = {
  title: string
  date: string
  time: string
  minutes: number
  guests: GuestDraft[]
  sendInvites: boolean
  subject: string
  intro: string
}

/** Chyba, kterou formulář ukáže před odesláním, nebo `null`. */
export function validateMeetingForm(s: MeetingFormState): string | null {
  if (s.guests.length === 0) return 'Přidejte aspoň jeden kontakt.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) {
    return 'Vyberte prosím den a čas schůzky.'
  }
  if (!(MEETING_DURATIONS as readonly number[]).includes(s.minutes)) return 'Schůzka může trvat 15 minut až 12 hodin.'
  if (!s.title.trim()) return 'Název je povinný.'
  const badEmail = s.guests.find((g) => g.email.trim() !== '' && !looksLikeEmail(g.email))
  if (badEmail) return `E-mail u ${badEmail.name.trim() || 'hosta'} nejde přečíst. Zkontrolujte ho prosím.`
  if (s.sendInvites && canSendInvites(s.guests) && (!s.subject.trim() || !s.intro.trim())) {
    return 'Doplňte prosím předmět a text pozvánky.'
  }
  return null
}
