import 'server-only'
import { portalDb, pq, type PortalRow } from './db'
import { parseClientReport, type ClientReportData } from '@/lib/admin/ads/client-report-model'

// Zprávy o reklamách v klientském prostoru (R-206, RK07, migrace 189). Úzká
// funkce portal.ads_reports vrátí členovi zveřejněné snímky jeho zakázek —
// jen čísla, věty a poznámku od Kryštofa, nic o lidech. Bez migrace se sekce
// neukáže.

export interface ClientAdsReport {
  month: string
  data: ClientReportData
  note: string
  publishedAt: string | null
}

export const ADS_REPORTS_SQL = (memberId: string) =>
  pq`SELECT project_id::text, to_char(month, 'YYYY-MM') AS month, data, note, published_at FROM portal.ads_reports(${memberId})`

/** Řádky funkce → zprávy jedné zakázky, nejnovější první. */
export function adsReportsForProject(rows: PortalRow[] | null, projectId: string): ClientAdsReport[] {
  const out: ClientAdsReport[] = []
  for (const r of rows ?? []) {
    if (String(r.project_id) !== projectId) continue
    const data = parseClientReport(r.data)
    if (!data) continue
    out.push({
      month: data.month,
      data,
      note: typeof r.note === 'string' ? r.note : '',
      publishedAt: r.published_at instanceof Date ? r.published_at.toISOString() : typeof r.published_at === 'string' ? r.published_at : null,
    })
  }
  return out.sort((a, b) => (a.month < b.month ? 1 : -1))
}

// Chybějící funkce nebo schéma = migrace 189 ještě neběžela. Chybějící právo
// (42501) je chyba nastavení: zapíše se do logu, ale kvůli nepovinné sekci
// nespadne celý detail projektu (právo dává migrace 189, viz portal-grants.sql).
const TOLERATED = new Set(['42P01', '42883', '3F000'])

function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined
}

export async function loadProjectAdsReports(clientId: string, memberId: string, projectId: string): Promise<ClientAdsReport[]> {
  try {
    const [rows] = await portalDb({ clientId }).batch([ADS_REPORTS_SQL(memberId)])
    return adsReportsForProject(rows, projectId)
  } catch (err) {
    const code = pgCode(err) ?? ''
    if (TOLERATED.has(code)) return []
    if (code === '42501') {
      console.error('[klient] portal_app nemá právo na portal.ads_reports (migrace 189)')
      return []
    }
    throw err
  }
}
