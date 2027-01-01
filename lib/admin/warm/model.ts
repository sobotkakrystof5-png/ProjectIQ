import { COLD_OUTCOME_LABELS, coldTransition, endOfPragueDay, formatColdWhen, noAnswerRetryAt, type ColdOutcome } from '@/lib/admin/cold/model'
import { ratio, type ColdTotals, type FunnelStep, type Ratio } from '@/lib/admin/cold/metrics'

/**
 * Warm Calls (R-219): lidé, se kterými už někdo mluvil. Výsledky hovoru, lhůty
 * a výpočty jsou tytéž jako v cold callingu (`lib/admin/cold/model.ts`), aby se
 * daly srovnat. Čisté funkce bez databáze, smí je číst server i prohlížeč.
 */

export const WARM_STATUSES = [
  'new',
  'no_answer',
  'callback',
  'later',
  'meeting',
  'won',
  'not_interested',
  'no_point',
  'do_not_call',
  'gave_up',
] as const
export type WarmStatus = (typeof WARM_STATUSES)[number]

export const WARM_STATUS_LABELS: Record<WarmStatus, string> = {
  new: 'Zavolat',
  no_answer: 'Nezvedl',
  callback: 'Zavolat jindy',
  later: 'Bez termínu',
  meeting: 'Schůzka',
  won: 'Klient',
  not_interested: 'Nezájem',
  no_point: 'Nemá cenu volat',
  do_not_call: 'Nevolat',
  gave_up: 'Odebráno',
}

/** Komu se ještě má volat. Stejný výčet drží SQL v `people.ts`. */
export const WARM_ACTIVE: readonly WarmStatus[] = ['new', 'no_answer', 'callback', 'later']
export const isWarmActive = (s: WarmStatus): boolean => WARM_ACTIVE.includes(s)
export const isWarmStatus = (v: unknown): v is WarmStatus => typeof v === 'string' && (WARM_STATUSES as readonly string[]).includes(v)

export const WARM_OUTCOMES = ['no_answer', 'callback', 'meeting', 'not_interested', 'no_point', 'do_not_call'] as const
export type WarmOutcome = (typeof WARM_OUTCOMES)[number]
export const isWarmOutcome = (v: unknown): v is WarmOutcome => typeof v === 'string' && (WARM_OUTCOMES as readonly string[]).includes(v)
export const warmOutcomeLabel = (o: WarmOutcome): string => COLD_OUTCOME_LABELS[o]

/** Tlačítka po „Zvedl" v pořadí zkratek 1–6. Již domluvená schůzka se zapíše jako Schůzka bez termínu. */
export const WARM_PICKED_UP = ['callback', 'meeting', 'not_interested', 'no_point', 'do_not_call', 'meeting_existing'] as const
export type WarmButton = 'no_answer' | (typeof WARM_PICKED_UP)[number]
export const WARM_BUTTONS: readonly WarmButton[] = ['no_answer', ...WARM_PICKED_UP]

/** Výsledky, po kterých se člověku už nevolá; v Hovorech je z něj Ztracen. */
export const WARM_CLOSING: readonly WarmOutcome[] = ['not_interested', 'no_point', 'do_not_call']

export type WarmTransition = { status: WarmStatus; nextCallAt: Date | null }

/** Nový stav po hovoru: stejná tabulka přechodů jako v cold callingu. */
export function warmTransition(outcome: WarmOutcome, now: Date, callbackAt: Date | null): WarmTransition {
  const t = coldTransition(outcome, now, callbackAt)
  // coldTransition pro tyhle výsledky vrací jen stavy, které Warm Calls zná.
  return { status: isWarmStatus(t.status) ? t.status : 'new', nextCallAt: t.nextCallAt }
}

/** Věta do upozornění po zapsaném výsledku. */
export function warmRecordedText(button: WarmButton, at: Date | null, now: Date): string | undefined {
  switch (button) {
    case 'no_answer':
      return `Znovu na řadě ${formatColdWhen(noAnswerRetryAt(now).toISOString(), now)}. Termín je i v Hovorech.`
    case 'callback':
      return at ? `Na řadě ${formatColdWhen(at.toISOString(), now)}. Termín je i v Hovorech a v kalendáři.` : 'Čeká bez termínu, zavoláte, až se vám to hodí.'
    case 'meeting_existing':
      return 'Počítá se jako domluvená schůzka.'
    case 'meeting':
      return undefined
    default:
      return 'V Hovorech je teď Ztracen.'
  }
}

/** Má se mu volat dnes (nebo už se mělo)? */
export const isDueToday = (dueAt: string | null, now: Date): boolean => dueAt !== null && new Date(dueAt).getTime() < endOfPragueDay(now).getTime()

/** „dnes v 14:05", bez data „zatím nic". */
export const whenOr = (iso: string | null, now: Date, empty = 'zatím nic'): string => (iso ? formatColdWhen(iso, now) : empty)

// ── Přehled ──────────────────────────────────────────────────────────────────

/** Cesta ohřátého člověka: každý krok z předchozího. */
export function warmFunnel(t: ColdTotals): FunnelStep[] {
  const steps = [
    { key: 'dialed', label: 'Volali jste', count: t.firms },
    { key: 'reached', label: 'Dovolali jste se', count: t.reachedFirms },
    { key: 'meeting', label: 'Domluvená schůzka', count: t.meetings },
    { key: 'held', label: 'Schůzka proběhla', count: t.held },
    { key: 'won', label: 'Klient', count: t.clients },
  ]
  return steps.map((s, i) => ({ ...s, ofPrevious: i === 0 ? null : ratio(s.count, steps[i - 1].count) }))
}

export type OutcomeCount = { outcome: WarmOutcome; label: string; count: Ratio }

/** Jak hovory dopadly: podíl každého výsledku ze všech vytočených. */
export function outcomeCounts(calls: { outcome: ColdOutcome }[]): OutcomeCount[] {
  return WARM_OUTCOMES.map((outcome) => ({
    outcome,
    label: warmOutcomeLabel(outcome),
    count: ratio(calls.filter((c) => c.outcome === outcome).length, calls.length),
  }))
}

export type AttemptStep = { label: string; count: number }

/** Na kolikátý warm hovor padla schůzka: 1., 2., 3., 4. a další. */
export function meetingAttempts(calls: { outcome: ColdOutcome; attempt: number }[]): AttemptStep[] {
  const steps: AttemptStep[] = [
    { label: '1. hovor', count: 0 },
    { label: '2. hovor', count: 0 },
    { label: '3. hovor', count: 0 },
    { label: '4. a další', count: 0 },
  ]
  for (const c of calls) if (c.outcome === 'meeting') steps[Math.min(Math.max(c.attempt, 1), 4) - 1].count++
  return steps
}

/** Základ srovnání se studenými hovory. */
export type ColdBaseline = { calls: number; reachedCalls: number; reachedFirms: number; meetings: number }

export type WarmVsColdRow = { label: string; warm: Ratio; cold: Ratio }

/**
 * Warm proti studeným hovorům za totéž období. Schůzka ze studeného hovoru je
 * jen ta domluvená přímo v něm (výsledek Schůzka), ne ta, ke které vedl až warm.
 */
export function warmVsCold(t: ColdTotals, cold: ColdBaseline): WarmVsColdRow[] {
  return [
    { label: 'Dovoláno', warm: t.reachRate, cold: ratio(cold.reachedCalls, cold.calls) },
    { label: 'Schůzka z dovolaných', warm: t.bookRate, cold: ratio(cold.meetings, cold.reachedFirms) },
  ]
}
