/**
 * Deník změn Reklam (R-206, plán oddíl 9). Aplikace v Metě nic nemění (D-R4),
 * takže změny pozná sama: synchronizace porovná nové nastavení kampaní, sad
 * a reklam s uloženým a rozdíl zapíše do deníku. Čisté funkce bez databáze.
 *
 * - Jedna položka = jeden záznam za synchronizaci, i když se změnilo víc věcí;
 *   `kind` je ta nejdůležitější, `before` a `after` nesou všechna změněná pole.
 * - První synchronizace účtu (zatím nic uloženého) se nezapisuje: to je
 *   načtení, ne změna.
 * - Když zmizí nebo přibude celá kampaň, její sady a reklamy se nezapisují
 *   zvlášť (jinak by jedna změna udělala tři řádky).
 * - Stav se bere z nastaveného `status`, ne z `effective_status`: ten se mění
 *   i sám (schválení, platba) a nebyla by to změna od člověka.
 */

import type { AdsLevel } from './model'

export type AdsChangeKind = 'status' | 'budget' | 'bid' | 'optimization' | 'targeting' | 'creative' | 'created' | 'removed' | 'other'

export const CHANGE_KIND_LABELS: Record<AdsChangeKind, string> = {
  status: 'Stav',
  budget: 'Rozpočet',
  bid: 'Strategie nabídek',
  optimization: 'Optimalizace',
  targeting: 'Publikum',
  creative: 'Reklama',
  created: 'Nová položka',
  removed: 'Smazáno',
  other: 'Jiná změna',
}

/** Pole, která se v deníku sledují, a druh změny, kterému patří. */
export const FIELD_KIND: Record<string, AdsChangeKind> = {
  status: 'status',
  daily_budget: 'budget',
  lifetime_budget: 'budget',
  bid_strategy: 'bid',
  objective: 'optimization',
  optimization_goal: 'optimization',
  targeting: 'targeting',
  creative: 'creative',
  stop_at: 'other',
}

/** Když se změní víc věcí naráz, záznam nese druh podle tohohle pořadí. */
const KIND_ORDER: AdsChangeKind[] = ['removed', 'created', 'status', 'budget', 'bid', 'optimization', 'targeting', 'creative', 'other']

/** Druhy, u kterých má smysl po 7 dnech porovnat čísla před a po. */
export const REVIEWABLE_KINDS: ReadonlySet<AdsChangeKind> = new Set(['status', 'budget', 'bid', 'optimization', 'targeting', 'creative', 'other'])

export const REVIEW_AFTER_DAYS = 7

/** Stav položky pro porovnání: uložený v databázi nebo nový ze zdroje. */
export interface JournalItem {
  level: AdsLevel
  externalId: string
  /** Nadřazená položka (`campaign:…` u sady, `adset:…` u reklamy). */
  parent: string | null
  hash: string | null
  removed: boolean
  fields: Record<string, unknown>
}

export interface JournalChange {
  level: AdsLevel
  externalId: string
  kind: AdsChangeKind
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

/** JSON s klíči seřazenými, aby `{a,b}` a `{b,a}` (jsonb klíče přeskládá) vyšly stejně. */
export function stableJson(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** Hodnota pole k porovnání: čísla z Postgresu chodí jako text („250.00"), čas jako Date. */
export function normalizeField(key: string, value: unknown): unknown {
  if (value === null || value === undefined || value === '') return null
  if (key === 'daily_budget' || key === 'lifetime_budget') {
    const n = Number(value)
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
  }
  if (key === 'stop_at') {
    const t = value instanceof Date ? value.getTime() : Date.parse(String(value))
    return Number.isFinite(t) ? new Date(t).toISOString() : null
  }
  return value
}

function fieldDiff(before: Record<string, unknown>, after: Record<string, unknown>): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {}
  const a: Record<string, unknown> = {}
  for (const key of Object.keys(FIELD_KIND)) {
    if (!(key in before) && !(key in after)) continue
    const old = normalizeField(key, before[key])
    const next = normalizeField(key, after[key])
    if (stableJson(old) !== stableJson(next)) {
      b[key] = old
      a[key] = next
    }
  }
  return { before: b, after: a }
}

const pickKind = (kinds: Iterable<AdsChangeKind>): AdsChangeKind => {
  const set = new Set(kinds)
  return KIND_ORDER.find((k) => set.has(k)) ?? 'other'
}

/**
 * Rozdíl mezi uloženým a novým stavem účtu. `previous` prázdné = první
 * synchronizace, deník zůstane prázdný.
 */
export function diffStructure(previous: readonly JournalItem[], next: readonly JournalItem[]): JournalChange[] {
  if (previous.length === 0) return []
  const key = (i: { level: AdsLevel; externalId: string }) => `${i.level}:${i.externalId}`
  const old = new Map(previous.map((i) => [key(i), i]))
  const now = new Map(next.map((i) => [key(i), i]))
  const out: JournalChange[] = []
  const appeared = new Set<string>()
  const vanished = new Set<string>()

  for (const item of next) {
    const k = key(item)
    const before = old.get(k)
    if (!before || before.removed) {
      appeared.add(k)
      continue
    }
    if (before.hash !== null && before.hash === item.hash) continue
    const diff = fieldDiff(before.fields, item.fields)
    const kinds = Object.keys(diff.after).map((f) => FIELD_KIND[f])
    if (kinds.length === 0) continue
    out.push({ level: item.level, externalId: item.externalId, kind: pickKind(kinds), before: diff.before, after: diff.after })
  }
  for (const item of previous) {
    if (!item.removed && !now.has(key(item))) vanished.add(key(item))
  }

  // Sada nebo reklama, jejíž rodič přibyl nebo zmizel ve stejné synchronizaci, se nezapisuje zvlášť.
  const parentOf = (k: string): string | null => (now.get(k) ?? old.get(k))?.parent ?? null
  const coveredBy = (k: string, set: Set<string>): boolean => {
    for (let p = parentOf(k); p; p = parentOf(p)) if (set.has(p)) return true
    return false
  }
  for (const k of appeared) {
    if (coveredBy(k, appeared)) continue
    const item = now.get(k)!
    const restored = old.get(k)?.removed === true
    out.push({ level: item.level, externalId: item.externalId, kind: 'created', before: null, after: restored ? { obnoveno: true } : null })
  }
  for (const k of vanished) {
    if (coveredBy(k, vanished)) continue
    const item = old.get(k)!
    out.push({ level: item.level, externalId: item.externalId, kind: 'removed', before: null, after: null })
  }

  const levelOrder: Record<AdsLevel, number> = { campaign: 0, adset: 1, ad: 2 }
  return out.sort((a, b) => levelOrder[a.level] - levelOrder[b.level] || a.externalId.localeCompare(b.externalId))
}

// ─── Deník v lidské řeči ─────────────────────────────────────────────────────

const STATUS_WORDS: Record<string, string> = { ACTIVE: 'běží', PAUSED: 'pozastaveno', ARCHIVED: 'archivováno', DELETED: 'smazáno' }

/** Jedna změna pole jako věta: „Rozpočet: 150 Kč → 250 Kč denně". */
export function describeField(key: string, before: unknown, after: unknown, money: (v: number) => string): string {
  const val = (v: unknown): string => {
    if (v === null || v === undefined) return '—'
    if (key === 'status') return STATUS_WORDS[String(v)] ?? String(v).toLowerCase()
    if (key === 'daily_budget' || key === 'lifetime_budget') return money(Number(v))
    if (key === 'stop_at') return new Date(String(v)).toLocaleDateString('cs-CZ')
    return String(v)
  }
  switch (key) {
    case 'status':
      return `Stav: ${val(before)} → ${val(after)}`
    case 'daily_budget':
      return `Denní rozpočet: ${val(before)} → ${val(after)}`
    case 'lifetime_budget':
      return `Celkový rozpočet: ${val(before)} → ${val(after)}`
    case 'bid_strategy':
      return 'Změněná strategie nabídek'
    case 'objective':
      return 'Změněný cíl kampaně'
    case 'optimization_goal':
      return 'Změněno, na co se sada optimalizuje'
    case 'targeting':
      return 'Změněné publikum'
    case 'creative':
      return 'Změněný text, obrázek nebo odkaz reklamy'
    case 'stop_at':
      return `Konec: ${val(before)} → ${val(after)}`
    default:
      return 'Jiná změna'
  }
}

/** Věty změny pro deník (bez názvu položky). */
export function describeChange(
  change: { kind: AdsChangeKind; before: Record<string, unknown> | null; after: Record<string, unknown> | null },
  money: (v: number) => string,
): string[] {
  if (change.kind === 'created') return [change.after?.obnoveno ? 'Znovu se objevilo v účtu' : 'Nově v účtu']
  if (change.kind === 'removed') return ['Zmizelo z účtu (smazáno nebo archivováno v Metě)']
  const after = change.after ?? {}
  if (typeof after.popis === 'string') return [after.popis]
  const before = change.before ?? {}
  const lines = Object.keys(after)
    .filter((k) => k in FIELD_KIND)
    .map((k) => describeField(k, before[k], after[k], money))
  return lines.length ? lines : [CHANGE_KIND_LABELS[change.kind]]
}
