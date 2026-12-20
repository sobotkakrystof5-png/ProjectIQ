/**
 * Galerie reklam (R-205, plán 5.3). Čisté funkce bez databáze: značky
 * Nejlepší / Unavená / Málo dat a řazení karet.
 *
 * - **Málo dat:** méně než `MIN_RESULTS` výsledků z Mety a zároveň méně než
 *   `MIN_CLIENTS` klientů z CRM — z takové reklamy se nic nevyvozuje (oddíl 6).
 * - **Nejlepší:** nejnižší cena za klienta, když aspoň dvě reklamy mají
 *   `MIN_CLIENTS` klientů; jinak nejnižší cena za výsledek mezi reklamami
 *   se stejným typem výsledku a aspoň `MIN_RESULTS` výsledky. Nejvýš jedna
 *   na typ, a jen když je s čím srovnat.
 * - **Unavená:** CTR za posledních 7 dní kleslo o víc než 30 % proti 7 dnům
 *   předtím, obě okna mají aspoň `FATIGUE_MIN_IMPRESSIONS` zobrazení a frekvence
 *   za 7 dní je nad `FATIGUE_FREQUENCY`. Frekvenci vrací Meta zvlášť (přes dny
 *   se nesčítá, RK05); kde ji zdroj nezná (ukázková data), stačí pokles CTR.
 */

import type { AdsCreative } from './model'
import { derive, type AdsDerived, type AdsTotals } from './metrics'

export const MIN_RESULTS = 5
export const MIN_CLIENTS = 3
export const FATIGUE_CTR_DROP = 0.3
export const FATIGUE_MIN_IMPRESSIONS = 1000
export const FATIGUE_WINDOW_DAYS = 7
export const FATIGUE_FREQUENCY = 3.5

export type AdsCreativeBadge = 'best' | 'tired' | 'little_data'

export const BADGE_LABELS: Record<AdsCreativeBadge, string> = {
  best: 'Nejlepší',
  tired: 'Unavená',
  little_data: 'Málo dat',
}

/** Čísla z CRM pro reklamu (přiřazené leady, oddíl 8). */
export interface AdsCrmCounts {
  leads: number
  meetings: number
  clients: number
  /** Zaplacené tržby v CZK (cizí měny se nesčítají, R-049). */
  revenue: number
}

export const EMPTY_CRM: AdsCrmCounts = { leads: 0, meetings: 0, clients: 0, revenue: 0 }

/** CTR a zobrazení v jednom okně (posledních 7 dní nebo 7 dní předtím). */
export interface AdsWindow {
  impressions: number
  linkClicks: number
}

export interface AdsCreativeInput {
  /** Id reklamy v databázi (náhled obrázku přes `/api/ads/nahled/<id>`). */
  id?: string
  externalId: string
  name: string
  effectiveStatus: string | null
  removed: boolean
  campaign: { externalId: string; name: string }
  adset: { externalId: string; name: string }
  creative: AdsCreative
  totals: AdsTotals
  crm: AdsCrmCounts
  recent: AdsWindow
  earlier: AdsWindow
  /** Frekvence za posledních 7 dní od Mety; `null` = zdroj ji nezná. */
  frequency7d?: number | null
}

export interface AdsCreativeCard extends AdsCreativeInput {
  derived: AdsDerived
  /** Útrata / klienti z CRM; bez klientů `null`. */
  costPerClient: number | null
  /** Útrata / leady z CRM; bez leadů `null`. */
  costPerCrmLead: number | null
  /** Pokles CTR v posledních 7 dnech (0,35 = o 35 %); bez základu `null`. */
  ctrDrop: number | null
  badges: AdsCreativeBadge[]
}

const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null)

export function ctrDrop(recent: AdsWindow, earlier: AdsWindow): number | null {
  const now = ratio(recent.linkClicks, recent.impressions)
  const before = ratio(earlier.linkClicks, earlier.impressions)
  if (now === null || before === null || before === 0) return null
  return Math.round((1 - now / before) * 1000) / 1000
}

export function isTired(recent: AdsWindow, earlier: AdsWindow, frequency7d: number | null = null): boolean {
  if (recent.impressions < FATIGUE_MIN_IMPRESSIONS || earlier.impressions < FATIGUE_MIN_IMPRESSIONS) return false
  if (frequency7d !== null && frequency7d <= FATIGUE_FREQUENCY) return false
  const drop = ctrDrop(recent, earlier)
  return drop !== null && drop > FATIGUE_CTR_DROP
}

const hasLittleData = (c: AdsCreativeInput): boolean => c.totals.results < MIN_RESULTS && c.crm.clients < MIN_CLIENTS

/** Karty se značkami. Pořadí vstupu se zachová (řadí `sortCreatives`). */
export function buildCreativeCards(inputs: readonly AdsCreativeInput[]): AdsCreativeCard[] {
  const cards: AdsCreativeCard[] = inputs.map((c) => ({
    ...c,
    derived: derive(c.totals),
    costPerClient: ratio(c.totals.spend, c.crm.clients),
    costPerCrmLead: ratio(c.totals.spend, c.crm.leads),
    ctrDrop: ctrDrop(c.recent, c.earlier),
    badges: [],
  }))

  for (const card of cards) {
    if (hasLittleData(card)) card.badges.push('little_data')
    if (isTired(card.recent, card.earlier, card.frequency7d ?? null)) card.badges.push('tired')
  }

  // Nejlepší podle klientů, když je s čím srovnat; jinak podle výsledků z Mety po typech.
  const byClients = cards.filter((c) => c.crm.clients >= MIN_CLIENTS && c.costPerClient !== null)
  if (byClients.length >= 2) {
    const best = byClients.reduce((a, b) => ((b.costPerClient as number) < (a.costPerClient as number) ? b : a))
    best.badges.unshift('best')
    return cards
  }
  const groups = new Map<string, AdsCreativeCard[]>()
  for (const c of cards) {
    const type = c.totals.resultType
    if (!type || c.totals.results < MIN_RESULTS || c.derived.costPerResult === null) continue
    groups.set(type, [...(groups.get(type) ?? []), c])
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const best = group.reduce((a, b) => ((b.derived.costPerResult as number) < (a.derived.costPerResult as number) ? b : a))
    best.badges.unshift('best')
  }
  return cards
}

export type AdsCreativeSort = 'cena' | 'klient' | 'utrata'
export const CREATIVE_SORTS: readonly AdsCreativeSort[] = ['cena', 'klient', 'utrata']
export const CREATIVE_SORT_LABELS: Record<AdsCreativeSort, string> = {
  cena: 'Cena za výsledek',
  klient: 'Cena za klienta',
  utrata: 'Útrata',
}
export const parseCreativeSort = (v: unknown): AdsCreativeSort =>
  typeof v === 'string' && (CREATIVE_SORTS as readonly string[]).includes(v) ? (v as AdsCreativeSort) : 'cena'

/**
 * Řazení: cena vzestupně (bez ceny a s málem dat na konec), útrata sestupně.
 * Shodu rozhodne útrata, pak název.
 */
export function sortCreatives(cards: readonly AdsCreativeCard[], sort: AdsCreativeSort): AdsCreativeCard[] {
  const key = (c: AdsCreativeCard): number | null =>
    sort === 'klient' ? c.costPerClient : sort === 'cena' ? c.derived.costPerResult : null
  return [...cards].sort((a, b) => {
    if (sort !== 'utrata') {
      const ka = a.badges.includes('little_data') ? null : key(a)
      const kb = b.badges.includes('little_data') ? null : key(b)
      if (ka !== null && kb === null) return -1
      if (ka === null && kb !== null) return 1
      if (ka !== null && kb !== null && ka !== kb) return ka - kb
    }
    if (b.totals.spend !== a.totals.spend) return b.totals.spend - a.totals.spend
    return a.name.localeCompare(b.name, 'cs')
  })
}
