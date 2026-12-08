import 'server-only'
import { adminDb, type AdminQuery } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { likeContains } from '@/lib/security/sql'
import type { TableParams, SortColumn } from '@/lib/admin-table'
import type { ColdStatus } from '@/lib/admin/cold/model'
import {
  callsJson,
  mapCalls,
  mapLeadCore,
  mapOptions,
  optionQueries,
  type ColdCallRow,
  type ColdLeadCore,
  type ColdOption,
} from '@/lib/admin/cold/queue'

/** Cold calling › Firmy (R-179, CC02): výpis s filtry a detail firmy v pravém panelu. */

export const COLD_FIRM_SORT: Record<string, SortColumn> = {
  firma: { sql: 'lower(l.company)', dir: 'asc' },
  stav: { sql: 'l.status', dir: 'asc' },
  pokusy: { sql: 'l.attempts', dir: 'desc' },
  posledni: { sql: 'l.last_call_at', dir: 'desc' },
  pristi: { sql: 'l.next_call_at', dir: 'asc' },
  pridano: { sql: 'l.created_at', dir: 'desc' },
}

export type ColdFirmFilters = {
  industry: string | null
  list: string | null
  status: ColdStatus | null
  caller: string | null
  q: string | null
}

export type ColdFirmRow = ColdLeadCore & { callerName: string | null }

export type ColdFirmsScreen =
  | { available: false }
  | {
      available: true
      rows: ColdFirmRow[]
      total: number
      totalLeads: number
      callers: ColdOption[]
      industries: ColdOption[]
      lists: ColdOption[]
    }

export type ColdLeadDetail = ColdLeadCore & { calls: ColdCallRow[]; createdAt: string }

/** Strop historie v panelu; víc hovorů s jednou firmou se v praxi nestane. */
const DETAIL_CALLS = 100

export function firmsQueries(params: TableParams, f: ColdFirmFilters): { page: AdminQuery; count: AdminQuery } {
  const search = f.q ? likeContains(f.q) : null
  const digits = f.q ? f.q.replace(/\D/g, '') : ''
  const phoneSearch = digits.length >= 3 ? likeContains(digits) : null
  const where = `($1::text IS NULL OR l.industry_key = $1)
    AND ($2::uuid IS NULL OR l.list_id = $2)
    AND ($3::text IS NULL OR l.status = $3)
    AND ($4::uuid IS NULL OR l.owner_caller_id = $4)
    AND ($5::text IS NULL OR l.company ILIKE $5 OR l.contact_name ILIKE $5 OR l.city ILIKE $5
         OR ($6::text IS NOT NULL AND l.phone LIKE $6))`
  const filterParams = [f.industry, f.list, f.status, f.caller, search, phoneSearch]
  return {
    page: {
      text: `SELECT l.*, lst.name AS list_name, cc.name AS caller_name
             FROM cold_leads l
             LEFT JOIN cold_lists lst ON lst.id = l.list_id
             LEFT JOIN cold_callers cc ON cc.id = l.owner_caller_id
             WHERE ${where}
             ${params.orderBy}
             LIMIT $7 OFFSET $8`,
      params: [...filterParams, params.limit, params.offset],
    },
    count: { text: `SELECT count(*)::int AS n FROM cold_leads l WHERE ${where}`, params: filterParams },
  }
}

export async function loadColdFirms(params: TableParams, filters: ColdFirmFilters): Promise<ColdFirmsScreen> {
  try {
    const { page, count } = firmsQueries(params, filters)
    const [rows, counted, callers, industries, lists, total] = await adminDb.batch([page, count, ...optionQueries()])
    return {
      available: true,
      rows: rows.map((r) => ({ ...mapLeadCore(r), callerName: r.caller_name ? String(r.caller_name) : null })),
      total: Number(counted[0]?.n ?? 0),
      totalLeads: Number(total[0]?.n ?? 0),
      ...mapOptions(callers, industries, lists),
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

export function loadColdLead(id: string): Promise<ColdLeadDetail | null> {
  return loadLeadDetail('l.id = $1', id)
}

/** Firma, které patří hovor (Historie › proklik na hovor). */
export function loadColdLeadByCall(callId: string): Promise<ColdLeadDetail | null> {
  return loadLeadDetail('l.id = (SELECT lead_id FROM cold_calls WHERE id = $1)', callId)
}

async function loadLeadDetail(where: string, param: string): Promise<ColdLeadDetail | null> {
  try {
    const [rows] = await adminDb.batch([
      {
        text: `SELECT l.*, lst.name AS list_name, ${callsJson(DETAIL_CALLS)} AS calls
               FROM cold_leads l LEFT JOIN cold_lists lst ON lst.id = l.list_id
               WHERE ${where}`,
        params: [param],
      },
    ])
    const r = rows[0]
    if (!r) return null
    const created = r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at)
    return { ...mapLeadCore(r), calls: mapCalls(r.calls), createdAt: created }
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}
