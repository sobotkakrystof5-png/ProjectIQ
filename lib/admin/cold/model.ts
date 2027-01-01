import { addDays, formatClock, formatRelativeDay, pragueParts, pragueToUtc, pragueToday, weekdayOf } from '@/lib/ws/time'

/**
 * Stavy firmy a výsledky hovoru v cold callingu (R-179, plán oddíl 4).
 * Čisté funkce bez databáze, smí je číst server i prohlížeč.
 */

export const COLD_STATUSES = [
  'new',
  'no_answer',
  'callback',
  'later',
  'warm',
  'meeting',
  'won',
  'not_interested',
  'no_point',
  'bad_number',
  'do_not_call',
  'gave_up',
] as const
export type ColdStatus = (typeof COLD_STATUSES)[number]

export const COLD_STATUS_LABELS: Record<ColdStatus, string> = {
  new: 'Nová',
  no_answer: 'Nedovoláno',
  callback: 'Zavolat v termínu',
  later: 'Zavolat jindy',
  warm: 'Warm',
  meeting: 'Schůzka',
  won: 'Klient',
  not_interested: 'Nezájem',
  no_point: 'Nemá cenu volat',
  bad_number: 'Špatné číslo',
  do_not_call: 'Nevolat',
  gave_up: 'Vzdáno',
}

/** Stavy, které do fronty nepatří (plán oddíl 7). Zavolat jindy bez termínu vrací do fronty Kryštof sám (R-187, R-192). */
export const COLD_OUT_OF_QUEUE: readonly ColdStatus[] = ['later', 'warm', 'meeting', 'won', 'not_interested', 'no_point', 'bad_number', 'do_not_call', 'gave_up']

/**
 * Všechny výsledky hovoru, které můžou být v historii. Špatné číslo tlačítko
 * nemá (R-187) a `later` (Odloženo) se od R-192 nezapisuje: Zavolat jindy je
 * `callback` s termínem nebo bez. Starší hovory je ale nesou.
 */
export const COLD_OUTCOMES = ['no_answer', 'callback', 'later', 'warm', 'not_interested', 'no_point', 'bad_number', 'do_not_call', 'meeting'] as const
export type ColdOutcome = (typeof COLD_OUTCOMES)[number]

/**
 * Tlačítka volacího režimu v pořadí; číslo = klávesová zkratka (R-187, R-192).
 * Nezvedl vrátí firmu do fronty za dva pracovní dny. Zavolat jindy a Warm call
 * se ptají na termín, Schůzka otevře rychlou schůzku v kartě, ostatní se
 * zapíšou hned. Již domluvená schůzka se zapíše jako Schůzka (počítá se do
 * domluvených), jen bez nového termínu a události v kalendáři.
 */
export const COLD_OUTCOME_BUTTONS = [
  'no_answer',
  'callback',
  'warm',
  'meeting',
  'not_interested',
  'no_point',
  'do_not_call',
  'meeting_existing',
] as const
export type ColdButtonOutcome = (typeof COLD_OUTCOME_BUTTONS)[number]

export const COLD_OUTCOME_LABELS: Record<ColdOutcome, string> = {
  no_answer: 'Nezvedl',
  callback: 'Zavolat jindy',
  later: 'Odloženo',
  warm: 'Warm call',
  not_interested: 'Nezájem',
  no_point: 'Nemá cenu volat',
  bad_number: 'Špatné číslo',
  do_not_call: 'Nevolat',
  meeting: 'Schůzka',
}

/** Popisek tlačítka ve volacím režimu. */
export const COLD_BUTTON_LABELS: Record<ColdButtonOutcome, string> = {
  no_answer: COLD_OUTCOME_LABELS.no_answer,
  callback: COLD_OUTCOME_LABELS.callback,
  warm: COLD_OUTCOME_LABELS.warm,
  meeting: COLD_OUTCOME_LABELS.meeting,
  not_interested: COLD_OUTCOME_LABELS.not_interested,
  no_point: COLD_OUTCOME_LABELS.no_point,
  do_not_call: COLD_OUTCOME_LABELS.do_not_call,
  meeting_existing: 'Již domluvená schůzka',
}

/** Druhý řádek na tlačítku výsledku. */
export const COLD_OUTCOME_HINTS: Partial<Record<ColdButtonOutcome, string>> = {
  no_answer: 'Znovu za 2 pracovní dny',
  callback: 'Vyberete kdy',
  warm: 'Do Warm Calls i Hovorů',
  meeting: 'Meet a pozvánka',
  no_point: 'Web je bez chyb',
  meeting_existing: 'Bez termínu v kalendáři',
}

/** Výsledek hovoru, který tlačítko zapíše (Již domluvená schůzka = Schůzka). */
export const coldButtonOutcome = (b: ColdButtonOutcome): ColdOutcome => (b === 'meeting_existing' ? 'meeting' : b)

/** Výsledky, které se zapíšou bez formuláře schůzky (CC03). */
export const COLD_OUTCOMES_DIRECT: readonly ColdOutcome[] = COLD_OUTCOMES.filter((o) => o !== 'meeting')

/** Výsledky k výběru při opravě minulého hovoru: bez Schůzky a bez starého Odloženo. */
export const COLD_OUTCOMES_FIXABLE: readonly ColdOutcome[] = COLD_OUTCOMES.filter((o) => o !== 'meeting' && o !== 'later')

/** Jak dopadla domluvená schůzka (karta Proběhla?, plán oddíl 4). */
export const COLD_MEETING_OUTCOMES = ['held', 'no_show', 'cancelled'] as const
export type ColdMeetingOutcome = (typeof COLD_MEETING_OUTCOMES)[number]
export const COLD_MEETING_OUTCOME_LABELS: Record<ColdMeetingOutcome, string> = {
  held: 'Proběhla',
  no_show: 'Nepřišel',
  cancelled: 'Zrušena',
}
export const isColdMeetingOutcome = (v: unknown): v is ColdMeetingOutcome =>
  typeof v === 'string' && (COLD_MEETING_OUTCOMES as readonly string[]).includes(v)

/**
 * Ruční stav firmy (panel firmy). Jen stavy bez vazby do Hovorů, Kontaktů
 * a kalendáře: Warm a Schůzka jdou přes výsledek hovoru, ať vznikne kontakt
 * a řádek v Hovorech. Nevolat jde od R-192 zrušit (panel se nejdřív zeptá).
 */
export const COLD_MANUAL_FROM: readonly ColdStatus[] = [
  'new',
  'no_answer',
  'callback',
  'later',
  'not_interested',
  'no_point',
  'bad_number',
  'do_not_call',
  'gave_up',
]
export const COLD_MANUAL_TO = ['new', 'no_answer', 'callback', 'later', 'not_interested', 'no_point', 'do_not_call', 'gave_up'] as const
export type ColdManualStatus = (typeof COLD_MANUAL_TO)[number]
export const COLD_MANUAL_LABELS: Record<ColdManualStatus, string> = {
  new: 'Zpátky do fronty',
  no_answer: 'Nezvedl',
  callback: 'Zavolat v termínu',
  later: 'Zavolat jindy',
  not_interested: 'Nezájem',
  no_point: 'Nemá cenu volat',
  do_not_call: 'Nevolat',
  gave_up: 'Vzdáno',
}
export const canSetColdStatus = (status: ColdStatus): boolean => COLD_MANUAL_FROM.includes(status)

/**
 * Ruční stav zapsaný jako hovor (R-192): když jste volali mimo volací režim,
 * třeba z mobilu, panel zapíše hovor s tímhle výsledkem a počítá se do čísel.
 * Zpátky do fronty a Vzdáno hovor nejsou.
 */
export const COLD_MANUAL_AS_CALL: Partial<Record<ColdManualStatus, ColdOutcome>> = {
  no_answer: 'no_answer',
  callback: 'callback',
  later: 'callback',
  not_interested: 'not_interested',
  no_point: 'no_point',
  do_not_call: 'do_not_call',
}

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
 * Zavolat jindy bez termínu čeká mimo frontu, s termínem se vrátí samo (R-192).
 */
export function coldTransition(outcome: ColdOutcome, now: Date, callbackAt: Date | null): ColdTransition {
  switch (outcome) {
    case 'no_answer':
      return { status: 'no_answer', nextCallAt: noAnswerRetryAt(now) }
    // Zavolat jindy (R-192): s termínem se firma vrátí do fronty sama, bez něj čeká v Zavolat jindy.
    case 'callback':
      return callbackAt ? { status: 'callback', nextCallAt: callbackAt } : { status: 'later', nextCallAt: null }
    case 'later':
      return { status: 'later', nextCallAt: null }
    case 'no_point':
      return { status: 'no_point', nextCallAt: null }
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

/** Stavy, které firma dostane hned po hovoru s tímhle výsledkem (oprava výsledku pozná, že stav je pořád z něj). */
export function statusesAfter(outcome: ColdOutcome): readonly ColdStatus[] {
  switch (outcome) {
    case 'callback':
      return ['callback', 'later']
    default:
      return [outcome]
  }
}

/**
 * Stav firmy po opravě výsledku jejího posledního hovoru (R-192). Warm a Schůzka
 * stav nemění (patří k nim Hovory a kalendář); Zavolat jindy bez termínu čeká
 * v Zavolat jindy, Nezvedl se vrátí za dva pracovní dny od toho hovoru.
 */
export function correctionTransition(outcome: ColdOutcome, calledAt: Date): ColdTransition | null {
  if (outcome === 'warm' || outcome === 'meeting') return null
  return coldTransition(outcome, calledAt, null)
}

/** Nabídnout Vzdát: firma po posledním hovoru nezvedla a pokusů je aspoň pět. */
export function suggestGiveUp(status: ColdStatus, attempts: number): boolean {
  return status === 'no_answer' && attempts >= COLD_GIVE_UP_AFTER
}

export const isColdStatus = (v: unknown): v is ColdStatus => typeof v === 'string' && (COLD_STATUSES as readonly string[]).includes(v)
export const isColdOutcome = (v: unknown): v is ColdOutcome => typeof v === 'string' && (COLD_OUTCOMES as readonly string[]).includes(v)

/** „ranní", „dopolední", „polední", „odpolední", „večerní" podle pražské hodiny a minuty. */
export function dayPeriodAdjective(minutes: number): string {
  if (minutes < 9 * 60) return 'ranní'
  if (minutes < 11 * 60 + 30) return 'dopolední'
  if (minutes < 13 * 60) return 'polední'
  if (minutes < 18 * 60) return 'odpolední'
  return 'večerní'
}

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

/**
 * Poznámka ke kontaktu v Hovorech z hovorů cold callingu (nejstarší první):
 * „Z cold callingu:" a řádek na hovor „4. 12. Nezvedl", s poznámkou za pomlčkou.
 */
export function coldCallsNote(calls: { calledAt: string; outcome: ColdOutcome; note: string | null }[], leadNote: string | null): string {
  const lines = [...calls]
    .sort((a, b) => a.calledAt.localeCompare(b.calledAt))
    .map((c) => {
      const [, m, d] = pragueParts(new Date(c.calledAt)).date.split('-').map(Number)
      const text = `${d}. ${m}. ${COLD_OUTCOME_LABELS[c.outcome]}`
      return c.note ? `${text}: ${c.note}` : text
    })
  return ['Z cold callingu:', ...lines, ...(leadNote ? ['', leadNote] : [])].join('\n').slice(0, 4000)
}
