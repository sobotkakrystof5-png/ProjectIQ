// Novinky z repozitáře (R-195). Ke změně, kterou uvidí klient Workspace nebo
// klientského prostoru, přidá Claude Code (nebo kdokoli) do stejného commitu
// soubor novinky/RRRR-MM-DD-nazev.md. Po nasazení ho lib/novinky/sync.ts
// zapíše do ws.product_news a zveřejní. Git hook commit-msg
// (scripts/novinky-check.mjs) hlídá, že novinka u takové změny nechybí.
//
// Čisté funkce bez serveru a bez aliasů cest: soubor načítá i Node v git hooku
// (odstraněním typů), proto import s příponou .ts.

import { NEWS_LIMITS, normalizeNewsLink, type NewsAudience, type NewsTag } from '../ws/news-format.ts'

/** Složka s novinkami v kořeni repozitáře. */
export const NOVINKY_DIR = 'novinky'

/** Značka ve zprávě commitu: změna klientům nic nemění, novinka není potřeba. */
export const SKIP_MARKER = '[bez novinky]'

const FILE_RE = /^(\d{4})-(\d{2})-(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/
const MAX_KEY = 90

export type RepoNews = {
  /** Název souboru bez přípony = source_key v ws.product_news. */
  key: string
  audience: NewsAudience
  tag: NewsTag
  title: string
  body: string
  link: string | null
}

export type ParseResult = { ok: true; news: RepoNews } | { ok: false; error: string }

const fail = (error: string): ParseResult => ({ ok: false, error })

/** Bez diakritiky a malými písmeny: „Vylepšení“ = „vylepseni“. */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

const AUDIENCES: Record<string, NewsAudience> = { workspace: 'workspace', klient: 'klient', tym: 'tym' }
const TAGS: Record<string, NewsTag> = { nove: 'new', vylepseni: 'improvement', oprava: 'fix' }
const KEYS = ['pro', 'stitek', 'nadpis', 'odkaz'] as const
type HeaderKey = (typeof KEYS)[number]

/** Soubor novinky (ne návod nebo jiný soubor ve složce). */
export const isNewsFileName = (name: string) => /^\d{4}-\d{2}-\d{2}-.*\.md$/.test(name)

/** Uvozovky kolem celé hodnoty pryč (AI je tam občas napíše). */
function unquote(v: string): string {
  const t = v.trim()
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) return t.slice(1, -1).trim()
  return t
}

/**
 * Přečte jeden soubor novinky. Tvar:
 *
 *   ---
 *   pro: workspace            (workspace | klient | tym)
 *   stitek: vylepseni         (nove | vylepseni | oprava)
 *   nadpis: Krátký nadpis
 *   odkaz: https://…          (nepovinné)
 *   ---
 *   Text pro klienty, jedna až tři věty.
 */
export function parseNovinka(fileName: string, text: string): ParseResult {
  const m = FILE_RE.exec(fileName)
  if (!m) return fail(`${fileName}: název musí být RRRR-MM-DD-nazev.md (malá písmena bez diakritiky, slova oddělená pomlčkou).`)
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return fail(`${fileName}: datum v názvu neexistuje.`)
  const key = fileName.slice(0, -3)
  if (key.length > MAX_KEY) return fail(`${fileName}: název je moc dlouhý (nejvýš ${MAX_KEY} znaků bez .md).`)

  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
  if (lines[0]?.trim() !== '---') return fail(`${fileName}: soubor musí začínat řádkem --- a hlavičkou (pro, stitek, nadpis).`)
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === '---')
  if (close === -1) return fail(`${fileName}: hlavička nemá konec (řádek ---).`)

  const header: Partial<Record<HeaderKey, string>> = {}
  for (const raw of lines.slice(1, close)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue
    const kv = /^\s*([A-Za-zěščřžýáíéúůťďňĚŠČŘŽÝÁÍÉÚŮŤĎŇ]+)\s*:\s*(.*)$/.exec(raw)
    if (!kv) return fail(`${fileName}: řádek hlavičky „${raw.trim()}“ nemá tvar klíč: hodnota.`)
    const name = plain(kv[1]) as HeaderKey
    if (!KEYS.includes(name)) return fail(`${fileName}: neznámý klíč „${kv[1]}“ (povolené: ${KEYS.join(', ')}).`)
    if (header[name] !== undefined) return fail(`${fileName}: klíč „${name}“ je v hlavičce dvakrát.`)
    header[name] = unquote(kv[2])
  }

  const audience = AUDIENCES[plain(header.pro ?? '')]
  if (!audience) return fail(`${fileName}: „pro“ musí být workspace, klient, nebo tym.`)
  const tag = TAGS[plain(header.stitek ?? '')]
  if (!tag) return fail(`${fileName}: „stitek“ musí být nove, vylepseni, nebo oprava.`)
  const title = (header.nadpis ?? '').replace(/\s+/g, ' ').trim()
  if (!title) return fail(`${fileName}: chybí nadpis.`)
  if (title.length > NEWS_LIMITS.title) return fail(`${fileName}: nadpis má ${title.length} znaků, nejvýš ${NEWS_LIMITS.title}.`)

  const body = lines
    .slice(close + 1)
    .join('\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (!body) return fail(`${fileName}: pod hlavičkou chybí text pro klienty.`)
  if (body.length > NEWS_LIMITS.body) return fail(`${fileName}: text má ${body.length} znaků, nejvýš ${NEWS_LIMITS.body}.`)

  let link: string | null = null
  if (header.odkaz) {
    link = normalizeNewsLink(header.odkaz)
    if (!link) return fail(`${fileName}: odkaz musí začínat https://.`)
    if (link.length > NEWS_LIMITS.link) return fail(`${fileName}: odkaz je moc dlouhý.`)
  }

  return { ok: true, news: { key, audience, tag, title, body, link } }
}

// --- Které změny novinku potřebují (git hook) ---------------------------------------

/**
 * Cesty, které klient uvidí. Admin, testy a dokumentace novinku nepotřebují.
 * Tým (`/tym`) je interní: novinka pro něj je nepovinná, hook ji nevynucuje.
 */
const AUDIENCE_PATHS: Record<NewsAudience, RegExp[]> = {
  workspace: [
    /^app\/w\//,
    /^app\/(r|embed|z)\//,
    /^app\/api\/(ws|public\/v1)\//,
    /^components\/ws\//,
    /^lib\/ws\/(?!admin\/)/,
  ],
  klient: [/^app\/klient\//, /^app\/api\/klient\//, /^components\/portal\//, /^lib\/portal\//],
  tym: [],
}

const IGNORED = [/(^|\/)__tests__\//, /\.test\.[cm]?[jt]sx?$/, /\.md$/]

/** Pro každé publikum soubory z commitu, které ho mění. */
export function touchedAudiences(paths: readonly string[]): Record<NewsAudience, string[]> {
  const out: Record<NewsAudience, string[]> = { workspace: [], klient: [], tym: [] }
  for (const p of paths) {
    if (IGNORED.some((re) => re.test(p))) continue
    for (const audience of Object.keys(AUDIENCE_PATHS) as NewsAudience[]) {
      if (AUDIENCE_PATHS[audience].some((re) => re.test(p))) out[audience].push(p)
    }
  }
  return out
}

/** Zpráva commitu nese [bez novinky] (mimo řádky s komentářem gitu). */
export function hasSkipMarker(message: string): boolean {
  return message
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join('\n')
    .toLowerCase()
    .includes(SKIP_MARKER)
}
