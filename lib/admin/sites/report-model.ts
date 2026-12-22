import { WORK_KINDS, type WorkKind } from './model'

/**
 * Měsíční zpráva o webu pro klienta (R-213, SW04): čisté funkce bez databáze.
 * Tvar zmrazených čísel, období, token odkazu a text e-mailu.
 */

export type SiteReportData = {
  v: 1
  period: string
  siteName: string
  domain: string
  url: string
  uptime: { pct: number | null; total: number; failed: number }
  incidents: { count: number; minutes: number }
  sslValidTo: string | null
  domainValidTo: string | null
  pagespeed: { mobile: number | null; desktop: number | null } | null
  work: { doneOn: string; kind: WorkKind; text: string; minutes: number }[]
  minutes: number
  articles: number
  includedMinutes: number
  includedArticles: number
  leads: { poptavky: number; objednavky: number } | null
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Měsíc, za který se zpráva dělá: ten předchozí k dnešku (`YYYY-MM-DD`, Praha). */
export function previousPeriod(today: string): string {
  const [y, m] = today.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 2, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export const isPeriod = (v: unknown): v is string => typeof v === 'string' && PERIOD_RE.test(v)

const MONTH_IN = ['v lednu', 'v únoru', 'v březnu', 'v dubnu', 'v květnu', 'v červnu', 'v červenci', 'v srpnu', 'v září', 'v říjnu', 'v listopadu', 'v prosinci']
const MONTH_NAME = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec']

/** „v listopadu" (bez roku, je-li letošní vůči `today`). */
export function periodIn(period: string, today?: string): string {
  const [y, m] = period.split('-').map(Number)
  const base = MONTH_IN[m - 1] ?? period
  return today && Number(today.slice(0, 4)) === y ? base : `${base} ${y}`
}

/** „listopad 2026". */
export function periodName(period: string): string {
  const [y, m] = period.split('-').map(Number)
  return `${MONTH_NAME[m - 1] ?? period} ${y}`
}

// ─── Čtení zmrazených čísel ───────────────────────────────────────────────────

const n = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback)
const nOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const str = (v: unknown, max = 300): string => (typeof v === 'string' ? v.slice(0, max) : '')
const date = (v: unknown): string | null => (typeof v === 'string' && DATE_RE.test(v) ? v : null)

/** jsonb z databáze → zpráva k vykreslení. `null`, když tvar nesedí. */
export function parseReportData(raw: unknown): SiteReportData | null {
  if (!raw || typeof raw !== 'object') return null
  const j = raw as Record<string, unknown>
  if (j.v !== 1 || !isPeriod(j.period)) return null
  const up = (j.uptime ?? {}) as Record<string, unknown>
  const inc = (j.incidents ?? {}) as Record<string, unknown>
  const ps = j.pagespeed as Record<string, unknown> | null | undefined
  const leads = j.leads as Record<string, unknown> | null | undefined
  const work = Array.isArray(j.work) ? j.work : []
  return {
    v: 1,
    period: j.period,
    siteName: str(j.siteName, 120),
    domain: str(j.domain, 253),
    url: str(j.url, 300),
    uptime: { pct: nOrNull(up.pct), total: n(up.total), failed: n(up.failed) },
    incidents: { count: n(inc.count), minutes: n(inc.minutes) },
    sslValidTo: date(j.sslValidTo),
    domainValidTo: date(j.domainValidTo),
    pagespeed: ps && typeof ps === 'object' ? { mobile: nOrNull(ps.mobile), desktop: nOrNull(ps.desktop) } : null,
    work: work
      .filter((w): w is Record<string, unknown> => !!w && typeof w === 'object')
      .filter((w) => (WORK_KINDS as readonly string[]).includes(String(w.kind)) && date(w.doneOn))
      .slice(0, 200)
      .map((w) => ({ doneOn: String(w.doneOn), kind: w.kind as WorkKind, text: str(w.text, 1000), minutes: n(w.minutes) })),
    minutes: n(j.minutes),
    articles: n(j.articles),
    includedMinutes: n(j.includedMinutes),
    includedArticles: n(j.includedArticles),
    leads: leads && typeof leads === 'object' ? { poptavky: n(leads.poptavky), objednavky: n(leads.objednavky) } : null,
  }
}

// ─── E-mail ───────────────────────────────────────────────────────────────────

/** Osobní dopis od Kryštofa s odkazem na zprávu. Text bez HTML, odkaz udělá e-mailová obálka. */
export function reportEmailText(input: { data: SiteReportData; intro: string; url: string; today: string; senderName?: string }): {
  subject: string
  text: string
} {
  const { data } = input
  const when = periodIn(data.period, input.today)
  const lines = ['Dobrý den,', '', `posílám krátké shrnutí, jak se vašemu webu ${data.domain} dařilo ${when}.`]
  const intro = input.intro.trim()
  if (intro) lines.push('', intro)
  lines.push('', 'Celé shrnutí je tady:', input.url)
  lines.push('', 'Kdybyste na webu chtěli něco změnit, stačí odpovědět na tenhle e-mail.')
  lines.push('', input.senderName || 'Kryštof Sobotka')
  return { subject: `Váš web ${data.domain} ${when}`.slice(0, 200), text: lines.join('\n') }
}
