import 'server-only'
import { randomUUID } from 'node:crypto'
import { adminDb, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { createMeetEvent, deleteGoogleEvent, moveGoogleEvent } from '@/lib/admin/google/calendar'
import { planReminders, queueChangeNotice, type CancellationNotice } from '@/lib/admin/meeting-reminders'
import { cancelDeferred } from '@/lib/admin/deferred'
import { deferAfterUndo, GOOGLE_DELETE_DELAY_MS, sealPayload } from '@/lib/admin/deferred-jobs'
import { isoToPragueDateAndTime } from '@/lib/prague-time'
import { DEFAULT_LEAD_ORIGIN } from '@/lib/lead-origins'
import { INVITE_DELAY_MS } from './legacy'
import {
  GUEST_COLUMNS,
  GuestError,
  guestFromRow,
  resendGuestInvite,
  resolveGuests,
  type GuestRef,
  type MeetingGuest,
  type ResolvedGuest,
  type SendInviteResult,
} from './guests'
import { guestsAvailable, voiceLinkAvailable } from './schema'
import { adoptConsultationEvent, consultationSlotOf, consultationSqlAvailable } from './consultation'
import {
  forgetColdMeeting,
  noteColdMeeting,
  noteColdMeetingCancelled,
  noteColdMeetingMoved,
  noteColdMeetingRestored,
} from '@/lib/admin/cold/handoff'
import {
  forgetWarmMeeting,
  noteWarmMeeting,
  noteWarmMeetingCancelled,
  noteWarmMeetingMoved,
  noteWarmMeetingRestored,
} from '@/lib/admin/warm/calls'

/**
 * Služba schůzek s Google Meet (R-177, D-S3). Jediné místo, kde schůzka
 * vzniká, posouvá se, ruší a přeposílá. Od SC01 přes ni jede Kalendář; další
 * vstupy (Hovory, Kontakt, AI asistent, okno e-mailu, konzultace) převedou
 * SC02 a SC04.
 *
 * Pořadí u založení je stejné jako dřív (R-114, R-137):
 *  1. **Google** — událost s Meetem v kalendáři Kryštofa. Selže-li, nevznikne nic.
 *  2. **Admin** — jedna transakce: kontakt v Hovorech (otevřený kontaktu, jinak
 *     nový, D-S8), událost, hosté. Selže-li, událost v Googlu se smaže.
 *  3. **Pozvánky** — každému hostovi zvlášť přes frontu odložených zpráv
 *     (`meeting_invite`), 15 s na „Zpět".
 *  4. **Připomínky** — `planReminders`, na každého hosta.
 *
 * Schůzka potřebuje migraci 162. Bez ní volající jede starou cestou
 * (`legacy.ts`), viz `guestsAvailable`.
 */

export const MEETING_SOURCES = [
  'kalendar',
  'schuzky',
  'hovory',
  'kontakt',
  'asistent',
  'email',
  'poptavka',
  'prostor',
  'web',
  // Cold calling (R-179, migrace 165, CC03): schůzka z volacího režimu.
  'cold',
  // Warm Calls (R-219, migrace 213).
  'warm',
] as const
export type MeetingSource = (typeof MEETING_SOURCES)[number]

/** Text pozvánky; jeden pro všechny hosty schůzky, ukládá se na událost. */
export type MeetingInvite = { subject: string; intro: string; demoUrl: string | null }

export type MeetingDeps = {
  createMeet?: typeof createMeetEvent
  deleteMeet?: typeof deleteGoogleEvent
  moveMeet?: typeof moveGoogleEvent
}

export const MIN_MEETING_MINUTES = 15
export const MAX_MEETING_MINUTES = 720
/** Zpráva o přesunu nebo zrušení čeká na „Zpět" (toast drží 12 s). */
export const MEETING_NOTICE_DELAY_MS = 15_000

const OVERLAP_ERROR = 'Tento termín se překrývá s jinou událostí v kalendáři.'
const DUPLICATE_GUEST = 'Tenhle kontakt už na schůzce je.'
const SENT_ERROR = 'Pozvánka už klientovi odešla. Schůzku zrušte v kalendáři a dejte mu vědět.'

type Fail = { ok: false; error: string }

function pgCode(err: unknown): string | undefined {
  return (err as { code?: string })?.code
}

function checkTime(start: Date, minutes: number): string | null {
  if (Number.isNaN(start.getTime())) return 'Neplatný čas schůzky.'
  if (start.getTime() < Date.now() - 5 * 60_000) return 'Schůzka nemůže být v minulosti.'
  if (!Number.isFinite(minutes) || minutes < MIN_MEETING_MINUTES || minutes > MAX_MEETING_MINUTES) {
    return 'Schůzka může trvat 15 minut až 12 hodin.'
  }
  return null
}

function cleanInvite(invite: MeetingInvite | null | undefined): MeetingInvite | null {
  if (!invite) return null
  const subject = invite.subject.trim().slice(0, 200)
  const intro = invite.intro.trim().slice(0, 4000)
  if (!subject || !intro) return null
  return { subject, intro, demoUrl: invite.demoUrl?.trim() || null }
}

/** Popis události v Googlu: poznámka a hosté (jako dřív „Kontakt" a „E-mail"). */
function googleDescription(note: string | null, guests: ResolvedGuest[]): string {
  return [
    note,
    ...guests.map((g) => `Host: ${[g.name, g.email].filter(Boolean).join(', ') || g.phoneRaw || 'bez jména'}`),
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * Hosté do jedné dávky. `created_at` se po hostech posouvá o milisekundu, ať
 * pořadí (první = hlavní host) neurčuje náhodné id v rámci jedné transakce.
 * `guard` = podmínka, bez které se hosté nevloží (převod existující události).
 */
function guestInserts(
  eventId: string,
  guests: (ResolvedGuest & { id: string; pending: boolean })[],
  guard?: { googleEventId: string },
): AdminQuery[] {
  return guests.map((g, i) => ({
    text: `INSERT INTO meeting_guests (id, event_id, contact_id, name, email, phone, invite_status, invite_send_after, created_at)
           SELECT $1, $2, $3, $4, $5, $6, $7::text,
                  CASE WHEN $7::text = 'pending' THEN now() + make_interval(secs => $8) END,
                  now() + make_interval(secs => $9)
           ${guard ? 'WHERE EXISTS (SELECT 1 FROM calendar_events WHERE id = $2 AND google_event_id = $10)' : ''}`,
    params: [
      g.id,
      eventId,
      g.contactId,
      g.name?.slice(0, 120) ?? null,
      g.email,
      g.phone,
      g.pending ? 'pending' : null,
      INVITE_DELAY_MS / 1000,
      i / 1000,
      ...(guard ? [guard.googleEventId] : []),
    ],
  }))
}

async function queueInvites(guests: { id: string; pending: boolean }[]): Promise<number> {
  let queued = 0
  for (const g of guests) {
    if (!g.pending) continue
    await deferAfterUndo({ kind: 'meeting_invite', refId: g.id, delayMs: INVITE_DELAY_MS })
    queued++
  }
  return queued
}

/** Hostům id a příznak, jestli jim půjde pozvánka (jen s e-mailem a textem pozvánky). */
function withIds(guests: ResolvedGuest[], canInvite: boolean) {
  return guests.map((g) => ({ ...g, id: randomUUID(), pending: canInvite && g.email !== null }))
}

// ─── Kontakt v Hovorech (D-S8) ───────────────────────────────────────────────

/** Stav kontaktu v Hovorech před schůzkou, pro „Zpět" (`calendar_events.lead_before`). */
export type LeadBefore = {
  id: string
  next_action: string | null
  next_action_type: string | null
  next_action_date: string | null
  next_action_time: string | null
}

/** Otevřený kontakt v Hovorech pro kontakt hosta; hotový nebo ztracený se nepřepisuje. */
async function openLeadFor(contactId: string | null): Promise<LeadBefore | null> {
  if (!contactId) return null
  const rows = await adminDb<LeadBefore>`
    SELECT id::text AS id, next_action, next_action_type,
           next_action_date::text AS next_action_date, to_char(next_action_time, 'HH24:MI') AS next_action_time
      FROM client_leads
     WHERE contact_id = ${contactId} AND lead_status NOT IN ('converted', 'lost')
     ORDER BY created_at DESC
     LIMIT 1
  `
  return rows[0] ?? null
}

/** Daný kontakt v Hovorech (schůzka z Hovorů, z okna e-mailu, od asistenta). */
async function leadById(leadId: string): Promise<LeadBefore | null> {
  const rows = await adminDb<LeadBefore>`
    SELECT id::text AS id, next_action, next_action_type,
           next_action_date::text AS next_action_date, to_char(next_action_time, 'HH24:MI') AS next_action_time
      FROM client_leads
     WHERE id = ${leadId}
  `
  return rows[0] ?? null
}

// ─── Založení ────────────────────────────────────────────────────────────────

export type CreateMeetingInput = {
  title: string
  startsAt: string
  durationMin: number
  /** Poznámka do popisu události a příští akce v Hovorech. */
  note?: string | null
  guests: GuestRef[]
  projectId?: string | null
  source: MeetingSource
  reminders: boolean
  sendInvites: boolean
  invite?: MeetingInvite | null
  /**
   * Kontakt v Hovorech, ke kterému schůzka patří (Hovory, okno e-mailu, AI
   * asistent). Bez něj se použije otevřený kontakt hlavního hosta, jinak nový (D-S8).
   */
  leadId?: string | null
  /** Firma od AI asistenta (R-112): událost ji nese a firma je tím převzatá. */
  outreachLeadId?: string | null
  /** Poznámka k nově založenému kontaktu v Hovorech. */
  leadNote?: string | null
  /** Firma nově založeného kontaktu v Hovorech; bez ní název schůzky (cold calling ji dává). */
  leadCompany?: string | null
  /**
   * „Zpět" nový kontakt v Hovorech nesmaže, jen mu vrátí „Domluvit schůzku"
   * (firma od asistenta je převzatá a bez kontaktu by zmizela z fronty i z Hovorů).
   */
  keepLeadOnUndo?: boolean
}

export type CreateMeetingResult =
  | {
      ok: true
      eventId: string
      meetUrl: string
      leadId: string
      /** `false` = schůzka použila otevřený kontakt v Hovorech (D-S8). */
      leadCreated: boolean
      guestIds: string[]
      invitesQueued: number
    }
  | Fail

export async function createMeeting(input: CreateMeetingInput, deps: MeetingDeps = {}): Promise<CreateMeetingResult> {
  const createMeet = deps.createMeet ?? createMeetEvent
  const deleteMeet = deps.deleteMeet ?? deleteGoogleEvent

  const title = input.title.trim().slice(0, 120)
  if (!title) return { ok: false, error: 'Název je povinný.' }
  const start = new Date(input.startsAt)
  const minutes = Math.round(input.durationMin)
  const timeError = checkTime(start, minutes)
  if (timeError) return { ok: false, error: timeError }
  const startsAt = start.toISOString()
  const endsAt = new Date(start.getTime() + minutes * 60_000).toISOString()

  const invite = cleanInvite(input.invite)
  let resolved: ResolvedGuest[]
  try {
    resolved = await resolveGuests(input.guests, startsAt)
  } catch (err) {
    if (err instanceof GuestError) return { ok: false, error: err.message }
    throw err
  }
  if (input.sendInvites && !invite && resolved.some((g) => g.email)) {
    return { ok: false, error: 'Chybí předmět nebo text pozvánky.' }
  }
  const guests = withIds(resolved, input.sendInvites && invite !== null)
  const primary = guests[0] ?? null
  const note = input.note?.trim().slice(0, 500) || null

  // Daný kontakt v Hovorech musí existovat dřív, než vznikne Meet.
  let reused: LeadBefore | null = null
  if (input.leadId) {
    reused = await leadById(input.leadId)
    if (!reused) return { ok: false, error: 'Kontakt v Hovorech nenalezen. Obnovte prosím stránku.' }
  }

  // 1) Google
  let meet: { googleEventId: string; meetUrl: string }
  try {
    meet = await createMeet({ title, description: googleDescription(note, guests), startsAt, endsAt })
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }

  // 2) Admin jednou transakcí
  const eventId = randomUUID()
  const { date, time } = isoToPragueDateAndTime(startsAt)
  const nextAction = (note ?? 'Schůzka přes Google Meet').slice(0, 200)
  let leadId: string
  try {
    if (!input.leadId) reused = await openLeadFor(primary?.contactId ?? null)
    leadId = reused?.id ?? randomUUID()
    // Nový kontakt, který „Zpět" nemá smazat, dostane do zálohy stav „Domluvit schůzku".
    const leadBefore: LeadBefore | null =
      reused ??
      (input.keepLeadOnUndo
        ? { id: leadId, next_action: 'Domluvit schůzku', next_action_type: 'call', next_action_date: null, next_action_time: null }
        : null)
    const queries: AdminQuery[] = []
    if (reused) {
      // Kontakt smí mít jednu spárovanou událost (migrace 051): starou odpojit.
      queries.push({ text: `UPDATE calendar_events SET lead_id = NULL WHERE lead_id = $1`, params: [leadId] })
    } else {
      queries.push({
        text: `INSERT INTO client_leads (id, company_name, contact_name, phone, email, lead_status, next_action,
                                         next_action_type, next_action_date, next_action_time, contact_id, notes)
               VALUES ($1, $2, $3, $4, $5, $10, $6, 'meeting', $7::date, $8::time, $9, $11)`,
        params: [
          leadId,
          input.leadCompany?.trim().slice(0, 200) || title,
          primary?.name ?? null,
          primary?.phoneRaw ?? primary?.phone ?? null,
          primary?.email ?? null,
          nextAction,
          date,
          time,
          primary?.contactId ?? null,
          input.outreachLeadId ? 'new' : 'cold',
          input.leadNote?.trim().slice(0, 4000) || null,
        ],
      })
    }
    queries.push(
      {
        text: `INSERT INTO calendar_events (id, title, description, starts_at, ends_at, event_type, lead_origin, lead_id,
                                            meet_url, google_event_id, invite_subject, invite_body, invite_demo_url,
                                            reminders_on, source, contact_id, project_id, lead_before, outreach_lead_id)
               VALUES ($1, $2, $3, $4, $5, 'manual', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18)`,
        params: [
          eventId,
          title,
          note,
          startsAt,
          endsAt,
          DEFAULT_LEAD_ORIGIN,
          leadId,
          meet.meetUrl,
          meet.googleEventId,
          invite?.subject ?? null,
          invite?.intro ?? null,
          invite?.demoUrl ?? null,
          input.reminders,
          input.source,
          primary?.contactId ?? null,
          input.projectId ?? null,
          leadBefore ? JSON.stringify(leadBefore) : null,
          input.outreachLeadId ?? null,
        ],
      },
      {
        // Kontakt bez napojení v Kontaktech dostane kontakt hlavního hosta (R-141).
        text: `UPDATE client_leads
                  SET calendar_event_id = $2, next_action = $3, next_action_type = 'meeting',
                      next_action_date = $4::date, next_action_time = $5::time,
                      contact_id = coalesce(contact_id, $6::uuid),
                      reminder_day_before_sent = false, reminder_2h_before_sent = false, updated_at = now()
                WHERE id = $1`,
        params: [leadId, eventId, nextAction, date, time, primary?.contactId ?? null],
      },
      ...guestInserts(eventId, guests),
    )
    if (input.outreachLeadId) {
      queries.push({
        text: `UPDATE outreach_leads
                  SET handled_at = now(), handled_reason = 'prevzato',
                      client_lead_id = coalesce(client_lead_id, $2::uuid), updated_at = now()
                WHERE id = $1`,
        params: [input.outreachLeadId, leadId],
      })
    }
    await adminDb.batch(queries)
  } catch (err) {
    await deleteMeet(meet.googleEventId).catch((e) => console.error('[schůzka] Úklid v Googlu selhal:', (e as Error).message))
    if (pgCode(err) === '23P01') return { ok: false, error: OVERLAP_ERROR }
    if (pgCode(err) === '23505') return { ok: false, error: DUPLICATE_GUEST }
    throw err
  }

  // Kontakt z cold callingu: firma dostane první schůzku (plán CC, oddíl 4).
  // Schůzku z volacího režimu zapíše vstup `cold` spolu s hovorem.
  if (input.source !== 'cold') await noteColdMeeting(leadId, eventId, startsAt)
  // Totéž pro Warm Calls (R-219); hovor se schůzkou zapíše vstup `warm`.
  if (input.source !== 'warm') await noteWarmMeeting(leadId, eventId, startsAt)

  // 3) a 4)
  const invitesQueued = await queueInvites(guests)
  await planReminders(eventId)
  return {
    ok: true,
    eventId,
    meetUrl: meet.meetUrl,
    leadId,
    leadCreated: reused === null,
    guestIds: guests.map((g) => g.id),
    invitesQueued,
  }
}

export type ConvertMeetingInput = {
  guests: GuestRef[]
  reminders: boolean
  sendInvites: boolean
  invite?: MeetingInvite | null
  /** Odkud schůzka vznikla; bez něj `kalendar`. */
  source?: MeetingSource
  /**
   * Nový název, poznámka a čas (poptávka s termínem z objednávky: termín se
   * upraví, nezakládá druhý, R-176). Bez něj zůstane, co událost má.
   */
  override?: { title: string; note: string | null; startsAt: string; durationMin: number } | null
}

export type ConvertMeetingResult =
  | { ok: true; eventId: string; meetUrl: string; guestIds: string[]; invitesQueued: number }
  | Fail

/**
 * Existující vlastní událost se stane schůzkou: Meet, hosté, pozvánky,
 * připomínky. Kontakt v Hovorech zůstává, jak byl (událost ho už má).
 */
export async function convertToMeeting(
  eventId: string,
  input: ConvertMeetingInput,
  deps: MeetingDeps = {},
): Promise<ConvertMeetingResult> {
  const createMeet = deps.createMeet ?? createMeetEvent
  const deleteMeet = deps.deleteMeet ?? deleteGoogleEvent

  const [event] = await adminDb<{ title: string; description: string | null; starts_at: string | Date; ends_at: string | Date; meet_url: string | null }>`
    SELECT title, description, starts_at, ends_at, meet_url
      FROM calendar_events WHERE id = ${eventId} AND event_type = 'manual'
  `
  if (!event) return { ok: false, error: 'Událost nenalezena.' }
  if (event.meet_url) return { ok: false, error: 'Tahle událost už schůzka je.' }
  const override = input.override ?? null
  const start = new Date(override ? override.startsAt : event.starts_at)
  const minutes = override
    ? Math.round(override.durationMin)
    : Math.round((new Date(event.ends_at).getTime() - start.getTime()) / 60_000)
  const timeError = checkTime(start, minutes)
  if (timeError) return { ok: false, error: timeError }
  const startsAt = start.toISOString()
  const endsAt = new Date(start.getTime() + minutes * 60_000).toISOString()
  const title = (override?.title.trim().slice(0, 120) || event.title)
  const description = override ? override.note?.trim().slice(0, 500) || null : event.description

  const invite = cleanInvite(input.invite)
  let resolved: ResolvedGuest[]
  try {
    resolved = await resolveGuests(input.guests, startsAt)
  } catch (err) {
    if (err instanceof GuestError) return { ok: false, error: err.message }
    throw err
  }
  if (input.sendInvites && !invite && resolved.some((g) => g.email)) {
    return { ok: false, error: 'Chybí předmět nebo text pozvánky.' }
  }
  const guests = withIds(resolved, input.sendInvites && invite !== null)

  let meet: { googleEventId: string; meetUrl: string }
  try {
    meet = await createMeet({ title, description: googleDescription(description, guests), startsAt, endsAt })
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }

  let updated: AdminRow[]
  try {
    ;[updated] = await adminDb.batch([
      {
        text: `UPDATE calendar_events
                  SET meet_url = $2, google_event_id = $3, invite_subject = $4, invite_body = $5, invite_demo_url = $6,
                      reminders_on = $7, source = coalesce(source, $9, 'kalendar'), contact_id = coalesce(contact_id, $8::uuid),
                      title = $10, description = $11, starts_at = $12, ends_at = $13
                WHERE id = $1 AND meet_url IS NULL
               RETURNING id::text`,
        params: [
          eventId,
          meet.meetUrl,
          meet.googleEventId,
          invite?.subject ?? null,
          invite?.intro ?? null,
          invite?.demoUrl ?? null,
          input.reminders,
          guests[0]?.contactId ?? null,
          input.source ?? null,
          title,
          description,
          startsAt,
          endsAt,
        ],
      },
      ...guestInserts(eventId, guests, { googleEventId: meet.googleEventId }),
    ])
  } catch (err) {
    await deleteMeet(meet.googleEventId).catch(() => {})
    if (pgCode(err) === '23505') return { ok: false, error: DUPLICATE_GUEST }
    if (pgCode(err) === '23P01') return { ok: false, error: OVERLAP_ERROR }
    throw err
  }
  if (!updated[0]) {
    await deleteMeet(meet.googleEventId).catch(() => {})
    return { ok: false, error: 'Tahle událost už schůzka je.' }
  }
  await noteColdMeeting(null, eventId, startsAt)
  await noteWarmMeeting(null, eventId, startsAt)
  const invitesQueued = await queueInvites(guests)
  await planReminders(eventId)
  return { ok: true, eventId, meetUrl: meet.meetUrl, guestIds: guests.map((g) => g.id), invitesQueued }
}

// ─── Zpět do odeslání pozvánek ───────────────────────────────────────────────

export type UndoResult = { ok: true } | Fail

/**
 * „Zpět" (15 s) po založení schůzky, dokud žádnému hostovi neodešla pozvánka.
 * `delete` smaže novou schůzku i s Meetem a hosty; kontakt v Hovorech, který
 * kvůli ní vznikl, smaže taky, použitý otevřený kontakt vrátí do stavu před
 * (`lead_before`). `revert` vrátí převedenou událost na obyčejnou.
 */
export async function undoMeeting(
  eventId: string,
  mode: 'delete' | 'revert' = 'delete',
  deps: MeetingDeps = {},
): Promise<UndoResult> {
  const deleteMeet = deps.deleteMeet ?? deleteGoogleEvent
  const [info, guestRows] = await adminDb.batch([
    {
      text: `SELECT google_event_id FROM calendar_events e
              WHERE e.id = $1 AND coalesce(e.invite_status, '') NOT IN ('sent', 'sending')
                AND NOT EXISTS (SELECT 1 FROM meeting_guests g
                                 WHERE g.event_id = e.id AND g.invite_status IN ('sent', 'sending'))`,
      params: [eventId],
    },
    { text: `SELECT id::text AS id FROM meeting_guests WHERE event_id = $1`, params: [eventId] },
  ])
  if (!info[0]) return { ok: false, error: SENT_ERROR }
  const googleEventId = (info[0].google_event_id as string | null) ?? null
  // Pozvánka na úrovni události (staré cesty) se počítá taky.
  const notSent = `coalesce(e.invite_status, '') NOT IN ('sent', 'sending')
    AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE g.event_id = e.id AND g.invite_status IN ('sent', 'sending'))`

  if (mode === 'delete') {
    const [deleted] = await adminDb.batch([
      {
        text: `WITH ev AS (
                 DELETE FROM calendar_events e
                  WHERE e.id = $1 AND ${notSent}
                 RETURNING e.id, e.lead_id, e.lead_before
               ), ld AS (
                 SELECT l.id, ev.lead_before FROM client_leads l, ev
                  WHERE l.id = ev.lead_id OR l.calendar_event_id = ev.id
               ), del AS (
                 DELETE FROM client_leads WHERE id IN (SELECT id FROM ld WHERE lead_before IS NULL) RETURNING id
               ), upd AS (
                 UPDATE client_leads l
                    SET next_action = coalesce(ld.lead_before ->> 'next_action', 'Domluvit schůzku'),
                        next_action_type = coalesce(ld.lead_before ->> 'next_action_type', 'call'),
                        next_action_date = (ld.lead_before ->> 'next_action_date')::date,
                        next_action_time = (ld.lead_before ->> 'next_action_time')::time,
                        updated_at = now()
                   FROM ld
                  WHERE l.id = ld.id AND ld.lead_before IS NOT NULL
                 RETURNING l.id
               )
               SELECT id::text FROM ev`,
        params: [eventId],
      },
    ])
    if (!deleted[0]) return { ok: false, error: SENT_ERROR }
  } else {
    const [reverted] = await adminDb.batch([
      {
        text: `UPDATE calendar_events e
                  SET meet_url = NULL, google_event_id = NULL, invite_status = NULL, invite_to = NULL,
                      invite_subject = NULL, invite_body = NULL, invite_demo_url = NULL, invite_send_after = NULL,
                      invite_error = NULL, meeting_phone = NULL, reminders_on = false, lead_before = NULL
                WHERE e.id = $1 AND ${notSent}
               RETURNING id::text`,
        params: [eventId],
      },
    ])
    if (!reverted[0]) return { ok: false, error: SENT_ERROR }
    await adminDb.batch([
      { text: `DELETE FROM meeting_guests WHERE event_id = $1`, params: [eventId] },
      { text: `DELETE FROM meeting_reminders WHERE event_id = $1`, params: [eventId] },
    ])
  }

  for (const g of guestRows) await cancelDeferred('meeting_invite', String(g.id))
  // Cold calling: hovor Schůzka se vrátí celý, schůzka přičtená z Hovorů se odepíše.
  await forgetColdMeeting(eventId)
  await forgetWarmMeeting(eventId)
  if (googleEventId) {
    await deleteMeet(googleEventId).catch((e) => console.error('[schůzka] Smazání v Googlu selhalo:', (e as Error).message))
  }
  return { ok: true }
}

// ─── Přesun ──────────────────────────────────────────────────────────────────

/**
 * Po změně času schůzky (R-137): přesun v Googlu a nový plán připomínek;
 * každý host dostal novým časem nový odkaz na účast (trigger 162). Zprávu
 * o změně posílá jen na výslovné přání. Selhání Googlu změnu v adminu
 * nevrací — vrátí jen varování.
 */
export async function syncMeetingAfterEdit(
  eventId: string,
  change: { timeChanged: boolean; notifyClient: boolean; noticeDelaySeconds?: number },
  deps: { moveMeet?: typeof moveGoogleEvent } = {},
): Promise<{ warning: string | null; noticeQueued: boolean }> {
  const moveMeet = deps.moveMeet ?? moveGoogleEvent
  const rows = await adminDb<{ starts_at: string | Date; ends_at: string | Date; meet_url: string | null; google_event_id: string | null }>`
    SELECT starts_at, ends_at, meet_url, google_event_id FROM calendar_events WHERE id = ${eventId}
  `
  const event = rows[0]
  if (!event?.meet_url) return { warning: null, noticeQueued: false }

  let warning: string | null = null
  if (change.timeChanged) await noteColdMeetingMoved(eventId)
  if (change.timeChanged) await noteWarmMeetingMoved(eventId)
  if (change.timeChanged && event.google_event_id) {
    try {
      await moveMeet(event.google_event_id, {
        startsAt: new Date(event.starts_at).toISOString(),
        endsAt: new Date(event.ends_at).toISOString(),
      })
    } catch (err) {
      console.error('[schůzka] Přesun v Googlu selhal:', (err as Error).message)
      warning = 'V Google Kalendáři se čas nezměnil. Upravte ho tam prosím ručně.'
    }
  }
  await planReminders(eventId)
  const noticeQueued =
    change.timeChanged && change.notifyClient
      ? await queueChangeNotice(eventId, { delaySeconds: change.noticeDelaySeconds })
      : false
  return { warning, noticeQueued }
}

export type MoveMeetingResult =
  | {
      ok: true
      eventType: string
      /** Původní začátek pro „Zpět". */
      previousStartsAt: string
      startsAt: string
      endsAt: string
      /** Kdy se přesouvalo; „Zpět" podle toho pozná, jestli zpráva už odešla. */
      movedAt: string
      warning: string | null
      noticeQueued: boolean
    }
  | Fail

/**
 * Přesun vlastní události nebo schůzky na jiný čas; délka zůstává, pokud
 * nepřijde `endsAt` (úprava v okně kalendáře; konzultace délku drží vždy).
 * Posune i kontakt v Hovorech. U schůzky navíc Google, připomínky, nové odkazy na
 * účast a (na přání) zpráva hostům s odkladem na „Zpět" (R-175).
 */
export async function moveMeeting(
  eventId: string,
  options: { startsAt: string; endsAt?: string; notify?: boolean; noticeDelaySeconds?: number },
  deps: { moveMeet?: typeof moveGoogleEvent } = {},
): Promise<MoveMeetingResult> {
  const start = new Date(options.startsAt)
  if (Number.isNaN(start.getTime())) return { ok: false, error: 'Neplatný čas.' }
  const end = options.endsAt ? new Date(options.endsAt) : null
  if (end && (Number.isNaN(end.getTime()) || end <= start || end.getTime() - start.getTime() > MAX_MEETING_MINUTES * 60_000)) {
    return { ok: false, error: 'Neplatná délka schůzky.' }
  }
  if (Math.abs(start.getTime() - Date.now()) > 2 * 366 * 86_400_000) return { ok: false, error: 'Termín je moc daleko.' }
  const startIso = start.toISOString()
  const { date, time } = isoToPragueDateAndTime(startIso)
  const movedAt = new Date()

  // Konzultace z klientského prostoru (SC04, D-S5): s událostí se musí pohnout
  // i rezervace, ať změnu vidí klient. Admin smí mimo volno i do 24 h.
  const slot = await consultationSlotOf(eventId)
  if (slot && !(await consultationSqlAvailable())) {
    return { ok: false, error: 'Konzultaci z klientského prostoru teď přesunout nejde. Chybí aktualizace databáze.' }
  }
  // Konzultace rezervovaná před SC04 se napřed stane schůzkou s hostem, ať
  // zprávu o změně dostane i klient.
  if (slot) await adoptConsultationEvent(eventId)

  let rows: AdminRow[]
  try {
    ;[rows] = await adminDb.batch([
      slot
        ? {
            text: `SELECT moved_event_type AS event_type, new_starts_at AS starts_at, new_ends_at AS ends_at,
                          previous_starts_at AS old_starts_at, NULL::timestamptz AS old_ends_at,
                          moved_meet_url AS meet_url
                     FROM admin_consultation_move($1, $2::timestamptz)`,
            params: [slot, startIso],
          }
        : {
            text: `WITH old AS (
                 SELECT id, starts_at, ends_at, to_jsonb(calendar_events) ->> 'meet_url' AS meet_url
                   FROM calendar_events WHERE id = $1 AND event_type IN ('manual', 'block')
               ),
               ev AS (
                 UPDATE calendar_events c
                    SET starts_at = $2::timestamptz,
                        ends_at = coalesce($5::timestamptz, $2::timestamptz + (old.ends_at - old.starts_at))
                   FROM old
                  WHERE c.id = old.id
                 RETURNING c.id, c.event_type, c.starts_at, c.ends_at
               ),
               lead AS (
                 UPDATE client_leads SET
                   reminder_day_before_sent = false,
                   reminder_2h_before_sent = false,
                   next_action_date = $3::date,
                   next_action_time = $4::time,
                   updated_at = now()
                 FROM ev
                 WHERE client_leads.calendar_event_id = ev.id
                 RETURNING client_leads.id
               )
               SELECT ev.event_type, ev.starts_at, ev.ends_at, old.starts_at AS old_starts_at,
                      old.ends_at AS old_ends_at, old.meet_url
                 FROM ev, old`,
            params: [eventId, startIso, date, time, end ? end.toISOString() : null],
          },
    ])
  } catch (err) {
    if (pgCode(err) === '23P01' || (slot && pgCode(err) === '23505')) {
      return { ok: false, error: 'V tomhle čase už máte v kalendáři něco jiného.' }
    }
    if (slot && pgCode(err) === 'P0002') return { ok: false, error: 'Tuhle konzultaci klient mezitím zrušil.' }
    throw err
  }
  const row = rows[0]
  if (!row) return { ok: false, error: 'Tuhle událost nejde přesunout — už neexistuje.' }

  const previousStartsAt = new Date(row.old_starts_at as string).toISOString()
  const base = {
    ok: true as const,
    eventType: String(row.event_type),
    previousStartsAt,
    startsAt: new Date(row.starts_at as string).toISOString(),
    endsAt: new Date(row.ends_at as string).toISOString(),
    movedAt: movedAt.toISOString(),
  }
  const lengthChanged =
    row.old_ends_at != null && new Date(row.old_ends_at as string).toISOString() !== base.endsAt
  if (!row.meet_url || (previousStartsAt === base.startsAt && !lengthChanged)) {
    return { ...base, warning: null, noticeQueued: false }
  }
  const sync = await syncMeetingAfterEdit(
    eventId,
    {
      timeChanged: true,
      notifyClient: options.notify === true,
      noticeDelaySeconds: options.noticeDelaySeconds ?? MEETING_NOTICE_DELAY_MS / 1000,
    },
    deps,
  )
  return { ...base, ...sync }
}

// ─── Zrušení ─────────────────────────────────────────────────────────────────

export type MeetingFields = {
  meet_url: string
  google_event_id: string | null
  invite_status: string | null
  invite_to: string | null
  invite_subject: string | null
  invite_body: string | null
  invite_demo_url: string | null
  invite_sent_at: string | null
  meeting_phone: string | null
  reminders_on: boolean
  source?: string | null
  contact_id?: string | null
}

/** Host zrušené schůzky, ať ho „Zpět" vrátí i se stejným odkazem na účast. */
export type GuestSnapshot = {
  id: string
  contact_id: string | null
  name: string | null
  email: string | null
  phone: string | null
  invite_status: string | null
  invite_sent_at: string | null
  attendance: string | null
  attendance_at: string | null
  attendance_token: string | null
  attendance_note: string | null
  removed_at: string | null
}

/** Kontakt v Hovorech před zrušením (zůstává, D-S6). */
export type LeadSnapshot = {
  id?: string
  contact_name: string | null
  phone: string | null
  email: string | null
  next_action: string | null
  next_action_type?: string | null
  next_action_date?: string | null
  next_action_time?: string | null
  notes: string | null
  lead_status: string | null
  estimated_value: number | null
}

export type CancelledMeeting = {
  id: string
  title: string
  description: string | null
  starts_at: string
  ends_at: string
  event_type: 'manual' | 'block'
  meeting: MeetingFields | null
  guests: GuestSnapshot[]
  lead: LeadSnapshot | null
  clientNotice: boolean
  /** Zrušila se i rezervace konzultace z klientského prostoru (SC04). */
  consultation?: boolean
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null)

function meetingFromRow(row: Record<string, unknown> | null): MeetingFields | null {
  if (!row || typeof row.meet_url !== 'string' || !row.meet_url) return null
  return {
    meet_url: row.meet_url,
    google_event_id: str(row.google_event_id),
    invite_status: str(row.invite_status),
    invite_to: str(row.invite_to),
    invite_subject: str(row.invite_subject),
    invite_body: str(row.invite_body),
    invite_demo_url: str(row.invite_demo_url),
    invite_sent_at: str(row.invite_sent_at),
    meeting_phone: str(row.meeting_phone),
    reminders_on: row.reminders_on === true,
    source: str(row.source),
    contact_id: str(row.contact_id),
  }
}

function guestSnapshot(raw: Record<string, unknown>): GuestSnapshot {
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null)
  return {
    id: String(raw.id),
    contact_id: str(raw.contact_id),
    name: str(raw.name),
    email: str(raw.email),
    phone: str(raw.phone),
    invite_status: str(raw.invite_status),
    invite_sent_at: iso(raw.invite_sent_at),
    attendance: str(raw.attendance),
    attendance_at: iso(raw.attendance_at),
    attendance_token: str(raw.attendance_token),
    attendance_note: str(raw.attendance_note),
    removed_at: iso(raw.removed_at),
  }
}

/**
 * Zrušení schůzky (R-175, D-S6): událost zmizí z kalendáře, z Googlu až po
 * vypršení „Zpět". Kontakt v Hovorech **zůstává** s příští akcí „Domluvit nový
 * termín" (dřív se mazal spolu s událostí). Hostům, kterým už odešla pozvánka,
 * jde na přání zpráva o zrušení — každému zvlášť a až po „Zpět".
 *
 * Vrací, co se zrušilo, pro „Zpět" (`restoreMeeting`). Běží i bez migrace 162
 * (pak bez hostů, zpráva jde na adresu z události).
 */
export async function cancelMeeting(eventId: string, options: { notify?: boolean } = {}): Promise<CancelledMeeting | null> {
  const migrated = await guestsAvailable()
  // Konzultace z klientského prostoru (SC04, D-S5): ve stejné transakci zmizí
  // i rezervace, takže ji klient přestane vidět a čas je zase volný. Admin ji
  // ruší mimo lhůtu 24 h; zrušení se zapíše do limitů klienta (R-156) se
  // snímkem pro „Zpět". Starou konzultaci napřed převezme jako schůzku, ať
  // zprávu o zrušení dostane i klient.
  const slot = await consultationSlotOf(eventId)
  const pre: AdminQuery[] = []
  if (slot) {
    if (migrated) await adoptConsultationEvent(eventId)
    pre.push(
      (await consultationSqlAvailable())
        ? { text: `SELECT admin_consultation_cancel($1)::text AS cancellation_id`, params: [slot] }
        : { text: `DELETE FROM consultation_slots WHERE id = $1`, params: [slot] },
    )
  }
  const results = await adminDb.batch([
    ...pre,
    {
      text: `WITH ${migrated ? `gs AS (SELECT g.*, g.attendance_token::text AS token FROM meeting_guests g WHERE g.event_id = $1),` : ''}
             lb AS (
               SELECT l.id::text AS id, l.contact_name, l.phone, l.email, l.next_action, l.next_action_type,
                      l.next_action_date::text AS next_action_date, to_char(l.next_action_time, 'HH24:MI') AS next_action_time,
                      l.notes, l.lead_status, l.estimated_value
                 FROM client_leads l
                WHERE l.calendar_event_id = $1 OR l.id = (SELECT lead_id FROM calendar_events WHERE id = $1)
                LIMIT 1
             ),
             ev AS (
               DELETE FROM calendar_events
                WHERE id = $1 AND event_type IN ('manual', 'block')
               RETURNING id, title, description, starts_at, ends_at, event_type, to_jsonb(calendar_events) AS row_json
             ),
             lu AS (
               UPDATE client_leads
                  SET next_action = 'Domluvit nový termín', next_action_type = 'call',
                      next_action_date = NULL, next_action_time = NULL,
                      reminder_day_before_sent = false, reminder_2h_before_sent = false, updated_at = now()
                WHERE id::text IN (SELECT id FROM lb) AND EXISTS (SELECT 1 FROM ev)
               RETURNING id
             )
             SELECT ev.id::text AS id, ev.title, ev.description, ev.starts_at, ev.ends_at, ev.event_type, ev.row_json,
                    (SELECT to_jsonb(lb) FROM lb) AS lead,
                    ${migrated ? `(SELECT coalesce(jsonb_agg(to_jsonb(gs) || jsonb_build_object('attendance_token', gs.token) ORDER BY gs.created_at, gs.id), '[]'::jsonb) FROM gs)` : `'[]'::jsonb`} AS guests
               FROM ev`,
      params: [eventId],
    },
  ])
  const r = results[pre.length][0]
  if (!r) return null
  const meeting = meetingFromRow(r.row_json as Record<string, unknown> | null)
  const guests = ((r.guests as Record<string, unknown>[] | null) ?? []).map(guestSnapshot)
  const startsAt = new Date(r.starts_at as string).toISOString()
  const endsAt = new Date(r.ends_at as string).toISOString()
  const id = String(r.id)
  // Cold calling: schůzka firmy je Zrušena, čísla domluvených zůstanou.
  await noteColdMeetingCancelled(id)
  await noteWarmMeetingCancelled(id)

  if (meeting?.google_event_id) {
    await deferAfterUndo({
      kind: 'google_event_delete',
      refId: id,
      delayMs: GOOGLE_DELETE_DELAY_MS,
      payload: { googleEventId: meeting.google_event_id },
    })
  }

  let clientNotice = false
  if (meeting && options.notify === true && new Date(startsAt).getTime() > Date.now()) {
    if (guests.length > 0) {
      for (const g of guests) {
        if (g.removed_at || g.invite_status !== 'sent' || !(g.email || g.phone)) continue
        const notice: CancellationNotice = {
          eventId: id,
          guestId: g.id,
          startsAt,
          endsAt,
          meetUrl: meeting.meet_url,
          inviteTo: g.email,
          phone: g.phone,
        }
        await deferAfterUndo({
          kind: 'meeting_cancel_notice',
          refId: g.id,
          delayMs: MEETING_NOTICE_DELAY_MS,
          payload: { scope: 'event', eventId: id, ...sealPayload(notice) },
          memo: notice,
        })
        clientNotice = true
      }
    } else if (meeting.invite_status === 'sent' && (meeting.invite_to || meeting.meeting_phone)) {
      const notice: CancellationNotice = {
        eventId: id,
        startsAt,
        endsAt,
        meetUrl: meeting.meet_url,
        inviteTo: meeting.invite_to,
        phone: meeting.meeting_phone,
      }
      await deferAfterUndo({
        kind: 'meeting_cancel_notice',
        refId: id,
        delayMs: MEETING_NOTICE_DELAY_MS,
        payload: sealPayload(notice),
        memo: notice,
      })
      clientNotice = true
    }
  }

  const lead = r.lead as (LeadSnapshot & { estimated_value: number | string | null }) | null
  return {
    id,
    title: String(r.title),
    description: (r.description as string | null) ?? null,
    starts_at: startsAt,
    ends_at: endsAt,
    event_type: r.event_type as 'manual' | 'block',
    meeting,
    guests,
    lead: lead ? { ...lead, estimated_value: lead.estimated_value == null ? null : Number(lead.estimated_value) } : null,
    clientNotice,
    ...(slot ? { consultation: true } : {}),
  }
}

/**
 * „Zpět" po zrušení: schůzka se vrátí se stejným id, Meetem, hosty a odkazy
 * na účast a znovu se napojí na kontakt v Hovorech, který zůstal. Čekající
 * zprávy o zrušení a smazání v Googlu se zastaví samy (obsluha vidí, že
 * událost zase je). Pozvánka, která čekala na odeslání, se nepošle — po
 * zrušení ji Kryštof viděl zrušenou.
 */
export async function restoreMeeting(snapshot: CancelledMeeting): Promise<void> {
  const lead = snapshot.lead
  const m = snapshot.meeting
  const status = (s: string | null) => (s === 'sent' ? 'sent' : s ? 'cancelled' : null)
  const queries: AdminQuery[] = [
    {
      text: `INSERT INTO calendar_events (id, title, description, starts_at, ends_at, event_type, lead_origin, lead_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT id FROM client_leads WHERE id::text = $8::text))`,
      params: [
        snapshot.id,
        snapshot.title,
        snapshot.description,
        snapshot.starts_at,
        snapshot.ends_at,
        snapshot.event_type,
        DEFAULT_LEAD_ORIGIN,
        lead?.id ?? null,
      ],
    },
  ]
  if (lead?.id) {
    queries.push({
      text: `UPDATE client_leads
                SET calendar_event_id = $2, next_action = $3, next_action_type = $4,
                    next_action_date = $5::date, next_action_time = $6::time, updated_at = now()
              WHERE id::text = $1::text`,
      params: [
        lead.id,
        snapshot.id,
        lead.next_action,
        lead.next_action_type ?? 'meeting',
        lead.next_action_date ?? null,
        lead.next_action_time ?? null,
      ],
    })
  }
  if (m) {
    queries.push({
      text: `UPDATE calendar_events
                SET meet_url = $2, google_event_id = $3, invite_status = $4, invite_to = $5, invite_subject = $6,
                    invite_body = $7, invite_demo_url = $8, invite_sent_at = $9, meeting_phone = $10, reminders_on = $11
              WHERE id = $1`,
      params: [
        snapshot.id,
        m.meet_url,
        m.google_event_id,
        status(m.invite_status),
        m.invite_to,
        m.invite_subject,
        m.invite_body,
        m.invite_demo_url,
        m.invite_status === 'sent' ? m.invite_sent_at : null,
        m.meeting_phone,
        m.reminders_on,
      ],
    })
  }
  // Zrušená konzultace z prostoru (SC04): rezervace se vrátí ze snímku v databázi
  // (do 10 minut), ne z prohlížeče. U ostatních událostí funkce nic nenajde.
  if (await consultationSqlAvailable()) {
    queries.push({ text: `SELECT admin_consultation_restore($1)::text AS slot`, params: [snapshot.id] })
  }
  await adminDb.batch(queries)

  if (m && (m.source || m.contact_id || snapshot.guests.length > 0) && (await guestsAvailable())) {
    const guestQueries: AdminQuery[] = [
      {
        text: `UPDATE calendar_events SET source = $2, contact_id = (SELECT id FROM contacts WHERE id::text = $3::text) WHERE id = $1`,
        params: [snapshot.id, m.source ?? null, m.contact_id ?? null],
      },
    ]
    snapshot.guests.forEach((g, i) => {
      guestQueries.push({
        text: `INSERT INTO meeting_guests (id, event_id, contact_id, name, email, phone, invite_status, invite_sent_at,
                                           attendance, attendance_at, attendance_token, attendance_note, removed_at, created_at)
               VALUES ($1, $2, (SELECT id FROM contacts WHERE id::text = $3::text), $4, $5, $6, $7, $8,
                       $9, $10, $11::uuid, $12, $13, now() + make_interval(secs => $14))
               ON CONFLICT (id) DO NOTHING`,
        params: [
          g.id,
          snapshot.id,
          g.contact_id,
          g.name,
          g.email,
          g.phone,
          status(g.invite_status),
          g.invite_status === 'sent' ? g.invite_sent_at : null,
          g.attendance,
          g.attendance_at,
          g.attendance_token,
          g.attendance_note,
          g.removed_at,
          i / 1000,
        ],
      })
    })
    await adminDb.batch(guestQueries)
  }
  if (m) await planReminders(snapshot.id)
  await noteColdMeetingRestored(snapshot.id)
  await noteWarmMeetingRestored(snapshot.id)
}

// ─── Hosté ───────────────────────────────────────────────────────────────────

export type AddGuestResult = { ok: true; guestId: string; inviteQueued: boolean } | Fail

/**
 * Přidá hosta k nadcházející schůzce. Pozvánku (15 s na „Zpět") dostane jen
 * on; ostatním se nic neposílá. Text pozvánky je ten ze schůzky, případně
 * `invite`, když schůzka žádný nemá.
 */
export async function addGuest(
  eventId: string,
  ref: GuestRef,
  options: { sendInvite: boolean; invite?: MeetingInvite | null } = { sendInvite: true },
): Promise<AddGuestResult> {
  const [event] = await adminDb<{ meet_url: string | null; starts_at: string | Date; invite_subject: string | null; invite_body: string | null }>`
    SELECT meet_url, starts_at, invite_subject, invite_body FROM calendar_events WHERE id = ${eventId}
  `
  if (!event?.meet_url) return { ok: false, error: 'Tahle událost není schůzka.' }
  if (new Date(event.starts_at).getTime() <= Date.now()) return { ok: false, error: 'Schůzka už začala.' }

  let guest: ResolvedGuest | undefined
  try {
    ;[guest] = await resolveGuests([ref], new Date(event.starts_at).toISOString())
  } catch (err) {
    if (err instanceof GuestError) return { ok: false, error: err.message }
    throw err
  }
  if (!guest) return { ok: false, error: 'Vyplňte prosím jméno, e-mail nebo telefon.' }

  const invite = cleanInvite(options.invite)
  const hasText = Boolean(event.invite_subject && event.invite_body) || invite !== null
  const [prepared] = withIds([guest], options.sendInvite && hasText)
  const queries: AdminQuery[] = []
  if (invite && !(event.invite_subject && event.invite_body)) {
    queries.push({
      text: `UPDATE calendar_events SET invite_subject = $2, invite_body = $3, invite_demo_url = coalesce(invite_demo_url, $4)
              WHERE id = $1`,
      params: [eventId, invite.subject, invite.intro, invite.demoUrl],
    })
  }
  queries.push(...guestInserts(eventId, [prepared]))
  try {
    await adminDb.batch(queries)
  } catch (err) {
    if (pgCode(err) === '23505') return { ok: false, error: DUPLICATE_GUEST }
    throw err
  }
  const queued = await queueInvites([prepared])
  await planReminders(eventId)
  return { ok: true, guestId: prepared.id, inviteQueued: queued > 0 }
}

export type RemoveGuestResult = { ok: true; mode: 'deleted' | 'removed'; noticeQueued: boolean } | Fail

/**
 * Odebere hosta. Dokud mu pozvánka neodešla, zmizí úplně (a pozvánka se
 * zastaví). Po odeslané pozvánce zůstane v historii jako odebraný, nedostane
 * další připomínky a na přání mu po „Zpět" odejde zpráva o zrušení.
 */
export async function removeGuest(guestId: string, options: { notify?: boolean } = {}): Promise<RemoveGuestResult> {
  const [row] = await adminDb<{
    invite_status: string | null
    email: string | null
    phone: string | null
    event_id: string
    starts_at: string | Date
    ends_at: string | Date
    meet_url: string | null
  }>`
    SELECT g.invite_status, g.email, g.phone, e.id::text AS event_id, e.starts_at, e.ends_at, e.meet_url
      FROM meeting_guests g JOIN calendar_events e ON e.id = g.event_id
     WHERE g.id = ${guestId} AND g.removed_at IS NULL
  `
  if (!row) return { ok: false, error: 'Host nenalezen.' }

  if (row.invite_status !== 'sent' && row.invite_status !== 'sending') {
    const deleted = await adminDb<{ id: string }>`
      DELETE FROM meeting_guests WHERE id = ${guestId} AND coalesce(invite_status, '') NOT IN ('sent', 'sending')
      RETURNING id::text
    `
    if (deleted[0]) {
      await cancelDeferred('meeting_invite', guestId)
      return { ok: true, mode: 'deleted', noticeQueued: false }
    }
  }

  await adminDb`UPDATE meeting_guests SET removed_at = now() WHERE id = ${guestId} AND removed_at IS NULL`
  await planReminders(row.event_id)
  const startsAt = new Date(row.starts_at).toISOString()
  let noticeQueued = false
  if (options.notify === true && row.meet_url && (row.email || row.phone) && new Date(startsAt).getTime() > Date.now()) {
    const notice: CancellationNotice = {
      eventId: row.event_id,
      guestId,
      startsAt,
      endsAt: new Date(row.ends_at).toISOString(),
      meetUrl: row.meet_url,
      inviteTo: row.email,
      phone: row.phone,
    }
    await deferAfterUndo({
      kind: 'meeting_cancel_notice',
      refId: guestId,
      delayMs: MEETING_NOTICE_DELAY_MS,
      payload: { scope: 'guest', eventId: row.event_id, ...sealPayload(notice) },
      memo: notice,
    })
    noticeQueued = true
  }
  return { ok: true, mode: 'removed', noticeQueued }
}

/** „Zpět" po odebrání hosta s odeslanou pozvánkou: vrátí ho a zprávu zastaví. */
export async function restoreGuest(guestId: string): Promise<UndoResult> {
  const rows = await adminDb<{ event_id: string }>`
    UPDATE meeting_guests SET removed_at = NULL WHERE id = ${guestId} AND removed_at IS NOT NULL
    RETURNING event_id::text AS event_id
  `
  if (!rows[0]) return { ok: false, error: 'Host nenalezen.' }
  await cancelDeferred('meeting_cancel_notice', guestId)
  await planReminders(rows[0].event_id)
  return { ok: true }
}

/** „Poslat znovu" jednomu hostovi (neodešla, nebo nedorazila). */
export function resendInvite(guestId: string): Promise<SendInviteResult> {
  return resendGuestInvite(guestId)
}

/** „Poslat znovu" u schůzky: všem hostům, kterým pozvánka neodešla nebo nedorazila. */
export async function resendEventInvites(eventId: string): Promise<SendInviteResult> {
  const guests = await adminDb<{ id: string }>`
    SELECT id::text AS id FROM meeting_guests WHERE event_id = ${eventId} AND removed_at IS NULL ORDER BY created_at, id
  `
  let result: SendInviteResult = 'skipped'
  for (const g of guests) {
    const one = await resendGuestInvite(g.id)
    if (one === 'failed') result = 'failed'
    else if (one === 'sent' && result === 'skipped') result = 'sent'
  }
  return result
}

/** Má událost hosty? Rozhoduje, jestli jde po nové cestě, nebo po staré. */
export async function hasGuests(eventId: string): Promise<boolean> {
  if (!(await guestsAvailable())) return false
  const rows = await adminDb`SELECT 1 FROM meeting_guests WHERE event_id = ${eventId} LIMIT 1`
  return rows.length > 0
}

// ─── Výpis ───────────────────────────────────────────────────────────────────

/** Nahrávka ZakazIQ Voice přiřazená ke schůzce (D-S7). */
export type MeetingRecording = {
  id: string
  title: string | null
  startedAt: string
  hasSummary: boolean
  /** Úvod shrnutí pro klienta (R-196: náhled u tlačítka Poslat shrnutí). */
  summaryLead: string | null
  /** Naposledy odeslané shrnutí e-mailem. */
  lastShare: { at: string; to: string } | null
  /** E-mail kontaktu nahrávky (kořen sloučených). */
  contactEmail: string | null
}

export type MeetingListItem = {
  id: string
  title: string
  startsAt: string
  endsAt: string
  meetUrl: string
  /** Poznámka ke schůzce (popis události). */
  note: string | null
  source: string | null
  contactId: string | null
  /** Jméno hlavního kontaktu (kořen sloučených). */
  contactName: string | null
  projectId: string | null
  /** „firma · druh práce", nebo `null`. */
  projectName: string | null
  leadId: string | null
  /** Konzultace z klientského prostoru nebo odkazu `/p`. */
  consultation: boolean
  guests: MeetingGuest[]
  recordings: MeetingRecording[]
}

export type MeetingListFilter = {
  from: string
  to: string
  contactId?: string | null
  projectId?: string | null
  /** Jen tahle událost (panel schůzky). */
  eventId?: string | null
  /** Proběhlé se čtou od nejnovější. */
  order?: 'asc' | 'desc'
  limit?: number
}

/**
 * Schůzky s Meetem v okně `[from, to)` jedním kolem (R-092): pro Schůzky,
 * Kontakt, Dnes, AI asistenta i panel schůzky. Filtr kontaktu bere hlavní
 * kontakt i hosty. Nahrávky Voice jen s migracemi 139 a 162. Bez migrace 162 prázdno.
 */
export async function listMeetings(filter: MeetingListFilter): Promise<MeetingListItem[]> {
  if (!(await guestsAvailable())) return []
  const withVoice = await voiceLinkAvailable()
  return mapMeetingList(await adminDb.batch(meetingListQueries(filter, withVoice)))
}

/**
 * Dotazy `listMeetings` jako část cizí dávky (Dnes, R-092): události, hosté
 * a s `withVoice` nahrávky. Volající ověří migrace sám, nebo pošle dávku
 * přes `batchTolerant` — bez tabulky hostů pak schůzky zůstanou bez hostů.
 */
export function meetingListQueries(filter: MeetingListFilter, withVoice = false): AdminQuery[] {
  // Schůzky lidí z týmu (TM08) vede jejich Google, ne Kryštofův výpis.
  const where = `e.meet_url IS NOT NULL AND to_jsonb(e) ->> 'organizer_member_id' IS NULL AND e.starts_at >= $1::timestamptz AND e.starts_at < $2::timestamptz
    AND ($3::uuid IS NULL OR e.contact_id = $3::uuid
         OR EXISTS (SELECT 1 FROM meeting_guests x WHERE x.event_id = e.id AND x.contact_id = $3::uuid AND x.removed_at IS NULL))
    AND ($4::uuid IS NULL OR e.project_id = $4::uuid)
    AND ($5::uuid IS NULL OR e.id = $5::uuid)`
  const order = filter.order === 'desc' ? 'DESC' : 'ASC'
  const wanted = Number.isFinite(filter.limit) ? Math.trunc(filter.limit as number) : 500
  const limit = Math.min(Math.max(wanted, 1), 500)
  // Okno událostí je v každém dotazu stejné (pořadí i limit), ať hosté
  // a nahrávky patří přesně k vráceným schůzkám.
  const scoped = `SELECT e.id FROM calendar_events e WHERE ${where} ORDER BY e.starts_at ${order}, e.id LIMIT ${limit}`
  const params = [filter.from, filter.to, filter.contactId ?? null, filter.projectId ?? null, filter.eventId ?? null]
  const queries: AdminQuery[] = [
    {
      text: `SELECT e.id::text AS id, e.title, e.description, e.starts_at, e.ends_at, e.meet_url, e.source,
                    e.contact_id::text AS contact_id, cr.display_name AS contact_name,
                    e.project_id::text AS project_id,
                    nullif(concat_ws(' · ', nullif(p.client_name, ''), nullif(p.service_type, '')), '') AS project_name,
                    e.lead_id::text AS lead_id, e.consultation_slot_id IS NOT NULL AS consultation
               FROM calendar_events e
               LEFT JOIN contacts c ON c.id = e.contact_id
               LEFT JOIN contacts cr ON cr.id = coalesce(c.merged_into, c.id)
               LEFT JOIN projects p ON p.id = e.project_id
              WHERE e.id IN (${scoped})
              ORDER BY e.starts_at ${order}, e.id`,
      params,
    },
    {
      text: `SELECT ${GUEST_COLUMNS} FROM meeting_guests g
              WHERE g.event_id IN (${scoped}) AND g.removed_at IS NULL
              ORDER BY g.created_at, g.id`,
      params,
    },
  ]
  if (withVoice) {
    queries.push({
      text: `SELECT v.id::text AS id, v.calendar_event_id::text AS event_id, v.title, v.started_at,
                    v.summary IS NOT NULL AS has_summary, left(v.summary->>'summary', 400) AS summary_lead,
                    v.summary->'shares'->-1->>'at' AS last_share_at, v.summary->'shares'->-1->>'to' AS last_share_to,
                    cr.email AS contact_email
               FROM voice_meetings v
               LEFT JOIN contacts c ON c.id = v.contact_id
               LEFT JOIN contacts cr ON cr.id = coalesce(c.merged_into, c.id)
              WHERE v.calendar_event_id IN (${scoped})
              ORDER BY v.started_at`,
      params,
    })
  }
  return queries
}

/**
 * Starší události z kalendáře zapisovaly do Hovorů jako firmu název schůzky
 * a migrace 162 z něj udělala jméno hosta. Takové jméno se nepoužije, host
 * se ukáže e-mailem nebo telefonem.
 */
function withoutTitleName(guest: MeetingGuest, title: string): MeetingGuest {
  const norm = (v: string) => v.trim().toLocaleLowerCase('cs-CZ').replace(/\s+/g, ' ')
  return guest.name && norm(guest.name) === norm(title) ? { ...guest, name: null } : guest
}

/** Řádky z `meetingListQueries` (ve stejném pořadí) jako seznam schůzek. */
export function mapMeetingList([events = [], guests = [], voice = []]: AdminRow[][]): MeetingListItem[] {
  const byEvent = new Map<string, MeetingGuest[]>()
  for (const raw of guests) {
    const g = guestFromRow(raw as Parameters<typeof guestFromRow>[0])
    byEvent.set(g.eventId, [...(byEvent.get(g.eventId) ?? []), g])
  }
  const recordings = new Map<string, MeetingRecording[]>()
  for (const v of voice) {
    const key = String(v.event_id)
    recordings.set(key, [
      ...(recordings.get(key) ?? []),
      {
        id: String(v.id),
        title: (v.title as string | null) ?? null,
        startedAt: new Date(v.started_at as string).toISOString(),
        hasSummary: v.has_summary === true || v.has_summary === 't',
        summaryLead: (v.summary_lead as string | null)?.trim() || null,
        lastShare:
          typeof v.last_share_at === 'string' && typeof v.last_share_to === 'string'
            ? { at: v.last_share_at, to: v.last_share_to }
            : null,
        contactEmail: (v.contact_email as string | null)?.trim() || null,
      },
    ])
  }
  return events.map((e) => ({
    id: String(e.id),
    title: String(e.title),
    guests: (byEvent.get(String(e.id)) ?? []).map((g) => withoutTitleName(g, String(e.title))),
    startsAt: new Date(e.starts_at as string).toISOString(),
    endsAt: new Date(e.ends_at as string).toISOString(),
    meetUrl: String(e.meet_url),
    note: (e.description as string | null) ?? null,
    source: (e.source as string | null) ?? null,
    contactId: (e.contact_id as string | null) ?? null,
    contactName: (e.contact_name as string | null) ?? null,
    projectId: (e.project_id as string | null) ?? null,
    projectName: (e.project_name as string | null) ?? null,
    leadId: (e.lead_id as string | null) ?? null,
    consultation: e.consultation === true || e.consultation === 't',
    recordings: recordings.get(String(e.id)) ?? [],
  }))
}
