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
       AND to_jsonb(e) ->> 'organizer_member_id' IS NULL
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

// ─── Samo podle kalendáře (R-196) ─────────────────────────────────────────────

/**
 * Ke které schůzce nahrávka patří: schůzka s Meetem, která se s nahrávkou časem
 * kryje (s rezervou 15 minut na obě strany). Vyhrává největší překryv, pak
 * stejný kontakt, pak nejbližší začátek. Kontakt nahrávky, když chybí, se vezme
 * ze schůzky (hlavní kontakt, jinak první host s kontaktem), sloučený jako kořen.
 */
function pickSql(onlyIds: boolean): string {
  return `
    SELECT DISTINCT ON (v.id)
           v.id AS voice_id, e.id AS event_id, v.contact_id AS old_contact,
           coalesce(v.contact_id, (
             SELECT coalesce(c.merged_into, c.id) FROM contacts c
              WHERE c.id = coalesce(e.contact_id, (
                SELECT g.contact_id FROM meeting_guests g
                 WHERE g.event_id = e.id AND g.removed_at IS NULL AND g.contact_id IS NOT NULL
                 ORDER BY g.created_at LIMIT 1))
           )) AS new_contact
      FROM voice_meetings v
      CROSS JOIN LATERAL (
        SELECT greatest(v.started_at, coalesce(v.ended_at, v.started_at + coalesce(v.duration_ms, 0) * interval '1 millisecond')) AS ends
      ) r
      JOIN calendar_events e
        ON e.meet_url IS NOT NULL
       AND to_jsonb(e) ->> 'organizer_member_id' IS NULL
       AND e.starts_at < r.ends + interval '15 minutes'
       AND e.ends_at > v.started_at - interval '15 minutes'
     WHERE v.calendar_event_id IS NULL ${onlyIds ? 'AND v.id = ANY($1::uuid[])' : ''}
     ORDER BY v.id,
              extract(epoch FROM least(e.ends_at, r.ends) - greatest(e.starts_at, v.started_at)) DESC,
              (v.contact_id IS NOT NULL AND e.contact_id = v.contact_id) DESC,
              abs(extract(epoch FROM e.starts_at - v.started_at)), e.id`
}

export type RecordingLink = { voiceId: string; eventId: string; previousContactId: string | null }

/**
 * Přiřadí nahrávky bez schůzky ke schůzkám z kalendáře (`ids` = jen tyhle,
 * jinak všechny). Ručně přiřazenou nahrávku nemění. Vrací, co přiřadil, ať jde
 * vrátit (`unlinkRecordings`).
 */
export async function linkRecordingsToCalendar(ids?: string[]): Promise<RecordingLink[]> {
  if (ids && ids.length === 0) return []
  if (!(await voiceLinkAvailable())) return []
  const [rows] = await adminDb.batch([
    {
      text: `
        WITH pick AS (${pickSql(Boolean(ids))})
        UPDATE voice_meetings v
           SET calendar_event_id = p.event_id, contact_id = p.new_contact, updated_at = now()
          FROM pick p
         WHERE v.id = p.voice_id AND v.calendar_event_id IS NULL
        RETURNING v.id::text AS voice_id, p.event_id::text AS event_id, p.old_contact::text AS old_contact`,
      params: ids ? [ids] : [],
    },
  ])
  return (rows as { voice_id: string; event_id: string; old_contact: string | null }[]).map((r) => ({
    voiceId: r.voice_id,
    eventId: r.event_id,
    previousContactId: r.old_contact,
  }))
}

/** Kolik nahrávek bez schůzky jde přiřadit podle kalendáře (tlačítko v Proběhlých). */
export async function linkableRecordingsCount(): Promise<number> {
  if (!(await voiceLinkAvailable())) return 0
  const [rows] = await adminDb.batch([{ text: `SELECT count(*)::int AS n FROM (${pickSql(false)}) p`, params: [] }])
  return Number((rows as { n: number }[])[0]?.n ?? 0)
}

/** Zpět po `linkRecordingsToCalendar`: jen nahrávky, které jsou pořád u téže schůzky. */
export async function unlinkRecordings(links: RecordingLink[]): Promise<number> {
  if (links.length === 0 || !(await voiceLinkAvailable())) return 0
  const results = await adminDb.batch(
    links.map(
      (l) => ({
        text: `UPDATE voice_meetings SET calendar_event_id = NULL, contact_id = $3, updated_at = now()
                WHERE id = $1 AND calendar_event_id = $2 RETURNING id`,
        params: [l.voiceId, l.eventId, l.previousContactId],
      }),
    ),
  )
  return results.reduce((sum, rows) => sum + rows.length, 0)
}
