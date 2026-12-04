import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { isColdOutcome, isColdStatus } from '@/lib/admin/cold/model'
import { mapOptions, optionQueries, type ColdOption } from '@/lib/admin/cold/queue'
import {
  coldMetrics,
  coldPeriodStart,
  type ColdMeetingOutcome,
  type ColdMetrics,
  type ColdPeriod,
  type MetricsCall,
  type MetricsFilter,
  type MetricsLead,
} from '@/lib/admin/cold/metrics'

/**
 * Přehled cold callingu (R-179, plán oddíl 6): řádky období jednou dávkou,
 * výpočet v čisté `coldMetrics`. Filtry volající a seznam se uplatní ve funkci,
 * ne v SQL, aby se značky oborů počítaly proti průměru téhož výběru.
 */

/** Pojistka proti obřímu období „vše"; přes ni se čísla počítají jen z posledních hovorů. */
export const COLD_OVERVIEW_MAX_CALLS = 50_000

export type ColdOverviewScreen =
  | { available: false }
  | {
      available: true
      metrics: ColdMetrics
      totalLeads: number
      /** Hovorů bylo víc než pojistka; čísla jsou z posledních. */
      truncated: boolean
      callers: ColdOption[]
      lists: ColdOption[]
    }

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v))
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const MEETING_OUTCOMES: readonly string[] = ['held', 'no_show', 'cancelled']

export function overviewQueries(from: Date | null): AdminQuery[] {
  const f = from ? from.toISOString() : null
  return [
    q`SELECT lead_id, called_at, outcome, caller_id, industry_key
      FROM (
        SELECT lead_id, called_at, outcome, caller_id, industry_key FROM cold_calls
        WHERE (${f}::timestamptz IS NULL OR called_at >= ${f}::timestamptz)
        ORDER BY called_at DESC
        LIMIT ${COLD_OVERVIEW_MAX_CALLS + 1}
      ) x ORDER BY called_at`,
    q`SELECT l.id, l.list_id, l.industry_key, l.owner_caller_id, l.status,
             l.meeting_booked_at, l.meeting_at, l.meeting_outcome, p.price AS won_value
      FROM cold_leads l
      LEFT JOIN projects p ON p.id = l.won_project_id
      WHERE ${f}::timestamptz IS NULL
         OR l.meeting_booked_at >= ${f}::timestamptz
         OR l.meeting_at >= ${f}::timestamptz
         OR EXISTS (SELECT 1 FROM cold_calls c WHERE c.lead_id = l.id AND c.called_at >= ${f}::timestamptz)`,
    // Všichni volající (i neaktivní) kvůli popiskům u starších hovorů.
    q`SELECT id, name FROM cold_callers ORDER BY created_at, name`,
    ...optionQueries(),
  ]
}

export function mapCallRows(rows: AdminRow[]): MetricsCall[] {
  return rows.flatMap((r) =>
    isColdOutcome(r.outcome)
      ? [{ leadId: String(r.lead_id), calledAt: iso(r.called_at) ?? '', outcome: r.outcome, callerId: str(r.caller_id), industryKey: str(r.industry_key) }]
      : [],
  )
}

export function mapLeadRows(rows: AdminRow[]): MetricsLead[] {
  return rows.map((r) => ({
    id: String(r.id),
    listId: str(r.list_id),
    industryKey: str(r.industry_key),
    ownerCallerId: str(r.owner_caller_id),
    status: isColdStatus(r.status) ? r.status : 'new',
    meetingBookedAt: iso(r.meeting_booked_at),
    meetingAt: iso(r.meeting_at),
    meetingOutcome: MEETING_OUTCOMES.includes(String(r.meeting_outcome)) ? (r.meeting_outcome as ColdMeetingOutcome) : null,
    wonValue: r.won_value === null || r.won_value === undefined ? null : Number(r.won_value),
  }))
}

const toRecord = (opts: ColdOption[]): Record<string, string> => Object.fromEntries(opts.map((o) => [o.value, o.label]))

export async function loadColdOverview(period: ColdPeriod, filter: MetricsFilter, now: Date = new Date()): Promise<ColdOverviewScreen> {
  const from = coldPeriodStart(period, now)
  try {
    const [callRows, leadRows, allCallers, activeCallers, industries, lists, total] = await adminDb.batch(overviewQueries(from))
    const truncated = callRows.length > COLD_OVERVIEW_MAX_CALLS
    const options = mapOptions(activeCallers, industries, lists)
    const callerNames = allCallers.map((r) => ({ value: String(r.id), label: String(r.name) }))
    const metrics = coldMetrics({
      calls: mapCallRows(truncated ? callRows.slice(1) : callRows),
      leads: mapLeadRows(leadRows),
      from,
      now,
      filter,
      labels: { industries: toRecord(options.industries), lists: toRecord(options.lists), callers: toRecord(callerNames) },
    })
    return {
      available: true,
      metrics,
      totalLeads: Number(total[0]?.n ?? 0),
      truncated,
      callers: options.callers,
      lists: options.lists,
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}
