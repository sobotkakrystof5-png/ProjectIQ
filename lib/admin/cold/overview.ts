import 'server-only'
import { q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { loadParts, type BatchPart } from '@/lib/admin/batch-parts'
import { aliasMap, canonicalIndustry, type IndustryAlias } from '@/lib/admin/cold/industry'
import { aliasesQuery, mapAliases } from '@/lib/admin/cold/industry-aliases'
import { archiveQuery, mapArchiveRows, withArchive, type ColdArchiveRow } from '@/lib/admin/cold/archive'
import { compareWithAi, type AiCall, type AiComparison, type AiMeeting } from '@/lib/admin/cold/compare'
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
import { coldProgress, type ColdProgress } from '@/lib/admin/cold/progress'
import { goalFor, mapProgressRows, progressQueries, type ColdCallerGoal, type ProgressRows } from '@/lib/admin/cold/progress-load'
import { coldInsights, type ColdInsight } from '@/lib/admin/cold/insights'
import { adjustmentsPart } from '@/lib/admin/cold/adjustments'
import { withAdjustments, type ColdAdjustment } from '@/lib/admin/cold/adjustments-model'
import { buildColdAnalysisPrompt } from '@/lib/admin/cold/analysis-prompt'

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
      /** Srovnání s AI asistentem; `null`, když tabulky robota chybí. */
      ai: AiComparison | null
      /** Výkon: dnešek, cíl, série, rekordy, milníky, měsíce (R-184). */
      progress: ColdProgress
      insights: ColdInsight[]
      /** Zadání pro rozbor v Claude (jen čísla, bez lidí). */
      analysisPrompt: string
      /** Čí cíl se mění: vybraný volající, jinak první aktivní. */
      goalCaller: ColdCallerGoal | null
      /** Ruční úpravy schůzek a warm callů (všechny, nejnovější nahoře). */
      adjustments: ColdAdjustment[]
      /** Všichni volající pro formulář úpravy (i neaktivní kvůli popiskům). */
      callerNames: ColdOption[]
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

/** Hovory robota za období a jeho firmy se schůzkou (jen čtení, D-C8). */
export function aiQueries(from: Date | null): AdminQuery[] {
  const f = from ? from.toISOString() : null
  return [
    q`SELECT oc.lead_external_id, coalesce(oc.called_at, oc.report_date::timestamptz) AS called_at, oc.result,
             coalesce(oc.industry, ol.industry) AS industry
      FROM outreach_calls oc
      LEFT JOIN outreach_leads ol ON ol.external_id = oc.lead_external_id
      WHERE ${f}::timestamptz IS NULL OR coalesce(oc.called_at, oc.report_date::timestamptz) >= ${f}::timestamptz
      ORDER BY 2 DESC
      LIMIT ${COLD_OVERVIEW_MAX_CALLS}`,
    q`SELECT ol.external_id FROM outreach_leads ol
      WHERE ol.meeting_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM outreach_calls oc WHERE oc.lead_external_id = ol.external_id
            AND (${f}::timestamptz IS NULL OR coalesce(oc.called_at, oc.report_date::timestamptz) >= ${f}::timestamptz)
        )`,
  ]
}

export function mapAiCalls(rows: AdminRow[]): AiCall[] {
  return rows.map((r) => ({
    leadKey: String(r.lead_external_id),
    calledAt: iso(r.called_at) ?? '',
    result: String(r.result),
    industry: str(r.industry),
  }))
}

export const mapAiMeetings = (rows: AdminRow[]): AiMeeting[] => rows.map((r) => ({ leadKey: String(r.external_id) }))

const missingOr = <T,>(value: T) => (err: unknown): T => {
  if (isMissingSchema(err)) return value
  throw err
}

export async function loadColdOverview(
  period: ColdPeriod,
  filter: MetricsFilter,
  now: Date = new Date(),
  periodLabel: string = period === 'vse' ? 'vše' : `${period} dní`,
): Promise<ColdOverviewScreen> {
  const from = coldPeriodStart(period, now)
  const coldPart: BatchPart<AdminRow[][] | null> = { queries: overviewQueries(from), map: (rows) => rows, onError: missingOr(null) }
  const aliasPart: BatchPart<IndustryAlias[]> = { queries: [aliasesQuery()], map: ([rows]) => mapAliases(rows), onError: missingOr([]) }
  const aiPart: BatchPart<{ calls: AiCall[]; meetings: AiMeeting[] } | null> = {
    queries: aiQueries(from),
    map: ([calls, meetings]) => ({ calls: mapAiCalls(calls), meetings: mapAiMeetings(meetings) }),
    onError: missingOr(null),
  }
  // Souhrn smazaných firem (migrace 167) jen za „Vše"; retence maže až po 12 měsících.
  const archivePart: BatchPart<ColdArchiveRow[]> = {
    queries: from ? [] : [archiveQuery()],
    map: (rows) => (rows[0] ? mapArchiveRows(rows[0]) : []),
    onError: missingOr([]),
  }
  const progressPart: BatchPart<ProgressRows | null> = { queries: progressQueries(now), map: mapProgressRows, onError: missingOr(null) }
  const [cold, aliases, robot, archive, progressRows, adjustments] = await loadParts([
    coldPart,
    aliasPart,
    aiPart,
    archivePart,
    progressPart,
    adjustmentsPart,
  ] as const)
  if (!cold || !progressRows) return { available: false }

  const [callRows, leadRows, allCallers, activeCallers, industries, lists, total] = cold
  const custom = aliasMap(aliases)
  const truncated = callRows.length > COLD_OVERVIEW_MAX_CALLS
  const options = mapOptions(activeCallers, industries, lists)
  const callerNames = allCallers.map((r) => ({ value: String(r.id), label: String(r.name) }))
  // Starší řádky můžou nést klíč z doby před párem; sjednotí se při čtení.
  const canon = <T extends { industryKey: string | null }>(x: T): T => ({ ...x, industryKey: canonicalIndustry(x.industryKey, custom) })
  const industryLabels: Record<string, string> = {}
  for (const o of options.industries) {
    const key = canonicalIndustry(o.value, custom) ?? o.value
    if (!industryLabels[key] || key === o.value) industryLabels[key] = o.label
  }
  const labels = { industries: industryLabels, lists: toRecord(options.lists), callers: toRecord(callerNames) }
  const live = coldMetrics({
    calls: mapCallRows(truncated ? callRows.slice(1) : callRows).map(canon),
    leads: mapLeadRows(leadRows).map(canon),
    from,
    now,
    filter,
    labels,
  })
  const archived = withArchive(live, archive, { filter, labels, canon: (k) => canonicalIndustry(k, custom) })
  const metrics = withAdjustments(archived, adjustments, { from, now, filter, labels })
  const ai = robot
    ? compareWithAi({ humanIndustries: metrics.industries, aiCalls: robot.calls, aiMeetings: robot.meetings, from, now, custom })
    : null
  const progress = coldProgress({ ...progressRows, adjustments, goal: goalFor(progressRows.callers, filter.caller), now, filter, from })
  const goalCaller =
    (filter.caller ? progressRows.callers.find((c) => c.id === filter.caller) : progressRows.callers.find((c) => c.active)) ?? null
  return {
    available: true,
    progress,
    insights: coldInsights(progress, metrics),
    analysisPrompt: buildColdAnalysisPrompt({ progress, metrics, periodLabel, generatedAt: progress.today }),
    goalCaller,
    metrics,
    totalLeads: Number(total[0]?.n ?? 0),
    truncated,
    callers: options.callers,
    lists: options.lists,
    ai,
    adjustments,
    callerNames,
  }
}
