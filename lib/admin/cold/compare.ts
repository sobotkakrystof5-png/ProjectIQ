import { canonicalIndustry, industryKey } from '@/lib/admin/cold/industry'
import { ratio, type ColdSegment, type ColdTotals, type Ratio } from '@/lib/admin/cold/metrics'

/**
 * Člověk vs. AI asistent (R-179, CC05, plán oddíl 6). Čisté funkce nad řádky
 * `outreach_calls` a `outreach_leads`, které se jen čtou (D-C8). Robot má jiné
 * výsledky než člověk: „SOUHLAS" znamená, že firma chce ukázku webu, **ne
 * domluvenou schůzku**. Proto se srovnává dovolatelnost a „úspěch z dovolaných"
 * a popisek to říká.
 */

/** Výsledky robota, kdy nikdo nemluvil (stejně jako `outreach-crm.ts`, `NOT_CONNECTED_SQL`). */
export const AI_NOT_REACHED: readonly string[] = ['nezvedl', 'záznamník', 'chyba']
/** Hovor bez výsledku: do čísel nejde. */
export const AI_PENDING = 'čeká'
export const AI_ACCEPTED = 'SOUHLAS'

export type AiCall = { leadKey: string; calledAt: string; result: string; industry: string | null }
/** Firma robota se schůzkou (`outreach_leads.meeting_at`). */
export type AiMeeting = { leadKey: string }

export type AiTotals = {
  calls: number
  firms: number
  reachedCalls: number
  reachedFirms: number
  /** Firmy, které řekly SOUHLAS (chtějí ukázku). */
  acceptedFirms: number
  /** Firmy se schůzkou v Growth OS. */
  meetings: number
  reachRate: Ratio
  /** Souhlas / dovolané firmy. */
  acceptRate: Ratio
}

export type CompareRow = { key: string; label: string; human: ColdTotals | null; ai: AiTotals | null }
export type AiComparison = { ai: AiTotals; rows: CompareRow[] }

const inRange = (iso: string, from: Date | null, now: Date) => {
  const t = new Date(iso).getTime()
  return (from === null || t >= from.getTime()) && t <= now.getTime()
}

export function aiTotals(calls: AiCall[], meetings: ReadonlySet<string>): AiTotals {
  const firms = new Set<string>()
  const reached = new Set<string>()
  const accepted = new Set<string>()
  let reachedCalls = 0
  for (const c of calls) {
    firms.add(c.leadKey)
    if (!AI_NOT_REACHED.includes(c.result)) {
      reachedCalls++
      reached.add(c.leadKey)
    }
    if (c.result === AI_ACCEPTED) accepted.add(c.leadKey)
  }
  const met = [...firms].filter((f) => meetings.has(f)).length
  return {
    calls: calls.length,
    firms: firms.size,
    reachedCalls,
    reachedFirms: reached.size,
    acceptedFirms: accepted.size,
    meetings: met,
    reachRate: ratio(reachedCalls, calls.length),
    acceptRate: ratio(accepted.size, reached.size),
  }
}

/**
 * Srovnání za období. Obory robota se sjednotí stejnou tabulkou shodných názvů
 * jako lidské (`industryKey` + vlastní páry), takže „Kadeřnice" od robota
 * a „Kadeřnictví" ze seznamu jsou jeden řádek.
 */
export function compareWithAi(input: {
  humanIndustries: ColdSegment[]
  aiCalls: AiCall[]
  aiMeetings: AiMeeting[]
  from: Date | null
  now: Date
  custom: Readonly<Record<string, string>>
}): AiComparison {
  const calls = input.aiCalls.filter((c) => c.result !== AI_PENDING && inRange(c.calledAt, input.from, input.now))
  const meetings = new Set(input.aiMeetings.map((m) => m.leadKey))

  const groups = new Map<string, AiCall[]>()
  const aiLabels = new Map<string, string>()
  for (const c of calls) {
    const key = industryKey(c.industry, input.custom) ?? ''
    groups.set(key, [...(groups.get(key) ?? []), c])
    if (c.industry && !aiLabels.has(key)) aiLabels.set(key, c.industry.trim())
  }

  const rows = new Map<string, CompareRow>()
  for (const seg of input.humanIndustries) {
    const key = canonicalIndustry(seg.key || null, input.custom) ?? ''
    rows.set(key, { key, label: seg.label, human: seg.totals, ai: null })
  }
  for (const [key, list] of groups) {
    const row = rows.get(key) ?? { key, label: key === '' ? 'Bez oboru' : aiLabels.get(key) ?? key, human: null, ai: null }
    row.ai = aiTotals(list, meetings)
    rows.set(key, row)
  }

  const callsOf = (r: CompareRow) => (r.human?.calls ?? 0) + (r.ai?.calls ?? 0)
  return {
    ai: aiTotals(calls, meetings),
    rows: [...rows.values()].sort(
      (a, b) =>
        (a.key === '' ? 1 : 0) - (b.key === '' ? 1 : 0) ||
        Number(Boolean(b.human && b.ai)) - Number(Boolean(a.human && a.ai)) ||
        callsOf(b) - callsOf(a) ||
        a.label.localeCompare(b.label, 'cs'),
    ),
  }
}
