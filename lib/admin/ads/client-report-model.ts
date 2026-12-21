import { formatMoney } from '@/lib/money-currency'

/**
 * Měsíční zpráva o reklamách pro klienta (R-205, RK07, plán oddíl 20).
 * Čisté funkce bez databáze: sdílí je admin (náhled a zveřejnění) i klientský
 * prostor (zobrazení zmrazeného snímku).
 *
 * Pravidla:
 *  - celek účtu = součet denních řádků **kampaní** (jako v Přehledu);
 *  - dosah se přes dny nesčítá, proto ve zprávě není;
 *  - poptávky z webu (KP17) jsou všechny poptávky z webu zakázky, ne jen ty
 *    z reklam; věta to říká na rovinu, aby cena za poptávku nesliboval víc,
 *    než ví;
 *  - věty jsou bez odborných zkratek (žádné CTR, CPC), klient je laik.
 */

export const CLIENT_REPORT_VERSION = 1
export const CLIENT_REPORT_NOTE_MAX = 2000
/** Kolik kampaní zpráva vypíše (podle útraty). */
export const CLIENT_REPORT_TOP_CAMPAIGNS = 5
/** Pod tolik kliknutí v kterémkoli z obou měsíců se srovnání neukazuje (náhoda). */
export const CLIENT_REPORT_MIN_CLICKS_TO_COMPARE = 20
/** Zpráva za měsíc se připomíná až tento den dalšího měsíce (Meta mezitím dopočítá poslední dny). */
export const CLIENT_REPORT_FROM_DAY = 3

export interface ClientReportDayRow {
  externalId: string
  day: string
  spend: number
  impressions: number
  linkClicks: number
  results: number
  resultType: string | null
  leads: number
}

export interface ClientReportTotals {
  spend: number
  impressions: number
  linkClicks: number
  results: number
  /** Typ výsledku, když je za měsíc jediný; jinak `null`. */
  resultType: string | null
  /** Formuláře vyplněné přímo v reklamě (leady podle Mety). */
  metaLeads: number
}

export interface ClientReportCampaign {
  name: string
  spend: number
  linkClicks: number
  metaLeads: number
}

export interface ClientReportWeb {
  /** Poptávky a objednávky z webu zakázky za měsíc (bez zkušebních). */
  requests: number
  orders: number
  /** Totéž za předchozí měsíc dohromady. */
  previous: number
}

export interface ClientReportData extends ClientReportTotals {
  v: number
  /** `YYYY-MM` */
  month: string
  currency: string
  /** Kolik dní reklamy utrácely. */
  activeDays: number
  previousMonth: ClientReportTotals | null
  campaigns: ClientReportCampaign[]
  /** `null` = zakázka nemá napojený web (KP17), poptávky se neukazují. */
  web: ClientReportWeb | null
  sentences: string[]
}

const round2 = (n: number) => Math.round(n * 100) / 100
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null)

export function sumClientTotals(rows: readonly ClientReportDayRow[]): ClientReportTotals & { activeDays: number } {
  const types = new Set(rows.filter((r) => r.results > 0 || r.spend > 0).map((r) => r.resultType ?? ''))
  const days = new Set<string>()
  let spend = 0
  let impressions = 0
  let linkClicks = 0
  let results = 0
  let metaLeads = 0
  for (const r of rows) {
    spend += r.spend
    impressions += r.impressions
    linkClicks += r.linkClicks
    results += r.results
    metaLeads += r.leads
    if (r.spend > 0) days.add(r.day)
  }
  const only = types.size === 1 ? [...types][0] : null
  return { spend: round2(spend), impressions, linkClicks, results, resultType: only || null, metaLeads, activeDays: days.size }
}

// ─── Měsíce ─────────────────────────────────────────────────────────────────

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
export const isReportMonth = (v: unknown): v is string => typeof v === 'string' && MONTH_RE.test(v)

/** `2026-11` → „listopad 2026“. */
export function reportMonthLabel(month: string): string {
  return new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`))
}

/** Předchozí měsíc `YYYY-MM`. */
export function previousReportMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** Poslední den měsíce `YYYY-MM` jako `YYYY-MM-DD`. */
export function reportMonthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month}-${String(last).padStart(2, '0')}`
}

/**
 * Ukončené měsíce, za které jde zprávu připravit: od měsíce, kdy se účet
 * začal načítat, po minulý měsíc (podle dneška v Praze), nejnovější první,
 * nejvýš 12.
 */
export function finishedReportMonths(today: string, since: string | null, limit = 12): string[] {
  const out: string[] = []
  let m = previousReportMonth(today.slice(0, 7))
  const first = since ? since.slice(0, 7) : null
  while (out.length < limit && (!first || m >= first)) {
    out.push(m)
    m = previousReportMonth(m)
  }
  return out
}

/**
 * Měsíc, za který má zpráva už čekat na zveřejnění: minulý, a to od
 * `CLIENT_REPORT_FROM_DAY`. dne. Dřív `null`.
 */
export function dueReportMonth(today: string): string | null {
  return Number(today.slice(8, 10)) >= CLIENT_REPORT_FROM_DAY ? previousReportMonth(today.slice(0, 7)) : null
}

// ─── Věty ───────────────────────────────────────────────────────────────────

const int = (n: number) => Math.round(n).toLocaleString('cs-CZ')
/** Útrata bez haléřů, cena za kus s haléři, když je pod 100. */
export const reportMoney = (v: number, currency: string): string =>
  formatMoney(Math.abs(v) >= 100 ? Math.round(v) : round2(v), currency)

const times = (n: number): string => (n === 1 ? 'jednou' : `${int(n)}krát`)
const requestsWord = (n: number): string =>
  n === 1 ? 'poptávka' : n >= 2 && n <= 4 ? 'poptávky' : 'poptávek'
/** „přišla 1 poptávka", „přišly 3 poptávky", „přišlo 5 poptávek". */
const cameRequests = (n: number): string =>
  `${n === 1 ? 'přišla' : n >= 2 && n <= 4 ? 'přišly' : 'přišlo'} ${int(n)} ${requestsWord(n)}`
const peopleWord = (n: number): string => (n === 1 ? 'člověk' : n >= 2 && n <= 4 ? 'lidé' : 'lidí')
const filledWord = (n: number): string => (n === 1 ? 'vyplnil' : n >= 2 && n <= 4 ? 'vyplnili' : 'vyplnilo')

function change(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

function compareSentence(cur: ClientReportTotals, prev: ClientReportTotals, currency: string): string | null {
  if (cur.linkClicks < CLIENT_REPORT_MIN_CLICKS_TO_COMPARE || prev.linkClicks < CLIENT_REPORT_MIN_CLICKS_TO_COMPARE) return null
  const clicks = change(cur.linkClicks, prev.linkClicks)
  const cpcNow = ratio(cur.spend, cur.linkClicks)
  const cpcBefore = ratio(prev.spend, prev.linkClicks)
  const cpc = cpcNow !== null && cpcBefore !== null ? change(cpcNow, cpcBefore) : null
  if (clicks === null) return null
  const clicksPart =
    Math.abs(clicks) < 10
      ? 'přišlo z reklam zhruba stejně kliknutí'
      : clicks > 0
        ? `přišlo z reklam o ${clicks} % víc kliknutí`
        : `přišlo z reklam o ${Math.abs(clicks)} % méně kliknutí`
  const cpcPart =
    cpc === null || cpcNow === null
      ? ''
      : Math.abs(cpc) < 10
        ? ` a jedno kliknutí stálo podobně (${reportMoney(cpcNow, currency)})`
        : cpc < 0
          ? ` a jedno kliknutí zlevnilo o ${Math.abs(cpc)} % na ${reportMoney(cpcNow, currency)}`
          : ` a jedno kliknutí zdražilo o ${cpc} % na ${reportMoney(cpcNow, currency)}`
  return `Proti minulému měsíci ${clicksPart}${cpcPart}.`
}

export function clientReportSentences(d: Omit<ClientReportData, 'sentences' | 'v'>): string[] {
  const out: string[] = []
  if (d.spend <= 0) {
    out.push('Tento měsíc reklamy neběžely.')
    if (d.web && d.web.requests + d.web.orders > 0) {
      const n = d.web.requests + d.web.orders
      out.push(`Z vašeho webu ${cameRequests(n)}.`)
    }
    return out
  }
  out.push(
    d.linkClicks > 0
      ? `Reklamy se lidem ukázaly ${times(d.impressions)} a na odkaz v nich kliklo ${times(d.linkClicks)}.`
      : `Reklamy se lidem ukázaly ${times(d.impressions)}, na odkaz zatím nikdo neklikl.`,
  )
  const cpc = ratio(d.spend, d.linkClicks)
  out.push(
    cpc !== null
      ? `Do reklam šlo ${reportMoney(d.spend, d.currency)}, jedno kliknutí vyšlo průměrně na ${reportMoney(cpc, d.currency)}.`
      : `Do reklam šlo ${reportMoney(d.spend, d.currency)}.`,
  )
  if (d.metaLeads > 0) {
    const cpl = ratio(d.spend, d.metaLeads)
    out.push(
      `Formulář přímo v reklamě ${filledWord(d.metaLeads)} ${int(d.metaLeads)} ${peopleWord(d.metaLeads)}${cpl !== null ? `, jeden kontakt vyšel na ${reportMoney(cpl, d.currency)}` : ''}.`,
    )
  }
  if (d.previousMonth) {
    const s = compareSentence(d, d.previousMonth, d.currency)
    if (s) out.push(s)
  }
  if (d.web) {
    const n = d.web.requests + d.web.orders
    if (n > 0) {
      const per = ratio(d.spend, n)
      out.push(
        `Z vašeho webu ${cameRequests(n)}${per !== null ? `, na jednu připadá ${reportMoney(per, d.currency)} z útraty za reklamy` : ''}. Počítáme všechny poptávky z webu, ne jen ty od lidí z reklam.`,
      )
    } else {
      out.push('Z vašeho webu tento měsíc žádná poptávka nepřišla.')
    }
  }
  const withClicks = d.campaigns.filter((c) => c.linkClicks > 0)
  if (withClicks.length >= 2) {
    const best = [...withClicks].sort((a, b) => b.linkClicks - a.linkClicks)[0]
    out.push(`Nejvíc kliknutí přinesla kampaň „${best.name}“.`)
  }
  return out
}

export interface BuildClientReportInput {
  month: string
  currency: string
  /** Denní řádky kampaní za měsíc. */
  rows: readonly ClientReportDayRow[]
  /** Denní řádky kampaní za předchozí měsíc. */
  previousRows: readonly ClientReportDayRow[]
  /** Názvy kampaní podle externího ID. */
  names: ReadonlyMap<string, string>
  web: ClientReportWeb | null
}

export function buildClientReport(input: BuildClientReportInput): ClientReportData {
  const totals = sumClientTotals(input.rows)
  const prev = sumClientTotals(input.previousRows)
  const byCampaign = new Map<string, ClientReportCampaign>()
  for (const r of input.rows) {
    const c = byCampaign.get(r.externalId) ?? { name: input.names.get(r.externalId) ?? 'Kampaň bez názvu', spend: 0, linkClicks: 0, metaLeads: 0 }
    c.spend = round2(c.spend + r.spend)
    c.linkClicks += r.linkClicks
    c.metaLeads += r.leads
    byCampaign.set(r.externalId, c)
  }
  const campaigns = [...byCampaign.values()]
    .filter((c) => c.spend > 0 || c.linkClicks > 0)
    .sort((a, b) => b.spend - a.spend || b.linkClicks - a.linkClicks)
    .slice(0, CLIENT_REPORT_TOP_CAMPAIGNS)
  const { activeDays, ...current } = totals
  const { activeDays: _prevDays, ...previous } = prev
  void _prevDays
  const base: Omit<ClientReportData, 'sentences' | 'v'> = {
    month: input.month,
    currency: input.currency,
    ...current,
    activeDays,
    previousMonth: previous.spend > 0 || previous.impressions > 0 ? previous : null,
    campaigns,
    web: input.web,
  }
  return { v: CLIENT_REPORT_VERSION, ...base, sentences: clientReportSentences(base) }
}

const n0 = (v: unknown): number => {
  const x = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(x) && x >= 0 ? x : 0
}
const textOr = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

function parseTotals(v: unknown): ClientReportTotals | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  return {
    spend: n0(o.spend),
    impressions: n0(o.impressions),
    linkClicks: n0(o.linkClicks),
    results: n0(o.results),
    resultType: textOr(o.resultType, 64),
    metaLeads: n0(o.metaLeads),
  }
}

/**
 * Zmrazený snímek z databáze → data pro zobrazení. Snímek píše jen server,
 * přesto se čte opatrně (chybějící pole = nula), ať stará verze nebo ruční
 * zásah nesloží stránku klienta.
 */
export function parseClientReport(raw: unknown): ClientReportData | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!isReportMonth(o.month)) return null
  const totals = parseTotals(o)
  if (!totals) return null
  const currency = typeof o.currency === 'string' && /^[A-Z]{3}$/.test(o.currency) ? o.currency : 'CZK'
  const campaigns = Array.isArray(o.campaigns)
    ? o.campaigns.slice(0, CLIENT_REPORT_TOP_CAMPAIGNS).flatMap((c) => {
        if (!c || typeof c !== 'object') return []
        const x = c as Record<string, unknown>
        return [{ name: textOr(x.name, 400) ?? 'Kampaň bez názvu', spend: n0(x.spend), linkClicks: n0(x.linkClicks), metaLeads: n0(x.metaLeads) }]
      })
    : []
  const w = o.web && typeof o.web === 'object' ? (o.web as Record<string, unknown>) : null
  return {
    v: n0(o.v) || CLIENT_REPORT_VERSION,
    month: o.month,
    currency,
    ...totals,
    activeDays: n0(o.activeDays),
    previousMonth: parseTotals(o.previousMonth),
    campaigns,
    web: w ? { requests: n0(w.requests), orders: n0(w.orders), previous: n0(w.previous) } : null,
    sentences: Array.isArray(o.sentences) ? o.sentences.flatMap((s) => (typeof s === 'string' && s.trim() ? [s.slice(0, 600)] : [])).slice(0, 10) : [],
  }
}
