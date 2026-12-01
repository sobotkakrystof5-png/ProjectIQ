import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { meetingWhen } from '@/lib/admin/meeting-email'
import { createNotification } from '@/lib/notifications'
import { safeHttpUrl } from '@/lib/security/html'
import { guestsAvailable } from '@/lib/admin/meetings/schema'

/**
 * Potvrzení účasti na schůzce (Z7, R-174, migrace 157).
 *
 * Klient dostane v pozvánce, ve zprávě o přesunu a v připomínce den předem
 * odkaz `/schuzka/<token>`. Token a stav drží trigger v databázi: po přesunu
 * vznikne nový token (starý odkaz vrací 404) a stav je zase „čeká".
 *
 * Od migrace 161 (R-177) má token **každý host** schůzky. Stránka hledá token
 * nejdřív u hostů, pak na události — odkazy rozeslané před migrací dál platí.
 *
 * - „Potřebuji jiný termín" → zvonek hned.
 * - Nepotvrzená schůzka 3 h před začátkem → zvonek jednou („zavolejte mu"),
 *   volá ho minutový spouštěč připomínek.
 */

export type AttendanceChoice = 'confirmed' | 'reschedule'

export function attendanceUrl(token: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.zakaziq.cz').replace(/\/+$/, '')
  return `${base}/schuzka/${token}`
}

function isMissingSchema(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703'
}

export type PublicMeeting = {
  startsAt: string
  endsAt: string
  /** Jen https, jinak null (odkaz se nevykreslí). */
  meetUrl: string | null
  attendance: 'pending' | 'confirmed' | 'reschedule'
  note: string | null
  past: boolean
}

/** Schůzka pro veřejnou stránku. Neznámý nebo zneplatněný token = `null` (404). */
export async function loadPublicMeeting(token: string, now: Date = new Date()): Promise<PublicMeeting | null> {
  type Row = { starts_at: string | Date; ends_at: string | Date; meet_url: string; attendance: string; attendance_note: string | null }
  let rows: Row[] = []
  try {
    if (await guestsAvailable()) {
      rows = await adminDb<Row>`
        SELECT e.starts_at, e.ends_at, e.meet_url, g.attendance, g.attendance_note
          FROM meeting_guests g
          JOIN calendar_events e ON e.id = g.event_id
         WHERE g.attendance_token = ${token} AND g.removed_at IS NULL
           AND e.meet_url IS NOT NULL AND g.attendance IS NOT NULL
      `
    }
    if (!rows[0]) {
      rows = await adminDb<Row>`
        SELECT starts_at, ends_at, meet_url, attendance, attendance_note
          FROM calendar_events
         WHERE attendance_token = ${token} AND meet_url IS NOT NULL AND attendance IS NOT NULL
      `
    }
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
  const row = rows[0]
  if (!row) return null
  const endsAt = new Date(row.ends_at)
  return {
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: endsAt.toISOString(),
    meetUrl: safeHttpUrl(row.meet_url),
    attendance: row.attendance as PublicMeeting['attendance'],
    note: row.attendance_note,
    past: endsAt.getTime() <= now.getTime(),
  }
}

export type RespondResult =
  | { ok: true; changed: boolean }
  | { ok: false; error: 'not_found' | 'past' }

/**
 * Odpověď klienta. Opakované potvrzení nic nezmění ani nepošle znovu
 * (idempotentní); zvonek jen při nové žádosti o jiný termín nebo nové zprávě.
 */
export async function respondAttendance(
  token: string,
  choice: AttendanceChoice,
  note: string | null,
  notify: typeof createNotification = createNotification,
): Promise<RespondResult> {
  const cleanNote = choice === 'reschedule' && note && note.trim() ? note.trim().slice(0, 500) : null
  type Row = { id: string; title: string; starts_at: string | Date; ends_at: string | Date; changed: number; guest_name?: string | null }
  let rows: Row[] = []
  try {
    if (await guestsAvailable()) {
      rows = await adminDb<Row>`
        WITH cur AS (
          SELECT g.id, g.name, e.title, e.starts_at, e.ends_at, g.attendance, g.attendance_note
            FROM meeting_guests g
            JOIN calendar_events e ON e.id = g.event_id
           WHERE g.attendance_token = ${token} AND g.removed_at IS NULL
             AND e.meet_url IS NOT NULL AND g.attendance IS NOT NULL
           FOR UPDATE OF g
        ), upd AS (
          UPDATE meeting_guests g
             SET attendance = ${choice}, attendance_at = now(), attendance_note = ${cleanNote}
            FROM cur
           WHERE g.id = cur.id
             AND cur.ends_at > now()
             AND NOT (cur.attendance = ${choice} AND coalesce(cur.attendance_note, '') = coalesce(${cleanNote}::text, ''))
          RETURNING g.id
        )
        SELECT cur.id::text AS id, cur.title, cur.starts_at, cur.ends_at, cur.name AS guest_name,
               (SELECT count(*) FROM upd)::int AS changed
          FROM cur
      `
    }
    if (!rows[0]) rows = await adminDb<Row>`
      WITH cur AS (
        SELECT id, title, starts_at, ends_at, attendance, attendance_note
          FROM calendar_events
         WHERE attendance_token = ${token} AND meet_url IS NOT NULL AND attendance IS NOT NULL
         FOR UPDATE
      ), upd AS (
        UPDATE calendar_events e
           SET attendance = ${choice}, attendance_at = now(), attendance_note = ${cleanNote}
          FROM cur
         WHERE e.id = cur.id
           AND cur.ends_at > now()
           AND NOT (cur.attendance = ${choice} AND coalesce(cur.attendance_note, '') = coalesce(${cleanNote}::text, ''))
        RETURNING e.id
      )
      SELECT cur.id::text AS id, cur.title, cur.starts_at, cur.ends_at, (SELECT count(*) FROM upd)::int AS changed
        FROM cur
    `
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: 'not_found' }
    throw err
  }
  const row = rows[0]
  if (!row) return { ok: false, error: 'not_found' }
  if (new Date(row.ends_at).getTime() <= Date.now()) return { ok: false, error: 'past' }
  const changed = row.changed > 0

  if (changed && choice === 'reschedule') {
    const when = meetingWhen(new Date(row.starts_at).toISOString())
    await notify({
      type: 'meeting_attendance',
      title: `${row.guest_name?.trim() || 'Klient'} chce jiný termín: ${row.title}`.slice(0, 200),
      body: (cleanNote ? `Místo ${when}. Napsal: „${cleanNote}"` : `Místo ${when}. Zprávu nenapsal, zavolejte mu.`).slice(0, 500),
      link: '/dashboard/calendar',
    })
  }
  return { ok: true, changed }
}

/**
 * Minutový spouštěč: nadcházející schůzka do 3 hodin, na kterou klient po
 * odeslané pozvánce nereagoval → jeden zvonek „zavolejte mu". Řádek si zamkne
 * UPDATE, takže ani souběžné běhy neupozorní dvakrát. Vrací počet upozornění.
 */
export async function warnUnconfirmedAttendance(notify: typeof createNotification = createNotification): Promise<number> {
  type Row = { title: string; starts_at: string | Date; meeting_phone: string | null }
  type GuestRow = { event_id: string; title: string; starts_at: string | Date; name: string | null; email: string | null; phone: string | null }
  let rows: Row[]
  let guestRows: GuestRow[] = []
  try {
    const migrated = await guestsAvailable()
    if (migrated) {
      // Hosté (migrace 161): jeden zvonek na schůzku se všemi, kdo nepotvrdili.
      guestRows = await adminDb<GuestRow>`
        UPDATE meeting_guests g
           SET attendance_warned_at = now()
          FROM calendar_events e
         WHERE e.id = g.event_id
           AND g.attendance = 'pending' AND g.attendance_warned_at IS NULL AND g.removed_at IS NULL
           AND g.invite_status = 'sent' AND e.meet_url IS NOT NULL
           AND e.starts_at > now() AND e.starts_at <= now() + interval '3 hours'
        RETURNING e.id::text AS event_id, e.title, e.starts_at, g.name, g.email, g.phone
      `
    }
    // Událost bez hostů (staré cesty). Schůzka s hosty se hlídá výš.
    const [legacy] = await adminDb.batch([
      {
        text: `UPDATE calendar_events e
                  SET attendance_warned_at = now()
                WHERE e.attendance = 'pending' AND e.attendance_warned_at IS NULL
                  AND e.invite_status = 'sent' AND e.meet_url IS NOT NULL
                  AND e.starts_at > now() AND e.starts_at <= now() + interval '3 hours'
                  ${migrated ? 'AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id)' : ''}
               RETURNING e.title, e.starts_at, e.meeting_phone`,
        params: [],
      },
    ])
    rows = legacy as unknown as Row[]
  } catch (err) {
    if (isMissingSchema(err)) return 0
    throw err
  }
  for (const r of rows) {
    const when = meetingWhen(new Date(r.starts_at).toISOString())
    await notify({
      type: 'meeting_attendance',
      title: `Klient nepotvrdil schůzku: ${r.title}`.slice(0, 200),
      body: `Začíná ${when}. Zavolejte mu${r.meeting_phone ? ` na ${r.meeting_phone}` : ''}, jestli přijde.`.slice(0, 500),
      link: '/dashboard/calendar',
    })
  }
  const byEvent = new Map<string, GuestRow[]>()
  for (const g of guestRows) byEvent.set(g.event_id, [...(byEvent.get(g.event_id) ?? []), g])
  for (const guests of byEvent.values()) {
    const first = guests[0]
    const when = meetingWhen(new Date(first.starts_at).toISOString())
    const names = guests.map((g) => g.name?.trim() || g.email || g.phone || 'host').join(', ')
    const call = guests.length === 1 && first.phone ? ` Zavolejte na ${first.phone}, jestli přijde.` : ' Zavolejte jim, jestli přijdou.'
    await notify({
      type: 'meeting_attendance',
      title: `Nepotvrdil schůzku: ${names}`.slice(0, 200),
      body: `${first.title}, začíná ${when}.${call}`.slice(0, 500),
      link: '/dashboard/calendar',
    })
  }
  return rows.length + byEvent.size
}
