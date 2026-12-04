import { addDays, formatClock, formatRelativeDay, pragueParts, pragueToUtc, pragueToday, weekdayOf } from '@/lib/ws/time'

/**
 * Stavy firmy a výsledky hovoru v cold callingu (R-179, plán oddíl 4).
 * Čisté funkce bez databáze, smí je číst server i prohlížeč.
 */

export const COLD_STATUSES = [
  'new',
  'no_answer',
  'callback',
  'warm',
  'meeting',
  'won',
  'not_interested',
  'bad_number',
  'do_not_call',
  'gave_up',
] as const
export type ColdStatus = (typeof COLD_STATUSES)[number]

export const COLD_STATUS_LABELS: Record<ColdStatus, string> = {
  new: 'Nová',
  no_answer: 'Nedovoláno',
  callback: 'Zavolat znovu',
  warm: 'Warm',
  meeting: 'Schůzka',
  won: 'Klient',
  not_interested: 'Nezájem',
  bad_number: 'Špatné číslo',
  do_not_call: 'Nevolat',
  gave_up: 'Vzdáno',
}

/** Stavy, které do fronty nepatří (plán oddíl 7). */
export const COLD_OUT_OF_QUEUE: readonly ColdStatus[] = ['warm', 'meeting', 'won', 'not_interested', 'bad_number', 'do_not_call', 'gave_up']

/**
 * Výsledky v pořadí tlačítek; číslo = klávesová zkratka. Schůzka je poslední,
 * aby dokud je skrytá (formulář schůzky dodá CC03, R-043) zkratky šly 1–6 bez díry.
 */
export const COLD_OUTCOMES = ['no_answer', 'callback', 'warm', 'not_interested', 'bad_number', 'do_not_call', 'meeting'] as const
export type ColdOutcome = (typeof COLD_OUTCOMES)[number]

export const COLD_OUTCOME_LABELS: Record<ColdOutcome, string> = {
  no_answer: 'Nezvedl',
  callback: 'Zavolat znovu',
  warm: 'Warm',
  not_interested: 'Nezájem',
  bad_number: 'Špatné číslo',
  do_not_call: 'Nevolat',
  meeting: 'Schůzka',
}

/** Výsledky, které se v CC02 ukazují. Schůzka přibude s formulářem schůzky v CC03. */
export const COLD_OUTCOMES_VISIBLE: readonly ColdOutcome[] = COLD_OUTCOMES.filter((o) => o !== 'meeting')

/** Po kolika Nezvedl za sebou nabídnout Vzdát. */
export const COLD_GIVE_UP_AFTER = 5

/** Nedovolanou firmu zkusit znovu za tolik pracovních dní, v 9:00. */
export const COLD_NO_ANSWER_WORKDAYS = 2
const NO_ANSWER_MINUTES = 9 * 60

/** Pražský den + `n` pracovních dní (bez sobot a nedělí; svátky neřešíme). */
export function addWorkdays(iso: string, n: number): string {
  let day = iso
  let left = n
  while (left > 0) {
    day = addDays(day, 1)
    // weekdayOf: pondělí = 1 … neděle = 7
    if (weekdayOf(day) <= 5) left--
  }
  return day
}

/** Kdy znovu volat nedovolané firmě: za dva pracovní dny v 9:00. */
export function noAnswerRetryAt(now: Date): Date {
  return pragueToUtc(addWorkdays(pragueToday(now), COLD_NO_ANSWER_WORKDAYS), NO_ANSWER_MINUTES)
}

/** Konec dnešního pražského dne: hranice „dnešní a zmeškané" ve frontě a v odznaku. */
export function endOfPragueDay(now: Date): Date {
  return pragueToUtc(addDays(pragueToday(now), 1), 0)
}

export type ColdTransition = { status: ColdStatus; nextCallAt: Date | null }

/**
 * Nový stav firmy po výsledku hovoru (plán oddíl 4, tabulka přechodů).
 * U Zavolat znovu je termín povinný; chybí-li, vrací `null`.
 */
export function coldTransition(outcome: ColdOutcome, now: Date, callbackAt: Date | null): ColdTransition | null {
  switch (outcome) {
    case 'no_answer':
      return { status: 'no_answer', nextCallAt: noAnswerRetryAt(now) }
    case 'callback':
      return callbackAt ? { status: 'callback', nextCallAt: callbackAt } : null
    case 'warm':
      return { status: 'warm', nextCallAt: null }
    case 'meeting':
      return { status: 'meeting', nextCallAt: null }
    case 'not_interested':
      return { status: 'not_interested', nextCallAt: null }
    case 'bad_number':
      return { status: 'bad_number', nextCallAt: null }
    case 'do_not_call':
      return { status: 'do_not_call', nextCallAt: null }
  }
}

/** Nabídnout Vzdát: firma po posledním hovoru nezvedla a pokusů je aspoň pět. */
export function suggestGiveUp(status: ColdStatus, attempts: number): boolean {
  return status === 'no_answer' && attempts >= COLD_GIVE_UP_AFTER
}

export const isColdStatus = (v: unknown): v is ColdStatus => typeof v === 'string' && (COLD_STATUSES as readonly string[]).includes(v)
export const isColdOutcome = (v: unknown): v is ColdOutcome => typeof v === 'string' && (COLD_OUTCOMES as readonly string[]).includes(v)

/** „dnes v 14:05", „zítra v 9:00", „pá 9. 10. v 9:00" (Europe/Prague). */
export function formatColdWhen(iso: string, now: Date): string {
  const d = new Date(iso)
  return `${formatRelativeDay(pragueParts(d).date, pragueToday(now))} v ${formatClock(d)}`
}

/** „45 s", „3 min". */
export function formatColdDuration(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`
}

/** Termíny „Zavolat znovu" k výběru jedním klikem. */
export function callbackPresets(now: Date): { key: string; label: string; at: Date }[] {
  const today = pragueToday(now)
  return [
    { key: 'hodina', label: 'Za hodinu', at: new Date(now.getTime() + 60 * 60_000) },
    { key: 'zitra', label: 'Zítra v 9:00', at: pragueToUtc(addDays(today, 1), 9 * 60) },
    { key: 'tyden', label: 'Za týden', at: pragueToUtc(addDays(today, 7), 9 * 60) },
  ]
}
