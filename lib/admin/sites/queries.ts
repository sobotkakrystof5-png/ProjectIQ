import 'server-only'
import { adminDb, type AdminQuery } from '@/lib/admin/db'
import { likeContains } from '@/lib/security/sql'
import { getPragueTodayISO } from '@/lib/prague-time'
import { buildWebLeadStats, type WebLeadStats } from '@/lib/client-web/stats'
import { pagespeedPoints, type PageSpeedPoint, type UptimeDayRow } from './charts'
import type { PageSpeedScore } from './checks'
import {
  SITE_VIEWS,
  SITE_VIEW_STATUSES,
  isSiteStatus,
  type SiteBilling,
  type SiteStatus,
  type SiteView,
  type WorkKind,
} from './model'

/**
 * Čtení Správy webů (R-210, SW01). Výpis i detail jsou jedna dávka (R-092).
 * Bez migrací 192 a 193 se sekce ukáže jako „čeká na nastavení" a karty u kontaktu
 * a zakázky se nekreslí.
 */

let sitesReady: boolean | null = null

/**
 * Správa jede, až jsou v databázi všechny její migrace (192 model, 193 hlídání);
 * nasazují se spolu (SW05). Zjišťuje se podle poslední tabulky.
 */
export async function isSitesReady(): Promise<boolean> {
  if (sitesReady) return true
  const rows = await adminDb`SELECT to_regclass('public.site_incidents') IS NOT NULL AS ok`
  sitesReady = (rows[0] as { ok: boolean } | undefined)?.ok === true
  return sitesReady
}

/** Jen pro testy. */
export function resetSitesReadyForTests(): void {
  sitesReady = null
}

export type InvoiceState = 'draft' | 'issued' | 'paid' | 'dismissed'

export type SiteSummary = {
  id: string
  name: string
  /** Chybí jen u webu, který čeká na spuštění. */
  url: string | null
  domain: string | null
  status: SiteStatus
  contactId: string
  contactName: string
  projectId: string | null
  projectLabel: string | null
  monthlyPrice: number
  billing: SiteBilling
  includedMinutes: number
  includedArticles: number
  startedOn: string | null
  endedOn: string | null
  /** Práce v aktuálním měsíci (Praha). */
  monthMinutes: number
  monthArticles: number
  recurringId: string | null
  recurringActive: boolean | null
  /** Poslední faktura správy: období a stav. */
  lastInvoice: { period: string; state: InvoiceState } | null
  /** Hlídání (SW02): otevřený výpadek od, poslední kontrola, SSL a doména do. */
  downSince: string | null
  failCause: string | null
  consecutiveFails: number
  lastCheckedAt: string | null
  sslValidTo: string | null
  domainValidTo: string | null
  monitorSms: boolean
}

const SUMMARY_SELECT = `
  SELECT s.id::text, s.name, s.url, s.domain, s.status, s.contact_id::text,
         coalesce(nullif(c.company, ''), c.display_name) AS contact_name,
         s.project_id::text,
         CASE WHEN p.id IS NULL THEN NULL
              ELSE p.client_name || coalesce(' — ' || nullif(p.description, ''), '') END AS project_label,
         s.monthly_price::float AS monthly_price, s.billing, s.included_minutes, s.included_articles,
         to_char(s.started_on, 'YYYY-MM-DD') AS started_on, to_char(s.ended_on, 'YYYY-MM-DD') AS ended_on,
         coalesce((SELECT sum(w.minutes) FROM site_work_log w
                    WHERE w.site_id = s.id AND w.kind <> 'article' AND to_char(w.done_on, 'YYYY-MM') = $1), 0)::int AS month_minutes,
         (SELECT count(*) FROM site_work_log w
           WHERE w.site_id = s.id AND w.kind = 'article' AND to_char(w.done_on, 'YYYY-MM') = $1)::int AS month_articles,
         s.invoice_recurring_id::text AS recurring_id, r.active AS recurring_active,
         last.period AS last_period, last.state AS last_state,
         (SELECT i.started_at::text FROM site_incidents i WHERE i.site_id = s.id AND i.ended_at IS NULL LIMIT 1) AS down_since,
         s.last_fail_cause, s.consecutive_fails, s.last_checked_at::text,
         to_char(s.ssl_valid_to, 'YYYY-MM-DD') AS ssl_valid_to, to_char(s.domain_valid_to, 'YYYY-MM-DD') AS domain_valid_to,
         s.monitor_sms
    FROM managed_sites s
    JOIN contacts c ON c.id = s.contact_id
    LEFT JOIN projects p ON p.id = s.project_id
    LEFT JOIN invoice_recurring r ON r.id = s.invoice_recurring_id
    LEFT JOIN LATERAL (
      SELECT d.period,
             CASE WHEN d.status = 'dismissed' THEN 'dismissed'
                  WHEN i.paid_on IS NOT NULL THEN 'paid'
                  WHEN d.status = 'issued' THEN 'issued'
                  ELSE 'draft' END AS state
        FROM invoice_drafts d
        LEFT JOIN invoices i ON i.id = d.invoice_id
       WHERE s.invoice_recurring_id IS NOT NULL AND d.recurring_id = s.invoice_recurring_id
       ORDER BY d.period DESC NULLS LAST, d.created_at DESC
       LIMIT 1
    ) last ON true`

type SummaryRow = {
  id: string
  name: string
  url: string | null
  domain: string | null
  status: string
  contact_id: string
  contact_name: string
  project_id: string | null
  project_label: string | null
  monthly_price: number
  billing: string
  included_minutes: number
  included_articles: number
  started_on: string | null
  ended_on: string | null
  month_minutes: number
  month_articles: number
  recurring_id: string | null
  recurring_active: boolean | null
  last_period: string | null
  last_state: InvoiceState | null
  down_since: string | null
  last_fail_cause: string | null
  consecutive_fails: number
  last_checked_at: string | null
  ssl_valid_to: string | null
  domain_valid_to: string | null
  monitor_sms: boolean
}

function toSummary(row: SummaryRow): SiteSummary {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    domain: row.domain,
    status: isSiteStatus(row.status) ? row.status : 'active',
    contactId: row.contact_id,
    contactName: row.contact_name,
    projectId: row.project_id,
    projectLabel: row.project_label,
    monthlyPrice: Number(row.monthly_price),
    billing: row.billing === 'yearly' ? 'yearly' : 'monthly',
    includedMinutes: Number(row.included_minutes),
    includedArticles: Number(row.included_articles),
    startedOn: row.started_on,
    endedOn: row.ended_on,
    monthMinutes: Number(row.month_minutes),
    monthArticles: Number(row.month_articles),
    recurringId: row.recurring_id,
    recurringActive: row.recurring_active,
    lastInvoice: row.last_period && row.last_state ? { period: row.last_period, state: row.last_state } : null,
    downSince: row.down_since,
    failCause: row.last_fail_cause,
    consecutiveFails: Number(row.consecutive_fails ?? 0),
    lastCheckedAt: row.last_checked_at,
    sslValidTo: row.ssl_valid_to,
    domainValidTo: row.domain_valid_to,
    monitorSms: row.monitor_sms !== false,
  }
}

export type SitesScreen = {
  available: boolean
  items: SiteSummary[]
  counts: Record<SiteView, number>
}

const EMPTY_COUNTS: Record<SiteView, number> = { vse: 0, ceka: 0, pozastavene: 0, ukoncene: 0 }

/** Výpis Správy: weby v pohledu, hledání podle webu nebo klienta, počty pohledů. Jedno kolo. */
export async function listSites(opts: { view: SiteView; query?: string; month?: string }): Promise<SitesScreen> {
  if (!(await isSitesReady())) return { available: false, items: [], counts: { ...EMPTY_COUNTS } }
  const month = opts.month ?? getPragueTodayISO().slice(0, 7)
  const query = (opts.query ?? '').trim()
  const like = query ? likeContains(query.toLowerCase()) : null
  const [items, counts] = await adminDb.batch([
    {
      text: `${SUMMARY_SELECT}
       WHERE s.status = ANY($2::text[])
         AND ($3::text IS NULL OR lower(s.name) LIKE $3 OR s.domain LIKE $3
              OR lower(c.display_name) LIKE $3 OR lower(coalesce(c.company, '')) LIKE $3)
       ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END,
                lower(s.name)
       LIMIT 300`,
      params: [month, SITE_VIEW_STATUSES[opts.view], like],
    },
    {
      text: `SELECT status, count(*)::int AS n FROM managed_sites GROUP BY status`,
      params: [],
    },
  ])
  const byStatus = new Map((counts as { status: string; n: number }[]).map((r) => [r.status, Number(r.n)]))
  const viewCounts = { ...EMPTY_COUNTS }
  for (const view of SITE_VIEWS) {
    viewCounts[view] = SITE_VIEW_STATUSES[view].reduce((sum, st) => sum + (byStatus.get(st) ?? 0), 0)
  }
  return { available: true, items: (items as SummaryRow[]).map(toSummary), counts: viewCounts }
}

export type WorkEntry = {
  id: string
  doneOn: string
  kind: WorkKind
  text: string
  minutes: number
  visibleToClient: boolean
}

export type SiteInvoice = {
  draftId: string
  period: string | null
  state: InvoiceState
  invoiceId: string | null
  invoiceNumber: string | null
  amount: number | null
}

export type SiteDetail = SiteSummary & {
  note: string
  reportEmail: string | null
  contactEmail: string | null
  contactPhone: string | null
  projectUrl: string | null
  recurring: { id: string; active: boolean; dayOfMonth: number; email: string; label: string } | null
  work: WorkEntry[]
  invoices: SiteInvoice[]
  /** Posledních 10 výpadků. */
  incidents: { id: string; startedAt: string; endedAt: string | null; cause: string | null; smsSent: boolean }[]
  /** Kontroly dostupnosti po pražských dnech, 90 dní (SW03). */
  uptimeRows: UptimeDayRow[]
  /** Poslední PageSpeed: změřeno, kdy se nepovedlo, skóre. `null` = zatím nikdy. */
  pagespeed: { at: string | null; failedAt: string | null; mobile: PageSpeedScore | null; desktop: PageSpeedScore | null } | null
  /** PageSpeed za 12 týdnů pro graf. */
  pagespeedHistory: PageSpeedPoint[]
  /** Poptávky z webu přes zakázku webu (KP17). `null` = web nemá zakázku. */
  webLeads: { stats: WebLeadStats; hasKey: boolean } | null
}

/** Detail webu: údaje, deník (posledních 13 měsíců) a faktury správy. Jedno kolo. */
export async function getSite(id: string, month = getPragueTodayISO().slice(0, 7)): Promise<SiteDetail | null> {
  if (!(await isSitesReady())) return null
  const [base, extra, work, invoices, incidents, uptime, psHistory, leadMonths] = await adminDb.batch([
    { text: `${SUMMARY_SELECT} WHERE s.id = $2::uuid`, params: [month, id] },
    {
      text: `SELECT coalesce(s.note, '') AS note, s.report_email, c.email AS contact_email, c.phone AS contact_phone,
                    p.project_url, r.id::text AS r_id, r.active AS r_active, r.day_of_month AS r_day,
                    r.client_email AS r_email, r.label AS r_label, s.last_pagespeed,
                    EXISTS (SELECT 1 FROM project_web_keys k WHERE k.project_id = s.project_id AND k.revoked_at IS NULL) AS web_key
               FROM managed_sites s
               JOIN contacts c ON c.id = s.contact_id
               LEFT JOIN projects p ON p.id = s.project_id
               LEFT JOIN invoice_recurring r ON r.id = s.invoice_recurring_id
              WHERE s.id = $1::uuid`,
      params: [id],
    },
    {
      text: `SELECT w.id::text, to_char(w.done_on, 'YYYY-MM-DD') AS done_on, w.kind, w.text, w.minutes, w.visible_to_client
               FROM site_work_log w
              WHERE w.site_id = $1::uuid AND w.done_on >= (current_date - interval '13 months')
              ORDER BY w.done_on DESC, w.created_at DESC
              LIMIT 500`,
      params: [id],
    },
    {
      text: `SELECT d.id::text AS draft_id, d.period, d.status, i.id::text AS invoice_id, i.invoice_number,
                    i.amount::float AS amount, i.paid_on IS NOT NULL AS paid
               FROM managed_sites s
               JOIN invoice_drafts d ON d.recurring_id = s.invoice_recurring_id
               LEFT JOIN invoices i ON i.id = d.invoice_id
              WHERE s.id = $1::uuid
              ORDER BY d.period DESC NULLS LAST, d.created_at DESC
              LIMIT 24`,
      params: [id],
    },
    {
      text: `SELECT i.id::text, i.started_at::text, i.ended_at::text, i.cause, i.sms_sent_at IS NOT NULL AS sms
               FROM site_incidents i WHERE i.site_id = $1::uuid ORDER BY i.started_at DESC LIMIT 10`,
      params: [id],
    },
    {
      // Dostupnost po pražských dnech (91 dní, ať je celý i nejstarší den grafu).
      text: `SELECT to_char((c.checked_at AT TIME ZONE 'Europe/Prague')::date, 'YYYY-MM-DD') AS day,
                    count(*)::int AS total, (count(*) FILTER (WHERE c.ok))::int AS ok
               FROM site_checks c
              WHERE c.site_id = $1::uuid AND c.kind = 'uptime' AND c.checked_at >= now() - interval '91 days'
              GROUP BY 1`,
      params: [id],
    },
    {
      text: `SELECT to_char(c.checked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, c.detail
               FROM site_checks c
              WHERE c.site_id = $1::uuid AND c.kind = 'pagespeed' AND c.ok AND c.checked_at >= now() - interval '84 days'
              ORDER BY c.checked_at
              LIMIT 60`,
      params: [id],
    },
    {
      // Poptávky z webu přes zakázku webu, 12 měsíců (jako karta v detailu zakázky).
      text: `SELECT to_char(date_trunc('month', e.created_at AT TIME ZONE 'Europe/Prague'), 'YYYY-MM') AS month,
                    (count(*) FILTER (WHERE e.kind = 'poptavka'))::int AS poptavky,
                    (count(*) FILTER (WHERE e.kind = 'objednavka'))::int AS objednavky
               FROM managed_sites s
               JOIN project_web_events e ON e.project_id = s.project_id
              WHERE s.id = $1::uuid AND NOT e.is_test
                AND e.created_at >= ((date_trunc('month', now() AT TIME ZONE 'Europe/Prague') - interval '11 months') AT TIME ZONE 'Europe/Prague')
              GROUP BY 1`,
      params: [id],
    },
  ])
  const row = base[0] as SummaryRow | undefined
  if (!row) return null
  const x = extra[0] as Record<string, unknown>
  return {
    ...toSummary(row),
    note: String(x.note ?? ''),
    reportEmail: (x.report_email as string | null) ?? null,
    contactEmail: (x.contact_email as string | null) ?? null,
    contactPhone: (x.contact_phone as string | null) ?? null,
    projectUrl: (x.project_url as string | null) ?? null,
    recurring: x.r_id
      ? {
          id: String(x.r_id),
          active: x.r_active === true,
          dayOfMonth: Number(x.r_day),
          email: String(x.r_email ?? ''),
          label: String(x.r_label ?? ''),
        }
      : null,
    work: (work as Record<string, unknown>[]).map((w) => ({
      id: String(w.id),
      doneOn: String(w.done_on),
      kind: w.kind as WorkKind,
      text: String(w.text),
      minutes: Number(w.minutes),
      visibleToClient: w.visible_to_client === true,
    })),
    invoices: (invoices as Record<string, unknown>[]).map((d) => ({
      draftId: String(d.draft_id),
      period: (d.period as string | null) ?? null,
      state:
        d.status === 'dismissed' ? 'dismissed' : d.paid === true ? 'paid' : d.status === 'issued' ? 'issued' : 'draft',
      invoiceId: (d.invoice_id as string | null) ?? null,
      invoiceNumber: (d.invoice_number as string | null) ?? null,
      amount: d.amount === null || d.amount === undefined ? null : Number(d.amount),
    })),
    incidents: (incidents as Record<string, unknown>[]).map((i) => ({
      id: String(i.id),
      startedAt: String(i.started_at),
      endedAt: (i.ended_at as string | null) ?? null,
      cause: (i.cause as string | null) ?? null,
      smsSent: i.sms === true,
    })),
    uptimeRows: (uptime as Record<string, unknown>[]).map((u) => ({ day: String(u.day), total: Number(u.total), ok: Number(u.ok) })),
    pagespeed: toPageSpeed(x.last_pagespeed),
    pagespeedHistory: pagespeedPoints(psHistory as { at: string; detail: unknown }[]),
    webLeads: row.project_id
      ? {
          stats: buildWebLeadStats(leadMonths as { month: unknown; poptavky: unknown; objednavky: unknown }[], month),
          hasKey: x.web_key === true,
        }
      : null,
  }
}

function toPageSpeed(raw: unknown): SiteDetail['pagespeed'] {
  if (!raw || typeof raw !== 'object') return null
  const j = raw as { at?: unknown; failedAt?: unknown; mobile?: unknown; desktop?: unknown }
  const text = (v: unknown) => (typeof v === 'string' ? v : null)
  const score = (v: unknown) => (v && typeof v === 'object' ? (v as PageSpeedScore) : null)
  const out = { at: text(j.at), failedAt: text(j.failedAt), mobile: score(j.mobile), desktop: score(j.desktop) }
  return out.at || out.failedAt ? out : null
}

/** Weby kontaktu (i jeho sloučených) nebo zakázky — pro karty na kontaktu a zakázce. */
export async function sitesFor(target: { contactId?: string; projectId?: string }): Promise<SiteSummary[]> {
  if (!(await isSitesReady())) return []
  const month = getPragueTodayISO().slice(0, 7)
  const where: AdminQuery = target.projectId
    ? { text: `${SUMMARY_SELECT} WHERE s.project_id = $2::uuid ORDER BY s.status = 'ended', lower(s.name)`, params: [month, target.projectId] }
    : {
        text: `${SUMMARY_SELECT}
          WHERE s.contact_id IN (
            SELECT f.id FROM contacts f
             WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = $2::uuid)
                OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = $2::uuid))
          ORDER BY s.status = 'ended', lower(s.name)`,
        params: [month, target.contactId ?? null],
      }
  const [rows] = await adminDb.batch([where])
  return (rows as SummaryRow[]).map(toSummary)
}

/** Předvyplnění nového webu ze zakázky („Převést do správy"). */
export type SitePrefill = {
  projectId: string
  projectLabel: string
  name: string
  url: string
  contactId: string | null
  contactName: string
  contactEmail: string
  contactPhone: string
  existingSiteId: string | null
}

export async function loadSitePrefill(projectId: string): Promise<SitePrefill | null> {
  const ready = await isSitesReady()
  const [rows] = await adminDb.batch([
    {
      text: `SELECT p.id::text, p.client_name, coalesce(p.description, '') AS description, coalesce(p.project_url, '') AS project_url,
                    coalesce(p.client_email, '') AS client_email, coalesce(p.client_phone, '') AS client_phone,
                    c.id::text AS contact_id, coalesce(nullif(c.company, ''), c.display_name) AS contact_name,
                    ${ready ? `(SELECT s.id::text FROM managed_sites s WHERE s.project_id = p.id AND s.status <> 'ended' LIMIT 1)` : 'NULL::text'} AS site_id
               FROM projects p
               LEFT JOIN contacts c ON c.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = p.contact_id)
              WHERE p.id = $1::uuid`,
      params: [projectId],
    },
  ])
  const row = rows[0] as Record<string, string | null> | undefined
  if (!row) return null
  const clientName = String(row.client_name ?? '')
  return {
    projectId: String(row.id),
    projectLabel: row.description ? `${clientName} — ${row.description}` : clientName,
    name: clientName,
    url: String(row.project_url ?? ''),
    contactId: row.contact_id ?? null,
    contactName: row.contact_name ?? clientName,
    contactEmail: String(row.client_email ?? ''),
    contactPhone: String(row.client_phone ?? ''),
    existingSiteId: row.site_id ?? null,
  }
}

export type SitesToday = {
  down: { id: string; domain: string; since: string }[]
  expiring: { id: string; domain: string; kind: 'ssl' | 'domain'; validTo: string }[]
}

/** Problémy webů ve správě pro Dnes (R-211): výpadky a SSL nebo doména do 7 dní. Jedno kolo. */
export async function loadSitesToday(today: string): Promise<SitesToday | null> {
  if (!(await isSitesReady())) return null
  const [down, expiring] = await adminDb.batch([
    {
      text: `SELECT s.id::text, coalesce(s.domain, s.name) AS domain, i.started_at::text AS since
               FROM site_incidents i JOIN managed_sites s ON s.id = i.site_id
              WHERE i.ended_at IS NULL AND s.status = 'active'
              ORDER BY i.started_at LIMIT 10`,
      params: [],
    },
    {
      text: `SELECT s.id::text, coalesce(s.domain, s.name) AS domain, x.kind, to_char(x.valid_to, 'YYYY-MM-DD') AS valid_to
               FROM managed_sites s
               CROSS JOIN LATERAL (VALUES ('ssl', s.ssl_valid_to), ('domain', s.domain_valid_to)) AS x(kind, valid_to)
              WHERE s.status = 'active' AND x.valid_to IS NOT NULL AND x.valid_to <= $1::date + 7
              ORDER BY x.valid_to LIMIT 10`,
      params: [today],
    },
  ])
  const result: SitesToday = {
    down: (down as { id: string; domain: string; since: string }[]).map((r) => ({ id: r.id, domain: r.domain, since: r.since })),
    expiring: (expiring as { id: string; domain: string; kind: 'ssl' | 'domain'; valid_to: string }[]).map((r) => ({
      id: r.id,
      domain: r.domain,
      kind: r.kind,
      validTo: r.valid_to,
    })),
  }
  return result.down.length + result.expiring.length > 0 ? result : null
}
