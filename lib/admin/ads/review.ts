/**
 * Vyhodnocení změny po 7 dnech (R-206, plán oddíl 4 a 9). Čisté funkce.
 *
 * Porovná se 7 dní před dnem změny s dny po ní (bez dne změny, bez dneška,
 * který ještě není celý). Měří se:
 *  1. cena za výsledek, když mají obě okna stejný typ výsledku a aspoň 5 výsledků;
 *  2. jinak míra prokliku (CTR), když mají obě okna aspoň 1 000 zobrazení;
 *  3. jinak dat není dost: vyhodnocení počká dalších 7 dní, nejdéle 28 dní od
 *     změny, pak napíše „nedá se říct".
 * Zlepšení nebo zhoršení o víc než 15 % je výsledek, menší rozdíl „beze změny".
 * Je to návrh: výsledek potvrzuje Kryštof (D-R7, R-084).
 */

import { addDays } from '@/lib/ws/time'
import { derive, sumTotals, type AdsDailyRow, type AdsTotals } from './metrics'

export type AdsOutcome = 'worked' | 'no_effect' | 'worse' | 'unclear'
export const OUTCOMES: readonly AdsOutcome[] = ['worked', 'no_effect', 'worse', 'unclear']
export const OUTCOME_LABELS: Record<AdsOutcome, string> = {
  worked: 'Pomohlo',
  no_effect: 'Beze změny',
  worse: 'Zhoršilo',
  unclear: 'Nedá se říct',
}

export const REVIEW_WINDOW_DAYS = 7
export const REVIEW_MAX_DAYS = 28
export const REVIEW_MIN_RESULTS = 5
export const REVIEW_MIN_IMPRESSIONS = 1000
export const REVIEW_THRESHOLD = 0.15

export interface ReviewWindow {
  from: string
  to: string
  days: number
  totals: AdsTotals
}

export type ReviewMetric = 'cost_per_result' | 'ctr'

export type ReviewState =
  | { state: 'not_due'; due: string }
  | { state: 'waiting'; next: string; before: ReviewWindow; after: ReviewWindow }
  | {
      state: 'ready'
      outcome: AdsOutcome
      metric: ReviewMetric | null
      /** Hodnota před a po (Kč za výsledek, nebo CTR jako podíl). */
      beforeValue: number | null
      afterValue: number | null
      /** Změna v procentech, kladná = víc (u ceny horší, u CTR lepší). */
      changePct: number | null
      reason: 'measured' | 'no_spend' | 'little_data'
      before: ReviewWindow
      after: ReviewWindow
    }

const days = (from: string, to: string): number =>
  to < from ? 0 : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

function window(rows: readonly AdsDailyRow[], from: string, to: string): ReviewWindow {
  return { from, to, days: days(from, to), totals: sumTotals(rows.filter((r) => r.day >= from && r.day <= to)) }
}

/** Okna před a po změně; `after` roste s časem až do 28 dní od změny. */
export function reviewWindows(detectedDay: string, today: string, rows: readonly AdsDailyRow[]): { before: ReviewWindow; after: ReviewWindow } {
  const before = window(rows, addDays(detectedDay, -REVIEW_WINDOW_DAYS), addDays(detectedDay, -1))
  const lastFull = addDays(today, -1)
  const cap = addDays(detectedDay, REVIEW_MAX_DAYS)
  const afterTo = lastFull < cap ? lastFull : cap
  return { before, after: window(rows, addDays(detectedDay, 1), afterTo) }
}

const round = (n: number, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits

export function evaluateChange(input: {
  detectedDay: string
  reviewDue: string
  today: string
  /** Denní řádky položky, které se změna týká (u celého účtu řádky kampaní). */
  rows: readonly AdsDailyRow[]
}): ReviewState {
  if (input.today < input.reviewDue) return { state: 'not_due', due: input.reviewDue }
  const { before, after } = reviewWindows(input.detectedDay, input.today, input.rows)
  const final = input.today >= addDays(input.detectedDay, REVIEW_MAX_DAYS)
  const unclear = (reason: 'no_spend' | 'little_data') =>
    ({ state: 'ready', outcome: 'unclear', metric: null, beforeValue: null, afterValue: null, changePct: null, reason, before, after }) as const

  if (after.days > 0 && after.totals.spend === 0 && before.totals.spend > 0) return unclear('no_spend')

  const b = before.totals
  const a = after.totals
  let metric: ReviewMetric | null = null
  let beforeValue: number | null = null
  let afterValue: number | null = null
  if (b.resultType && b.resultType === a.resultType && b.results >= REVIEW_MIN_RESULTS && a.results >= REVIEW_MIN_RESULTS) {
    metric = 'cost_per_result'
    beforeValue = derive(b).costPerResult
    afterValue = derive(a).costPerResult
  } else if (b.impressions >= REVIEW_MIN_IMPRESSIONS && a.impressions >= REVIEW_MIN_IMPRESSIONS) {
    metric = 'ctr'
    beforeValue = derive(b).ctr
    afterValue = derive(a).ctr
  }

  if (metric === null || beforeValue === null || afterValue === null || beforeValue === 0) {
    if (final) return unclear('little_data')
    const next = addDays(input.today, REVIEW_WINDOW_DAYS)
    const cap = addDays(input.detectedDay, REVIEW_MAX_DAYS)
    return { state: 'waiting', next: next < cap ? next : cap, before, after }
  }

  const change = (afterValue - beforeValue) / beforeValue
  // U ceny je pokles dobrý, u CTR růst.
  const better = metric === 'cost_per_result' ? -change : change
  const outcome: AdsOutcome = better > REVIEW_THRESHOLD ? 'worked' : better < -REVIEW_THRESHOLD ? 'worse' : 'no_effect'
  return {
    state: 'ready',
    outcome,
    metric,
    beforeValue: round(beforeValue),
    afterValue: round(afterValue),
    changePct: Math.round(change * 100),
    reason: 'measured',
    before,
    after,
  }
}

/** Krátká věta s čísly pro deník a důkaz poznatku. */
export function describeReview(state: Extract<ReviewState, { state: 'ready' }>, money: (v: number) => string): string {
  if (state.reason === 'no_spend') return 'Po změně reklama neutrácí, výsledek se změřit nedá.'
  if (state.reason === 'little_data') return `Ani za ${state.after.days} dní po změně nebylo dost dat na závěr.`
  const pct = state.changePct === null ? '' : ` (${state.changePct > 0 ? '+' : '−'}${Math.abs(state.changePct)} %)`
  if (state.metric === 'cost_per_result') {
    return `Cena za výsledek ${money(state.beforeValue ?? 0)} → ${money(state.afterValue ?? 0)}${pct}, ${state.before.days} dní před a ${state.after.days} dní po změně.`
  }
  const ctr = (v: number | null) => `${((v ?? 0) * 100).toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} %`
  return `Míra prokliku ${ctr(state.beforeValue)} → ${ctr(state.afterValue)}${pct}, ${state.before.days} dní před a ${state.after.days} dní po změně.`
}
