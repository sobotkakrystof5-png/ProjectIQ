import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { normalizeEmail, normalizePhone, trimOrNull } from '@/lib/contacts/normalize'
import { remindersNote, renderMeetingEmail } from '@/lib/admin/meeting-email'
import { buildMeetingIcs } from '@/lib/admin/meeting-ics'
import { attendanceUrl } from '@/lib/admin/attendance'
import { icsSequence } from '@/lib/admin/meeting-reminders'
import { sendVizeonMail } from '@/lib/admin/vizeon-mail'

/**
 * Hosté schůzky (R-177, D-S2, migrace 161). Každý host má vlastní pozvánku,
 * připomínky a odkaz na potvrzení účasti. E-mail a telefon hosta se berou
 * z kontaktu (R-141); host bez kontaktu je jen jméno a adresa z formuláře.
 */

/** Host ke schůzce: existující kontakt, nebo údaje, ze kterých se kontakt založí. */
export type GuestRef =
  | { contactId: string }
  | { name?: string | null; email?: string | null; phone?: string | null }

export type ResolvedGuest = {
  contactId: string | null
  name: string | null
  email: string | null
  /** Mezinárodní tvar pro SMS, nebo `null`. */
  phone: string | null
  /** Telefon tak, jak ho Kryštof napsal (do Hovorů). */
  phoneRaw: string | null
}

export type MeetingGuest = {
  id: string
  eventId: string
  contactId: string | null
  name: string | null
  email: string | null
  phone: string | null
  inviteStatus: string | null
  inviteSentAt: string | null
  attendance: string | null
  attendanceAt: string | null
  attendanceNote: string | null
  removedAt: string | null
}

type ContactRow = { id: string; display_name: string | null; email: string | null; phone: string | null }

/**
 * Z odkazů na hosty udělá hosty s kontaktem. Existující kontakt dá svůj
 * e-mail a telefon (sloučený vede na cíl), nový se založí přes `ensureContact`.
 * Stejný e-mail nebo kontakt dvakrát = jeden host.
 */
export async function resolveGuests(refs: GuestRef[], seenAt: string): Promise<ResolvedGuest[]> {
  const out: ResolvedGuest[] = []
  for (const ref of refs) {
    let guest: ResolvedGuest | null = null
    if ('contactId' in ref) {
      const rows = await adminDb<ContactRow>`
        SELECT c.id::text AS id, c.display_name, c.email, c.phone
          FROM contacts s
          JOIN contacts c ON c.id = coalesce(nullif(to_jsonb(s) ->> 'merged_into', '')::uuid, s.id)
         WHERE s.id = ${ref.contactId}
      `
      const c = rows[0]
      if (!c) throw new GuestError('Kontakt nenalezen.')
      guest = {
        contactId: c.id,
        name: trimOrNull(c.display_name),
        email: normalizeEmail(c.email),
        phone: normalizePhone(c.phone),
        phoneRaw: trimOrNull(c.phone),
      }
    } else {
      const name = trimOrNull(ref.name ?? null)
      const email = normalizeEmail(ref.email ?? null)
      const phoneRaw = trimOrNull(ref.phone ?? null)
      if (!name && !email && !phoneRaw) continue
      const contactId = await ensureContact({ name, email, phone: phoneRaw, source: 'manual', seenAt })
      guest = { contactId, name, email, phone: normalizePhone(phoneRaw), phoneRaw }
    }
    const duplicate = out.some(
      (g) => (guest.contactId && g.contactId === guest.contactId) || (guest.email && g.email === guest.email),
    )
    if (!duplicate) out.push(guest)
  }
  return out
}

/** Chyba, kterou jde ukázat ve formuláři. */
export class GuestError extends Error {}

type GuestRow = {
  id: string
  event_id: string
  contact_id: string | null
  name: string | null
  email: string | null
  phone: string | null
  invite_status: string | null
  invite_sent_at: string | Date | null
  attendance: string | null
  attendance_at: string | Date | null
  attendance_note: string | null
  removed_at: string | Date | null
}

const isoOrNull = (v: string | Date | null) => (v ? new Date(v).toISOString() : null)

export function guestFromRow(r: GuestRow): MeetingGuest {
  return {
    id: r.id,
    eventId: r.event_id,
    contactId: r.contact_id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    inviteStatus: r.invite_status,
    inviteSentAt: isoOrNull(r.invite_sent_at),
    attendance: r.attendance,
    attendanceAt: isoOrNull(r.attendance_at),
    attendanceNote: r.attendance_note,
    removedAt: isoOrNull(r.removed_at),
  }
}

export const GUEST_COLUMNS = `g.id::text AS id, g.event_id::text AS event_id, g.contact_id::text AS contact_id, g.name, g.email,
  g.phone, g.invite_status, g.invite_sent_at, g.attendance, g.attendance_at, g.attendance_note, g.removed_at`

/** Hosté jedné schůzky v pořadí přidání (první = hlavní). */
export async function loadGuests(eventId: string, options: { withRemoved?: boolean } = {}): Promise<MeetingGuest[]> {
  const [rows] = await adminDb.batch([
    {
      text: `SELECT ${GUEST_COLUMNS} FROM meeting_guests g
              WHERE g.event_id = $1 ${options.withRemoved ? '' : 'AND g.removed_at IS NULL'}
              ORDER BY g.created_at, g.id`,
      params: [eventId],
    },
  ])
  return (rows as unknown as GuestRow[]).map(guestFromRow)
}

export type SendInviteResult = 'sent' | 'failed' | 'skipped'

/**
 * Pošle pozvánku jednomu hostovi, když dočkala odkladu na „Zpět". Řádek si
 * zamkne UPDATE `pending` → `sending` (dvakrát neodejde) a Resend dostane
 * klíč hosta. Odebraný host, zrušená schůzka nebo „Zpět" = `skipped`.
 *
 * `onFail`: `mark` zapíše „neodešla" hned (ruční Poslat znovu), `retry` vrátí
 * hosta do fronty a vyhodí chybu, ať to fronta odložených zpráv zkusí znovu.
 */
export async function sendGuestInvite(
  guestId: string,
  options: { send?: typeof sendVizeonMail; keySuffix?: string; onFail?: 'mark' | 'retry' } = {},
): Promise<SendInviteResult> {
  const send = options.send ?? sendVizeonMail
  const rows = await adminDb<{
    event_id: string
    email: string | null
    phone: string | null
    attendance_token: string | null
    invite_subject: string | null
    invite_body: string | null
    invite_demo_url: string | null
    meet_url: string
    starts_at: string | Date
    ends_at: string | Date
    reminders_on: boolean
  }>`
    UPDATE meeting_guests g SET invite_status = 'sending'
      FROM calendar_events e
     WHERE g.id = ${guestId} AND e.id = g.event_id
       AND g.invite_status = 'pending' AND g.invite_send_after <= now() AND g.removed_at IS NULL
       AND e.meet_url IS NOT NULL
    RETURNING e.id::text AS event_id, g.email, g.phone, g.attendance_token::text AS attendance_token,
              e.invite_subject, e.invite_body, e.invite_demo_url, e.meet_url, e.starts_at, e.ends_at, e.reminders_on
  `
  const row = rows[0]
  if (!row) return 'skipped'
  if (!row.email || !row.invite_subject || !row.invite_body) {
    await adminDb`UPDATE meeting_guests SET invite_status = 'cancelled' WHERE id = ${guestId}`
    return 'skipped'
  }

  const startsAt = new Date(row.starts_at).toISOString()
  const endsAt = new Date(row.ends_at).toISOString()
  const minutes = Math.round((new Date(row.ends_at).getTime() - new Date(row.starts_at).getTime()) / 60_000)
  let result: Awaited<ReturnType<typeof sendVizeonMail>>
  try {
    const { text, html } = renderMeetingEmail({
      intro: row.invite_body,
      startsAt,
      minutes,
      meetUrl: row.meet_url,
      demoUrl: row.invite_demo_url,
      note: row.reminders_on ? remindersNote(Boolean(row.phone)) : null,
      attendanceUrl: row.attendance_token ? attendanceUrl(row.attendance_token) : null,
    })
    const ics = buildMeetingIcs({
      eventId: row.event_id,
      startsAt,
      endsAt,
      title: 'Schůzka s Kryštofem Sobotkou (VIZEON)',
      meetUrl: row.meet_url,
      description: `Připojit se: ${row.meet_url}`,
      sequence: icsSequence(),
    })
    result = await send({
      to: row.email,
      subject: row.invite_subject,
      text,
      html,
      idempotencyKey: options.keySuffix ? `meeting-invite:${guestId}:${options.keySuffix}` : `meeting-invite:${guestId}`,
      attachments: [
        { filename: 'schuzka.ics', contentType: 'text/calendar; charset=utf-8; method=PUBLISH', content: Buffer.from(ics, 'utf8') },
      ],
    })
  } catch (err) {
    result = { ok: false, error: (err as Error).message }
  }

  if (result.ok) {
    await adminDb`
      UPDATE meeting_guests
         SET invite_status = 'sent', invite_sent_at = now(), invite_provider_id = ${result.id}, invite_error = NULL
       WHERE id = ${guestId}
    `
    return 'sent'
  }
  const error = result.error.slice(0, 300)
  if (options.onFail === 'retry') {
    await adminDb`UPDATE meeting_guests SET invite_status = 'pending', invite_error = ${error} WHERE id = ${guestId}`
    throw new Error(`Pozvánka neodešla: ${error}`)
  }
  await adminDb`UPDATE meeting_guests SET invite_status = 'failed', invite_error = ${error} WHERE id = ${guestId}`
  console.error('[meeting] Pozvánka hostovi neodešla:', error)
  return 'failed'
}

/**
 * „Poslat znovu" hostovi, jehož pozvánka neodešla, nebo podle webhooku Resendu
 * nedorazila (R-146). Doručenou pozvánku znovu neposílá.
 */
export async function resendGuestInvite(
  guestId: string,
  send: typeof sendVizeonMail = sendVizeonMail,
): Promise<SendInviteResult> {
  try {
    await adminDb`
      UPDATE meeting_guests g
         SET invite_status = 'pending', invite_send_after = now(), invite_error = NULL
       WHERE g.id = ${guestId} AND g.removed_at IS NULL
         AND (g.invite_status = 'failed'
              OR (g.invite_status = 'sent' AND EXISTS (
                    SELECT 1 FROM email_deliveries d
                     WHERE d.provider_id = g.invite_provider_id
                       AND d.status IN ('bounced', 'failed', 'suppressed'))))
    `
  } catch (err) {
    // Bez migrace 135 jde znovu poslat jen pozvánka, která neodešla.
    if ((err as { code?: string })?.code !== '42P01') throw err
    await adminDb`
      UPDATE meeting_guests SET invite_status = 'pending', invite_send_after = now(), invite_error = NULL
       WHERE id = ${guestId} AND invite_status = 'failed' AND removed_at IS NULL
    `
  }
  return sendGuestInvite(guestId, { send, keySuffix: `znovu-${Date.now()}`, onFail: 'mark' })
}
