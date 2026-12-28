import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { endOfPragueDay, isColdOutcome, isColdStatus, type ColdOutcome, type ColdStatus } from '@/lib/admin/cold/model'

/**
 * Fronta volacího režimu (R-179, plán oddíl 7): Zavolat znovu, kterým nastal domluvený čas
 * (i zmeškané), pak Nové v pořadí seznamu, pak Nedovoláno, kterým už uběhl termín dalšího pokusu.
 * Zavolat znovu na později dnes ve frontě ještě není (jinak by firma vyskočila hned po zavěšení),
 * počítá se ale do odznaku v menu.
 * Vše ostatní (Zavolat jindy, Warm, Schůzka, Klient, Nezájem, Nemá cenu volat, Špatné číslo, Nevolat,
 * Vzdáno) ve frontě není. Zavolat jindy vrací do fronty Kryštof sám (`later.ts`, R-187).
 */

/** Kolik firem dostane prohlížeč najednou; po každém výsledku se fronta načte znovu. */
export const COLD_QUEUE_BATCH = 25
/** Kolik minulých hovorů ukázat u firmy ve volacím režimu. */
const CALLS_IN_QUEUE = 5

export type ColdCallRow = {
  id: string
  calledAt: string
  outcome: ColdOutcome
  note: string | null
  callerName: string | null
  durationS: number | null
  /** Warm Calls (R-219) skládají historii z obou sekcí; v cold callingu chybí. */
  origin?: 'cold' | 'warm'
}

export type ColdLeadCore = {
  id: string
  company: string
  contactName: string | null
  phone: string
  email: string | null
  website: string | null
  ico: string | null
  city: string | null
  industry: string | null
  note: string | null
  status: ColdStatus
  attempts: number
  lastCallAt: string | null
  nextCallAt: string | null
  listName: string | null
  /** Kdy firmě naposledy odešlo portfolio e-mailem (R-187); bez migrace 172 vždy `null`. */
  portfolioSentAt: string | null
}

export type ColdQueueLead = ColdLeadCore & { calls: ColdCallRow[] }

export type ColdOption = { value: string; label: string }

export type ColdQueueFilters = { industry: string | null; list: string | null }

export type ColdCallScreen =
  | { available: false }
  | {
      available: true
      queue: ColdQueueLead[]
      /** Kolik firem ve frontě je celkem (s filtrem). */
      remaining: number
      /** Kolik firem je v databázi vůbec; 0 = nejdřív import. */
      totalLeads: number
      callers: ColdOption[]
      industries: ColdOption[]
      lists: ColdOption[]
    }

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v))
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))

export function mapLeadCore(r: AdminRow): ColdLeadCore {
  return {
    id: String(r.id),
    company: String(r.company),
    contactName: str(r.contact_name),
    phone: String(r.phone),
    email: str(r.email),
    website: str(r.website),
    ico: str(r.ico),
    city: str(r.city),
    industry: str(r.industry),
    note: str(r.note),
    status: isColdStatus(r.status) ? r.status : 'new',
    attempts: Number(r.attempts ?? 0),
    lastCallAt: iso(r.last_call_at),
    nextCallAt: iso(r.next_call_at),
    listName: str(r.list_name),
    portfolioSentAt: iso(r.portfolio_sent_at),
  }
}

export function mapCalls(raw: unknown): ColdCallRow[] {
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
          },
        ]
      : [],
  )
}

/** Poslední hovory firmy jako JSON pole (pro LATERAL do výpisu). */
export function callsJson(limit: number): string {
  return `COALESCE((
      SELECT json_agg(x ORDER BY x.called_at DESC) FROM (
        SELECT c.id, c.called_at, c.outcome, c.note, c.duration_s, cc.name AS caller_name
        FROM cold_calls c LEFT JOIN cold_callers cc ON cc.id = c.caller_id
        WHERE c.lead_id = l.id
        ORDER BY c.called_at DESC
        LIMIT ${Number(limit)}
      ) x), '[]'::json)`
}

const QUEUE_WHERE = `(
    (l.status IN ('callback', 'no_answer') AND (l.next_call_at IS NULL OR l.next_call_at <= $1))
    OR l.status = 'new'
  )
  AND ($2::text IS NULL OR l.industry_key = $2)
  AND ($3::uuid IS NULL OR l.list_id = $3)`

/** Pořadí fronty: 0 Zavolat znovu (podle termínu), 1 Nové (starší seznam dřív, v pořadí řádků), 2 Nedovoláno. */
const QUEUE_ORDER = `ORDER BY
    CASE l.status WHEN 'callback' THEN 0 WHEN 'new' THEN 1 ELSE 2 END,
    CASE WHEN l.status = 'new' THEN lst.created_at END ASC NULLS LAST,
    CASE WHEN l.status = 'new' THEN l.created_at END ASC,
    l.next_call_at ASC NULLS FIRST,
    l.id`

export function queueQueries(filters: ColdQueueFilters, now: Date, limit = COLD_QUEUE_BATCH): { page: AdminQuery; count: AdminQuery } {
  const params = [now.toISOString(), filters.industry, filters.list]
  return {
    page: {
      text: `SELECT l.*, lst.name AS list_name, ${callsJson(CALLS_IN_QUEUE)} AS calls
             FROM cold_leads l LEFT JOIN cold_lists lst ON lst.id = l.list_id
             WHERE ${QUEUE_WHERE}
             ${QUEUE_ORDER}
             LIMIT ${Number(limit)}`,
      params,
    },
    count: { text: `SELECT count(*)::int AS n FROM cold_leads l WHERE ${QUEUE_WHERE}`, params },
  }
}

/** Volající, obory a seznamy pro filtry (volací režim i Firmy). */
export function optionQueries(): AdminQuery[] {
  return [
    q`SELECT id, name FROM cold_callers WHERE active ORDER BY created_at, name`,
    q`SELECT industry_key AS value, min(industry) AS label, count(*)::int AS n
      FROM cold_leads WHERE industry_key IS NOT NULL
      GROUP BY industry_key ORDER BY min(industry) LIMIT 200`,
    q`SELECT id, name FROM cold_lists ORDER BY created_at DESC LIMIT 200`,
    q`SELECT count(*)::int AS n FROM cold_leads`,
  ]
}

export function mapOptions(callers: AdminRow[], industries: AdminRow[], lists: AdminRow[]) {
  return {
    callers: callers.map((r) => ({ value: String(r.id), label: String(r.name) })),
    industries: industries.map((r) => ({ value: String(r.value), label: String(r.label ?? r.value) })),
    lists: lists.map((r) => ({ value: String(r.id), label: String(r.name) })),
  }
}

export async function loadColdQueue(filters: ColdQueueFilters, now: Date = new Date()): Promise<ColdCallScreen> {
  try {
    const { page, count } = queueQueries(filters, now)
    const [rows, counted, callers, industries, lists, total] = await adminDb.batch([page, count, ...optionQueries()])
    return {
      available: true,
      queue: rows.map((r) => ({ ...mapLeadCore(r), calls: mapCalls(r.calls) })),
      remaining: Number(counted[0]?.n ?? 0),
      totalLeads: Number(total[0]?.n ?? 0),
      ...mapOptions(callers, industries, lists),
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

/** Odznak v menu: Zavolat znovu na dnešek a zmeškané (nová položka `coldCallbacks`). */
export function coldCallbacksCountQuery(now: Date = new Date()): AdminQuery {
  return q`SELECT count(*)::int AS count FROM cold_leads WHERE status = 'callback' AND next_call_at < ${endOfPragueDay(now).toISOString()}`
}
