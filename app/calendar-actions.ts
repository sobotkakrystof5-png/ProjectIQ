'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { ensureContact } from '@/lib/admin/contacts'
import { loadCalendarWindow, type CalendarData } from '@/lib/admin/calendar'
import {
  availabilitySchema,
  insertAvailability,
  removeAvailability,
  restoreAvailability,
  type AvailabilityInput,
  type AvailabilitySnapshot,
} from '@/lib/admin/availability'
import { isCalendarDay, windowFor, type DayRange } from '@/lib/admin/calendar-window'
import { isoToPragueDateAndTime } from '@/lib/prague-time'
import { DEFAULT_LEAD_ORIGIN } from '@/lib/lead-origins'
import {
  cancelMeeting,
  moveMeeting,
  restoreMeeting,
  syncMeetingAfterEdit,
  type CancelledMeeting,
  type GuestSnapshot,
} from '@/lib/admin/meetings'
import { callLaterInstead, undoCallLater } from '@/lib/admin/meetings/call-later'
import { cancelPendingChangeNotice } from '@/lib/admin/meeting-reminders'
import { APPOINTMENT_TYPES, type AppointmentType, type CalendarEventType } from '@/lib/types'
import { CalendarUserError, toCalendarResult, type CalendarResult } from '@/lib/admin/calendar-errors'

/**
 * Dotažení dalšího období kalendáře (AD08). Stránka pošle jen okno kolem
 * zobrazeného měsíce; když se někdo proklikne dál, dojde sem místo
 * přenačtení celé stránky.
 *
 * Kotva je `'YYYY-MM-DD'` z prohlížeče, ale rozsah se z ní spočítá **tady**
 * (`windowFor`) — z klienta tak nemůže přijít „od roku 2000 do 2100".
 */
export async function loadCalendarMonth(anchor: string): Promise<{ range: DayRange; data: CalendarData }> {
  await requireAuth()
  if (!isCalendarDay(anchor)) throw new Error('Neplatné datum.')
  const range = windowFor(anchor)
  return { range, data: await loadCalendarWindow(range) }
}


type CalendarEventPayload = {
  title: string
  description: string | null
  starts_at: string // ISO string
  ends_at: string   // ISO string
  event_type: CalendarEventType
  /**
   * Komu termín patří (AD10). Nepovinné, ale bez toho byl zrcadlený kontakt
   * v Hovorech jen titulek a popis — nešlo z něj zavolat ani napsat.
   */
  contact_name?: string | null
  phone?: string | null
  email?: string | null
  /**
   * Druh ruční události (R-197): osobní schůzka, online schůzka, telefonát.
   * Nevyplněný při úpravě nechá druh, jaký byl (asistent ho neposílá).
   */
  appointment_type?: AppointmentType | null
}

/**
 * Kolize je od R-197 jen mezi schůzkami a blokacemi; telefonát se smí
 * překrývat se vším. Hláška proto rovnou říká, co jde udělat místo toho.
 */
const OVERLAP_MESSAGE =
  'V tomhle čase už máte schůzku nebo blokovaný čas. Dvě schůzky se překrývat nesmí, telefonát ano.'

const MISSING_TYPE_COLUMN = 'Kalendář ještě nemá v databázi druh termínu (migrace 184).'

/** Druh z formuláře: blokace druh nemá, jinak jen známé hodnoty. */
function appointmentTypeOf(payload: Pick<CalendarEventPayload, 'event_type' | 'appointment_type'>): AppointmentType | null {
  if (payload.event_type === 'block') return null
  const type = payload.appointment_type ?? null
  if (type !== null && !(APPOINTMENT_TYPES as readonly string[]).includes(type)) {
    throw new CalendarUserError('Neznámý druh termínu.')
  }
  return type
}

/** Překryv a chybějící migrace jako česká hláška, cokoli jiného dál. */
function rethrowWriteError(err: unknown): never {
  const code = (err as { code?: string })?.code
  if (code === '23P01') throw new CalendarUserError(OVERLAP_MESSAGE)
  if (code === '42703') throw new CalendarUserError(MISSING_TYPE_COLUMN)
  throw err
}

/**
 * Schůzka s Google Meet u smazané události (R-137). „Zpět" ji obnoví se stejným
 * id, odkazem i připomínkami; událost v Googlu se proto maže až po chvíli.
 */
export type MeetingSnapshot = {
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

/** Co se při smazání zapamatuje, aby šlo smazání vzít zpět (toast „Zpět"). */
export type CalendarEventSnapshot = {
  id?: string
  meeting?: MeetingSnapshot | null
  /** Hosté zrušené schůzky (migrace 162), i s odkazy na účast. */
  guests?: GuestSnapshot[]
  title: string
  description: string | null
  starts_at: string
  ends_at: string
  event_type: 'manual' | 'block'
  /** Druh události (R-197), aby „Zpět" vrátil telefonát jako telefonát. */
  appointment_type?: AppointmentType | null
  lead: {
    /** Jen u zrušené schůzky: kontakt v Hovorech zůstal (D-S6), „Zpět" ho znovu napojí. */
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
  } | null
  /** Klientovi za chvíli odejde zpráva o zrušení (jen odpověď, do obnovy se nepoužívá). */
  clientNotice?: boolean
  /** Zrušila se konzultace z klientského prostoru (SC04): „Zpět" vrátí i rezervaci. */
  consultation?: boolean
}

const EDITABLE_TYPES = ['manual', 'block'] as const

function checkPayload(payload: Pick<CalendarEventPayload, 'title' | 'starts_at' | 'ends_at'>) {
  if (!payload.title.trim()) throw new CalendarUserError('Název je povinný.')
  if (payload.title.trim().length > 120) throw new CalendarUserError('Název může mít nejvýš 120 znaků.')
  if (new Date(payload.ends_at) <= new Date(payload.starts_at)) {
    throw new CalendarUserError('Čas konce musí být po čase začátku.')
  }
}

function revalidateCalendar(mirrored: boolean) {
  revalidatePath('/dashboard/calendar')
  // Kalendář je od R-110 i na Dnes (a „Nejbližší schůzky a hovory").
  revalidatePath('/dashboard')
  if (mirrored) {
    revalidatePath('/dashboard/calls')
    revalidatePath('/dashboard/kontakty')
  }
}

type LeadExtras = {
  notes?: string | null
  lead_status?: string | null
  estimated_value?: number | null
  next_action?: string | null
}

async function insertEvent(
  payload: CalendarEventPayload,
  extras: LeadExtras = {},
  fixedId?: string,
): Promise<string | null> {
  const title = payload.title.trim()
  const description = payload.description?.trim() || null
  const contactName = payload.contact_name?.trim() || null
  const phone = payload.phone?.trim() || null
  const email = payload.email?.trim() || null
  const appointmentType = appointmentTypeOf(payload)

  // Blokace jsou soukromé (dovolená, nedostupnost) — nemá smysl je zrcadlit
  // do Hovorů jako kontakt k obvolání. Po sloučení byznysů (AD02) se zrcadlí
  // všechno ostatní, dřív jen VIZEON.
  const mirrorToLeads = payload.event_type !== 'block'

  // Id nové události potřebuje asistent pro „Zpět" (R-111); formuláře ho zahodí.
  // Obě id vznikají tady, ne v databázi: řádek vložený v CTE totiž další část
  // téhož příkazu nevidí, takže dřívější `UPDATE … SET lead_id` nikdy nic
  // nenašel a každá událost zůstala bez `lead_id` (kontakt se pak v kalendáři
  // neukázal a asistent dostal místo id `null`).
  const eventId = fixedId ?? randomUUID()
  let rows: Record<string, unknown>[]
  try {
    if (mirrorToLeads) {
      const leadId = randomUUID()
      const { date, time } = isoToPragueDateAndTime(payload.starts_at)
      // Jeden člověk = jeden kontakt (AD09). Zápis nikdy nespadne na
      // duplicitě; bez telefonu i e-mailu se kontakt nezakládá (`null`).
      const contactId = await ensureContact({
        name: contactName,
        email,
        phone,
        source: 'manual',
        seenAt: payload.starts_at,
      })
      // Jeden atomický příkaz: událost i její kontakt v Hovorech vzniknou
      // spolu, nebo vůbec. Řádky se odkazují navzájem; cizí klíče Postgres
      // kontroluje až na konci příkazu, kdy existují oba.
      rows = (await sql`
        WITH new_event AS (
          INSERT INTO calendar_events (id, title, description, starts_at, ends_at, event_type, lead_origin, lead_id, appointment_type)
          VALUES (${eventId}, ${title}, ${description}, ${payload.starts_at}, ${payload.ends_at}, ${payload.event_type}, ${DEFAULT_LEAD_ORIGIN}, ${leadId}, ${appointmentType})
          RETURNING id
        ),
        new_lead AS (
          INSERT INTO client_leads (
            id, company_name, contact_name, phone, email,
            next_action, next_action_date, next_action_time, next_action_type,
            calendar_event_id, contact_id, notes, lead_status, estimated_value
          )
          SELECT ${leadId}, ${title}, ${contactName}, ${phone}, ${email},
                 ${extras.next_action ?? description ?? 'Termín z kalendáře'}, ${date}::date, ${time}::time,
                 -- Hovory ukážou stejný druh (telefonát, osobní, online), dřív vždy „Jiné".
                 COALESCE(${appointmentType}::text, 'other'), id, ${contactId},
                 ${extras.notes ?? null}, COALESCE(${extras.lead_status ?? null}::text, 'cold'), ${extras.estimated_value ?? null}
          FROM new_event
          RETURNING id
        )
        SELECT new_event.id::text AS id FROM new_event, new_lead
      `) as Record<string, unknown>[]
    } else {
      rows = (await sql`
        INSERT INTO calendar_events (id, title, description, starts_at, ends_at, event_type, lead_origin)
        VALUES (${eventId}, ${title}, ${description}, ${payload.starts_at}, ${payload.ends_at}, ${payload.event_type}, ${DEFAULT_LEAD_ORIGIN})
        RETURNING id::text AS id
      `) as Record<string, unknown>[]
    }
  } catch (err: unknown) {
    rethrowWriteError(err)
  }
  revalidateCalendar(mirrorToLeads)
  return rows[0]?.id ? String(rows[0].id) : null
}

export async function createCalendarEvent(payload: CalendarEventPayload): Promise<{ id: string | null }> {
  await requireAuth()
  checkPayload(payload)
  return { id: await insertEvent(payload) }
}

/**
 * Úprava vlastní události nebo blokace: název, čas, poznámka a kontakt.
 * Zrcadlený kontakt v Hovorech se mění **v téže transakci**, takže se
 * kalendář a Hovory nikdy nerozejdou (R-010). Druh události (událost × blokace)
 * se nemění — blokace do Hovorů vůbec nepatří.
 */
export type CalendarUpdateResult = {
  /** Schůzka se v Google Kalendáři nepřesunula (R-137). */
  warning: string | null
  /** Klientovi se zařadila zpráva o změně termínu. */
  noticeQueued: boolean
}

export async function updateCalendarEvent(
  id: string,
  payload: CalendarEventPayload,
  options: { notifyClient?: boolean } = {},
): Promise<CalendarUpdateResult> {
  await requireAuth()
  checkPayload(payload)

  const title = payload.title.trim()
  const description = payload.description?.trim() || null
  const contactName = payload.contact_name?.trim() || null
  const phone = payload.phone?.trim() || null
  const email = payload.email?.trim() || null
  const appointmentType = appointmentTypeOf(payload)
  const { date, time } = isoToPragueDateAndTime(payload.starts_at)
  const contactId =
    payload.event_type === 'block'
      ? null
      : await ensureContact({ name: contactName, email, phone, source: 'manual', seenAt: payload.starts_at })

  // Dvojice se hledá z obou stran. Události založené z kalendáře před opravou
  // 2026-11-18 mají `lead_id` prázdné (kontakt v Hovorech na ně ukazuje jen
  // přes `calendar_event_id`) a nejstarší události dvojici nemají vůbec.
  // Úprava proto `lead_id` doplní, a když kontakt v Hovorech chybí, založí ho
  // — jinak by se vyplněný telefon a e-mail tiše zahodily.
  // Schůzku s Meetem (i konzultaci z prostoru) přesouvá jen služba (R-177):
  // Google, hosté, nové odkazy na účast, připomínky a zpráva na přání. Tady
  // se pak zapíše jen zbytek (název, poznámka, kontakt), čas už sedí.
  const [current] = (await sql`
    SELECT starts_at, ends_at,
           to_jsonb(calendar_events) ->> 'meet_url' AS meet_url,
           to_jsonb(calendar_events) ->> 'consultation_slot_id' AS slot
      FROM calendar_events WHERE id = ${id} AND event_type IN ('manual', 'block')
  `) as { starts_at: string | Date; ends_at: string | Date; meet_url: string | null; slot: string | null }[]
  if (!current) throw new CalendarUserError('Tuhle událost nejde upravit — už neexistuje.')
  const isMeeting = Boolean(current.meet_url || current.slot)
  // Schůzce s Meetem ani konzultaci se druh nemění (zůstává schůzkou, R-197);
  // nevyplněný druh nechá ten dosavadní.
  const newType = isMeeting ? null : appointmentType
  const timeChanged =
    new Date(current.starts_at).getTime() !== new Date(payload.starts_at).getTime() ||
    new Date(current.ends_at).getTime() !== new Date(payload.ends_at).getTime()
  let moved: CalendarUpdateResult = { warning: null, noticeQueued: false }
  if (isMeeting && timeChanged) {
    const res = await moveMeeting(id, {
      startsAt: payload.starts_at,
      endsAt: current.slot ? undefined : payload.ends_at,
      notify: options.notifyClient === true,
    })
    if (!res.ok) throw new CalendarUserError(res.error)
    moved = { warning: res.warning, noticeQueued: res.noticeQueued }
  }

  const newLeadId = randomUUID()
  let rows: Record<string, unknown>[]
  try {
    rows = (await sql`
      WITH ev AS (
        UPDATE calendar_events
        SET title = ${title}, description = ${description},
            starts_at = CASE WHEN ${isMeeting} THEN starts_at ELSE ${payload.starts_at}::timestamptz END,
            ends_at = CASE WHEN ${isMeeting} THEN ends_at ELSE ${payload.ends_at}::timestamptz END,
            appointment_type = CASE WHEN event_type = 'manual'
              THEN COALESCE(${newType}::text, appointment_type) ELSE NULL END,
            lead_id = CASE WHEN event_type = 'manual' THEN COALESCE(
              lead_id,
              (SELECT l.id FROM client_leads l WHERE l.calendar_event_id = calendar_events.id LIMIT 1),
              ${newLeadId}::uuid
            ) ELSE lead_id END
        WHERE id = ${id} AND event_type IN ('manual', 'block')
        RETURNING id, event_type, lead_id
      ),
      new_lead AS (
        INSERT INTO client_leads (
          id, company_name, contact_name, phone, email, contact_id,
          next_action, next_action_date, next_action_time, next_action_type,
          calendar_event_id, lead_status
        )
        SELECT ev.lead_id, ${title}, ${contactName}, ${phone}, ${email}, ${contactId}::uuid,
               ${description ?? 'Termín z kalendáře'}, ${date}::date, ${time}::time,
               COALESCE(${newType}::text, 'other'),
               ev.id, 'cold'
        FROM ev
        WHERE ev.lead_id = ${newLeadId}::uuid
        RETURNING id
      ),
      lead AS (
        UPDATE client_leads SET
          company_name = ${title},
          contact_name = ${contactName},
          phone = ${phone},
          email = ${email},
          contact_id = COALESCE(${contactId}::uuid, contact_id),
          calendar_event_id = ev.id,
          next_action = ${description ?? 'Termín z kalendáře'},
          next_action_type = COALESCE(${newType}::text, next_action_type),
          reminder_day_before_sent = CASE
            WHEN next_action_date IS DISTINCT FROM ${date}::date OR next_action_time IS DISTINCT FROM ${time}::time
            THEN false ELSE reminder_day_before_sent END,
          reminder_2h_before_sent = CASE
            WHEN next_action_date IS DISTINCT FROM ${date}::date OR next_action_time IS DISTINCT FROM ${time}::time
            THEN false ELSE reminder_2h_before_sent END,
          next_action_date = ${date}::date,
          next_action_time = ${time}::time,
          updated_at = now()
        FROM ev
        WHERE client_leads.id = ev.lead_id
        RETURNING client_leads.id
      )
      SELECT ev.id, ev.event_type FROM ev
    `) as Record<string, unknown>[]
  } catch (err: unknown) {
    rethrowWriteError(err)
  }
  if (rows.length === 0) throw new CalendarUserError('Tuhle událost nejde upravit — už neexistuje.')
  revalidateCalendar(rows[0].event_type !== 'block')
  // Beze změny času jen nový plán připomínek (R-137), jako dřív.
  if (current.meet_url && !timeChanged) return syncMeetingAfterEdit(id, { timeChanged: false, notifyClient: false })
  return moved
}

/**
 * Uložení z okna události (nová i úprava). Chybu vrací textem, protože
 * vyhozenou chybu server action v produkci schová (React #441).
 */
export async function saveCalendarEvent(
  id: string | null,
  payload: CalendarEventPayload,
  options: { notifyClient?: boolean } = {},
): Promise<CalendarResult<{ id: string | null } & CalendarUpdateResult>> {
  return toCalendarResult(async () => {
    if (!id) return { id: (await createCalendarEvent(payload)).id, warning: null, noticeQueued: false }
    return { id, ...(await updateCalendarEvent(id, payload, options)) }
  })
}

/**
 * Smaže vlastní událost nebo blokaci a vrátí, co se smazalo, aby toast mohl
 * nabídnout „Zpět". Rezervace od klientů, hovory a deadliny zakázek se tudy
 * mazat nedají — mají svůj zdroj (zakázka, Hovory).
 */
export async function deleteCalendarEvent(
  id: string,
  options: { notifyClient?: boolean } = {},
): Promise<CalendarEventSnapshot | null> {
  await requireAuth()
  // Schůzka s Meetem jde přes službu (R-177): kontakt v Hovorech zůstane
  // s příští akcí „Domluvit nový termín" (D-S6), Google a zprávy hostům až po „Zpět".
  // Konzultace z klientského prostoru (SC04) jde přes službu i bez Meetu
  // (telefonem), jinak by zmizela jen událost a rezervace by u klienta zůstala.
  const kind = (await sql`
    SELECT to_jsonb(calendar_events) ->> 'meet_url' AS meet_url,
           to_jsonb(calendar_events) ->> 'consultation_slot_id' AS slot
      FROM calendar_events WHERE id = ${id} AND event_type IN ('manual', 'block')
  `) as Record<string, unknown>[]
  if (kind[0]?.meet_url || kind[0]?.slot) {
    const cancelled = await cancelMeeting(id, { notify: options.notifyClient === true })
    revalidateCalendar(true)
    return cancelled
  }

  // Obyčejná událost: pár událost–kontakt v Hovorech se maže spolu (R-010).
  // Atomicky — dřívější dvojice samostatných DELETE mohla při výpadku mezi
  // nimi smazat lead a nechat viset osiřelou kalendářní událost.
  const rows = (await sql`
    WITH ev AS (
      DELETE FROM calendar_events
      WHERE id = ${id} AND event_type IN ('manual', 'block')
        -- Schůzku ruší služba výš; sem se nesmí dostat ani souběhem.
        AND (to_jsonb(calendar_events) ->> 'meet_url') IS NULL
        AND (to_jsonb(calendar_events) ->> 'consultation_slot_id') IS NULL
      RETURNING id, title, description, starts_at, ends_at, event_type,
                -- Přes to_jsonb, ať smazání funguje i bez migrace 184.
                to_jsonb(calendar_events) ->> 'appointment_type' AS appointment_type
    ),
    ld AS (
      DELETE FROM client_leads
      WHERE calendar_event_id IN (SELECT id FROM ev)
      RETURNING contact_name, phone, email, next_action, notes, lead_status, estimated_value
    )
    SELECT ev.id::text AS id, ev.title, ev.description, ev.starts_at, ev.ends_at, ev.event_type,
           ev.appointment_type,
           (SELECT to_jsonb(ld) FROM ld LIMIT 1) AS lead
    FROM ev
  `) as Record<string, unknown>[]
  revalidateCalendar(true)
  if (rows.length === 0) return null
  const r = rows[0]
  return {
    id: String(r.id),
    clientNotice: false,
    meeting: null,
    title: String(r.title),
    description: (r.description as string | null) ?? null,
    starts_at: new Date(r.starts_at as string).toISOString(),
    ends_at: new Date(r.ends_at as string).toISOString(),
    event_type: r.event_type as 'manual' | 'block',
    appointment_type: (APPOINTMENT_TYPES as readonly string[]).includes(String(r.appointment_type))
      ? (r.appointment_type as AppointmentType)
      : null,
    lead: (r.lead as CalendarEventSnapshot['lead']) ?? null,
  }
}


const moveSchema = z.object({
  id: z.string().uuid(),
  startsAt: z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), 'Neplatný čas.'),
})

export type CalendarMoveResult = CalendarUpdateResult & {
  /** Původní začátek pro „Zpět". */
  previousStartsAt: string
  /** Nový začátek a konec (délka zůstává). */
  startsAt: string
  endsAt: string
  /** Kdy se přesouvalo; „Zpět" podle toho pozná, jestli zpráva už odešla. */
  movedAt: string
}

/**
 * Rychlý přesun události z detailu v kalendáři (o 15 min, o půl hodiny,
 * jiný čas). Mění jen čas, délka zůstává. U schůzky s Meetem se posune i
 * v Googlu, přepočítají se připomínky a klientovi se (na přání) zařadí zpráva
 * o změně s odkladem, aby šel přesun vzít zpět.
 */
export async function moveCalendarEvent(
  id: string,
  startsAt: string,
  options: { notifyClient?: boolean; noticeDelaySeconds?: number } = {},
): Promise<CalendarMoveResult> {
  await requireAuth()
  const input = moveSchema.parse({ id, startsAt })
  const result = await moveMeeting(input.id, {
    startsAt: input.startsAt,
    notify: options.notifyClient === true,
    noticeDelaySeconds: options.noticeDelaySeconds,
  })
  if (!result.ok) throw new CalendarUserError(result.error)
  revalidateCalendar(result.eventType !== 'block')
  return {
    previousStartsAt: result.previousStartsAt,
    startsAt: result.startsAt,
    endsAt: result.endsAt,
    movedAt: result.movedAt,
    warning: result.warning,
    noticeQueued: result.noticeQueued,
  }
}

/** Rychlý přesun z detailu události; chybu (třeba kolizi) vrací textem. */
export async function tryMoveCalendarEvent(
  id: string,
  startsAt: string,
  options: { notifyClient?: boolean } = {},
): Promise<CalendarResult<CalendarMoveResult>> {
  return toCalendarResult(() => moveCalendarEvent(id, startsAt, options), 'Přesunout se nepodařilo.')
}

/** „Zpět" po rychlém přesunu; chybu vrací textem. */
export async function tryUndoMoveCalendarEvent(
  id: string,
  previousStartsAt: string,
  movedAt: string,
): Promise<CalendarResult<CalendarMoveResult>> {
  return toCalendarResult(
    () => undoMoveCalendarEvent(id, previousStartsAt, movedAt),
    'Přesun se nepodařilo vrátit.',
  )
}

/**
 * „Zpět" po rychlém přesunu: zpráva o změně, která ještě čeká, se zruší
 * a událost se vrátí na původní čas. Když zpráva mezitím odešla, klient
 * dostane hned druhou s původním časem.
 */
export async function undoMoveCalendarEvent(
  id: string,
  previousStartsAt: string,
  movedAt: string,
): Promise<CalendarMoveResult> {
  await requireAuth()
  const since = new Date(movedAt)
  if (Number.isNaN(since.getTime())) throw new Error('Neplatný čas.')
  const { alreadySent } = await cancelPendingChangeNotice(z.string().uuid().parse(id), since)
  return moveCalendarEvent(id, previousStartsAt, { notifyClient: alreadySent, noticeDelaySeconds: 0 })
}

const nullableUuid = z.string().uuid().nullable()

const meetingSnapshotSchema = z.object({
  meet_url: z.string().max(300).regex(/^https:\/\/meet\.google\.com\/[a-z0-9-]+(\?[^\s]*)?$/i),
  google_event_id: z.string().max(1024).nullable(),
  invite_status: z.enum(['pending', 'sending', 'sent', 'cancelled', 'failed']).nullable(),
  invite_to: z.string().max(254).email().nullable(),
  invite_subject: z.string().max(200).nullable(),
  invite_body: z.string().max(4000).nullable(),
  invite_demo_url: z.string().max(500).url().nullable(),
  invite_sent_at: z.string().max(40).nullable(),
  meeting_phone: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable(),
  reminders_on: z.boolean(),
  source: z.string().max(20).nullable().optional(),
  contact_id: nullableUuid.optional(),
})

const isoOrNull = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v))).nullable()

const guestSnapshotSchema = z.object({
  id: z.string().uuid(),
  contact_id: nullableUuid,
  name: z.string().max(120).nullable(),
  email: z.string().max(254).email().nullable(),
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable(),
  invite_status: z.enum(['pending', 'sending', 'sent', 'cancelled', 'failed']).nullable(),
  invite_sent_at: isoOrNull,
  attendance: z.enum(['pending', 'confirmed', 'reschedule']).nullable(),
  attendance_at: isoOrNull,
  attendance_token: nullableUuid,
  attendance_note: z.string().max(500).nullable(),
  removed_at: isoOrNull,
})

const snapshotSchema = z.object({
  id: z.string().uuid().optional(),
  meeting: meetingSnapshotSchema.nullable().optional(),
  guests: z.array(guestSnapshotSchema).max(50).optional(),
  title: z.string().trim().min(1).max(120),
  description: z.string().max(500).nullable(),
  starts_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  ends_at: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  event_type: z.enum(EDITABLE_TYPES),
  appointment_type: z.enum(APPOINTMENT_TYPES).nullable().optional(),
  consultation: z.boolean().optional(),
  lead: z
    .object({
      id: z.string().uuid().optional(),
      contact_name: z.string().max(120).nullable(),
      phone: z.string().max(40).nullable(),
      email: z.string().max(200).nullable(),
      next_action: z.string().max(500).nullable(),
      next_action_type: z.string().max(40).nullable().optional(),
      next_action_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      next_action_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
      notes: z.string().max(5000).nullable(),
      lead_status: z.string().max(40).nullable(),
      estimated_value: z.number().nullable(),
    })
    .nullable(),
})

/** „Zpět" po smazání: založí událost znovu, včetně poznámek kontaktu v Hovorech. */
export async function restoreCalendarEvent(snapshot: CalendarEventSnapshot) {
  await requireAuth()
  const s = snapshotSchema.parse(snapshot)
  checkPayload(s)
  // Zrušená schůzka: zpět se stejným id, hosty a odkazy na účast; kontakt
  // v Hovorech, který zůstal, se znovu napojí (R-177).
  if (s.id && (s.meeting || s.consultation)) {
    const cancelled: CancelledMeeting = {
      id: s.id,
      title: s.title,
      description: s.description,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      event_type: s.event_type,
      meeting: s.meeting ?? null,
      guests: s.guests ?? [],
      lead: s.lead ? { ...s.lead, id: s.lead.id } : null,
      clientNotice: false,
    }
    await restoreMeeting(cancelled)
    revalidateCalendar(true)
    return
  }
  await insertEvent(
    {
      title: s.title,
      description: s.description,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      event_type: s.event_type,
      appointment_type: s.appointment_type ?? null,
      contact_name: s.lead?.contact_name ?? null,
      phone: s.lead?.phone ?? null,
      email: s.lead?.email ?? null,
    },
    {
      notes: s.lead?.notes ?? null,
      lead_status: s.lead?.lead_status ?? null,
      estimated_value: s.lead?.estimated_value ?? null,
      next_action: s.lead?.next_action ?? null,
    },
    s.id,
  )
}


// ─── Zavolat později místo schůzky ───────────────────────────────────────────

export type CallLaterActionResult = {
  /** Pro „Zpět": zrušená schůzka ve tvaru, který bere `restoreCalendarEvent`. */
  snapshot: CalendarEventSnapshot
  createdLeadId: string | null
  startsAt: string
}

/**
 * „Zavolat později" z detailu schůzky: schůzka se zruší a kontakt v Hovorech
 * dostane „Zavolat" na zvolený den a čas, takže je hovor v Hovorech
 * i v kalendáři. Chybu vrací textem.
 */
export async function callLaterInsteadOfMeeting(
  id: string,
  startsAt: string,
  options: { notifyClient?: boolean } = {},
): Promise<CalendarResult<CallLaterActionResult>> {
  return toCalendarResult(async () => {
    await requireAuth()
    const input = moveSchema.parse({ id, startsAt })
    if (new Date(input.startsAt).getTime() < Date.now() - 5 * 60_000) {
      throw new CalendarUserError('Vyberte čas, který ještě nebyl.')
    }
    const kind = (await sql`
      SELECT to_jsonb(calendar_events) ->> 'meet_url' AS meet_url,
             to_jsonb(calendar_events) ->> 'consultation_slot_id' AS slot
        FROM calendar_events WHERE id = ${input.id} AND event_type = 'manual'
    `) as Record<string, unknown>[]
    if (!kind[0]) throw new CalendarUserError('Schůzka už neexistuje.')
    if (!kind[0].meet_url || kind[0].slot) {
      throw new CalendarUserError('Zavolat později jde jen u schůzky s Google Meet.')
    }
    const res = await callLaterInstead(input.id, input.startsAt, { notify: options.notifyClient === true })
    revalidateCalendar(true)
    if (!res) throw new CalendarUserError('Schůzka už neexistuje.')
    return { snapshot: res.cancelled, createdLeadId: res.createdLeadId, startsAt: res.startsAt }
  }, 'Hovor se nepodařilo naplánovat.')
}

/** „Zpět" po Zavolat později: schůzka zpátky, kontakt v Hovorech jako předtím. */
export async function undoCallLaterInsteadOfMeeting(
  snapshot: CalendarEventSnapshot,
  createdLeadId: string | null,
): Promise<CalendarResult<null>> {
  return toCalendarResult(async () => {
    await requireAuth()
    const s = snapshotSchema.parse(snapshot)
    if (!s.id || !s.meeting) throw new CalendarUserError('Schůzku se nepodařilo vrátit.')
    const created = nullableUuid.parse(createdLeadId)
    const cancelled: CancelledMeeting = {
      id: s.id,
      title: s.title,
      description: s.description,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      event_type: s.event_type,
      meeting: s.meeting,
      guests: s.guests ?? [],
      lead: s.lead ? { ...s.lead, id: s.lead.id } : null,
      clientNotice: false,
    }
    await undoCallLater(cancelled, created)
    revalidateCalendar(true)
    return null
  }, 'Vrátit se to nepodařilo.')
}


// ─── Volno pro klienty (KP14, migrace 123) ────────────────────────────────────
//
// Volno není událost a do Hovorů se nezrcadlí. Klienti si v něm rezervují
// konzultace; smazáním volna se existující rezervace neruší.

function availabilityError(err: unknown): never {
  const code = (err as { code?: string })?.code
  if (code === '42P01' || code === '42883') {
    throw new Error('Volno pro klienty ještě není v databázi (migrace 123).')
  }
  throw err
}

export async function createClientAvailability(payload: AvailabilityInput): Promise<{ id: string }> {
  await requireAuth()
  const parsed = availabilitySchema.safeParse(payload)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím volno.')
  try {
    const id = await insertAvailability(parsed.data)
    revalidateCalendar(false)
    return { id }
  } catch (err) {
    return availabilityError(err)
  }
}

const removeSchema = z.object({
  id: z.string().uuid(),
  scope: z.enum(['series', 'day']),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})

/** Smaže volno (celé, nebo jen jeden den opakování) a vrátí snímek pro „Zpět". */
export async function deleteClientAvailability(
  id: string,
  scope: 'series' | 'day',
  day: string,
): Promise<AvailabilitySnapshot | null> {
  await requireAuth()
  const parsed = removeSchema.parse({ id, scope, day })
  try {
    const snapshot = await removeAvailability(parsed.id, parsed.scope, parsed.day)
    revalidateCalendar(false)
    return snapshot
  } catch (err) {
    return availabilityError(err)
  }
}

export async function restoreClientAvailability(snapshot: AvailabilitySnapshot): Promise<void> {
  await requireAuth()
  await restoreAvailability(snapshot)
  revalidateCalendar(false)
}
