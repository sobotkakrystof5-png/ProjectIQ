import 'server-only'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import {
  DEFAULT_SPEAKERS,
  buildTranscript,
  transcriptCheck,
  transcriptText,
  transcriptWords,
  type MeetingTrack,
  type MeetingTurnRow,
  type SpeakerNames,
  type TranscriptBlock,
  type TranscriptCheck,
} from './meeting-transcript'
import { suggestContacts } from '@/lib/admin/contacts'
import type { MeetingCreateInput, MeetingTurnMeta, MeetingTurnOutcome } from './meeting-turn'
import { parseStoredSummary, summaryText, type MeetingSummary } from './meeting-summary'
import {
  AUTO_SUMMARY_WINDOW_MS,
  MIN_AUTO_SUMMARY_WORDS,
  parseShares,
  shareMessage,
  shareSubject,
  type MeetingShare,
} from './meeting-share'
import { isAiConfigured } from '@/lib/ai/models'
import {
  analyzeMeeting,
  meetingInsights,
  meetingMoments,
  timelineSegments,
  type MeetingAnalysis,
  type MeetingMoments,
  type TimelineSegment,
} from './meeting-analysis'
import { telDigits } from '@/lib/contacts/href'
import { voiceLinkAvailable } from '@/lib/admin/meetings/schema'
import { EMPTY_MEETING_CONTEXT, type MeetingSttContext } from './meeting-context'

/**
 * ZakazIQ Voice — schůzky (R-151, migrace 139): databáze schůzek a promluv.
 *
 * Mac smí jen svoje schůzky (`device_id`), admin všechny. Text se nikdy
 * nelogguje. Čtení v dávkách přes `adminDb` (R-092).
 */

const iso = (value: unknown): string | null => (value ? new Date(value as string).toISOString() : null)

export interface MeetingListItem {
  id: string
  title: string | null
  startedAt: string
  durationMs: number | null
  status: 'recording' | 'done'
  appName: string | null
  contactName: string | null
  hasSummary: boolean
  turns: number
}

export interface MeetingDetail extends MeetingListItem {
  endedAt: string | null
  contactId: string | null
  /** E-mail a telefon z kontaktu (kořene sloučených), kam jde shrnutí. */
  contactEmail: string | null
  contactPhone: string | null
  /** Číslo pro `wa.me` (mezinárodní tvar bez „+"), nebo `null`. */
  contactWhatsapp: string | null
  /** Kdy a komu shrnutí odešlo e-mailem (nejnovější první). */
  shares: MeetingShare[]
  blocks: (TranscriptBlock & { label: string })[]
  transcript: string
  words: number
  summary: MeetingSummary | null
  summaryText: string | null
  summaryAt: string | null
  costUsd: number
  /** Promluvy, u kterých přepis selhal (Mac je pošle znovu). */
  failedTurns: number
  /** Slyšel Mac obě strany? Kontrola po schůzce. */
  check: TranscriptCheck
  /** Předvyplněná zpráva klientovi ze shrnutí (e-mail i WhatsApp). Bez shrnutí `null`. */
  share: { subject: string; body: string } | null
  /** Shrnutí se po konci schůzky připravuje samo (`meeting-auto.ts`); Mac i admin se mají podívat znovu. */
  summaryPending: boolean
  /** Rozbor schůzky (R-204), jen když si ho volající řekne (`withAnalysis`); Mac ho nedostává. */
  analysis?: MeetingAnalysisView
}

/** Rozbor pro detail v adminu: čísla, momenty, časová osa a věty. */
export interface MeetingAnalysisView {
  stats: MeetingAnalysis
  moments: MeetingMoments
  timeline: Record<MeetingTrack, TimelineSegment[]>
  insights: string[]
}

type MeetingRow = {
  id: string
  title: string | null
  started_at: string
  ended_at: string | null
  duration_ms: number | null
  status: 'recording' | 'done'
  app_name: string | null
  contact_id: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  summary: unknown
  summary_at: string | null
  cost_usd: string | number
  turns: string | number
}

const toListItem = (r: MeetingRow): MeetingListItem => ({
  id: r.id,
  title: r.title,
  startedAt: iso(r.started_at) ?? '',
  durationMs: r.duration_ms === null ? null : Number(r.duration_ms),
  status: r.status,
  appName: r.app_name,
  contactName: r.contact_name,
  hasSummary: r.summary !== null,
  turns: Number(r.turns),
})

// `q` neumí skládat kusy dotazů, proto hotový text a parametry ručně.
const MEETING_SELECT = `
  SELECT m.id, m.title, m.started_at, m.ended_at, m.duration_ms, m.status, m.app_name, m.contact_id,
         c.display_name AS contact_name, cr.email AS contact_email, cr.phone AS contact_phone,
         m.summary, m.summary_at, m.cost_usd,
         (SELECT count(*) FROM voice_meeting_turns t WHERE t.meeting_id = m.id AND t.status = 'ok') AS turns
  FROM voice_meetings m
  LEFT JOIN contacts c ON c.id = m.contact_id
  LEFT JOIN contacts cr ON cr.id = coalesce(c.merged_into, c.id)`

const meetingQuery = (where: string, params: unknown[]): AdminQuery => ({ text: `${MEETING_SELECT} ${where}`, params })

/** Založí schůzku. Stejné `id` podruhé nic nezmění; cizí zařízení dostane `false`. */
export async function createMeeting(input: MeetingCreateInput, deviceId: string): Promise<boolean> {
  const rows = await adminDb<{ device_id: string | null }>`
    INSERT INTO voice_meetings (id, device_id, title, started_at, app_bundle_id, app_name)
    VALUES (${input.id}, ${deviceId}, ${input.title ?? null}, ${input.startedAt}, ${input.app.bundleId || null}, ${input.app.name || null})
    ON CONFLICT (id) DO UPDATE SET updated_at = voice_meetings.updated_at
    RETURNING device_id
  `
  return rows[0]?.device_id === deviceId
}

/** Patří schůzka tomuhle zařízení? */
export async function meetingOwnedBy(id: string, deviceId: string): Promise<boolean> {
  const rows = await adminDb<{ id: string }>`SELECT id FROM voice_meetings WHERE id = ${id} AND device_id = ${deviceId}`
  return rows.length > 0
}

export type StoredTurn = {
  status: string
  text: string | null
}

export async function findTurn(meetingId: string, track: MeetingTrack, idx: number): Promise<StoredTurn | null> {
  const rows = await adminDb<StoredTurn>`
    SELECT status, text FROM voice_meeting_turns WHERE meeting_id = ${meetingId} AND track = ${track} AND idx = ${idx}
  `
  return rows[0] ?? null
}

/** Uloží promluvu (neúspěšný starší pokus přepíše) a přičte cenu ke schůzce. */
export async function saveTurn(meetingId: string, meta: MeetingTurnMeta, out: MeetingTurnOutcome): Promise<void> {
  const cost = Number(out.costUsd.toFixed(6))
  await adminDb.batch([
    q`DELETE FROM voice_meeting_turns
      WHERE meeting_id = ${meetingId} AND track = ${meta.track} AND idx = ${meta.idx} AND status = 'error'`,
    q`
      INSERT INTO voice_meeting_turns (
        meeting_id, track, idx, start_ms, duration_ms, speech_ms, status, text, guards,
        stt_provider, stt_model, stt_ms, cost_usd
      ) VALUES (
        ${meetingId}, ${meta.track}, ${meta.idx}, ${meta.startMs}, ${meta.durationMs}, ${meta.speechMs},
        ${out.status}, ${out.text || null}, ${out.guards}, ${out.sttProvider}, ${out.sttModel}, ${out.sttMs}, ${cost}
      )
      ON CONFLICT (meeting_id, track, idx) DO NOTHING
    `,
    q`UPDATE voice_meetings SET cost_usd = cost_usd + ${cost}, updated_at = now() WHERE id = ${meetingId}`,
  ])
}

export async function finishMeeting(id: string, deviceId: string, endedAt: string, durationMs: number): Promise<boolean> {
  const rows = await adminDb<{ id: string }>`
    UPDATE voice_meetings SET status = 'done', ended_at = ${endedAt}, duration_ms = ${durationMs}, updated_at = now()
    WHERE id = ${id} AND device_id = ${deviceId}
    RETURNING id
  `
  return rows.length > 0
}

/** Posledních 100 schůzek (Mac jen svoje, admin `deviceId = null` všechny). */
export async function listMeetings(deviceId: string | null): Promise<MeetingListItem[]> {
  const query = deviceId
    ? meetingQuery('WHERE m.device_id = $1 ORDER BY m.started_at DESC LIMIT 100', [deviceId])
    : meetingQuery('ORDER BY m.started_at DESC LIMIT 100', [])
  const [rows] = await adminDb.batch([query])
  return (rows as MeetingRow[]).map(toListItem)
}

export type TurnDbRow = {
  track: MeetingTrack
  idx: number
  start_ms: number
  duration_ms: number
  speech_ms: number | null
  status: string
  text: string | null
  /** Jen u detailu schůzky (přehled pojistky nečte). */
  guards?: string[] | null
}

export const toTurnRow = (t: TurnDbRow): MeetingTurnRow => ({
  track: t.track,
  idx: Number(t.idx),
  startMs: Number(t.start_ms),
  durationMs: Number(t.duration_ms),
  speechMs: t.speech_ms === null || t.speech_ms === undefined ? null : Number(t.speech_ms),
  status: t.status,
  text: t.text,
  ...(t.guards === undefined ? {} : { guards: Array.isArray(t.guards) ? t.guards : [] }),
})

/** Rozbor schůzky z promluv (R-204). */
export function meetingAnalysisView(turns: MeetingTurnRow[], durationMs: number | null): MeetingAnalysisView {
  const stats = analyzeMeeting(turns, durationMs)
  return { stats, moments: meetingMoments(turns), timeline: timelineSegments(turns, durationMs), insights: meetingInsights(stats) }
}

/**
 * Schůzka s přepisem. `deviceId = null` = admin (jakákoli schůzka).
 * `withAnalysis` přidá rozbor (R-204) — jen pro detail v adminu, API pro Mac ho nenese.
 */
export async function loadMeeting(
  id: string,
  deviceId: string | null,
  opts: { withAnalysis?: boolean } = {},
): Promise<MeetingDetail | null> {
  const [meetingRows, turnRows] = await adminDb.batch([
    deviceId ? meetingQuery('WHERE m.id = $1 AND m.device_id = $2', [id, deviceId]) : meetingQuery('WHERE m.id = $1', [id]),
    q`SELECT track, idx, start_ms, duration_ms, speech_ms, status, text, guards FROM voice_meeting_turns
      WHERE meeting_id = ${id} ORDER BY start_ms, track, idx`,
  ])
  const r = (meetingRows as MeetingRow[])[0]
  if (!r) return null
  const turns: MeetingTurnRow[] = (turnRows as TurnDbRow[]).map(toTurnRow)
  const names: SpeakerNames = { ...DEFAULT_SPEAKERS, other: r.contact_name?.trim() || DEFAULT_SPEAKERS.other }
  const blocks = buildTranscript(turns)
  const summary = parseStoredSummary(r.summary)
  const words = transcriptWords(blocks)
  const endedAt = iso(r.ended_at)
  return {
    ...toListItem(r),
    endedAt,
    contactId: r.contact_id,
    contactEmail: r.contact_email?.trim() || null,
    contactPhone: r.contact_phone?.trim() || null,
    contactWhatsapp: telDigits(r.contact_phone)?.slice(1) ?? null,
    shares: parseShares(r.summary).reverse(),
    blocks: blocks.map((b) => ({ ...b, label: names[b.speaker] })),
    transcript: transcriptText(blocks, names),
    words,
    summary,
    summaryText: summary ? summaryText(summary) : null,
    summaryAt: iso(r.summary_at),
    costUsd: Number(r.cost_usd),
    failedTurns: turns.filter((t) => t.status === 'error').length,
    check: transcriptCheck(turns),
    share: summary ? { subject: summary.subject || shareSubject(iso(r.started_at) ?? ''), body: shareMessage(summary) } : null,
    summaryPending:
      !summary &&
      r.status === 'done' &&
      words >= MIN_AUTO_SUMMARY_WORDS &&
      endedAt !== null &&
      Date.now() - new Date(endedAt).getTime() < AUTO_SUMMARY_WINDOW_MS &&
      isAiConfigured(),
    ...(opts.withAnalysis ? { analysis: meetingAnalysisView(turns, r.duration_ms === null ? null : Number(r.duration_ms)) } : {}),
  }
}

/** Uloží shrnutí a (když schůzka název nemá) i název od modelu. */
export async function saveMeetingSummary(id: string, summary: MeetingSummary, model: string, costUsd: number): Promise<void> {
  await adminDb`
    UPDATE voice_meetings
    SET summary = ${JSON.stringify(summary)}::jsonb, summary_at = now(), summary_model = ${model},
        title = COALESCE(title, ${summary.title.slice(0, 160)}),
        cost_usd = cost_usd + ${Number(costUsd.toFixed(6))}, updated_at = now()
    WHERE id = ${id}
  `
}

/**
 * Totéž jako `saveMeetingSummary`, ale jen když schůzka shrnutí ještě nemá
 * (automatické shrnutí nepřepíše ruční „Shrnout znovu", které doběhlo dřív).
 */
export async function saveMeetingSummaryIfMissing(id: string, summary: MeetingSummary, model: string, costUsd: number): Promise<boolean> {
  const rows = await adminDb<{ id: string }>`
    UPDATE voice_meetings
    SET summary = ${JSON.stringify(summary)}::jsonb, summary_at = now(), summary_model = ${model},
        title = COALESCE(title, ${summary.title.slice(0, 160)}),
        cost_usd = cost_usd + ${Number(costUsd.toFixed(6))}, updated_at = now()
    WHERE id = ${id} AND summary IS NULL
    RETURNING id
  `
  return rows.length > 0
}

/**
 * Ruční úprava shrnutí (R-170). Přepíše jen obsah, název schůzky a záznamy
 * o odeslání (`shares`) zůstanou. Shrnutí, které ještě není, nevznikne.
 */
export async function saveMeetingSummaryEdits(
  id: string,
  edits: Pick<MeetingSummary, 'subject' | 'summary' | 'agreements' | 'mySteps' | 'clientSteps' | 'openQuestions' | 'internalNotes'>,
): Promise<boolean> {
  const patch = { ...edits, edited: true }
  const rows = await adminDb<{ id: string }>`
    UPDATE voice_meetings
    SET summary = summary || ${JSON.stringify(patch)}::jsonb, updated_at = now()
    WHERE id = ${id} AND summary IS NOT NULL
    RETURNING id
  `
  return rows.length > 0
}

/** Smaže schůzku i s promluvami (cizí klíč). `deviceId = null` = admin. */
export async function deleteMeeting(id: string, deviceId: string | null): Promise<boolean> {
  const rows = deviceId
    ? await adminDb<{ id: string }>`DELETE FROM voice_meetings WHERE id = ${id} AND device_id = ${deviceId} RETURNING id`
    : await adminDb<{ id: string }>`DELETE FROM voice_meetings WHERE id = ${id} RETURNING id`
  return rows.length > 0
}

/** Přiřadí schůzku ke kontaktu (jen admin). `null` = odpojit. */
export async function setMeetingContact(id: string, contactId: string | null): Promise<boolean> {
  const rows = await adminDb<{ id: string }>`
    UPDATE voice_meetings SET contact_id = ${contactId}, updated_at = now() WHERE id = ${id} RETURNING id
  `
  return rows.length > 0
}

export async function renameMeeting(id: string, title: string | null): Promise<boolean> {
  const rows = await adminDb<{ id: string }>`
    UPDATE voice_meetings SET title = ${title}, updated_at = now() WHERE id = ${id} RETURNING id
  `
  return rows.length > 0
}

/** Kontakt, jak ho vidí Mac: jen jméno a firma, ne e-mail ani telefon. */
export interface MeetingContactOption {
  id: string
  name: string
  company: string | null
}

/**
 * Návrh kontaktu pro schůzku z Macu: kontakty u událostí v kalendáři, které se
 * časem kryjí se schůzkou (±15 min), přes Hovory, zakázku, konzultaci nebo
 * e-mail pozvánky. Sloučený kontakt se ukáže jako ten, do kterého patří.
 */
export async function meetingContactSuggestions(id: string, deviceId: string): Promise<MeetingContactOption[]> {
  const rows = await adminDb<{ id: string; name: string; company: string | null }>`
    SELECT c.id::text AS id, c.display_name AS name, c.company
    FROM voice_meetings m
    JOIN calendar_events e
      ON e.starts_at < coalesce(m.ended_at, now()) + interval '15 minutes'
     AND e.ends_at > m.started_at - interval '15 minutes'
    LEFT JOIN client_leads l ON l.id = e.lead_id
    LEFT JOIN projects p ON p.id = e.project_id
    LEFT JOIN consultation_slots s ON s.id = e.consultation_slot_id
    JOIN contacts c0
      ON c0.id IN (l.contact_id, p.contact_id, s.contact_id)
      OR (e.invite_to IS NOT NULL AND lower(c0.email) = lower(e.invite_to))
    JOIN contacts c ON c.id = coalesce(c0.merged_into, c0.id)
    WHERE m.id = ${id} AND m.device_id = ${deviceId} AND c.merged_into IS NULL
    GROUP BY c.id, c.display_name, c.company
    ORDER BY min(abs(extract(epoch FROM e.starts_at - m.started_at))), c.display_name
    LIMIT 3
  `
  return rows.map((r) => ({ id: String(r.id), name: String(r.name), company: r.company ?? null }))
}

/** Hledání kontaktu z Macu (jméno, firma, e-mail, telefon); vrací jen jméno a firmu. */
export async function searchMeetingContacts(query: string): Promise<MeetingContactOption[]> {
  const found = await suggestContacts(query, 8, { contactsOnly: true })
  return found.flatMap((c) => (c.id === null ? [] : [{ id: c.id, name: c.name, company: c.company }]))
}

/**
 * Přiřadí schůzku tohoto zařízení ke kontaktu (Mac). Sloučený kontakt se
 * nahradí tím, do kterého patří. `null` = odpojit.
 */
export async function setDeviceMeetingContact(
  id: string,
  deviceId: string,
  contactId: string | null,
): Promise<'ok' | 'no-meeting' | 'no-contact'> {
  if (contactId === null) {
    const rows = await adminDb<{ id: string }>`
      UPDATE voice_meetings SET contact_id = NULL, updated_at = now()
      WHERE id = ${id} AND device_id = ${deviceId} RETURNING id
    `
    return rows.length ? 'ok' : 'no-meeting'
  }
  const rows = await adminDb<{ id: string }>`
    UPDATE voice_meetings m SET contact_id = c.root, updated_at = now()
    FROM (SELECT coalesce(merged_into, id) AS root FROM contacts WHERE id = ${contactId}) c
    WHERE m.id = ${id} AND m.device_id = ${deviceId}
    RETURNING m.id
  `
  if (rows.length) return 'ok'
  return (await meetingOwnedBy(id, deviceId)) ? 'no-contact' : 'no-meeting'
}

/**
 * Zapíše, že shrnutí odešlo klientovi (u shrnutí, `summary.shares`; čte se posledních 20).
 * Bez migrace: shrnutí je jsonb a jeho čtení nezná cizí klíče. Nové shrnutí
 * záznamy smaže, protože ukazují na starý text. Chyba zápisu e-mail nevrací:
 * ten už odešel.
 */
export async function recordMeetingShare(id: string, share: MeetingShare): Promise<void> {
  await adminDb`
    UPDATE voice_meetings
    SET summary = jsonb_set(
      summary, '{shares}',
      (coalesce(summary->'shares', '[]'::jsonb) || ${JSON.stringify(share)}::jsonb)
    ), updated_at = now()
    WHERE id = ${id} AND summary IS NOT NULL
  `
}

// --- Kontext přepisu (R-196) -----------------------------------------------------

/** Kolik předchozích promluv se čte (stačí na `MEETING_PROMPT_PREVIOUS_MAX` znaků). */
const CONTEXT_TURNS = 8

const personLabel = (name: string | null | undefined, company: string | null | undefined): string | null => {
  const n = name?.trim()
  if (!n) return null
  const c = company?.trim()
  return c && c.toLocaleLowerCase('cs') !== n.toLocaleLowerCase('cs') ? `${n} (${c})` : n
}

/**
 * Kdo spolu mluví a o čem, pro nápovědu přepisu a pro shrnutí: kontakt
 * nahrávky, schůzka v kalendáři (přiřazená, jinak ta s Meetem, která v tu chvíli
 * běží) s hlavním kontaktem a jmény hostů, a s `previousBeforeMs` i text
 * rozhovoru před promluvou. Jeden požadavek do databáze.
 *
 * Nikdy nevyhazuje: bez kontextu se přepisuje jako dřív, jen se slovníkem.
 */
export async function loadMeetingSttContext(
  meetingId: string,
  opts: { previousBeforeMs?: number; atMs?: number } = {},
): Promise<MeetingSttContext> {
  try {
    const atMs = Math.max(0, Math.trunc(opts.atMs ?? opts.previousBeforeMs ?? 0))
    const withEvent = await voiceLinkAvailable()
    const queries: AdminQuery[] = [
      q`SELECT m.title, c.display_name AS contact_name, c.company AS contact_company
          FROM voice_meetings m
          LEFT JOIN contacts c0 ON c0.id = m.contact_id
          LEFT JOIN contacts c ON c.id = coalesce(c0.merged_into, c0.id)
         WHERE m.id = ${meetingId}`,
    ]
    if (opts.previousBeforeMs !== undefined) {
      queries.push(q`
        SELECT text FROM voice_meeting_turns
         WHERE meeting_id = ${meetingId} AND status = 'ok' AND text IS NOT NULL
           AND start_ms < ${Math.trunc(opts.previousBeforeMs)}
         ORDER BY start_ms DESC, idx DESC
         LIMIT ${CONTEXT_TURNS}`)
    }
    if (withEvent) {
      // Přiřazená schůzka má přednost; jinak schůzka s Meetem, která v tu chvíli běží.
      queries.push(q`
        SELECT e.title, c.display_name AS contact_name, c.company AS contact_company,
               coalesce((SELECT array_agg(g.name ORDER BY g.created_at) FROM meeting_guests g
                          WHERE g.event_id = e.id AND g.removed_at IS NULL AND g.name IS NOT NULL), '{}') AS guests
          FROM voice_meetings m
          JOIN calendar_events e
            ON e.id = m.calendar_event_id
            OR (m.calendar_event_id IS NULL AND e.meet_url IS NOT NULL
                AND e.starts_at <= m.started_at + ${atMs}::int * interval '1 millisecond' + interval '20 minutes'
                AND e.ends_at >= m.started_at + ${atMs}::int * interval '1 millisecond' - interval '10 minutes')
          LEFT JOIN contacts c0 ON c0.id = e.contact_id
          LEFT JOIN contacts c ON c.id = coalesce(c0.merged_into, c0.id)
         WHERE m.id = ${meetingId}
         ORDER BY (e.id = m.calendar_event_id) IS TRUE DESC,
                  abs(extract(epoch FROM e.starts_at - (m.started_at + ${atMs}::int * interval '1 millisecond'))), e.id
         LIMIT 1`)
    }
    const results = await adminDb.batch(queries)
    const meeting = results[0]?.[0] as { title: string | null; contact_name: string | null; contact_company: string | null } | undefined
    if (!meeting) return EMPTY_MEETING_CONTEXT
    const turns = opts.previousBeforeMs !== undefined ? ((results[1] ?? []) as { text: string }[]) : []
    const event = (withEvent ? results[results.length - 1]?.[0] : undefined) as
      | { title: string; contact_name: string | null; contact_company: string | null; guests: string[] | null }
      | undefined

    const topic = event?.title?.trim() || meeting.title?.trim() || null
    const people = [
      personLabel(meeting.contact_name, meeting.contact_company),
      personLabel(event?.contact_name, event?.contact_company),
    ].filter((p): p is string => Boolean(p))
    for (const guest of event?.guests ?? []) {
      const g = guest?.trim()
      // Starší schůzky nesou jako jméno hosta název schůzky (migrace 162), to jméno není.
      if (!g || g === event?.title?.trim() || people.some((p) => p === g || p.startsWith(`${g} (`))) continue
      people.push(g)
    }
    return {
      people: [...new Set(people)],
      topic,
      previous: turns
        .map((t) => t.text.trim())
        .reverse()
        .join(' '),
    }
  } catch (err) {
    console.error('[voice/meetings] kontext přepisu se nenačetl:', err instanceof Error ? err.name : 'unknown')
    return EMPTY_MEETING_CONTEXT
  }
}
