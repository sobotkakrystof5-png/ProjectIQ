import 'server-only'
import { batchTolerant, q } from '@/lib/admin/db'
import { availabilityQuery, mapAvailability, type RawAvailability } from '@/lib/admin/availability'
import { addIsoDays, pragueWallClockToISO } from '@/lib/prague-time'
import type { DayRange } from '@/lib/admin/calendar-window'
import type { LeadStatus, ConsultationChannel, CalendarEventType } from '@/lib/types'
import { pgDate } from '@/lib/pg-date'

/**
 * Data kalendáře `/dashboard/calendar` (AD06 dávka, AD08 časové okno).
 *
 * Všechny čtyři dotazy jedou jedním požadavkem a všechny jsou omezené na
 * zobrazené okno. Dřív stahovaly celou historii: každá konzultace, každá
 * událost a každý deadline od začátku provozu šly do prohlížeče, i když
 * kalendář kreslil jeden měsíc.
 */

export type RawConsultation = {
  id: string
  scheduled_at: string
  channel: ConsultationChannel
  client_wish: string
  meeting_link: string | null
  client_email: string | null
  client_name: string
  project_id: string
  /** Délka v minutách (KP14, migrace 123). Starší rezervace hodina. */
  duration_minutes?: number | null
  /** Odkud rezervace přišla: 'odkaz' (/p), 'prostor' (/klient). */
  booked_via?: string | null
  /** Stav Google Meetu u rezervace z volna. */
  meet_status?: string | null
  /**
   * Zrcadlová událost rezervace (migrace 105) i se stavem schůzky: přes ni
   * admin konzultaci posune a zruší (SC04, R-177). Bez migrace 105 null.
   */
  event?: RawCalendarEvent | null
}

export type RawDeadline = {
  id: string
  client_name: string
  /** 'YYYY-MM-DD' */
  deadline: string
}

export type RawCalendarEvent = {
  id: string
  title: string
  description: string | null
  starts_at: string
  ends_at: string
  event_type: CalendarEventType
  /** Zakázka termínu — kvůli párování s rezervacemi (AD10). */
  project_id: string | null
  /** Rezervace konzultace, ke které událost patří (migrace 105). Bez migrace null. */
  consultation_slot_id?: string | null
  /**
   * Kontakt zrcadlený v Hovorech (dvojice z migrace 051). Bez něj by z detailu
   * události nešlo zavolat, i když telefon v databázi je — okno „Přidat do
   * kalendáře" ho od AD10 ukládá.
   */
  contact_name: string | null
  /**
   * Jen jméno člověka, bez náhradního názvu firmy. Předvyplňuje se do úpravy,
   * jinak by se název události při uložení zapsal jako jméno kontaktu.
   */
  contact_person: string | null
  contact_phone: string | null
  contact_email: string | null
  /** Druh ruční události (R-197, migrace 184): meeting, online, call. Bez migrace null. */
  appointment_type?: string | null
  /** Schůzka s Google Meet (R-112, migrace 115). Bez migrace null. */
  meet_url?: string | null
  invite_status?: string | null
  invite_sent_at?: string | null
  /** Kam jdou pozvánka a připomínky (R-137, migrace 128). Bez migrace null. */
  invite_to?: string | null
  meeting_phone?: string | null
  reminders_on?: string | null
  /**
   * Událost je pro klienta v prostoru vidět (KP22, migrace 153). `client_visible`
   * je 'true' / 'false', bez migrace null; text pro klienta je zvlášť od interního.
   */
  client_visible?: string | null
  client_title?: string | null
  client_note?: string | null
  /** Co se s pozvánkou stalo podle webhooku Resendu (R-146, migrace 135). Bez migrace null. */
  invite_delivery?: string | null
  invite_delivery_at?: string | null
  invite_bounce_type?: string | null
  /** Odpověď klienta na stránce schůzky (Z7, migrace 157). Bez migrace null. */
  attendance?: string | null
  attendance_at?: string | null
  attendance_note?: string | null
  /**
   * Hosté schůzky (R-177, migrace 162), první = hlavní. U schůzky s hosty
   * mají `invite_*`, `meeting_phone` a `attendance*` výš hodnoty hlavního hosta.
   */
  guests?: RawMeetingGuest[]
  /**
   * Schůzku vede člověk z týmu ze svého Google účtu (TM08, migrace 202). Kalendář
   * ji ukazuje jen ke čtení: posunout a zrušit ji může jen on. Bez migrace null.
   */
  organizer_member_id?: string | null
  organizer_name?: string | null
}

export type RawMeetingGuest = {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  invite_status: string | null
  attendance: string | null
}

export type RawLead = {
  id: string
  company_name: string
  contact_name: string | null
  next_action: string | null
  next_action_type: string | null
  phone: string | null
  email: string | null
  lead_status: LeadStatus
  estimated_value: number | null
  notes: string | null
  /** ISO okamžik (pražské datum + čas) */
  action_at: string
}

export type CalendarData = {
  consultations: RawConsultation[]
  deadlines: RawDeadline[]
  events: RawCalendarEvent[]
  leads: RawLead[]
  /** Volno pro klienty (KP14). Bez migrace 123 prázdné. */
  availability: RawAvailability[]
}

export type { RawAvailability }

/** Chybějící tabulka nebo funkce (migrace ještě neproběhla) se snese, jiná chyba ne. */
const notMissingSchema = (err: unknown) => {
  const code = (err as { code?: string })?.code
  return code !== '42P01' && code !== '42883'
}

const iso = (instant: Date | string): string =>
  typeof instant === 'string' ? instant : instant.toISOString()

const dayOnly = (value: Date | string): string => pgDate(value) ?? ''

const dayParts = (day: string): [number, number, number] => {
  const [y, m, d] = day.split('-').map(Number)
  return [y, m, d]
}

export async function loadCalendarWindow(range: DayRange): Promise<CalendarData> {
  // Hranice okna jsou pražské kalendářní dny. Pro `timestamptz` sloupce se
  // převedou na okamžiky už tady (správně i přes přechod zimní/letní čas),
  // aby šlo porovnávat `starts_at >= $1` — tím se použije index z migrace
  // 103. `AT TIME ZONE … ::date` v podmínce by ho zahodilo.
  const from = range.from
  const toExclusive = addIsoDays(range.to, 1)
  const fromInstant = pragueWallClockToISO(...dayParts(from), 0, 0)
  const toInstant = pragueWallClockToISO(...dayParts(toExclusive), 0, 0)

  const [consultationRows, deadlineRows, eventRows, leadRows, availabilityRows, deliveryRows, guestRows, guestDeliveryRows, organizerRows] = await batchTolerant([
    q`
      SELECT
        cs.id,
        cs.scheduled_at,
        cs.channel,
        cs.client_wish,
        cs.meeting_link,
        cs.client_email,
        p.client_name,
        p.id AS project_id,
        (to_jsonb(cs) ->> 'duration_minutes')::int AS duration_minutes,
        to_jsonb(cs) ->> 'booked_via' AS booked_via,
        to_jsonb(cs) ->> 'meet_status' AS meet_status
      FROM consultation_slots cs
      JOIN projects p ON cs.project_id = p.id
      WHERE cs.scheduled_at >= ${fromInstant} AND cs.scheduled_at < ${toInstant}
        -- Konzultace člověka z týmu (D-T14) ukáže jeho událost, jen ke čtení.
        AND (to_jsonb(cs) ->> 'team_member_id') IS NULL
      ORDER BY cs.scheduled_at
    `,
    q`
      SELECT id, client_name, deadline
      FROM projects
      WHERE deadline >= ${from}::date AND deadline < ${toExclusive}::date
      ORDER BY deadline
    `,
    q`
      SELECT
        e.id, e.title, e.description, e.starts_at, e.ends_at, e.event_type, e.project_id,
        COALESCE(NULLIF(l.contact_name, ''), NULLIF(l.company_name, '')) AS contact_name,
        NULLIF(l.contact_name, '') AS contact_person,
        l.phone AS contact_phone,
        l.email AS contact_email,
        to_jsonb(e) ->> 'consultation_slot_id' AS consultation_slot_id,
        to_jsonb(e) ->> 'appointment_type' AS appointment_type,
        to_jsonb(e) ->> 'meet_url' AS meet_url,
        to_jsonb(e) ->> 'invite_status' AS invite_status,
        to_jsonb(e) ->> 'invite_sent_at' AS invite_sent_at,
        to_jsonb(e) ->> 'invite_to' AS invite_to,
        to_jsonb(e) ->> 'meeting_phone' AS meeting_phone,
        to_jsonb(e) ->> 'reminders_on' AS reminders_on,
        to_jsonb(e) ->> 'client_visible' AS client_visible,
        to_jsonb(e) ->> 'client_title' AS client_title,
        to_jsonb(e) ->> 'client_note' AS client_note,
        to_jsonb(e) ->> 'attendance' AS attendance,
        to_jsonb(e) ->> 'attendance_at' AS attendance_at,
        to_jsonb(e) ->> 'attendance_note' AS attendance_note,
        to_jsonb(e) ->> 'organizer_member_id' AS organizer_member_id
      FROM calendar_events e
      -- Dvojice z obou stran: události založené z kalendáře do 2026-11-18
      -- mají prázdné lead_id a kontakt na ně ukazuje jen přes calendar_event_id.
      LEFT JOIN LATERAL (
        SELECT cl.contact_name, cl.company_name, cl.phone, cl.email
        FROM client_leads cl
        WHERE cl.id = e.lead_id OR cl.calendar_event_id = e.id
        ORDER BY (cl.id = e.lead_id) DESC NULLS LAST
        LIMIT 1
      ) l ON true
      WHERE e.starts_at >= ${fromInstant} AND e.starts_at < ${toInstant}
      ORDER BY e.starts_at
    `,
    q`
      SELECT
        id, company_name, contact_name, next_action, next_action_type,
        phone, email, lead_status, estimated_value, notes,
        (next_action_date + next_action_time) AT TIME ZONE 'Europe/Prague' AS action_at
      FROM client_leads
      WHERE next_action_date IS NOT NULL
        AND next_action_time IS NOT NULL
        AND next_action_date >= ${from}::date
        AND next_action_date < ${toExclusive}::date
        AND lead_status NOT IN ('converted', 'lost')
        AND calendar_event_id IS NULL
        -- Kontakt spárovaný jen z druhé strany (událost má lead_id) je
        -- v kalendáři jako událost, podruhé ho nekreslit (SC05).
        AND NOT EXISTS (SELECT 1 FROM calendar_events e WHERE e.lead_id = client_leads.id)
      ORDER BY next_action_date, next_action_time
    `,
    availabilityQuery(from, range.to),
    // Doručení pozvánek zvlášť: bez migrace 135 tabulka chybí a tenhle dotaz
    // vrátí prázdno, zbytek kalendáře se načte normálně. Id e-mailu přes
    // to_jsonb, ať to nespadne ani bez migrace 115.
    q`
      SELECT e.id::text AS event_id, d.status, d.event_at, d.bounce_type
      FROM calendar_events e
      JOIN email_deliveries d ON d.provider_id = to_jsonb(e) ->> 'invite_provider_id'
      WHERE e.starts_at >= ${fromInstant} AND e.starts_at < ${toInstant}
    `,
    // Hosté schůzek (migrace 162). Bez migrace prázdno a kalendář jede po staru.
    q`
      SELECT g.event_id::text AS event_id, g.id::text AS id, g.name, g.email, g.phone,
             g.invite_status, g.invite_sent_at, g.attendance, g.attendance_at, g.attendance_note
      FROM meeting_guests g
      JOIN calendar_events e ON e.id = g.event_id
      WHERE g.removed_at IS NULL AND e.starts_at >= ${fromInstant} AND e.starts_at < ${toInstant}
      ORDER BY g.created_at, g.id
    `,
    // Doručení pozvánek hostům zvlášť (bez migrace 135 prázdno).
    q`
      SELECT g.id::text AS guest_id, d.status, d.event_at, d.bounce_type
      FROM meeting_guests g
      JOIN calendar_events e ON e.id = g.event_id
      JOIN email_deliveries d ON d.provider_id = g.invite_provider_id
      WHERE e.starts_at >= ${fromInstant} AND e.starts_at < ${toInstant}
    `,
    // Kdo z týmu schůzku vede (TM08). Bez migrace 195 nebo 202 prázdno.
    q`
      SELECT e.id::text AS event_id, m.name
      FROM calendar_events e
      JOIN team.members m ON m.id::text = to_jsonb(e) ->> 'organizer_member_id'
      WHERE e.starts_at >= ${fromInstant} AND e.starts_at < ${toInstant}
    `,
  ], notMissingSchema)
  const organizers = new Map((organizerRows as { event_id: string; name: string }[]).map((o) => [o.event_id, o.name]))

  type GuestRow = RawMeetingGuest & {
    event_id: string
    invite_sent_at: Date | string | null
    attendance_at: Date | string | null
    attendance_note: string | null
  }
  const guestDeliveries = new Map(
    (guestDeliveryRows as { guest_id: string; status: string; event_at: Date | string; bounce_type: string | null }[]).map(
      (d) => [d.guest_id, d],
    ),
  )
  const guestsByEvent = new Map<string, GuestRow[]>()
  for (const g of guestRows as unknown as GuestRow[]) {
    guestsByEvent.set(g.event_id, [...(guestsByEvent.get(g.event_id) ?? []), g])
  }

  const deliveries = new Map(
    (deliveryRows as { event_id: string; status: string; event_at: Date | string; bounce_type: string | null }[]).map(
      (d) => [d.event_id, d],
    ),
  )

  const events: RawCalendarEvent[] = (eventRows as unknown as RawCalendarEvent[])
    .map((r) => {
      const delivery = deliveries.get(String(r.id))
      const base = {
        ...r,
        starts_at: iso(r.starts_at),
        ends_at: iso(r.ends_at),
        invite_delivery: delivery?.status ?? null,
        invite_delivery_at: delivery ? iso(delivery.event_at) : null,
        invite_bounce_type: delivery?.bounce_type ?? null,
        organizer_name: r.organizer_member_id ? (organizers.get(String(r.id)) ?? 'Tým') : null,
      }
      const guests = guestsByEvent.get(String(r.id))
      if (!guests?.length) return base
      // Schůzka s hosty: detail zatím ukazuje hlavního hosta (seznam hostů je pro SC03).
      const main = guests[0]
      const mainDelivery = guestDeliveries.get(main.id)
      return {
        ...base,
        invite_status: main.invite_status,
        invite_sent_at: main.invite_sent_at ? iso(main.invite_sent_at) : null,
        invite_to: main.email,
        meeting_phone: main.phone,
        attendance: main.attendance,
        attendance_at: main.attendance_at ? iso(main.attendance_at) : null,
        attendance_note: main.attendance_note,
        invite_delivery: mainDelivery?.status ?? null,
        invite_delivery_at: mainDelivery ? iso(mainDelivery.event_at) : null,
        invite_bounce_type: mainDelivery?.bounce_type ?? null,
        guests: guests.map((g) => ({
          id: g.id,
          name: g.name,
          email: g.email,
          phone: g.phone,
          invite_status: g.invite_status,
          attendance: g.attendance,
        })),
      }
    })

  // Rezervace z portálu má od AD10 svou kalendářní událost (migrace 105),
  // aby byla vidět i v Hovorech. V kalendáři se ale kreslí **jednou** —
  // zůstává karta konzultace, protože ví o kanálu, odkazu na schůzku i
  // zakázce. Zrcadlová událost se kartě přibalí: přes ni admin konzultaci
  // posune a zruší (SC04). Páruje se podle rezervace, a kde sloupec chybí
  // (databáze bez migrace 105), podle zakázky a okamžiku.
  const slotKey = (projectId: string | null, at: string) => `${projectId}@${new Date(at).getTime()}`
  const bySlot = new Map<string, RawCalendarEvent>()
  const byKey = new Map<string, RawCalendarEvent>()
  for (const e of events) {
    if (e.consultation_slot_id) bySlot.set(e.consultation_slot_id, e)
    const key = slotKey(e.project_id, e.starts_at)
    if (!byKey.has(key)) byKey.set(key, e)
  }
  const mirrored = new Set<string>()
  const consultations = (consultationRows as unknown as RawConsultation[]).map((r) => {
    const scheduledAt = iso(r.scheduled_at)
    const keyed = byKey.get(slotKey(r.project_id, scheduledAt))
    const event =
      bySlot.get(String(r.id)) ??
      (keyed && (!keyed.consultation_slot_id || keyed.consultation_slot_id === String(r.id)) ? keyed : null)
    if (event) mirrored.add(event.id)
    return { ...r, scheduled_at: scheduledAt, event }
  })

  return {
    consultations,
    deadlines: (deadlineRows as unknown as RawDeadline[]).map((r) => ({
      id: r.id,
      client_name: r.client_name,
      deadline: dayOnly(r.deadline),
    })),
    events: events.filter((e) => !mirrored.has(e.id)),
    leads: (leadRows as unknown as (Omit<RawLead, 'estimated_value'> & { estimated_value: string | number | null })[]).map((r) => ({
      ...r,
      // numeric přijde z Neonu jako string — do prohlížeče posíláme číslo
      estimated_value: r.estimated_value == null ? null : Number(r.estimated_value),
      action_at: iso(r.action_at),
    })),
    availability: mapAvailability(availabilityRows),
  }
}
