import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { addIsoDays, getPragueTodayISO } from '@/lib/prague-time'
import { isMissingVoiceSchema } from './devices'
import { analyzeMeeting } from './meeting-analysis'
import type { MeetingTurnRow } from './meeting-transcript'
import { toTurnRow, type TurnDbRow } from './meetings'
import { OVERVIEW_MEETINGS_MAX, periodDays, summarizeMeetings, type AnalyzedMeeting, type MeetingPeriod, type MeetingsOverview } from './meeting-overview'
import { PENDING_SQL, type VoiceLoad } from './queries'
import { pragueDayStart } from './stats'

/**
 * ZakazIQ Voice — rozbor schůzek za období (R-204): jedna dávka (R-092)
 * se schůzkami, jejich promluvami a počtem návrhů k Učení. Rozbor každé
 * schůzky se počítá tou samou funkcí jako v detailu, takže čísla sedí.
 * Text promluv se nikam neukládá ani neloguje; načítá se jen u promluv s textem.
 */

type MeetingDbRow = {
  id: string
  title: string | null
  started_at: string
  duration_ms: number | null
  status: 'recording' | 'done'
  contact_name: string | null
}

export async function loadMeetingsOverview(
  period: MeetingPeriod,
  today = getPragueTodayISO(),
): Promise<VoiceLoad<MeetingsOverview>> {
  const fromDay = addIsoDays(today, -(periodDays(period) - 1))
  const from = pragueDayStart(fromDay)
  try {
    const [meetingRows, turnRows, pendingRows] = await adminDb.batch([
      q`SELECT m.id, m.title, m.started_at, m.duration_ms, m.status, c.display_name AS contact_name
        FROM voice_meetings m
        LEFT JOIN contacts c ON c.id = m.contact_id
        WHERE m.started_at >= ${from}
        ORDER BY m.started_at DESC
        LIMIT ${OVERVIEW_MEETINGS_MAX + 1}`,
      q`SELECT t.meeting_id, t.track, t.idx, t.start_ms, t.duration_ms, t.speech_ms, t.status,
               CASE WHEN t.status = 'ok' THEN t.text END AS text
        FROM voice_meeting_turns t
        WHERE t.meeting_id IN (
          SELECT id FROM voice_meetings WHERE started_at >= ${from} ORDER BY started_at DESC LIMIT ${OVERVIEW_MEETINGS_MAX}
        )`,
      PENDING_SQL,
    ])
    const rows = meetingRows as MeetingDbRow[]
    const capped = rows.length > OVERVIEW_MEETINGS_MAX
    const turnsBy = new Map<string, MeetingTurnRow[]>()
    for (const t of turnRows as (TurnDbRow & { meeting_id: string })[]) {
      const list = turnsBy.get(String(t.meeting_id)) ?? []
      list.push(toTurnRow(t))
      turnsBy.set(String(t.meeting_id), list)
    }
    const meetings: AnalyzedMeeting[] = rows.slice(0, OVERVIEW_MEETINGS_MAX).map((r) => ({
      id: String(r.id),
      title: r.title,
      startedAt: new Date(r.started_at).toISOString(),
      status: r.status,
      contactName: r.contact_name?.trim() || null,
      analysis: analyzeMeeting(turnsBy.get(String(r.id)) ?? [], r.duration_ms === null ? null : Number(r.duration_ms)),
    }))
    const pending = Number((pendingRows[0] as { n?: number } | undefined)?.n ?? 0)
    return { ok: true, pending, data: summarizeMeetings(meetings, { period, from: fromDay, to: today, capped }) }
  } catch (err) {
    if (isMissingVoiceSchema(err)) return { ok: false, reason: 'missing_tables' }
    throw err
  }
}
