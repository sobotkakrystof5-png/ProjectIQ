import 'server-only'
import { z } from 'zod'
import { adminDb, q, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { pragueToday } from '@/lib/ws/time'
import {
  CLIENT_REPORT_NOTE_MAX,
  buildClientReport,
  dueReportMonth,
  finishedReportMonths,
  isReportMonth,
  parseClientReport,
  previousReportMonth,
  reportMonthEnd,
  reportMonthLabel,
  type ClientReportData,
  type ClientReportDayRow,
  type ClientReportWeb,
} from './client-report-model'

/**
 * Reklamy pro klienty (R-205, RK07, plán oddíl 20).
 *
 * - Účet klienta se přiřadí k zakázce (`setAdsAccountClient`); kontakt se
 *   převezme ze zakázky, takže údaje klienta zůstávají na jednom místě (R-141).
 * - Zpráva za ukončený měsíc: náhled se počítá živě z čísel Mety, při
 *   zveřejnění se zmrazí do `ads_client_reports.data` a v „Co se dělo"
 *   zakázky vznikne krátká zpráva (klient ji uvidí i na Přehledu). Zpět zprávu
 *   stáhne a krátkou zprávu smaže.
 * - Klient čte jen zveřejněné snímky přes `portal.ads_reports` (migrace 189).
 */

const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : null)
const day = (v: unknown): string | null => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? v.slice(0, 10) : null)
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v))

/** Název zakázky stejně jako v klientském prostoru (R-156): „firma · druh práce". */
export const PROJECT_LABEL_SQL = (alias: string) =>
  `CASE WHEN nullif(btrim(coalesce(${alias}.service_type, '')), '') IS NULL THEN coalesce(${alias}.client_name, 'Zakázka')
        ELSE coalesce(${alias}.client_name, 'Zakázka') || ' · ' || btrim(${alias}.service_type) END`

// ─── Přiřazení účtu k zakázce ───────────────────────────────────────────────

export interface ClientProjectOption {
  id: string
  label: string
}

/** Zakázky klientů pro výběr u účtu (bez osobních projektů a nepotvrzených poptávek). */
export async function listClientProjects(): Promise<ClientProjectOption[]> {
  try {
    const rows = await adminDb.batch([
      {
        text: `SELECT p.id::text, ${PROJECT_LABEL_SQL('p')} AS label FROM projects p
               WHERE coalesce(p.project_type, 'client') <> 'personal' AND NOT coalesce(p.lead_pending, false)
               ORDER BY p.created_at DESC LIMIT 300`,
        params: [],
      },
    ])
    return rows[0].map((r) => ({ id: String(r.id), label: String(r.label) }))
  } catch (err) {
    if (isMissingSchema(err)) return []
    throw err
  }
}

export type ClientAccountResult = { ok: true; message: string } | { ok: false; error: string }

const AssignInput = z.object({ id: z.string().uuid(), projectId: z.string().uuid().nullable() })

/**
 * Účet patří klientovi z dané zakázky (`projectId`), nebo bez zakázky
 * (`null`: klient platí reklamy sám, ale zprávu zatím nedostává).
 */
export async function setAdsAccountClient(input: unknown): Promise<ClientAccountResult> {
  const parsed = AssignInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Neplatná volba.' }
  const { id, projectId } = parsed.data
  if (projectId) {
    const rows = await adminDb.batch([
      {
        text: `UPDATE ads_accounts a SET owner = 'client', project_id = p.id, contact_id = coalesce(c.merged_into, p.contact_id)
               FROM projects p LEFT JOIN contacts c ON c.id = p.contact_id
               WHERE a.id = $1::uuid AND NOT a.is_demo AND p.id = $2::uuid
                 AND coalesce(p.project_type, 'client') <> 'personal'
               RETURNING ${PROJECT_LABEL_SQL('p')} AS label`,
        params: [id, projectId],
      },
    ])
    if (!rows[0][0]) return { ok: false, error: 'Účet nebo zakázka se nenašly.' }
    return { ok: true, message: `Účet patří k zakázce ${String(rows[0][0].label)}. Útrata se do Nákladů nezapisuje.` }
  }
  const rows = await adminDb`
    UPDATE ads_accounts SET owner = 'client', project_id = NULL, contact_id = NULL
    WHERE id = ${id}::uuid AND NOT is_demo RETURNING id`
  if (!rows[0]) return { ok: false, error: 'Účet se nenašel.' }
  return { ok: true, message: 'Účet už není u žádné zakázky. Zprávy klientovi se nepřipravují.' }
}

// ─── Výpočet zprávy ─────────────────────────────────────────────────────────

interface ReportAccount {
  id: string
  name: string
  currency: string
  projectId: string
}

/** Poptávky z webu zakázky za měsíc (KP17). `null` = web napojený není nebo tabulky chybí. */
async function loadWeb(projectId: string, month: string): Promise<ClientReportWeb | null> {
  const prev = previousReportMonth(month)
  try {
    const rows = await adminDb.batch([
      q`SELECT
          EXISTS (SELECT 1 FROM project_web_keys k WHERE k.project_id = ${projectId}::uuid AND k.revoked_at IS NULL) AS has_key,
          count(e.id) FILTER (WHERE e.kind = 'poptavka' AND e.created_at >= (${`${month}-01`}::date::timestamp AT TIME ZONE 'Europe/Prague')) AS requests,
          count(e.id) FILTER (WHERE e.kind = 'objednavka' AND e.created_at >= (${`${month}-01`}::date::timestamp AT TIME ZONE 'Europe/Prague')) AS orders,
          count(e.id) FILTER (WHERE e.created_at < (${`${month}-01`}::date::timestamp AT TIME ZONE 'Europe/Prague')) AS previous
        FROM project_web_events e
        WHERE e.project_id = ${projectId}::uuid AND NOT e.is_test
          AND e.created_at >= (${`${prev}-01`}::date::timestamp AT TIME ZONE 'Europe/Prague')
          AND e.created_at < ((${`${month}-01`}::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague')`,
    ])
    const r = rows[0][0] ?? {}
    const requests = num(r.requests)
    const orders = num(r.orders)
    const previous = num(r.previous)
    if (r.has_key !== true && requests + orders + previous === 0) return null
    return { requests, orders, previous }
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}

/** Spočítá zprávu účtu za měsíc z uložených čísel Mety (bez sítě). */
export async function computeClientReport(account: Pick<ReportAccount, 'id' | 'currency' | 'projectId'>, month: string): Promise<ClientReportData> {
  const prev = previousReportMonth(month)
  const [rows, names] = await adminDb.batch([
    q`SELECT external_id, day::text AS day, spend, impressions, link_clicks, results, result_type, leads
      FROM ads_insights_daily
      WHERE account_id = ${account.id}::uuid AND level = 'campaign'
        AND day BETWEEN ${`${prev}-01`}::date AND ${reportMonthEnd(month)}::date`,
    q`SELECT external_id, name FROM ads_campaigns WHERE account_id = ${account.id}::uuid`,
  ])
  const mapped: ClientReportDayRow[] = rows.map((r) => ({
    externalId: String(r.external_id),
    day: String(r.day),
    spend: num(r.spend),
    impressions: num(r.impressions),
    linkClicks: num(r.link_clicks),
    results: num(r.results),
    resultType: typeof r.result_type === 'string' ? r.result_type : null,
    leads: num(r.leads),
  }))
  const web = await loadWeb(account.projectId, month)
  return buildClientReport({
    month,
    currency: account.currency,
    rows: mapped.filter((r) => r.day.startsWith(month)),
    previousRows: mapped.filter((r) => r.day.startsWith(prev)),
    names: new Map(names.map((r) => [String(r.external_id), String(r.name)])),
    web,
  })
}

// ─── Obrazovka Reklamy › Klienti ────────────────────────────────────────────

export interface ClientReportState {
  id: string
  month: string
  status: 'draft' | 'published'
  note: string
  publishedAt: string | null
}

export interface ClientAccountView {
  id: string
  name: string
  currency: string
  projectId: string | null
  projectLabel: string | null
  /** Zakázka je v klientském prostoru (jinak klient zprávu neuvidí). */
  inPortal: boolean
  /** Den, od kdy má účet čísla (první den s daty, jinak připojení). */
  since: string | null
  reports: ClientReportState[]
}

export interface ClientMonthRow {
  month: string
  label: string
  state: 'published' | 'draft' | 'none'
  publishedAt: string | null
}

export type ClientReportsScreen =
  | { available: false }
  | {
      available: true
      accounts: ClientAccountView[]
      account: ClientAccountView | null
      months: ClientMonthRow[]
      month: string | null
      report: ClientReportState | null
      /** Živý náhled (koncept) nebo zmrazený snímek (zveřejněná). */
      preview: ClientReportData | null
    }

async function inPortalSet(projectIds: string[]): Promise<Set<string>> {
  if (projectIds.length === 0) return new Set()
  try {
    const rows = await adminDb.batch([{ text: 'SELECT id::text FROM portal.projects WHERE id = ANY($1::uuid[])', params: [projectIds] }])
    return new Set(rows[0].map((r) => String(r.id)))
  } catch (err) {
    if (isMissingSchema(err)) return new Set()
    throw err
  }
}

/** Klientské účty s jejich zprávami; jedním požadavkem (R-092), prostor zvlášť (jiné schéma). */
export async function loadClientAccounts(): Promise<ClientAccountView[] | null> {
  let rows: AdminRow[][]
  try {
    rows = await adminDb.batch([
      {
        text: `SELECT a.id::text, a.name, a.currency, a.project_id::text,
                      CASE WHEN p.id IS NULL THEN NULL ELSE ${PROJECT_LABEL_SQL('p')} END AS project_label,
                      coalesce((SELECT min(i.day) FROM ads_insights_daily i WHERE i.account_id = a.id AND i.level = 'campaign'),
                               (a.created_at AT TIME ZONE 'Europe/Prague')::date) AS since
               FROM ads_accounts a LEFT JOIN projects p ON p.id = a.project_id
               WHERE a.active AND NOT a.is_demo AND a.owner = 'client'
               ORDER BY a.created_at`,
        params: [],
      },
      {
        text: `SELECT r.id::text, r.account_id::text, to_char(r.month, 'YYYY-MM') AS month, r.status, r.note, r.published_at
               FROM ads_client_reports r JOIN ads_accounts a ON a.id = r.account_id
               WHERE a.active AND a.owner = 'client' ORDER BY r.month DESC`,
        params: [],
      },
    ])
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
  const reports = new Map<string, ClientReportState[]>()
  for (const r of rows[1]) {
    const list = reports.get(String(r.account_id)) ?? []
    list.push({
      id: String(r.id),
      month: String(r.month),
      status: r.status === 'published' ? 'published' : 'draft',
      note: typeof r.note === 'string' ? r.note : '',
      publishedAt: iso(r.published_at),
    })
    reports.set(String(r.account_id), list)
  }
  const portal = await inPortalSet(rows[0].map((r) => r.project_id).filter((v): v is string => typeof v === 'string'))
  return rows[0].map((r) => ({
    id: String(r.id),
    name: String(r.name),
    currency: String(r.currency),
    projectId: typeof r.project_id === 'string' ? r.project_id : null,
    projectLabel: typeof r.project_label === 'string' ? r.project_label : null,
    inPortal: typeof r.project_id === 'string' && portal.has(r.project_id),
    since: day(r.since),
    reports: reports.get(String(r.id)) ?? [],
  }))
}

export async function loadClientReportsScreen(accountId: string | null, month: string | null, now: Date = new Date()): Promise<ClientReportsScreen> {
  const accounts = await loadClientAccounts()
  if (!accounts) return { available: false }
  const account = (accountId ? accounts.find((a) => a.id === accountId) : null) ?? accounts[0] ?? null
  if (!account) return { available: true, accounts, account: null, months: [], month: null, report: null, preview: null }

  const today = pragueToday(now)
  const byMonth = new Map(account.reports.map((r) => [r.month, r]))
  const list = finishedReportMonths(today, account.since)
  for (const r of account.reports) if (!list.includes(r.month) && r.status === 'published') list.push(r.month)
  list.sort((a, b) => (a < b ? 1 : -1))
  const months: ClientMonthRow[] = list.map((m) => {
    const r = byMonth.get(m)
    return { month: m, label: reportMonthLabel(m), state: r ? r.status : 'none', publishedAt: r?.publishedAt ?? null }
  })
  const chosen = month && list.includes(month) ? month : (list[0] ?? null)
  const report = chosen ? (byMonth.get(chosen) ?? null) : null

  let preview: ClientReportData | null = null
  if (chosen && account.projectId) {
    if (report?.status === 'published') {
      const rows = await adminDb`SELECT data FROM ads_client_reports WHERE id = ${report.id}::uuid`
      preview = parseClientReport(rows[0]?.data)
    } else {
      preview = await computeClientReport({ id: account.id, currency: account.currency, projectId: account.projectId }, chosen)
    }
  }
  return { available: true, accounts, account, months, month: chosen, report, preview }
}

// ─── Koncept, zveřejnění, stažení ───────────────────────────────────────────

const NoteInput = z.object({
  accountId: z.string().uuid(),
  month: z.string().refine(isReportMonth),
  note: z.string().max(CLIENT_REPORT_NOTE_MAX, `Text může mít nejvýš ${CLIENT_REPORT_NOTE_MAX} znaků.`).transform((s) => s.trim()),
})

export type ClientReportResult = { ok: true; message: string; id?: string } | { ok: false; error: string }

async function reportAccount(accountId: string): Promise<ReportAccount | null> {
  const rows = await adminDb`
    SELECT id::text, name, currency, project_id::text FROM ads_accounts
    WHERE id = ${accountId}::uuid AND active AND NOT is_demo AND owner = 'client' AND project_id IS NOT NULL`
  const r = rows[0]
  return r ? { id: String(r.id), name: String(r.name), currency: String(r.currency), projectId: String(r.project_id) } : null
}

const finished = (month: string, now: Date): boolean => month < pragueToday(now).slice(0, 7)

/** Uloží rozepsané slovo od vás (koncept). Zveřejněnou zprávu nemění. */
export async function saveClientReportNote(input: unknown, now: Date = new Date()): Promise<ClientReportResult> {
  const parsed = NoteInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatná data.' }
  const { accountId, month, note } = parsed.data
  if (!finished(month, now)) return { ok: false, error: 'Zprávu jde připravit až za ukončený měsíc.' }
  const account = await reportAccount(accountId)
  if (!account) return { ok: false, error: 'Účet není přiřazený k zakázce klienta.' }
  const rows = await adminDb`
    INSERT INTO ads_client_reports (account_id, project_id, month, currency, note)
    VALUES (${account.id}::uuid, ${account.projectId}::uuid, ${`${month}-01`}::date, ${account.currency}, ${note})
    ON CONFLICT (account_id, month) DO UPDATE SET note = EXCLUDED.note, project_id = EXCLUDED.project_id, updated_at = now()
    WHERE ads_client_reports.status = 'draft'
    RETURNING id::text`
  if (!rows[0]) return { ok: false, error: 'Zpráva je zveřejněná. Pro úpravu ji nejdřív stáhněte.' }
  return { ok: true, id: String(rows[0].id), message: 'Uloženo.' }
}

function activityBody(data: ClientReportData, note: string): string {
  const lines = data.sentences.slice(0, 3)
  const parts = [...lines]
  if (note) parts.push('', note)
  parts.push('', 'Celá zpráva s čísly je v detailu projektu v části Reklamy.')
  return parts.join('\n').slice(0, 4000)
}

/**
 * Zveřejní zprávu: spočítá čísla, zmrazí je, uloží slovo od vás a založí
 * krátkou zprávu v „Co se dělo" zakázky. Jedna dávka = jedna transakce.
 */
export async function publishClientReport(input: unknown, now: Date = new Date()): Promise<ClientReportResult> {
  const parsed = NoteInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatná data.' }
  const { accountId, month, note } = parsed.data
  if (!finished(month, now)) return { ok: false, error: 'Zprávu jde zveřejnit až za ukončený měsíc.' }
  const account = await reportAccount(accountId)
  if (!account) return { ok: false, error: 'Účet není přiřazený k zakázce klienta.' }
  const data = await computeClientReport(account, month)
  const title = `Zpráva o reklamách za ${reportMonthLabel(month)}`
  const monthDate = `${month}-01`
  const [rows] = await adminDb.batch([
    q`WITH guard AS (
        SELECT 1 WHERE NOT EXISTS (
          SELECT 1 FROM ads_client_reports WHERE account_id = ${account.id}::uuid AND month = ${monthDate}::date AND status = 'published')
      ), act AS (
        INSERT INTO project_activity (project_id, status, source, kind, title, body, published_at)
        SELECT ${account.projectId}::uuid, 'published', 'system', 'done', ${title}, ${activityBody(data, note)}, now() FROM guard
        RETURNING id
      )
      INSERT INTO ads_client_reports (account_id, project_id, month, currency, status, data, note, activity_id, published_at)
      SELECT ${account.id}::uuid, ${account.projectId}::uuid, ${monthDate}::date, ${account.currency}, 'published',
             ${JSON.stringify(data)}::jsonb, ${note}, act.id, now()
      FROM act
      ON CONFLICT (account_id, month) DO UPDATE SET
        status = 'published', data = EXCLUDED.data, note = EXCLUDED.note, activity_id = EXCLUDED.activity_id,
        project_id = EXCLUDED.project_id, currency = EXCLUDED.currency, published_at = EXCLUDED.published_at, updated_at = now()
      RETURNING id::text`,
  ])
  if (!rows[0]) return { ok: false, error: 'Zpráva za tenhle měsíc už je zveřejněná.' }
  return { ok: true, id: String(rows[0].id), message: `Zpráva za ${reportMonthLabel(month)} je v klientském prostoru.` }
}

const IdInput = z.string().uuid()

/** Stáhne zprávu z klientského prostoru (Zpět): zpátky koncept, slovo od vás zůstane, krátká zpráva zmizí. */
export async function unpublishClientReport(id: unknown): Promise<ClientReportResult> {
  const parsed = IdInput.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Zpráva se nenašla.' }
  const [rows] = await adminDb.batch([
    q`WITH old AS (
        SELECT id, activity_id FROM ads_client_reports WHERE id = ${parsed.data}::uuid AND status = 'published'
      ), r AS (
        UPDATE ads_client_reports SET status = 'draft', data = '{}'::jsonb, published_at = NULL, activity_id = NULL, updated_at = now()
        WHERE id IN (SELECT id FROM old)
        RETURNING month
      ), gone AS (
        DELETE FROM project_activity WHERE id IN (SELECT activity_id FROM old WHERE activity_id IS NOT NULL)
      )
      SELECT to_char(month, 'YYYY-MM') AS month FROM r`,
  ])
  if (!rows[0]) return { ok: false, error: 'Zpráva už zveřejněná není.' }
  return { ok: true, id: parsed.data, message: `Zpráva za ${reportMonthLabel(String(rows[0].month))} je stažená, klient ji už nevidí.` }
}

// ─── Připomínka na Dnes ─────────────────────────────────────────────────────

/** Dotaz: kolik klientských účtů s útratou v minulém měsíci ještě nemá zveřejněnou zprávu. */
export function reportsDueQuery(now: Date = new Date()) {
  const month = dueReportMonth(pragueToday(now))
  if (!month) return { text: 'SELECT 0::int AS n', params: [] as unknown[] }
  return q`SELECT count(*)::int AS n FROM ads_accounts a
    WHERE a.active AND NOT a.is_demo AND a.owner = 'client' AND a.project_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM ads_insights_daily i WHERE i.account_id = a.id AND i.level = 'campaign'
                  AND i.day BETWEEN ${`${month}-01`}::date AND ${reportMonthEnd(month)}::date AND i.spend > 0)
      AND NOT EXISTS (SELECT 1 FROM ads_client_reports r WHERE r.account_id = a.id AND r.month = ${`${month}-01`}::date AND r.status = 'published')`
}
