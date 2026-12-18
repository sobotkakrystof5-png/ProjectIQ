import { adminOnTurn, type WorkItemSide, type WorkItemStatus } from './model'
import { effectiveRate, pragueDay } from './time'

/**
 * Práce › Proces (KP20, R-162): rozdělení položek na tabuli, jak dlouho
 * položka čeká, týdny výkazu a hodinové sazby. Čisté výpočty bez databáze,
 * sdílí je stránka i testy.
 */

export interface BoardEntry {
  id: string
  projectId: string
  projectName: string
  clientId: string
  clientName: string
  body: string
  status: WorkItemStatus
  proposedBy: WorkItemSide
  confirmedAt: string | null
  /** Poslední změna stavu = od kdy je položka tam, kde je. */
  updatedAt: string
  minutes: number
}

export type BoardColumnKey = 'accepted' | 'in_progress' | 'with_client' | 'done'

/** Kolik dní zpátky ukazuje sloupec Hotovo (stejně jako dotaz v lib/admin/work-time.ts). */
export const DONE_DAYS = 14

export const BOARD_COLUMNS: { key: BoardColumnKey; title: string; hint: string }[] = [
  { key: 'accepted', title: 'Přijato', hint: 'domluvené, ještě nezačaté' },
  { key: 'in_progress', title: 'Pracuji na tom', hint: 'rozpracované' },
  { key: 'with_client', title: 'U klienta', hint: 'čeká na potvrzení nebo kontrolu' },
  { key: 'done', title: 'Hotovo', hint: `klient potvrdil, posledních ${DONE_DAYS} dní` },
]

export function columnOf(item: Pick<BoardEntry, 'status' | 'proposedBy'>): BoardColumnKey | 'on_me' | null {
  if (adminOnTurn(item)) return 'on_me'
  switch (item.status) {
    case 'accepted':
      return 'accepted'
    case 'in_progress':
      return 'in_progress'
    case 'pending':
    case 'review':
      return 'with_client'
    case 'done':
      return 'done'
    default:
      return null
  }
}

const byOldest = (a: BoardEntry, b: BoardEntry) => a.updatedAt.localeCompare(b.updatedAt)
const byNewest = (a: BoardEntry, b: BoardEntry) => b.updatedAt.localeCompare(a.updatedAt)

/**
 * „Čeká na vás" (požadavky klientů k přijetí) a čtyři sloupce. Co čeká
 * nejdéle, je nahoře; Hotovo od nejnovějšího.
 */
export function splitBoard(items: BoardEntry[]): { onMe: BoardEntry[]; columns: Record<BoardColumnKey, BoardEntry[]> } {
  const onMe: BoardEntry[] = []
  const columns: Record<BoardColumnKey, BoardEntry[]> = { accepted: [], in_progress: [], with_client: [], done: [] }
  for (const item of items) {
    const col = columnOf(item)
    if (col === 'on_me') onMe.push(item)
    else if (col) columns[col].push(item)
  }
  onMe.sort(byOldest)
  columns.accepted.sort(byOldest)
  columns.in_progress.sort(byOldest)
  columns.with_client.sort(byOldest)
  columns.done.sort(byNewest)
  return { onMe, columns }
}

/** Klienti na tabuli pro filtr, podle jména. */
export function boardClients(items: Pick<BoardEntry, 'clientId' | 'clientName'>[]): { id: string; name: string }[] {
  const map = new Map<string, string>()
  for (const i of items) if (!map.has(i.clientId)) map.set(i.clientId, i.clientName)
  return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'cs'))
}

const dayNumber = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** Kolik pražských dní uplynulo od okamžiku (dnes = 0). */
export function daysSince(iso: string, now: Date = new Date()): number {
  return Math.max(0, dayNumber(pragueDay(now)) - dayNumber(pragueDay(new Date(iso))))
}

/** „dnes", „včera", „před 3 dny". */
export function agoLabel(days: number): string {
  if (days <= 0) return 'dnes'
  if (days === 1) return 'včera'
  return `před ${days} dny`
}

/** „od dneška", „od včera", „3 dny", „5 dní" — do věty „Čeká na vás …". */
export function waitLabel(days: number): string {
  if (days <= 0) return 'od dneška'
  if (days === 1) return 'od včera'
  return `${days} ${days < 5 ? 'dny' : 'dní'}`
}

/** Od kolika dní čekání na Kryštofa se doba zvýrazní. */
export const LONG_WAIT_DAYS = 3

/** Pondělí pražského týdne „YYYY-MM-DD". */
export function weekStart(now: Date = new Date()): string {
  const day = pragueDay(now)
  const n = dayNumber(day)
  const weekday = (new Date(n * 86_400_000).getUTCDay() + 6) % 7
  return new Date((n - weekday) * 86_400_000).toISOString().slice(0, 10)
}

export interface WeekTotal {
  /** Pondělí týdne „YYYY-MM-DD". */
  week: string
  minutes: number
}

/** Posledních `count` týdnů od nejstaršího, chybějící doplněné nulou. */
export function fillWeeks(rows: WeekTotal[], now: Date = new Date(), count = 12): WeekTotal[] {
  const byWeek = new Map(rows.map((r) => [r.week, r.minutes]))
  const last = dayNumber(weekStart(now))
  const out: WeekTotal[] = []
  for (let i = count - 1; i >= 0; i--) {
    const week = new Date((last - i * 7) * 86_400_000).toISOString().slice(0, 10)
    out.push({ week, minutes: byWeek.get(week) ?? 0 })
  }
  return out
}

/** „8. 12." z pondělí týdne. */
export function weekLabel(week: string): string {
  const [, m, d] = week.split('-').map(Number)
  return `${d}. ${m}.`
}

/** „8. 12. – 14. 12." */
export function weekRange(week: string): string {
  const end = new Date((dayNumber(week) + 6) * 86_400_000).toISOString().slice(0, 10)
  return `${weekLabel(week)} – ${weekLabel(end)}`
}

/** Pražský měsíc „YYYY-MM" a ten předchozí. */
export function monthKeys(now: Date = new Date()): { current: string; previous: string } {
  const [y, m] = pragueDay(now).split('-').map(Number)
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
  return { current: `${y}-${String(m).padStart(2, '0')}`, previous: prev }
}

export interface RatedProject {
  projectId: string
  projectName: string
  price: number | null
  minutes: number
}

/**
 * Průměrná hodinová sazba přes zakázky s cenou a aspoň 15 minutami práce:
 * součet cen / součet hodin (velká zakázka váží víc než malá).
 */
export function overallRate(projects: RatedProject[]): number | null {
  let price = 0
  let minutes = 0
  for (const p of projects) {
    if (effectiveRate(p.price, p.minutes) === null) continue
    price += p.price ?? 0
    minutes += p.minutes
  }
  return effectiveRate(price, minutes)
}

/** Zakázka, kde hodina vychází nejlíp a nejhůř. Jen když je s čím srovnávat (aspoň dvě). */
export function rateExtremes<T extends RatedProject>(projects: T[]): { best: T & { rate: number }; worst: T & { rate: number } } | null {
  const rated = projects
    .map((p) => ({ ...p, rate: effectiveRate(p.price, p.minutes) }))
    .filter((p): p is T & { rate: number } => p.rate !== null)
    .sort((a, b) => b.rate - a.rate)
  if (rated.length < 2) return null
  return { best: rated[0], worst: rated[rated.length - 1] }
}
