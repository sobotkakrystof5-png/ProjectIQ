import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { voiceLinkAvailable } from './schema'

/**
 * Nahrávka ZakazIQ Voice u schůzky (R-177, D-S7, SC03). Vazba je
 * `voice_meetings.calendar_event_id` z migrace 162; bez ní (nebo bez tabulek
 * Voice) se nic nečte ani nezapisuje a obrazovky ukážou jen nahrávky.
 */

export type RecordingMeeting = { eventId: string; title: string; startsAt: string; meetUrl: string | null }

const iso = (v: unknown): string => new Date(v as string).toISOString()

/** Schůzka, ke které nahrávka patří, nebo `null`. */
export async function meetingOfRecording(voiceId: string): Promise<RecordingMeeting | null> {
  if (!(await voiceLinkAvailable())) return null
  const [row] = await adminDb<{ id: string; title: string; starts_at: string; meet_url: string | null }>`
    SELECT e.id::text AS id, e.title, e.starts_at, e.meet_url
      FROM voice_meetings v JOIN calendar_events e ON e.id = v.calendar_event_id
     WHERE v.id = ${voiceId}
  `
  return row ? { eventId: row.id, title: row.title, startsAt: iso(row.starts_at), meetUrl: row.meet_url } : null
}

/**
 * Návrh schůzek pro nahrávku bez schůzky: schůzky s Meetem, které začaly do
 * tří hodin od nahrávky. Napřed ty se stejným kontaktem (hlavní nebo host),
 * pak podle času.
 */
export async function recordingMeetingSuggestions(voiceId: string): Promise<RecordingMeeting[]> {
  if (!(await voiceLinkAvailable())) return []
  const rows = await adminDb<{ id: string; title: string; starts_at: string; meet_url: string | null }>`
    SELECT e.id::text AS id, e.title, e.starts_at, e.meet_url
      FROM voice_meetings v
      JOIN calendar_events e
        ON e.meet_url IS NOT NULL
       AND e.starts_at BETWEEN v.started_at - interval '3 hours' AND v.started_at + interval '3 hours'
     WHERE v.id = ${voiceId}
     ORDER BY (v.contact_id IS NOT NULL AND (e.contact_id = v.contact_id OR EXISTS (
                 SELECT 1 FROM meeting_guests g
                  WHERE g.event_id = e.id AND g.contact_id = v.contact_id AND g.removed_at IS NULL))) DESC,
              abs(extract(epoch FROM e.starts_at - v.started_at)), e.id
     LIMIT 5
  `
  return rows.map((r) => ({ eventId: r.id, title: r.title, startsAt: iso(r.starts_at), meetUrl: r.meet_url }))
}

export type AssignRecordingResult = 'ok' | 'no-recording' | 'no-meeting' | 'unavailable'

/**
 * Přiřadí nahrávku ke schůzce (`null` = odpojí). Cizí nebo neexistující id
 * neprojde: schůzka musí být událost s Meetem. Nahrávka bez kontaktu
 * převezme hlavní kontakt schůzky, ať shrnutí ví, komu patří.
 */
export async function assignRecording(voiceId: string, eventId: string | null): Promise<AssignRecordingResult> {
  if (!(await voiceLinkAvailable())) return 'unavailable'
  if (eventId === null) {
    const rows = await adminDb<{ id: string }>`
      UPDATE voice_meetings SET calendar_event_id = NULL, updated_at = now() WHERE id = ${voiceId} RETURNING id
    `
    return rows.length ? 'ok' : 'no-recording'
  }
  const rows = await adminDb<{ id: string }>`
    UPDATE voice_meetings v
       SET calendar_event_id = e.id, contact_id = coalesce(v.contact_id, e.contact_id), updated_at = now()
      FROM calendar_events e
     WHERE v.id = ${voiceId} AND e.id = ${eventId} AND e.meet_url IS NOT NULL
    RETURNING v.id
  `
  if (rows.length) return 'ok'
  const [exists] = await adminDb<{ id: string }>`SELECT id FROM voice_meetings WHERE id = ${voiceId}`
  return exists ? 'no-meeting' : 'no-recording'
}

export type LooseRecording = { id: string; title: string | null; startedAt: string; contactName: string | null; hasSummary: boolean }

/** Nahrávky bez schůzky (nejnovější první), pro „Nahrávky bez schůzky". */
export async function recordingsWithoutMeeting(limit = 50): Promise<LooseRecording[]> {
  if (!(await voiceLinkAvailable())) return []
  const rows = await adminDb<{ id: string; title: string | null; started_at: string; contact_name: string | null; has_summary: boolean }>`
    SELECT v.id::text AS id, v.title, v.started_at, c.display_name AS contact_name, v.summary IS NOT NULL AS has_summary
      FROM voice_meetings v LEFT JOIN contacts c ON c.id = v.contact_id
     WHERE v.calendar_event_id IS NULL
     ORDER BY v.started_at DESC
     LIMIT ${Math.min(Math.max(Math.trunc(limit), 1), 200)}
  `
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    startedAt: iso(r.started_at),
    contactName: r.contact_name,
    hasSummary: r.has_summary === true,
  }))
}
