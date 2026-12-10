/**
 * Efektivita — deník a úkolníček (R-189). Čisté typy, limity a výpočty,
 * bez databáze: smí je importovat prohlížeč i server.
 */

export const DIARY_STATUSES = ['open', 'done', 'dropped', 'moved'] as const
export type DiaryStatus = (typeof DIARY_STATUSES)[number]

export const DIARY_SOURCES = ['typed', 'photo', 'voice', 'assistant'] as const
export type DiarySource = (typeof DIARY_SOURCES)[number]

export const DIARY_LINK_KINDS = ['contact', 'project', 'lead', 'event'] as const
export type DiaryLinkKind = (typeof DIARY_LINK_KINDS)[number]
export type DiaryLinkState = 'suggested' | 'confirmed'

export const DIARY_TEXT_MAX = 500
export const DIARY_NOTES_MAX = 5000
export const DIARY_RATING_TEXT_MAX = 1000
/** Víc priorit na den nemá smysl, papírový deník jich má 1–3. */
export const DIARY_PRIORITY_MAX = 3
/** Na den nejvýš tolik úkolů (proti omylu, ne proti člověku). */
export const DIARY_ITEMS_PER_DAY_MAX = 80
/** Od tolika přesunů dostane úkol značku a výzvu „udělat, naplánovat, nebo zahodit". */
export const DIARY_MOVED_WARN = 3
/** Od této minuty dne (17:00) stránka otevře plánování zítřka. */
export const DIARY_EVENING_FROM = 17 * 60

export type DiaryLink = {
  kind: DiaryLinkKind
  id: string
  label: string
  state: DiaryLinkState
}

export type DiaryItem = {
  id: string
  day: string
  text: string
  isPriority: boolean
  position: number
  status: DiaryStatus
  doneAt: string | null
  movedCount: number
  movedFrom: string | null
  source: DiarySource
  scanId: string | null
  uncertain: boolean
  link: DiaryLink | null
}

export type DiaryDay = {
  day: string
  notes: string | null
  rating: number | null
  ratingGood: string | null
  ratingBad: string | null
  plannedAt: string | null
}

export const emptyDiaryDay = (day: string): DiaryDay => ({
  day,
  notes: null,
  rating: null,
  ratingGood: null,
  ratingBad: null,
  plannedAt: null,
})

export const isDiaryStatus = (v: unknown): v is DiaryStatus => DIARY_STATUSES.includes(v as DiaryStatus)
export const isDiarySource = (v: unknown): v is DiarySource => DIARY_SOURCES.includes(v as DiarySource)
export const isDiaryLinkKind = (v: unknown): v is DiaryLinkKind => DIARY_LINK_KINDS.includes(v as DiaryLinkKind)

export type DiaryView = 'dnes' | 'zitra'
export const DIARY_VIEWS: readonly DiaryView[] = ['dnes', 'zitra']

/** Výchozí pohled: přes den Dnes, od 17:00 plánování zítřka. */
export function defaultDiaryView(minutesOfDay: number): DiaryView {
  return minutesOfDay >= DIARY_EVENING_FROM ? 'zitra' : 'dnes'
}

export function parseDiaryView(raw: string | undefined, minutesOfDay: number): DiaryView {
  return raw === 'dnes' || raw === 'zitra' ? raw : defaultDiaryView(minutesOfDay)
}

/** Úkoly v pořadí: priority nahoře, pak podle pozice, pak podle vzniku (id jako poslední pojistka). */
export function sortDiaryItems<T extends Pick<DiaryItem, 'isPriority' | 'position' | 'id'>>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) => Number(b.isPriority) - Number(a.isPriority) || a.position - b.position || a.id.localeCompare(b.id),
  )
}

export type DiaryCompletion = {
  /** Kolik úkolů dne platí (bez zahozených). Přesunuté se počítají jako nesplněné. */
  planned: number
  done: number
  /** 0–100, `null` bez úkolů. */
  pct: number | null
  prioritiesPlanned: number
  prioritiesDone: number
}

export function diaryCompletion(items: readonly Pick<DiaryItem, 'status' | 'isPriority'>[]): DiaryCompletion {
  const counted = items.filter((i) => i.status !== 'dropped')
  const done = counted.filter((i) => i.status === 'done').length
  const priorities = counted.filter((i) => i.isPriority)
  return {
    planned: counted.length,
    done,
    pct: counted.length === 0 ? null : Math.round((done / counted.length) * 100),
    prioritiesPlanned: priorities.length,
    prioritiesDone: priorities.filter((i) => i.status === 'done').length,
  }
}

/** Nesplněné úkoly dne, které jde večer přesunout na zítřek. */
export const openDiaryItems = <T extends Pick<DiaryItem, 'status'>>(items: readonly T[]): T[] =>
  items.filter((i) => i.status === 'open')

/** Text úkolu pro porovnání (dedup přepisu proti nesplněným): malá písmena, bez diakritiky a interpunkce. */
export function diaryTextKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Vyčištěný text úkolu: jeden řádek, bez odrážky na začátku, nejvýš DIARY_TEXT_MAX znaků. */
export function cleanDiaryText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^\s*(?:(?:[-–—•*·▪□☐☑✓✔]|\[\s?[xX ]?\s?\]|\d{1,2}[.)])\s*)+/u, '')
    .trim()
    .slice(0, DIARY_TEXT_MAX)
}

/** Víc řádků najednou (vložený seznam nebo diktát) → úkoly; prázdné řádky pryč. */
export function splitDiaryLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map(cleanDiaryText)
    .filter((t) => t.length > 0)
}

export const DIARY_STATUS_LABELS: Record<DiaryStatus, string> = {
  open: 'Čeká',
  done: 'Hotovo',
  dropped: 'Zahozeno',
  moved: 'Přesunuto',
}

export const DIARY_RATING_LABELS: Record<number, string> = {
  1: 'Špatný den',
  2: 'Nic moc',
  3: 'Normální',
  4: 'Dobrý den',
  5: 'Výborný den',
}
