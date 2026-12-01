import 'server-only'
import { adminDb } from '@/lib/admin/db'

/**
 * Je v databázi migrace 162 (hosté schůzky)? Bez ní jede kalendář po staru
 * (jedna adresa na události) a nic nespadne — stejně jako u migrace 105.
 *
 * Kladná odpověď se pamatuje po celou dobu běhu funkce (migrace se nevrací),
 * záporná ne: po nasazení migrace ji další požadavek pozná sám.
 */
let known = false

export function isMissingSchema(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703'
}

export async function guestsAvailable(): Promise<boolean> {
  if (known) return true
  try {
    await adminDb`SELECT (SELECT guest_id FROM meeting_reminders LIMIT 0), (SELECT id FROM meeting_guests LIMIT 0)`
    known = true
    return true
  } catch (err) {
    if (isMissingSchema(err)) return false
    throw err
  }
}

/** Jen pro testy, které pouštějí migraci uprostřed běhu. */
export function resetGuestsProbeForTests(): void {
  known = false
}

/**
 * Umí databáze nahrávku Voice u schůzky (`voice_meetings.calendar_event_id`,
 * migrace 139 + 162)? Bez ní výpisy schůzek nahrávky prostě neukážou.
 */
let voiceKnown = false

export async function voiceLinkAvailable(): Promise<boolean> {
  if (voiceKnown) return true
  try {
    await adminDb`SELECT calendar_event_id FROM voice_meetings LIMIT 0`
    voiceKnown = true
    return true
  } catch (err) {
    if (isMissingSchema(err)) return false
    throw err
  }
}

export function resetVoiceProbeForTests(): void {
  voiceKnown = false
}
