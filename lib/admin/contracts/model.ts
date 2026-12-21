import { z } from 'zod'

/**
 * Smlouvy (R-205) — čisté typy a funkce bez databáze a bez Reactu, aby šly
 * testovat a používat v prohlížeči (živý náhled v editoru) i na serveru (PDF,
 * export, podpis).
 *
 * Smlouva = kolonky (hodnoty) + články (nadpis a text s `{{kolonka}}`). Co
 * v kolonce chybí, se v textu ukáže jako `[DOPLNIT]` a podepsat to nejde.
 */

// ---------------------------------------------------------------- Druhy a stavy

export const CONTRACT_KINDS = ['dilo', 'sprava', 'nda', 'vlastni', 'ostatni'] as const
export type ContractKind = (typeof CONTRACT_KINDS)[number]

/** Druhy, které jde vygenerovat ze šablony. `ostatni` jen nahrané smlouvy (D-SM9). */
export const TEMPLATE_KINDS = ['dilo', 'sprava', 'nda', 'vlastni'] as const
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]

export const KIND_LABELS: Record<ContractKind, string> = {
  dilo: 'Smlouva o dílo',
  sprava: 'Správa webu',
  nda: 'Mlčenlivost (NDA)',
  vlastni: 'Vlastní smlouva',
  ostatni: 'Jiná smlouva',
}

export const CONTRACT_STATUSES = ['draft', 'signed', 'active', 'ended', 'terminated', 'replaced'] as const
export type ContractStatus = (typeof CONTRACT_STATUSES)[number]

export const STATUS_LABELS: Record<ContractStatus, string> = {
  draft: 'Koncept',
  signed: 'Podepsaná',
  active: 'Platná',
  ended: 'Skončila',
  terminated: 'Vypovězená',
  replaced: 'Nahrazená',
}

export const isContractKind = (v: unknown): v is ContractKind => typeof v === 'string' && (CONTRACT_KINDS as readonly string[]).includes(v)
export const isTemplateKind = (v: unknown): v is TemplateKind => typeof v === 'string' && (TEMPLATE_KINDS as readonly string[]).includes(v)
export const isContractStatus = (v: unknown): v is ContractStatus =>
  typeof v === 'string' && (CONTRACT_STATUSES as readonly string[]).includes(v)

/** Platná, nebo podepsaná a ještě nezačala — tyhle se počítají jako „platné“. */
export const LIVE_STATUSES: readonly ContractStatus[] = ['signed', 'active']
export const DEAD_STATUSES: readonly ContractStatus[] = ['ended', 'terminated', 'replaced']

// ---------------------------------------------------------------- Články a kolonky

export const PLACEHOLDER = '[DOPLNIT]'

export const ARTICLES_MAX = 60
export const ARTICLE_TITLE_MAX = 200
export const ARTICLE_BODY_MAX = 8000
export const FIELD_VALUE_MAX = 4000
export const FIELDS_MAX = 80

export type ContractArticle = {
  /** Stabilní klíč článku (`predmet`, `cena`…). U nového článku náhodný. */
  key: string
  title: string
  body: string
}

export const FIELD_TYPES = ['text', 'longtext', 'date', 'money', 'number', 'percent'] as const
export type FieldType = (typeof FIELD_TYPES)[number]

/**
 * Odkud se kolonka předvyplní. `rules` = z Pravidel (doplní AI, SM03),
 * `manual` = napíše Kryštof. Ostatní předvyplní server z dat (bez AI).
 */
export const FIELD_SOURCES = [
  'manual',
  'rules',
  'our.name',
  'our.ico',
  'our.dic',
  'our.address',
  'our.registry',
  'our.email',
  'party.name',
  'party.ico',
  'party.dic',
  'party.address',
  'party.representative',
  'party.email',
  'project.subject',
  'project.scope',
  'project.deadline',
  'project.phases',
  'project.price',
  'project.url',
  'our.vat',
  'offer.price',
  'offer.scope',
  'offer.deposit',
  'offer.management',
] as const
export type FieldSource = (typeof FIELD_SOURCES)[number]

export type ContractFieldDef = {
  key: string
  label: string
  type: FieldType
  required: boolean
  source: FieldSource
  /** Krátká nápověda pod kolonkou. */
  hint?: string
  /** Smí zůstat prázdná: v textu se pak nevypíše nic (ne `[DOPLNIT]`). */
  optional?: boolean
}

export type FieldValues = Record<string, string>

const KEY_RE = /^[a-z][a-z0-9_]{0,59}$/
export const isFieldKey = (v: string) => KEY_RE.test(v)

const FIELD_RE = /\{\{\s*([a-z][a-z0-9_]{0,59})\s*\}\}/g

/** Klíče kolonek použité v textu, v pořadí výskytu, bez opakování. */
export function fieldKeysIn(text: string): string[] {
  const seen = new Set<string>()
  for (const m of text.matchAll(FIELD_RE)) seen.add(m[1])
  return [...seen]
}

/** Hodnota kolonky pro tisk: částka s mezerami, datum „1. 2. 2027“, prázdná = [DOPLNIT]. */
export function formatFieldValue(def: Pick<ContractFieldDef, 'type' | 'optional'> | undefined, raw: string | undefined): string {
  const value = (raw ?? '').trim()
  if (!value) return def?.optional ? '' : PLACEHOLDER
  switch (def?.type) {
    case 'money': {
      const n = Number(value.replace(/\s/g, '').replace(',', '.'))
      return Number.isFinite(n) ? `${n.toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} Kč` : value
    }
    case 'date':
      return formatCzDate(value)
    case 'percent': {
      const n = Number(value.replace(',', '.').replace('%', '').trim())
      return Number.isFinite(n) ? `${n.toLocaleString('cs-CZ')} %` : value
    }
    default:
      return value
  }
}

/** „2027-02-01“ → „1. 2. 2027“; jiný text nechá. */
export function formatCzDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!m) return value
  return `${Number(m[3])}. ${Number(m[2])}. ${m[1]}`
}

/** Text článku s dosazenými kolonkami. Neznámá nebo prázdná kolonka = [DOPLNIT]. */
export function fillText(text: string, values: FieldValues, defs: readonly ContractFieldDef[] = []): string {
  const byKey = new Map(defs.map((d) => [d.key, d]))
  return text
    .replace(FIELD_RE, (_, key: string) => formatFieldValue(byKey.get(key), values[key]))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export type FilledArticle = { key: string; number: number; title: string; body: string }

/** Články s čísly a dosazenými hodnotami — jeden zdroj pro náhled, PDF i všechny exporty. */
export function fillArticles(
  articles: readonly ContractArticle[],
  values: FieldValues,
  defs: readonly ContractFieldDef[] = [],
): FilledArticle[] {
  return articles.map((a, i) => ({
    key: a.key,
    number: i + 1,
    title: fillText(a.title, values, defs),
    body: fillText(a.body, values, defs),
  }))
}

export type Completeness = {
  /** Povinné kolonky bez hodnoty (popisky). */
  missingFields: string[]
  /** Počet míst `[DOPLNIT]` v hotovém textu (prázdné kolonky i ručně napsané). */
  placeholders: number
  /** Články, ve kterých `[DOPLNIT]` zůstalo (čísla). */
  articlesWithGaps: number[]
  ready: boolean
}

/** Smí se smlouva podepsat? Ne, dokud chybí povinná kolonka nebo zůstalo `[DOPLNIT]` (plán oddíl 5). */
export function completeness(
  articles: readonly ContractArticle[],
  values: FieldValues,
  defs: readonly ContractFieldDef[],
): Completeness {
  const missingFields = defs
    .filter((d) => d.required && !(values[d.key] ?? '').trim())
    .map((d) => d.label)
  const filled = fillArticles(articles, values, defs)
  let placeholders = 0
  const articlesWithGaps: number[] = []
  for (const a of filled) {
    const count = countPlaceholders(a.title) + countPlaceholders(a.body)
    if (count > 0) {
      placeholders += count
      articlesWithGaps.push(a.number)
    }
  }
  return {
    missingFields,
    placeholders,
    articlesWithGaps,
    ready: missingFields.length === 0 && placeholders === 0 && articles.length > 0,
  }
}

export function countPlaceholders(text: string): number {
  return text.split(PLACEHOLDER).length - 1
}

// ---------------------------------------------------------------- Úklid vstupu

const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/** Text článku: bez řídicích znaků, Windows konce řádků na \n, bez prázdných řádků na krajích. */
export function cleanBody(text: string, max = ARTICLE_BODY_MAX): string {
  return text.replace(/\r\n?/g, '\n').replace(CONTROL_RE, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)
}

export function cleanLine(text: string, max: number): string {
  return text.replace(CONTROL_RE, '').replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Klíč článku z nadpisu: „Cena a platební podmínky“ → `cena_a_platebni_podminky`. */
export function articleKeyFrom(title: string, taken: Iterable<string> = []): string {
  const base =
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^[^a-z]+/, '')
      .slice(0, 40) || 'clanek'
  const used = new Set(taken)
  if (!used.has(base)) return base
  for (let i = 2; i < 1000; i++) if (!used.has(`${base}_${i}`)) return `${base}_${i}`
  return `${base}_${Date.now()}`
}

export const articleSchema = z.object({
  key: z.string().regex(KEY_RE, 'Neplatný klíč článku.'),
  title: z.string().transform((t) => cleanLine(t, ARTICLE_TITLE_MAX)).refine((t) => t.length > 0, 'Článek musí mít nadpis.'),
  body: z.string().max(ARTICLE_BODY_MAX * 2).transform((t) => cleanBody(t)),
})

export const articlesSchema = z
  .array(articleSchema)
  .max(ARTICLES_MAX, `Smlouva může mít nejvýš ${ARTICLES_MAX} článků.`)
  .refine((list) => new Set(list.map((a) => a.key)).size === list.length, 'Dva články mají stejný klíč.')

export const fieldValuesSchema = z
  .record(z.string().regex(KEY_RE), z.string().max(FIELD_VALUE_MAX * 2).transform((v) => cleanBody(v, FIELD_VALUE_MAX)))
  .refine((r) => Object.keys(r).length <= FIELDS_MAX, 'Příliš mnoho kolonek.')

export const fieldDefSchema = z.object({
  key: z.string().regex(KEY_RE),
  label: z.string().min(1).max(120),
  type: z.enum(FIELD_TYPES),
  required: z.boolean(),
  source: z.enum(FIELD_SOURCES),
  hint: z.string().max(300).optional(),
  optional: z.boolean().optional(),
})

export const fieldDefsSchema = z.array(fieldDefSchema).max(FIELDS_MAX)

/** Přečte články z DB (jsonb) a zahodí, co neodpovídá tvaru. */
export function parseArticles(raw: unknown): ContractArticle[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((a) => {
    if (!a || typeof a !== 'object') return []
    const o = a as Record<string, unknown>
    if (typeof o.key !== 'string' || typeof o.title !== 'string' || typeof o.body !== 'string') return []
    return [{ key: o.key, title: o.title, body: o.body }]
  })
}

export function parseFieldValues(raw: unknown): FieldValues {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: FieldValues = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isFieldKey(k) && typeof v === 'string') out[k] = v
  }
  return out
}

export function parseFieldDefs(raw: unknown): ContractFieldDef[] {
  const parsed = fieldDefsSchema.safeParse(raw)
  return parsed.success ? parsed.data : []
}

// ---------------------------------------------------------------- Strany

export type ContractParty = {
  name: string
  ico: string
  dic: string
  address: string
  representative: string
  email: string
  /** Údaj o zápisu do rejstříku (jen u nás, § 435 OZ). */
  registry?: string
}

export const EMPTY_PARTY: ContractParty = { name: '', ico: '', dic: '', address: '', representative: '', email: '' }

export const partySchema = z.object({
  name: z.string().max(300).transform((v) => cleanLine(v, 300)),
  ico: z
    .string()
    .max(20)
    .transform((v) => v.replace(/\s/g, ''))
    .refine((v) => v === '' || /^\d{8}$/.test(v), 'IČO má osm číslic.'),
  dic: z.string().max(20).transform((v) => cleanLine(v, 20)),
  address: z.string().max(400).transform((v) => cleanLine(v, 400)),
  representative: z.string().max(200).transform((v) => cleanLine(v, 200)),
  email: z
    .string()
    .max(254)
    .transform((v) => v.trim())
    .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'E-mail nevypadá správně.'),
  registry: z.string().max(300).optional(),
})

export function parseParty(raw: unknown): ContractParty {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_PARTY }
  const o = raw as Record<string, unknown>
  const s = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : '')
  return {
    name: s('name'),
    ico: s('ico'),
    dic: s('dic'),
    address: s('address'),
    representative: s('representative'),
    email: s('email'),
    ...(typeof o.registry === 'string' ? { registry: o.registry } : {}),
  }
}

// ---------------------------------------------------------------- Číslo, otisk, platnost

/** Číslo smlouvy z řady: `S2026001` (návrh, potvrdí Kryštof). Přidělí se při podpisu, ne u konceptu. */
export function contractNumber(year: number, seq: number): string {
  return `S${year}${String(seq).padStart(3, '0')}`
}

/**
 * Kanonický obsah verze pro otisk (SHA-256): články v pořadí, hodnoty kolonek
 * seřazené podle klíče, strany. Stejný obsah = stejný otisk na serveru i v testu.
 */
export function canonicalContent(input: {
  articles: readonly ContractArticle[]
  values: FieldValues
  counterparty: ContractParty
  ourParty: ContractParty
}): string {
  const sortObj = (o: Record<string, unknown>) =>
    Object.fromEntries(
      Object.keys(o)
        .sort()
        .map((k) => [k, o[k]]),
    )
  return JSON.stringify({
    articles: input.articles.map((a) => ({ key: a.key, title: a.title, body: a.body })),
    values: sortObj(input.values),
    counterparty: sortObj(input.counterparty as unknown as Record<string, unknown>),
    ourParty: sortObj(input.ourParty as unknown as Record<string, unknown>),
  })
}

/**
 * Stav podle data (denní cron, plán oddíl 5): podepsaná se stane platnou v den
 * začátku platnosti, platná skončí den po konci platnosti, pokud se sama
 * neprodlužuje. U automatického prodloužení zůstává platná.
 */
export function statusByDate(
  c: { status: ContractStatus; validFrom: string | null; validTo: string | null; autoRenew: boolean },
  today: string,
): ContractStatus {
  if (c.status === 'signed' && (!c.validFrom || c.validFrom <= today)) {
    if (c.validTo && c.validTo < today && !c.autoRenew) return 'ended'
    return 'active'
  }
  if (c.status === 'active' && c.validTo && c.validTo < today && !c.autoRenew) return 'ended'
  return c.status
}

/** Poslední den, kdy jde smlouvu vypovědět, aby skončila ke konci platnosti. */
export function noticeDeadline(validTo: string | null, noticeDays: number | null): string | null {
  if (!validTo || noticeDays === null || noticeDays === undefined) return null
  const d = new Date(`${validTo}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - noticeDays)
  return d.toISOString().slice(0, 10)
}

// ---------------------------------------------------------------- Porovnání verzí

export type ArticleDiff =
  | { kind: 'added'; key: string; title: string }
  | { kind: 'removed'; key: string; title: string }
  | { kind: 'changed'; key: string; title: string; before: string; after: string }
  | { kind: 'moved'; key: string; title: string }

/** Co se mezi dvěma verzemi změnilo, po článcích (podle klíče). */
export function diffArticles(before: readonly ContractArticle[], after: readonly ContractArticle[]): ArticleDiff[] {
  const prev = new Map(before.map((a, i) => [a.key, { a, i }]))
  const next = new Map(after.map((a, i) => [a.key, { a, i }]))
  const out: ArticleDiff[] = []
  for (const [key, { a }] of next) {
    const p = prev.get(key)
    if (!p) out.push({ kind: 'added', key, title: a.title })
    else if (p.a.title !== a.title || p.a.body !== a.body)
      out.push({ kind: 'changed', key, title: a.title, before: `${p.a.title}\n${p.a.body}`, after: `${a.title}\n${a.body}` })
  }
  for (const [key, { a }] of prev) if (!next.has(key)) out.push({ kind: 'removed', key, title: a.title })
  // Přesun: stejné články, jiné pořadí (jen když se nic jiného nezměnilo u daného článku).
  const keptBefore = before.filter((a) => next.has(a.key)).map((a) => a.key)
  const keptAfter = after.filter((a) => prev.has(a.key)).map((a) => a.key)
  keptAfter.forEach((key, i) => {
    if (keptBefore[i] !== key && !out.some((d) => d.key === key)) out.push({ kind: 'moved', key, title: next.get(key)!.a.title })
  })
  return out
}

/** Změněné kolonky mezi verzemi: [klíč, před, po]. */
export function diffValues(before: FieldValues, after: FieldValues): [string, string, string][] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].sort().flatMap((k) => ((before[k] ?? '') === (after[k] ?? '') ? [] : [[k, before[k] ?? '', after[k] ?? ''] as [string, string, string]]))
}

/** Řádkový rozdíl dvou textů (jednoduchý LCS), pro zobrazení změny článku. */
export function lineDiff(a: string, b: string): { type: 'same' | 'add' | 'del'; text: string }[] {
  const x = a.split('\n')
  const y = b.split('\n')
  const n = x.length
  const m = y.length
  if (n * m > 250_000) return [...x.map((t) => ({ type: 'del' as const, text: t })), ...y.map((t) => ({ type: 'add' as const, text: t }))]
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: { type: 'same' | 'add' | 'del'; text: string }[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ type: 'same', text: x[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ type: 'del', text: x[i++] })
    else out.push({ type: 'add', text: y[j++] })
  }
  while (i < n) out.push({ type: 'del', text: x[i++] })
  while (j < m) out.push({ type: 'add', text: y[j++] })
  return out
}

// ---------------------------------------------------------------- Pohledy archivu

export const ARCHIVE_VIEWS = ['platne', 'koncepty', 'konci', 'neplatne', 'vse'] as const
export type ArchiveView = (typeof ARCHIVE_VIEWS)[number]

export const ARCHIVE_VIEW_LABELS: Record<ArchiveView, string> = {
  platne: 'Platné',
  koncepty: 'Koncepty',
  konci: 'Končí do 60 dní',
  neplatne: 'Neplatné',
  vse: 'Všechny',
}

export function parseArchiveView(v: string | undefined): ArchiveView {
  return (ARCHIVE_VIEWS as readonly string[]).includes(v ?? '') ? (v as ArchiveView) : 'vse'
}
