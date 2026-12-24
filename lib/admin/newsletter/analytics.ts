/**
 * Čísla z rozesílek (R-217): čisté funkce, bez databáze. Podíly se počítají
 * z doručených e-mailů, ne z odeslaných. Měřítkem je hlavně kliknutí: část
 * otevření udělá sám poštovní program (Apple Mail), aniž by e-mail někdo viděl.
 */

export type SendNumbers = { delivered: number; opened: number; clicked: number; unsubscribed: number }

/** Podíl v procentech na jedno desetinné místo, `null` když není z čeho. */
export function rate(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null
}

export function formatRate(value: number | null): string {
  return value === null ? '–' : `${value.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} %`
}

/** Průměr přes všechny e-maily dohromady, ne průměr procent: malá rozesílka nesmí vážit jako velká. */
export function totals(sends: SendNumbers[]): { delivered: number; open: number | null; click: number | null; unsub: number | null } {
  const sum = sends.reduce(
    (a, s) => ({ delivered: a.delivered + s.delivered, opened: a.opened + s.opened, clicked: a.clicked + s.clicked, unsubscribed: a.unsubscribed + s.unsubscribed }),
    { delivered: 0, opened: 0, clicked: 0, unsubscribed: 0 },
  )
  return {
    delivered: sum.delivered,
    open: rate(sum.opened, sum.delivered),
    click: rate(sum.clicked, sum.delivered),
    unsub: rate(sum.unsubscribed, sum.delivered),
  }
}

/** Kolik doručených e-mailů musí být za srovnáním, aby číslo nebylo náhoda. */
export const COMPARE_FROM = 30

/** Popisek „obvykle 12 %": průměr ostatních rozesílek. Bez dost dat nic, první rozesílka se srovnat nedá. */
export function usualLabel(others: SendNumbers[], key: 'open' | 'click' | 'unsub'): string | undefined {
  const rest = totals(others)
  return rest.delivered >= COMPARE_FROM ? `obvykle ${formatRate(rest[key])}` : undefined
}

/** Odkaz do e-mailu bez sledovacích značek, ať se stejná stránka počítá jednou. */
export function plainLink(url: string): string {
  try {
    const u = new URL(url)
    for (const key of [...u.searchParams.keys()]) if (/^(utm_|ecm|ecmid|fbclid|gclid)/i.test(key)) u.searchParams.delete(key)
    const query = u.searchParams.toString()
    return `${u.host.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '')}${query ? `?${query}` : ''}`
  } catch {
    return url
  }
}

export type LinkRow = { url: string; people: number; clicks: number }

/** Sečte řádky, které vedou na stejnou stránku. Jeden člověk se počítá jednou. */
export function mergeLinks(rows: { url: string; subscriberId: string }[]): LinkRow[] {
  const map = new Map<string, { people: Set<string>; clicks: number }>()
  for (const row of rows) {
    const key = plainLink(row.url)
    const entry = map.get(key) ?? { people: new Set<string>(), clicks: 0 }
    entry.people.add(row.subscriberId)
    entry.clicks++
    map.set(key, entry)
  }
  return [...map.entries()]
    .map(([url, e]) => ({ url, people: e.people.size, clicks: e.clicks }))
    .sort((a, b) => b.people - a.people || b.clicks - a.clicks || a.url.localeCompare(b.url))
}

export const EVENT_LABEL: Record<string, string> = {
  send: 'E-mail odešel',
  open: 'Otevřel',
  click: 'Klikl',
  soft_bounce: 'Zatím nedošel',
  hard_bounce: 'Nedoručitelný',
  unsub: 'Odhlásil se',
  spam: 'Označil jako spam',
}

export type MonthCount = { month: string; count: number }

/** Dvanáct měsíců končících `current` (`YYYY-MM`), chybějící měsíc je nula. */
export function lastYear(rows: MonthCount[], current: string): MonthCount[] {
  const [y, m] = current.split('-').map(Number)
  return Array.from({ length: 12 }, (_, i) => {
    const month = new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7)
    return { month, count: rows.find((r) => r.month === month)?.count ?? 0 }
  })
}
