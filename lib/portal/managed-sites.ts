import 'server-only'
import { portalDb, pq, type PortalRow } from './db'
import { uptimePct } from '@/lib/admin/sites/charts'
import { parseReportData, type SiteReportData } from '@/lib/admin/sites/report-model'

// Weby ve správě v klientském prostoru (R-213, SW04, migrace 194). Úzké funkce
// portal.managed_sites_for a portal.site_reports_for vrátí členovi jen weby
// jeho zakázek: jestli běží, dostupnost za tento měsíc a odeslané měsíční
// zprávy. Žádné osobní údaje. Bez migrace se sekce neukáže.

export type ClientSite = {
  id: string
  projectId: string | null
  name: string
  domain: string
  url: string
  paused: boolean
  downSince: string | null
  lastCheckedAt: string | null
  monthPct: number | null
  reports: { id: string; period: string; data: SiteReportData; intro: string; sentAt: string | null }[]
}

const SITES_SQL = (memberId: string) =>
  pq`SELECT site_id::text, project_id::text, name, domain, url, status, down_since, last_checked_at, month_total, month_ok
       FROM portal.managed_sites_for(${memberId})`
const REPORTS_SQL = (memberId: string) =>
  pq`SELECT id::text, site_id::text, period, data, intro, sent_at FROM portal.site_reports_for(${memberId})`

const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : null)

/** Řádky obou funkcí → weby se zprávami, nejnovější zpráva první. */
export function clientSitesFrom(sites: PortalRow[] | null, reports: PortalRow[] | null): ClientSite[] {
  const byId = new Map<string, ClientSite>()
  for (const s of sites ?? []) {
    byId.set(String(s.site_id), {
      id: String(s.site_id),
      projectId: s.project_id ? String(s.project_id) : null,
      name: String(s.name ?? ''),
      domain: String(s.domain ?? ''),
      url: String(s.url ?? ''),
      paused: s.status === 'paused',
      downSince: iso(s.down_since),
      lastCheckedAt: iso(s.last_checked_at),
      monthPct: uptimePct(Number(s.month_total ?? 0), Number(s.month_ok ?? 0)),
      reports: [],
    })
  }
  for (const r of reports ?? []) {
    const site = byId.get(String(r.site_id))
    const data = parseReportData(r.data)
    if (!site || !data) continue
    site.reports.push({ id: String(r.id), period: data.period, data, intro: typeof r.intro === 'string' ? r.intro : '', sentAt: iso(r.sent_at) })
  }
  for (const site of byId.values()) site.reports.sort((a, b) => (a.period < b.period ? 1 : -1))
  return [...byId.values()]
}

// Chybějící funkce nebo schéma = migrace 194 ještě neběžela. Chybějící právo
// se zapíše do logu, ale kvůli nepovinné sekci prostor nespadne.
const TOLERATED = new Set(['42P01', '42883', '3F000'])

function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined
}

export async function loadClientSites(clientId: string, memberId: string): Promise<ClientSite[]> {
  try {
    const [sites, reports] = await portalDb({ clientId }).batch([SITES_SQL(memberId), REPORTS_SQL(memberId)])
    return clientSitesFrom(sites, reports)
  } catch (err) {
    const code = pgCode(err) ?? ''
    if (TOLERATED.has(code)) return []
    if (code === '42501') {
      console.error('[klient] portal_app nemá právo na portal.managed_sites_for (migrace 194)')
      return []
    }
    throw err
  }
}
