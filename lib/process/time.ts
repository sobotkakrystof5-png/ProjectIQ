/**
 * Záznam práce a výkaz času (KP20, R-162, D-K23) — čisté výpočty a popisky.
 * Délky ukazuje jen admin; klient vidí z práce jen větu a den (portal.work_notes).
 */

export type WorkTimeSource = 'timer' | 'manual' | 'claude_code'

export interface WorkTimeEntry {
  id: string
  projectId: string
  workItemId: string | null
  source: WorkTimeSource
  startedAt: string | null
  endedAt: string | null
  /** null = běžící stopky, nebo hlášení bez času od–do. */
  minutes: number | null
  day: string
  note: string | null
  createdAt: string
}

/** Běžící stopky (nejvýš jedny v celé databázi). */
export interface RunningTimer {
  id: string
  projectId: string
  projectName: string
  workItemId: string | null
  itemBody: string | null
  startedAt: string
}

/** Po kolika hodinách se zvonek zeptá, jestli stopky ještě běží. */
export const TIMER_REMIND_HOURS = 4
/** Nejdelší záznam (databáze má stejný strop). */
export const MAX_MINUTES = 1440

export const SOURCE_LABEL: Record<WorkTimeSource, string> = {
  timer: 'stopky',
  manual: 'ručně',
  claude_code: 'Claude Code',
}

/** „1 h 25 min", „45 min", „0 min". */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  const h = Math.floor(m / 60)
  const rest = m % 60
  if (h === 0) return `${rest} min`
  if (rest === 0) return `${h} h`
  return `${h} h ${rest} min`
}

/** Hodiny na jedno desetinné místo s čárkou: „12,5 h". */
export function formatHours(minutes: number): string {
  const h = Math.round((minutes / 60) * 10) / 10
  return `${h.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} h`
}

/** Kolik minut stopky běží (zaokrouhleno dolů, nejvýš strop). */
export function elapsedMinutes(startedAt: string, now: Date = new Date()): number {
  const ms = now.getTime() - new Date(startedAt).getTime()
  return Math.min(MAX_MINUTES, Math.max(0, Math.floor(ms / 60_000)))
}

/** „1:05:09" pro běžící stopky. */
export function formatClock(startedAt: string, now: Date = new Date()): string {
  const s = Math.max(0, Math.floor((now.getTime() - new Date(startedAt).getTime()) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${h}:${pad(m)}:${pad(sec)}`
}

/** Délku z formuláře („1:30", „90", „1,5 h", „1 h 30 min") převede na minuty, jinak null. */
export function parseDuration(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!s) return null
  let m: RegExpMatchArray | null
  if ((m = s.match(/^(\d{1,2}):([0-5]\d)$/))) return check(Number(m[1]) * 60 + Number(m[2]))
  if ((m = s.match(/^(\d{1,4})( ?min)?$/))) return check(Number(m[1]))
  if ((m = s.match(/^(\d{1,2})(?:[,.](\d{1,2}))? ?h(?:od(?:in[ay]?)?)?$/))) {
    return check(Math.round((Number(m[1]) + (m[2] ? Number(`0.${m[2]}`) : 0)) * 60))
  }
  if ((m = s.match(/^(\d{1,2}) ?h(?:od(?:in[ay]?)?)? (\d{1,2}) ?min$/))) return check(Number(m[1]) * 60 + Number(m[2]))
  return null
}

function check(n: number): number | null {
  return Number.isFinite(n) && n > 0 && n <= MAX_MINUTES ? n : null
}

/** Součet minut; záznamy bez délky se nepočítají. */
export function sumMinutes(entries: Pick<WorkTimeEntry, 'minutes'>[]): number {
  return entries.reduce((acc, e) => acc + (e.minutes ?? 0), 0)
}

/**
 * Efektivní hodinová sazba zakázky = cena / odpracované hodiny (jen pro
 * Kryštofa). Bez ceny nebo pod 15 minut práce nedává smysl → null.
 */
export function effectiveRate(price: number | null, minutes: number): number | null {
  if (!price || price <= 0 || minutes < 15) return null
  return Math.round(price / (minutes / 60))
}

/** „1 250 Kč/h". */
export function formatRate(rate: number): string {
  return `${rate.toLocaleString('cs-CZ')} Kč/h`
}

const MONTH = new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** „listopad 2026" z „2026-11". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return MONTH.format(new Date(Date.UTC(y, m - 1, 1)))
}

/** Den „2026-11-28" → „28. 11.". */
export function dayLabel(day: string): string {
  const [, m, d] = day.split('-').map(Number)
  return `${d}. ${m}.`
}

/** Pražský den „YYYY-MM-DD" z okamžiku. */
export function pragueDay(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

/** Zapomenuté stopky? */
export function isForgotten(startedAt: string, now: Date = new Date()): boolean {
  return now.getTime() - new Date(startedAt).getTime() >= TIMER_REMIND_HOURS * 3_600_000
}

/** Přeloží chybu z databáze (migrace 151) na větu. */
export function workTimeError(code: string | undefined, message: string | undefined): string {
  if (code === '23505') return 'Už běží jiné stopky. Nejdřív je zastavte.'
  if (code === 'P0001' && message?.includes('work_item_mismatch')) return 'Položka nepatří k téhle zakázce.'
  if (code === '23514') return 'Zkontrolujte prosím délku a větu, co se udělalo.'
  if (code === 'P0002') return 'Záznam jsme nenašli.'
  return 'Nepodařilo se to uložit. Zkuste to prosím znovu.'
}
