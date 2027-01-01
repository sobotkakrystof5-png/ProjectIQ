import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { likeContains } from '@/lib/security/sql'
import type { SortColumn, TableParams } from '@/lib/admin-table'
import { endOfPragueDay, isColdOutcome } from '@/lib/admin/cold/model'
import type { ColdCallRow, ColdOption } from '@/lib/admin/cold/queue'
import { isWarmStatus, type WarmStatus } from '@/lib/admin/warm/model'

/**
 * Warm Calls — lidé, fronta a detail (R-219). Jméno, telefon a termín dalšího
 * hovoru se berou z řádku v Hovorech (`client_leads`), takže přesun termínu
 * v Hovorech nebo v kalendáři posune i frontu. Historie skládá hovory cold
 * callingu a Warm Calls dohromady.
 */

export type WarmPerson = {
  id: string
  clientLeadId: string
  contactId: string | null
  company: string
  contactName: string | null
  phone: string | null
  email: string | null
  /** Poznámka z Hovorů (u firmy z cold callingu i její hovory). */
  note: string | null
  listId: string | null
  listName: string | null
  status: WarmStatus
  attempts: number
  /** Kdy zavolat; `null` = bez termínu. */
  dueAt: string | null
  /** Kdy jste spolu naposledy opravdu mluvili (zvednutý hovor). */
  lastTalkAt: string | null
  lastCallAt: string | null
  meetingAt: string | null
  coldLeadId: string | null
  createdAt: string
  /** Hovory od nejnovějšího, z cold callingu i odsud. */
  calls: ColdCallRow[]
}

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))

/** Termín dalšího hovoru z Hovorů; den bez času platí od 9:00. */
const DUE = `((cl.next_action_date + coalesce(cl.next_action_time, time '09:00')) AT TIME ZONE 'Europe/Prague')`
const ACTIVE = `(w.status IN ('new', 'no_answer', 'callback', 'later') AND cl.lead_status NOT IN ('converted', 'lost'))`
const LAST_TALK = `greatest(w.talked_at,
    (SELECT max(c.called_at) FROM warm_calls c WHERE c.lead_id = w.id AND c.outcome <> 'no_answer'),
    (SELECT max(c.called_at) FROM cold_calls c WHERE c.lead_id = w.cold_lead_id AND c.outcome NOT IN ('no_answer', 'bad_number', 'later')))`

/** Hovory člověka z obou sekcí jako JSON pole, nejnovější první. */
function callsJson(limit: number): string {
  return `coalesce((
      SELECT json_agg(x ORDER BY x.called_at DESC) FROM (
        SELECT u.id, u.called_at, u.outcome, u.note, u.duration_s, u.origin, cc.name AS caller_name FROM (
          SELECT c.id, c.called_at, c.outcome, c.note, c.duration_s, c.caller_id, 'warm' AS origin FROM warm_calls c WHERE c.lead_id = w.id
          UNION ALL
          SELECT c.id, c.called_at, c.outcome, c.note, c.duration_s, c.caller_id, 'cold' FROM cold_calls c WHERE c.lead_id = w.cold_lead_id
        ) u LEFT JOIN cold_callers cc ON cc.id = u.caller_id
        ORDER BY u.called_at DESC LIMIT ${Number(limit)}
      ) x), '[]'::json)`
}

const COLUMNS = `w.id, w.client_lead_id, w.list_id, w.status, w.attempts, w.last_call_at, w.meeting_at, w.cold_lead_id, w.created_at,
    cl.contact_id, cl.company_name, cl.contact_name, cl.phone, cl.email, cl.notes, wl.name AS list_name,
    ${DUE} AS due_at, ${LAST_TALK} AS last_talk_at`
const FROM = `FROM warm_leads w JOIN client_leads cl ON cl.id = w.client_lead_id LEFT JOIN warm_lists wl ON wl.id = w.list_id`

function mapCalls(raw: unknown): ColdCallRow[] {
  const list = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
  if (!Array.isArray(list)) return []
  return list.flatMap((c: Record<string, unknown>) =>
    isColdOutcome(c.outcome)
      ? [
          {
            id: String(c.id),
            calledAt: iso(c.called_at) ?? '',
            outcome: c.outcome,
            note: str(c.note),
            callerName: str(c.caller_name),
            durationS: c.duration_s === null || c.duration_s === undefined ? null : Number(c.duration_s),
            origin: c.origin === 'cold' ? ('cold' as const) : ('warm' as const),
          },
        ]
      : [],
  )
}

function mapPerson(r: AdminRow): WarmPerson {
  return {
    id: String(r.id),
    clientLeadId: String(r.client_lead_id),
    contactId: str(r.contact_id),
    company: String(r.company_name),
    contactName: str(r.contact_name),
    phone: str(r.phone),
    email: str(r.email),
    note: str(r.notes),
    listId: str(r.list_id),
    listName: str(r.list_name),
    status: isWarmStatus(r.status) ? r.status : 'new',
    attempts: Number(r.attempts ?? 0),
    dueAt: iso(r.due_at),
    lastTalkAt: iso(r.last_talk_at),
    lastCallAt: iso(r.last_call_at),
    meetingAt: iso(r.meeting_at),
    coldLeadId: str(r.cold_lead_id),
    createdAt: iso(r.created_at) ?? '',
    calls: mapCalls(r.calls),
  }
}

// ── Seznamy ──────────────────────────────────────────────────────────────────

export type WarmList = { id: string; name: string; /** komu se ještě má volat */ active: number }

export const listsQuery = (): AdminQuery => ({
  text: `SELECT wl.id::text AS id, wl.name, count(w.id) FILTER (WHERE ${ACTIVE})::int AS active
           FROM warm_lists wl
           LEFT JOIN warm_leads w ON w.list_id = wl.id AND w.client_lead_id IS NOT NULL
           LEFT JOIN client_leads cl ON cl.id = w.client_lead_id
          GROUP BY wl.id ORDER BY wl.created_at, wl.name`,
  params: [],
})
export const mapLists = (rows: AdminRow[]): WarmList[] => rows.map((r) => ({ id: String(r.id), name: String(r.name), active: Number(r.active ?? 0) }))

const callersQuery = () => q`SELECT id::text AS id, name FROM cold_callers WHERE active ORDER BY created_at, name`
const mapCallers = (rows: AdminRow[]): ColdOption[] => rows.map((r) => ({ value: String(r.id), label: String(r.name) }))

const totalsQuery = (): AdminQuery => ({
  text: `SELECT count(*)::int AS total, count(*) FILTER (WHERE ${ACTIVE})::int AS active FROM warm_leads w JOIN client_leads cl ON cl.id = w.client_lead_id`,
  params: [],
})

/** Hodnota filtru „Bez seznamu" v adrese. */
export const NO_LIST = 'bez'
export type WarmListFilter = string | null

const LIST_WHERE = `($1::text IS NULL OR ($1::text = '${NO_LIST}' AND w.list_id IS NULL) OR w.list_id::text = $1::text)`

// ── Fronta ───────────────────────────────────────────────────────────────────

export const WARM_QUEUE_BATCH = 25
const CALLS_IN_QUEUE = 8

export type WarmQueueScreen =
  | { available: false }
  | { available: true; queue: WarmPerson[]; remaining: number; total: number; active: number; callers: ColdOption[]; lists: WarmList[] }

/**
 * Na řadě: komu nastal termín (i zmeškaný) a kdo termín nemá a ještě čeká na
 * první zavolání. „Zavolat jindy" bez termínu (Bez termínu) se sám nevrací.
 */
const QUEUE_WHERE = `${LIST_WHERE} AND ${ACTIVE} AND (${DUE} <= $2::timestamptz OR (cl.next_action_date IS NULL AND w.status <> 'later'))`

export function queueQueries(list: WarmListFilter, now: Date): { page: AdminQuery; count: AdminQuery } {
  const params = [list, now.toISOString()]
  return {
    page: {
      text: `SELECT ${COLUMNS}, ${callsJson(CALLS_IN_QUEUE)} AS calls ${FROM} WHERE ${QUEUE_WHERE}
              ORDER BY ${DUE} ASC NULLS LAST, w.created_at, w.id LIMIT ${Number(WARM_QUEUE_BATCH)}`,
      params,
    },
    count: { text: `SELECT count(*)::int AS n ${FROM} WHERE ${QUEUE_WHERE}`, params },
  }
}

export async function loadWarmQueue(list: WarmListFilter, now: Date = new Date()): Promise<WarmQueueScreen> {
  try {
    const { page, count } = queueQueries(list, now)
    const [rows, counted, callers, lists, totals] = await adminDb.batch([page, count, callersQuery(), listsQuery(), totalsQuery()])
    return {
      available: true,
      queue: rows.map(mapPerson),
      remaining: Number(counted[0]?.n ?? 0),
      total: Number(totals[0]?.total ?? 0),
      active: Number(totals[0]?.active ?? 0),
      callers: mapCallers(callers),
      lists: mapLists(lists),
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

// ── Lidé ─────────────────────────────────────────────────────────────────────

export const WARM_SORT: Record<string, SortColumn> = {
  jmeno: { sql: 'lower(cl.company_name)', dir: 'asc' },
  dalsi: { sql: DUE, dir: 'asc' },
  mluvili: { sql: LAST_TALK, dir: 'desc' },
  hovory: { sql: 'w.attempts', dir: 'desc' },
}

/** Pohled výpisu: komu volat, schůzky a klienti, uzavření. */
export const WARM_GROUPS = ['aktivni', 'uspech', 'uzavreni'] as const
export type WarmGroup = (typeof WARM_GROUPS)[number]
export const parseWarmGroup = (v: string | undefined): WarmGroup => ((WARM_GROUPS as readonly string[]).includes(v ?? '') ? (v as WarmGroup) : 'aktivni')

const GROUP_WHERE: Record<WarmGroup, string> = {
  aktivni: ACTIVE,
  uspech: `w.status IN ('meeting', 'won')`,
  uzavreni: `(w.status IN ('not_interested', 'no_point', 'do_not_call', 'gave_up')
              OR (w.status IN ('new', 'no_answer', 'callback', 'later') AND cl.lead_status IN ('converted', 'lost')))`,
}

export type WarmPeopleScreen =
  | { available: false }
  | {
      available: true
      rows: WarmPerson[]
      total: number
      /** Lidí ve Warm Calls celkem; 0 = prázdný stav. */
      all: number
      active: number
      groups: Record<WarmGroup, number>
      lists: WarmList[]
      withoutList: number
      /** Kolik lidí z Hovorů se zájmem ještě ve Warm Calls není. */
      fromHovory: number
    }

/** Řádky Hovorů se zájmem a telefonem, které ve Warm Calls ještě nejsou. */
export const HOVORY_CANDIDATES = `l.lead_status IN ('warm', 'hot') AND nullif(btrim(l.phone), '') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM warm_leads w WHERE w.client_lead_id = l.id)
    AND NOT EXISTS (SELECT 1 FROM calendar_events e WHERE e.id = l.calendar_event_id AND e.meet_url IS NOT NULL AND e.ends_at > now())`

export function peopleQueries(params: TableParams, f: { list: WarmListFilter; group: WarmGroup; q: string | null }): AdminQuery[] {
  const search = f.q ? likeContains(f.q) : null
  const digits = f.q ? f.q.replace(/\D/g, '') : ''
  const phone = digits.length >= 3 ? likeContains(digits) : null
  const base = `${LIST_WHERE}
    AND ($2::text IS NULL OR cl.company_name ILIKE $2 OR cl.contact_name ILIKE $2 OR cl.email ILIKE $2
         OR ($3::text IS NOT NULL AND regexp_replace(coalesce(cl.phone, ''), '\\D', '', 'g') LIKE $3))`
  const where = `${base} AND ${GROUP_WHERE[f.group]}`
  const filter = [f.list, search, phone]
  return [
    {
      text: `SELECT ${COLUMNS}, ${callsJson(1)} AS calls ${FROM} WHERE ${where} ${params.orderBy} LIMIT $4 OFFSET $5`,
      params: [...filter, params.limit, params.offset],
    },
    {
      text: `SELECT count(*) FILTER (WHERE ${GROUP_WHERE.aktivni})::int AS aktivni,
                    count(*) FILTER (WHERE ${GROUP_WHERE.uspech})::int AS uspech,
                    count(*) FILTER (WHERE ${GROUP_WHERE.uzavreni})::int AS uzavreni
             ${FROM} WHERE ${base}`,
      params: filter,
    },
    listsQuery(),
    totalsQuery(),
    { text: `SELECT count(*)::int AS n ${FROM} WHERE w.list_id IS NULL AND ${ACTIVE}`, params: [] },
    { text: `SELECT count(*)::int AS n FROM client_leads l WHERE ${HOVORY_CANDIDATES}`, params: [] },
  ]
}

export async function loadWarmPeople(params: TableParams, f: { list: WarmListFilter; group: WarmGroup; q: string | null }): Promise<WarmPeopleScreen> {
  try {
    const [rows, groups, lists, totals, without, candidates] = await adminDb.batch(peopleQueries(params, f))
    const g = groups[0] ?? {}
    const counts = { aktivni: Number(g.aktivni ?? 0), uspech: Number(g.uspech ?? 0), uzavreni: Number(g.uzavreni ?? 0) }
    return {
      available: true,
      rows: rows.map(mapPerson),
      total: counts[f.group],
      all: Number(totals[0]?.total ?? 0),
      active: Number(totals[0]?.active ?? 0),
      groups: counts,
      lists: mapLists(lists),
      withoutList: Number(without[0]?.n ?? 0),
      fromHovory: Number(candidates[0]?.n ?? 0),
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

const DETAIL_CALLS = 100

export async function loadWarmPerson(id: string): Promise<WarmPerson | null> {
  try {
    const [rows] = await adminDb.batch([{ text: `SELECT ${COLUMNS}, ${callsJson(DETAIL_CALLS)} AS calls ${FROM} WHERE w.id = $1`, params: [id] }])
    return rows[0] ? mapPerson(rows[0]) : null
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}

/** Člověk z Warm Calls k řádku v Hovorech; `undefined` = sekce ještě nemá databázi. */
export async function warmIdForClientLead(clientLeadId: string): Promise<string | null | undefined> {
  try {
    const rows = await adminDb<{ id: string }>`SELECT id::text AS id FROM warm_leads WHERE client_lead_id = ${clientLeadId} AND status <> 'gave_up'`
    return rows[0]?.id ?? null
  } catch (err) {
    if (isMissingSchema(err)) return undefined
    throw err
  }
}

// ── Menu a Dnes ──────────────────────────────────────────────────────────────

const TODAY_WHERE = `${ACTIVE} AND ${DUE} < $1::timestamptz`

/** Odznak v menu: komu dnes zavolat, i zmeškané. */
export function warmDueCountQuery(now: Date = new Date()): AdminQuery {
  return { text: `SELECT count(*)::int AS count ${FROM} WHERE ${TODAY_WHERE}`, params: [endOfPragueDay(now).toISOString()] }
}

export type WarmToday = { due: number; next: { id: string; company: string; dueAt: string }[] }

export async function loadWarmToday(now: Date = new Date()): Promise<WarmToday | null> {
  try {
    const [count, rows] = await adminDb.batch([
      warmDueCountQuery(now),
      {
        text: `SELECT w.id::text AS id, cl.company_name, ${DUE} AS due_at ${FROM} WHERE ${TODAY_WHERE} ORDER BY ${DUE} LIMIT 4`,
        params: [endOfPragueDay(now).toISOString()],
      },
    ])
    const due = Number(count[0]?.count ?? 0)
    if (due === 0) return null
    return { due, next: rows.map((r) => ({ id: String(r.id), company: String(r.company_name), dueAt: iso(r.due_at) ?? '' })) }
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}
