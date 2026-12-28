import 'server-only'
import { randomUUID } from 'crypto'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { trimOrNull } from '@/lib/contacts/normalize'
import { pragueParts } from '@/lib/ws/time'
import { formatColdWhen } from '@/lib/admin/cold/model'
import { isWarmStatus, warmOutcomeLabel, warmTransition, WARM_CLOSING, type WarmOutcome, type WarmStatus } from '@/lib/admin/warm/model'
import { WARM_MISSING, warmHook, type WarmResult } from '@/lib/admin/warm/ready'

/**
 * Zápis hovoru ve Warm Calls a jeho Zpět (R-219).
 *
 * Hovor je řádek `warm_calls`; termín dalšího hovoru, stav a poznámka jdou do
 * řádku v Hovorech, takže je hned vidí Hovory i kalendář. Hovor nese snímek
 * všeho, co změnil (`lead_before`), a Zpět podle něj vrátí přesně to, co bylo.
 */

const GONE = 'Tenhle člověk už ve Warm Calls není. Obnovte prosím stránku.'
/** Jak dlouho jde hovor vrátit; upozornění nabízí Zpět 10 s, O krok zpět déle. */
const UNDO_WINDOW_MS = 15 * 60 * 1000

type HovorySnapshot = {
  lead_status: string | null
  next_action: string | null
  next_action_type: string | null
  next_action_date: string | null
  next_action_time: string | null
  call_answered: boolean | null
  calendar_event_id: string | null
  reminder_day_before_sent: boolean | null
  reminder_2h_before_sent: boolean | null
}

type Before = {
  lead: Record<string, unknown>
  hovory: HovorySnapshot
  note_id: string | null
  /** Obyčejná událost v kalendáři, kterou hovor posunul nebo smazal (celý řádek). */
  event: Record<string, unknown> | null
  /** Proběhlá schůzka odpojená od řádku v Hovorech, ať ji další termín neposune. */
  unlinked_event: string | null
  cold: { id: string; status: string } | null
  /** Schůzku vrací služba schůzek; Hovory pak vrátí jen stav zájmu. */
  via_meeting: boolean
}

type State = {
  id: string
  clientLeadId: string
  status: WarmStatus
  attempts: number
  coldLeadId: string | null
  coldStatus: string | null
  lead: Record<string, unknown>
  hovory: HovorySnapshot
  event: { id: string; startsAt: Date; endsAt: Date; meeting: boolean; row: Record<string, unknown> } | null
}

async function loadState(id: string): Promise<State | null> {
  const [rows] = await adminDb.batch([
    q`SELECT w.id::text AS id, w.client_lead_id::text AS client_lead_id, w.status, w.attempts, w.cold_lead_id::text AS cold_lead_id,
             to_jsonb(w) AS warm, c.status AS cold_status,
             jsonb_build_object(
               'lead_status', cl.lead_status, 'next_action', cl.next_action, 'next_action_type', cl.next_action_type,
               'next_action_date', cl.next_action_date::text, 'next_action_time', cl.next_action_time::text,
               'call_answered', cl.call_answered, 'calendar_event_id', cl.calendar_event_id,
               'reminder_day_before_sent', cl.reminder_day_before_sent, 'reminder_2h_before_sent', cl.reminder_2h_before_sent) AS hovory,
             e.row AS event
        FROM warm_leads w
        JOIN client_leads cl ON cl.id = w.client_lead_id
        LEFT JOIN cold_leads c ON c.id = w.cold_lead_id
        LEFT JOIN LATERAL (
          SELECT to_jsonb(ev) AS row FROM calendar_events ev
           WHERE ev.id = cl.calendar_event_id OR ev.lead_id = cl.id
           ORDER BY (ev.id = cl.calendar_event_id) DESC NULLS LAST LIMIT 1
        ) e ON true
       WHERE w.id = ${id}`,
  ])
  const r = rows[0]
  if (!r) return null
  const event = r.event as Record<string, unknown> | null
  return {
    id: String(r.id),
    clientLeadId: String(r.client_lead_id),
    status: isWarmStatus(r.status) ? r.status : 'new',
    attempts: Number(r.attempts ?? 0),
    coldLeadId: r.cold_lead_id ? String(r.cold_lead_id) : null,
    coldStatus: r.cold_status ? String(r.cold_status) : null,
    lead: r.warm as Record<string, unknown>,
    hovory: r.hovory as HovorySnapshot,
    event: event
      ? {
          id: String(event.id),
          startsAt: new Date(String(event.starts_at)),
          endsAt: new Date(String(event.ends_at)),
          meeting: Boolean(event.meet_url) || Boolean(event.consultation_slot_id),
          row: event,
        }
      : null,
  }
}

export type RecordWarmCallInput = {
  leadId: string
  outcome: WarmOutcome
  note: string | null
  /** Zavolat jindy: kdy. Bez termínu člověk čeká v Bez termínu. */
  callbackAt: Date | null
  callerId: string | null
  durationS: number | null
  now?: Date
  /** Schůzka z formuláře: už vznikla ve službě schůzek. */
  meeting?: { eventId: string; startsAt: string }
  /** Schůzka domluvená jinak: počítá se, termín v kalendáři nevzniká. */
  existingMeeting?: boolean
}
export type RecordWarmCallOk = { callId: string; status: WarmStatus; nextCallAt: string | null }

export async function recordWarmCall(input: RecordWarmCallInput): Promise<WarmResult<RecordWarmCallOk>> {
  const now = input.now ?? new Date()
  const meeting = input.meeting ?? null
  if (input.outcome === 'meeting' && !meeting && !input.existingMeeting) return { ok: false, error: 'Schůzku domluvte prosím přes formulář schůzky.' }
  try {
    const s = await loadState(input.leadId)
    if (!s) return { ok: false, error: GONE }

    const ahead = s.event !== null && s.event.endsAt.getTime() > now.getTime()
    // Domluvená schůzka má hosty a Meet: posouvá ji jen kalendář, ne výsledek hovoru.
    const meetingAhead = !meeting && ahead && s.event!.meeting
    if (meetingAhead && input.outcome !== 'no_answer' && input.outcome !== 'meeting') {
      const when = formatColdWhen(s.event!.startsAt.toISOString(), now)
      return { ok: false, error: `Má domluvenou schůzku ${when}. Nejdřív ji prosím posuňte nebo zrušte v kalendáři.` }
    }

    const t = warmTransition(input.outcome, now, input.callbackAt)
    const status: WarmStatus = meetingAhead ? 'meeting' : t.status
    const nextAt = meetingAhead ? null : t.nextCallAt
    const nextIso = nextAt ? nextAt.toISOString() : null
    const callId = randomUUID()
    const note = trimOrNull(input.note)?.slice(0, 2000) ?? null
    const noteId = note ? randomUUID() : null
    const closing = WARM_CLOSING.includes(input.outcome)

    // Řádek v Hovorech: schůzku zapsala služba a domluvené se nedotýkáme.
    const touchNext = !meeting && !meetingAhead
    const plainEvent = touchNext && s.event && !s.event.meeting ? s.event : null
    const pastMeeting = touchNext && nextAt !== null && s.event?.meeting ? s.event : null
    const dropEvent = plainEvent !== null && nextAt === null && ahead
    const moveEvent = plainEvent !== null && nextAt !== null
    const coldNext = closing && s.coldLeadId && s.coldStatus !== 'won' && s.coldStatus !== input.outcome ? s.coldLeadId : null

    const before: Before = {
      lead: s.lead,
      hovory: s.hovory,
      note_id: noteId,
      event: dropEvent || moveEvent ? plainEvent!.row : null,
      unlinked_event: pastMeeting?.id ?? null,
      cold: coldNext ? { id: coldNext, status: s.coldStatus ?? 'warm' } : null,
      via_meeting: meeting !== null,
    }

    const booked = input.outcome === 'meeting'
    const queries: AdminQuery[] = [
      q`INSERT INTO warm_calls (id, lead_id, caller_id, called_at, outcome, note, duration_s, attempt, calendar_event_id, lead_before)
        SELECT ${callId}, w.id,
               coalesce((SELECT id FROM cold_callers WHERE id = ${input.callerId}::uuid AND active),
                        (SELECT id FROM cold_callers WHERE active ORDER BY created_at LIMIT 1)),
               ${now.toISOString()}, ${input.outcome}, ${note}, ${input.durationS}, w.attempts + 1, ${meeting?.eventId ?? null}::uuid,
               ${JSON.stringify(before)}::jsonb
          FROM warm_leads w WHERE w.id = ${s.id} AND w.client_lead_id IS NOT NULL
        RETURNING id`,
      // Proběhlou schůzku nová už nepřepíše: její výsledek je v číslech.
      q`UPDATE warm_leads SET status = ${status}, attempts = attempts + 1, last_call_at = ${now.toISOString()}, last_outcome = ${input.outcome},
               owner_caller_id = coalesce(owner_caller_id, (SELECT caller_id FROM warm_calls WHERE id = ${callId})),
               meeting_booked_at = CASE WHEN ${booked}::boolean THEN coalesce(meeting_booked_at, ${now.toISOString()}::timestamptz) ELSE meeting_booked_at END,
               meeting_at = CASE WHEN ${meeting !== null}::boolean AND meeting_outcome IS DISTINCT FROM 'held' THEN ${meeting?.startsAt ?? null}::timestamptz ELSE meeting_at END,
               meeting_event_id = CASE WHEN ${meeting !== null}::boolean AND meeting_outcome IS DISTINCT FROM 'held' THEN ${meeting?.eventId ?? null}::uuid ELSE meeting_event_id END,
               meeting_outcome_at = CASE WHEN ${meeting !== null}::boolean AND meeting_outcome IS DISTINCT FROM 'held' THEN NULL ELSE meeting_outcome_at END,
               meeting_outcome = CASE WHEN ${meeting !== null}::boolean AND meeting_outcome IS DISTINCT FROM 'held' THEN NULL ELSE meeting_outcome END,
               updated_at = now()
         WHERE id = ${s.id} RETURNING id`,
    ]

    if (pastMeeting) queries.push(q`UPDATE calendar_events SET lead_id = NULL WHERE id = ${pastMeeting.id}`)
    if (dropEvent) queries.push(q`DELETE FROM calendar_events WHERE id = ${plainEvent!.id}`)

    const [date, time] = nextAt ? pragueDateTime(nextAt) : [null, null]
    const nextAction = nextAt || status === 'later' ? 'Zavolat' : status === 'meeting' ? 'Schůzka domluvená' : null
    queries.push(q`UPDATE client_leads
        SET lead_status = CASE
              WHEN lead_status = 'converted' THEN lead_status
              WHEN ${closing}::boolean THEN 'lost'
              WHEN ${input.outcome === 'meeting'}::boolean THEN 'hot'
              WHEN lead_status IN ('cold', 'new', 'lost') THEN 'warm'
              ELSE lead_status END,
            call_answered = ${input.outcome !== 'no_answer'},
            next_action = CASE WHEN ${touchNext}::boolean THEN ${nextAction} ELSE next_action END,
            next_action_type = CASE WHEN ${touchNext}::boolean THEN ${nextAction === 'Zavolat' ? 'call' : null} ELSE next_action_type END,
            next_action_date = CASE WHEN ${touchNext}::boolean THEN ${date}::date ELSE next_action_date END,
            next_action_time = CASE WHEN ${touchNext}::boolean THEN ${time}::time ELSE next_action_time END,
            reminder_day_before_sent = CASE WHEN ${touchNext}::boolean THEN false ELSE reminder_day_before_sent END,
            reminder_2h_before_sent = CASE WHEN ${touchNext}::boolean THEN false ELSE reminder_2h_before_sent END,
            calendar_event_id = CASE WHEN ${pastMeeting !== null}::boolean THEN NULL
                                     WHEN ${moveEvent}::boolean THEN coalesce(calendar_event_id, ${plainEvent?.id ?? null}::uuid)
                                     ELSE calendar_event_id END,
            updated_at = now()
      WHERE id = ${s.clientLeadId}`)
    // Obyčejný termín z kalendáře (Telefonát) se posune spolu s řádkem v Hovorech (migrace 105).
    if (moveEvent) queries.push(q`SELECT admin_lead_reschedule(${s.clientLeadId}::uuid, ${nextIso}::timestamptz)`)
    if (noteId) {
      queries.push(q`INSERT INTO lead_notes (id, lead_id, content)
        VALUES (${noteId}, ${s.clientLeadId}, ${`Warm call, ${warmOutcomeLabel(input.outcome)}: ${note}`.slice(0, 4000)})`)
    }
    // Kdo si nepřeje volat (nebo nemá zájem), má to platit i v cold callingu.
    if (coldNext) queries.push(q`UPDATE cold_leads SET status = ${input.outcome}, next_call_at = NULL, updated_at = now() WHERE id = ${coldNext} AND status <> 'won'`)

    const results = await adminDb.batch(queries)
    if (results[0].length === 0 || results[1].length === 0) return { ok: false, error: GONE }
    return { ok: true, callId, status, nextCallAt: nextIso }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: WARM_MISSING }
    if ((err as { code?: string })?.code === '23P01') return { ok: false, error: 'V tu dobu už máte v kalendáři jinou schůzku. Vyberte prosím jiný čas.' }
    throw err
  }
}

function pragueDateTime(at: Date): [string, string] {
  const { date, minutes } = pragueParts(at)
  return [date, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`]
}

const LEAD_FIELDS = `status = b.status, attempts = b.attempts, last_call_at = b.last_call_at, last_outcome = b.last_outcome,
  owner_caller_id = b.owner_caller_id, meeting_booked_at = b.meeting_booked_at, meeting_at = b.meeting_at,
  meeting_event_id = b.meeting_event_id, meeting_outcome = b.meeting_outcome, meeting_outcome_at = b.meeting_outcome_at, updated_at = now()`

/** Příkazy, které vrátí hovor podle jeho snímku. První řádek výsledku = hovor se opravdu smazal. */
function undoQueries(call: AdminRow): AdminQuery[] {
  const id = String(call.id)
  const b = call.lead_before as Before
  const lead = String(call.client_lead_id)
  const h = b.hovory
  const gone = `NOT EXISTS (SELECT 1 FROM warm_calls WHERE id = $1::uuid)`
  const queries: AdminQuery[] = [
    {
      text: `DELETE FROM warm_calls c WHERE c.id = $1::uuid
               AND NOT EXISTS (SELECT 1 FROM warm_calls n WHERE n.lead_id = c.lead_id AND n.called_at > c.called_at)
             RETURNING c.id`,
      params: [id],
    },
    {
      text: `UPDATE warm_leads w SET ${LEAD_FIELDS} FROM jsonb_populate_record(NULL::warm_leads, $2::jsonb) b WHERE w.id = b.id AND ${gone}`,
      params: [id, JSON.stringify(b.lead)],
    },
  ]
  if (b.event) {
    // Smazaný termín se vloží zpátky, posunutý dostane původní čas.
    queries.push({
      text: `INSERT INTO calendar_events SELECT b.* FROM jsonb_populate_record(NULL::calendar_events, $2::jsonb) b WHERE ${gone}
             ON CONFLICT (id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at`,
      params: [id, JSON.stringify(b.event)],
    })
  }
  queries.push(
    b.via_meeting
      ? { text: `UPDATE client_leads SET lead_status = $3, call_answered = $4, updated_at = now() WHERE id = $2::uuid AND ${gone}`, params: [id, lead, h.lead_status, h.call_answered] }
      : {
          text: `UPDATE client_leads SET lead_status = $3, next_action = $4, next_action_type = $5, next_action_date = $6::date, next_action_time = $7::time,
                        call_answered = $8, calendar_event_id = (SELECT id FROM calendar_events WHERE id = $9::uuid),
                        reminder_day_before_sent = coalesce($10, false), reminder_2h_before_sent = coalesce($11, false), updated_at = now()
                  WHERE id = $2::uuid AND ${gone}`,
          params: [
            id, lead, h.lead_status, h.next_action, h.next_action_type, h.next_action_date, h.next_action_time,
            h.call_answered, h.calendar_event_id, h.reminder_day_before_sent, h.reminder_2h_before_sent,
          ],
        },
  )
  if (b.unlinked_event) queries.push({ text: `UPDATE calendar_events SET lead_id = $2::uuid WHERE id = $3::uuid AND ${gone}`, params: [id, lead, b.unlinked_event] })
  if (b.note_id) queries.push({ text: `DELETE FROM lead_notes WHERE id = $2::uuid AND ${gone}`, params: [id, b.note_id] })
  if (b.cold) {
    queries.push({ text: `UPDATE cold_leads SET status = $3, updated_at = now() WHERE id = $2::uuid AND ${gone}`, params: [id, b.cold.id, b.cold.status] })
  }
  return queries
}

const CALL_FOR_UNDO = `SELECT c.id::text AS id, c.lead_before, w.client_lead_id::text AS client_lead_id
    FROM warm_calls c JOIN warm_leads w ON w.id = c.lead_id
   WHERE c.lead_before IS NOT NULL AND w.client_lead_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM warm_calls n WHERE n.lead_id = c.lead_id AND n.called_at > c.called_at)`

/** Zpět u hovoru: jen poslední hovor člověka a jen chvíli po zápisu. Hovor se schůzkou vrací Zpět u schůzky. */
export async function undoWarmCall(callId: string, now: Date = new Date()): Promise<WarmResult> {
  const since = new Date(now.getTime() - UNDO_WINDOW_MS).toISOString()
  try {
    const [rows] = await adminDb.batch([
      { text: `${CALL_FOR_UNDO} AND c.id = $1::uuid AND c.called_at > $2::timestamptz AND c.calendar_event_id IS NULL`, params: [callId, since] },
    ])
    if (!rows[0]) return { ok: false, error: 'Tenhle hovor už vrátit nejde.' }
    const done = await adminDb.batch(undoQueries(rows[0]))
    return done[0].length > 0 ? { ok: true } : { ok: false, error: 'Tenhle hovor už vrátit nejde.' }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: WARM_MISSING }
    throw err
  }
}

// ── Háčky služby schůzek a Hovorů ────────────────────────────────────────────

/** Schůzka domluvená odjinud (Hovory, kalendář, karta kontaktu) se člověku z Warm Calls přičte. */
export function noteWarmMeeting(leadId: string | null, eventId: string, startsAt: string): Promise<void> {
  return warmHook('zápis schůzky', () =>
    adminDb.batch([
      q`UPDATE warm_leads w
           SET meeting_booked_at = coalesce(meeting_booked_at, now()),
               meeting_at = CASE WHEN meeting_outcome = 'held' THEN meeting_at ELSE ${startsAt}::timestamptz END,
               meeting_event_id = CASE WHEN meeting_outcome = 'held' THEN meeting_event_id ELSE ${eventId}::uuid END,
               meeting_outcome_at = CASE WHEN meeting_outcome = 'held' THEN meeting_outcome_at END,
               meeting_outcome = CASE WHEN meeting_outcome = 'held' THEN meeting_outcome END,
               status = CASE WHEN w.status IN ('won', 'do_not_call') THEN w.status ELSE 'meeting' END, updated_at = now()
         WHERE w.client_lead_id = coalesce(
                 ${leadId}::uuid,
                 (SELECT lead_id FROM calendar_events WHERE id = ${eventId}::uuid),
                 (SELECT id FROM client_leads WHERE calendar_event_id = ${eventId}::uuid LIMIT 1))`,
    ]),
  )
}

/** Zpět po založení schůzky: hovor Schůzka se vrátí celý, schůzka odjinud se odepíše. */
export function forgetWarmMeeting(eventId: string): Promise<void> {
  return warmHook('vrácení schůzky', async () => {
    const [calls] = await adminDb.batch([{ text: `${CALL_FOR_UNDO} AND c.calendar_event_id = $1::uuid`, params: [eventId] }])
    if (calls[0]) {
      await adminDb.batch(undoQueries(calls[0]))
      return
    }
    await adminDb.batch([
      q`UPDATE warm_leads SET meeting_booked_at = NULL, meeting_at = NULL, meeting_event_id = NULL, meeting_outcome = NULL, meeting_outcome_at = NULL,
               status = CASE WHEN status = 'meeting' THEN 'callback' ELSE status END, updated_at = now()
         WHERE meeting_event_id = ${eventId}::uuid`,
    ])
  })
}

export function noteWarmMeetingMoved(eventId: string): Promise<void> {
  return warmHook('přesun schůzky', () =>
    adminDb.batch([
      q`UPDATE warm_leads w SET meeting_at = e.starts_at, updated_at = now() FROM calendar_events e WHERE e.id = ${eventId}::uuid AND w.meeting_event_id = e.id`,
    ]),
  )
}

/**
 * Jak schůzka dopadla: Zrušena a Nepřišel vrátí člověka mezi lidi k zavolání,
 * domluvená schůzka se v číslech počítá dál. `null` = Zpět.
 */
const setOutcome = (eventId: string, outcome: 'held' | 'no_show' | 'cancelled' | null): AdminQuery =>
  q`UPDATE warm_leads SET meeting_outcome = ${outcome}, meeting_outcome_at = CASE WHEN ${outcome}::text IS NULL THEN NULL ELSE now() END,
           status = CASE WHEN ${outcome}::text IN ('no_show', 'cancelled') AND status = 'meeting' THEN 'callback'
                         WHEN coalesce(${outcome}::text, 'held') = 'held' AND status = 'callback' AND meeting_outcome IN ('no_show', 'cancelled') THEN 'meeting'
                         ELSE status END,
           updated_at = now()
     WHERE meeting_event_id = ${eventId}::uuid`

export function noteWarmMeetingCancelled(eventId: string): Promise<void> {
  return warmHook('zrušení schůzky', () => adminDb.batch([setOutcome(eventId, 'cancelled')]))
}
export function noteWarmMeetingRestored(eventId: string): Promise<void> {
  return warmHook('obnovení schůzky', () => adminDb.batch([setOutcome(eventId, null)]))
}

/** „Proběhla?" zapsaná v cold callingu platí i tady (stejná schůzka). */
export function syncWarmMeetingOutcome(coldLeadId: string, outcome: 'held' | 'no_show' | 'cancelled' | null): Promise<void> {
  return warmHook('výsledek schůzky', async () => {
    const [rows] = await adminDb.batch([q`SELECT meeting_event_id::text AS id FROM cold_leads WHERE id = ${coldLeadId} AND meeting_event_id IS NOT NULL`])
    if (rows[0]) await adminDb.batch([setOutcome(String(rows[0].id), outcome)])
  })
}

/** Převod na zakázku v Hovorech: člověk z Warm Calls je klient. */
export function noteWarmWon(clientLeadId: string, projectId: string): Promise<void> {
  return warmHook('zápis klienta', () =>
    adminDb.batch([
      q`UPDATE warm_leads SET won_project_id = ${projectId}::uuid, status = 'won', updated_at = now() WHERE client_lead_id = ${clientLeadId}::uuid AND won_project_id IS NULL`,
    ]),
  )
}

// ── Proběhla? ────────────────────────────────────────────────────────────────

export type WarmMeetingToConfirm = { leadId: string; company: string; contactName: string | null; meetingAt: string; recorded: boolean }

export async function loadWarmMeetingsToConfirm(now: Date): Promise<WarmMeetingToConfirm[]> {
  try {
    const [rows] = await adminDb.batch([
      q`SELECT w.id::text AS id, cl.company_name, cl.contact_name, w.meeting_at,
               EXISTS (SELECT 1 FROM voice_meetings v WHERE v.calendar_event_id = w.meeting_event_id) AS recorded
          FROM warm_leads w JOIN client_leads cl ON cl.id = w.client_lead_id
         WHERE w.meeting_at <= ${now.toISOString()} AND w.meeting_outcome IS NULL
         ORDER BY w.meeting_at LIMIT 20`,
    ])
    return rows.map((r) => ({
      leadId: String(r.id),
      company: String(r.company_name),
      contactName: r.contact_name ? String(r.contact_name) : null,
      meetingAt: new Date(r.meeting_at as string).toISOString(),
      recorded: r.recorded === true,
    }))
  } catch (err) {
    if (isMissingSchema(err)) return []
    throw err
  }
}

/** Zápis, jak schůzka dopadla; u firmy z cold callingu i tam. `null` = Zpět. */
export async function setWarmMeetingOutcome(leadId: string, outcome: 'held' | 'no_show' | 'cancelled' | null): Promise<WarmResult> {
  const [rows] = await adminDb.batch([q`SELECT meeting_event_id::text AS event_id FROM warm_leads WHERE id = ${leadId} AND meeting_event_id IS NOT NULL`])
  const eventId = rows[0]?.event_id
  if (!eventId) return { ok: false, error: 'Tenhle člověk schůzku nemá.' }
  await adminDb.batch([
    setOutcome(String(eventId), outcome),
    q`UPDATE cold_leads SET meeting_outcome = ${outcome}, meeting_outcome_at = CASE WHEN ${outcome}::text IS NULL THEN NULL ELSE now() END, updated_at = now()
       WHERE meeting_event_id = ${String(eventId)}::uuid`,
  ])
  return { ok: true }
}
