import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { cancelDeferred } from '@/lib/admin/deferred'
import { sendPlainEmailWithId } from '@/lib/email'
import { getPragueTodayISO } from '@/lib/prague-time'
import { uptimePct } from './charts'
import { isSitesReady } from './queries'
import { parseReportData, previousPeriod, reportEmailText, type SiteReportData } from './report-model'
import { REPORT_TOKEN_RE, newReportToken, reportTokenHash, reportUrl } from './report-token'
import type { WorkKind } from './model'

/**
 * Měsíční zpráva o webu pro klienta (R-213, SW04).
 *
 *  - `prepareMonthlyReports` (denní cron `send-reminders`): ke každému webu ve
 *    správě koncept za minulý měsíc, jednou (UNIQUE web + měsíc). Čísla se
 *    zmrazí do `data` a pak už se nemění.
 *  - Nic neodejde samo (D-SW9): Poslat zapíše `send_to` a záměr do fronty
 *    `admin_deferred` s odkladem 15 s na Zpět; `sendReportNow` pošle e-mail
 *    s odkazem `/zprava/<token>` a teprve pak je zpráva `sent`.
 *  - Odkaz ukáže jen odeslanou zprávu webu, jehož správa neskončila.
 */

export const REPORT_SEND_DELAY_MS = 15_000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

let reportsReady: boolean | null = null

/** Migrace 194 proběhla? */
export async function isReportsReady(): Promise<boolean> {
  if (reportsReady === true) return true
  if (!(await isSitesReady())) return false
  const rows = await adminDb`SELECT to_regclass('public.site_reports') IS NOT NULL AS ok`
  reportsReady = rows[0]?.ok === true
  return reportsReady
}

export function resetReportsReadyForTests(): void {
  reportsReady = null
}

export type ReportResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

// ─── Koncepty ─────────────────────────────────────────────────────────────────

/**
 * Spočítá čísla jednoho webu za měsíc (pražské hranice) a vrátí je k zmrazení.
 * Jedno kolo do databáze.
 */
export async function computeReportData(siteId: string, period: string): Promise<SiteReportData | null> {
  const [site, uptime, incidents, work, pagespeed, leads] = await adminDb.batch([
    {
      text: `SELECT s.name, coalesce(s.domain, '') AS domain, coalesce(s.url, '') AS url, s.project_id::text,
                    s.included_minutes, s.included_articles,
                    to_char(s.ssl_valid_to, 'YYYY-MM-DD') AS ssl_valid_to, to_char(s.domain_valid_to, 'YYYY-MM-DD') AS domain_valid_to
               FROM managed_sites s WHERE s.id = $1::uuid`,
      params: [siteId],
    },
    {
      text: `SELECT count(*)::int AS total, (count(*) FILTER (WHERE ok))::int AS ok
               FROM site_checks WHERE site_id = $1::uuid AND kind = 'uptime'
                AND checked_at >= ($2 || '-01')::timestamp AT TIME ZONE 'Europe/Prague' AND checked_at < (($2 || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague'`,
      params: [siteId, period],
    },
    {
      // Výpadky, které do měsíce zasáhly; minuty jen z části uvnitř měsíce.
      text: `SELECT count(*)::int AS count,
                    coalesce(sum(extract(epoch FROM (least(coalesce(ended_at, now()), (($2 || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague') - greatest(started_at, ($2 || '-01')::timestamp AT TIME ZONE 'Europe/Prague'))) / 60), 0)::float AS minutes
               FROM site_incidents
              WHERE site_id = $1::uuid AND started_at < (($2 || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague' AND coalesce(ended_at, now()) > ($2 || '-01')::timestamp AT TIME ZONE 'Europe/Prague'`,
      params: [siteId, period],
    },
    {
      text: `SELECT to_char(done_on, 'YYYY-MM-DD') AS done_on, kind, text, minutes
               FROM site_work_log
              WHERE site_id = $1::uuid AND visible_to_client AND to_char(done_on, 'YYYY-MM') = $2
              ORDER BY done_on, created_at
              LIMIT 200`,
      params: [siteId, period],
    },
    {
      text: `SELECT detail FROM site_checks
              WHERE site_id = $1::uuid AND kind = 'pagespeed' AND ok AND checked_at < (($2 || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague'
              ORDER BY checked_at DESC LIMIT 1`,
      params: [siteId, period],
    },
    {
      text: `SELECT (count(*) FILTER (WHERE e.kind = 'poptavka'))::int AS poptavky,
                    (count(*) FILTER (WHERE e.kind = 'objednavka'))::int AS objednavky
               FROM managed_sites s
               JOIN project_web_events e ON e.project_id = s.project_id
              WHERE s.id = $1::uuid AND NOT e.is_test AND e.created_at >= ($2 || '-01')::timestamp AT TIME ZONE 'Europe/Prague' AND e.created_at < (($2 || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague'`,
      params: [siteId, period],
    },
  ])
  const s = site[0] as Record<string, unknown> | undefined
  if (!s) return null
  const u = (uptime[0] ?? {}) as { total?: number; ok?: number }
  const total = Number(u.total ?? 0)
  const ok = Number(u.ok ?? 0)
  const inc = (incidents[0] ?? {}) as { count?: number; minutes?: number }
  const workRows = (work as Record<string, unknown>[]).map((w) => ({
    doneOn: String(w.done_on),
    kind: w.kind as WorkKind,
    text: String(w.text),
    minutes: Number(w.minutes),
  }))
  const psDetail = (pagespeed[0]?.detail ?? null) as { mobile?: { score?: number } | null; desktop?: { score?: number } | null } | null
  const l = (leads[0] ?? {}) as { poptavky?: number; objednavky?: number }
  return {
    v: 1,
    period,
    siteName: String(s.name),
    domain: String(s.domain),
    url: String(s.url),
    uptime: { pct: uptimePct(total, ok), total, failed: total - ok },
    incidents: { count: Number(inc.count ?? 0), minutes: Math.round(Number(inc.minutes ?? 0)) },
    sslValidTo: (s.ssl_valid_to as string | null) ?? null,
    domainValidTo: (s.domain_valid_to as string | null) ?? null,
    pagespeed: psDetail ? { mobile: psDetail.mobile?.score ?? null, desktop: psDetail.desktop?.score ?? null } : null,
    work: workRows,
    minutes: workRows.filter((w) => w.kind !== 'article').reduce((a, w) => a + w.minutes, 0),
    articles: workRows.filter((w) => w.kind === 'article').length,
    includedMinutes: Number(s.included_minutes),
    includedArticles: Number(s.included_articles),
    leads: s.project_id ? { poptavky: Number(l.poptavky ?? 0), objednavky: Number(l.objednavky ?? 0) } : null,
  }
}

/**
 * Koncepty za minulý měsíc ke všem webům ve správě, které v něm už běžely.
 * Volá ho denní cron; web, který koncept má, se přeskočí (jednou za měsíc).
 * Vrací počet nových konceptů.
 */
export async function prepareMonthlyReports(today: string = getPragueTodayISO()): Promise<number> {
  if (!(await isReportsReady())) return 0
  const period = previousPeriod(today)
  const due = await adminDb<{ id: string }>`
    SELECT s.id::text FROM managed_sites s
     WHERE s.status = 'active' AND s.url IS NOT NULL
       AND (s.started_on IS NULL OR s.started_on < (${period} || '-01')::date + interval '1 month')
       AND NOT EXISTS (SELECT 1 FROM site_reports r WHERE r.site_id = s.id AND r.period = ${period})
     ORDER BY s.created_at
     LIMIT 200`
  let created = 0
  for (const { id } of due) {
    const data = await computeReportData(id, period)
    if (!data) continue
    const rows = await adminDb`
      INSERT INTO site_reports (site_id, period, data) VALUES (${id}::uuid, ${period}, ${JSON.stringify(data)}::jsonb)
      ON CONFLICT (site_id, period) DO NOTHING RETURNING id`
    created += rows.length
  }
  return created
}

/** Koncept za minulý měsíc k jednomu webu ručně (třeba web přidaný po 1. dni). */
export async function prepareSiteReport(siteId: string, today: string = getPragueTodayISO()): Promise<ReportResult<{ id: string }>> {
  const period = previousPeriod(today)
  const site = await adminDb<{ status: string }>`SELECT status FROM managed_sites WHERE id = ${siteId}::uuid`
  if (!site[0]) return { ok: false, error: 'Web nenalezen.' }
  if (site[0].status !== 'active') return { ok: false, error: 'Zprávu jde připravit jen u webu ve správě.' }
  const data = await computeReportData(siteId, period)
  if (!data) return { ok: false, error: 'Web nenalezen.' }
  const rows = await adminDb<{ id: string }>`
    INSERT INTO site_reports (site_id, period, data) VALUES (${siteId}::uuid, ${period}, ${JSON.stringify(data)}::jsonb)
    ON CONFLICT (site_id, period) DO NOTHING RETURNING id::text`
  return rows[0] ? { ok: true, id: rows[0].id } : { ok: false, error: 'Zpráva za minulý měsíc už je.' }
}

/** Načte čísla konceptu znovu (třeba po dopsání deníku). Odeslaná zpráva se nemění. */
export async function refreshReportData(id: string): Promise<ReportResult> {
  const rows = await adminDb<{ site_id: string; period: string }>`
    SELECT site_id::text, period FROM site_reports WHERE id = ${id}::uuid AND status = 'draft'`
  const row = rows[0]
  if (!row) return { ok: false, error: 'Odeslanou zprávu už změnit nejde.' }
  const data = await computeReportData(row.site_id, row.period)
  if (!data) return { ok: false, error: 'Web nenalezen.' }
  const updated = await adminDb`
    UPDATE site_reports SET data = ${JSON.stringify(data)}::jsonb, updated_at = now() WHERE id = ${id}::uuid AND status = 'draft' RETURNING id`
  return updated[0] ? { ok: true } : { ok: false, error: 'Odeslanou zprávu už změnit nejde.' }
}

// ─── Admin ────────────────────────────────────────────────────────────────────

export type SiteReport = {
  id: string
  siteId: string
  period: string
  status: 'draft' | 'sent'
  data: SiteReportData | null
  intro: string
  sendTo: string | null
  sentAt: string | null
  sentTo: string | null
}

function toReport(r: Record<string, unknown>): SiteReport {
  return {
    id: String(r.id),
    siteId: String(r.site_id),
    period: String(r.period),
    status: r.status === 'sent' ? 'sent' : 'draft',
    data: parseReportData(r.data),
    intro: String(r.intro ?? ''),
    sendTo: (r.send_to as string | null) ?? null,
    sentAt: (r.sent_at as string | null) ?? null,
    sentTo: (r.sent_to as string | null) ?? null,
  }
}

const REPORT_COLUMNS = `r.id::text, r.site_id::text, r.period, r.status, r.data, r.intro, r.send_to, r.sent_at::text, r.sent_to`

/** Zprávy webu pro záložku Zprávy, nejnovější první, a kam se posílají. */
export async function listSiteReports(siteId: string): Promise<{ reports: SiteReport[]; recipient: string | null } | null> {
  if (!(await isReportsReady())) return null
  const [reports, who] = await adminDb.batch([
    { text: `SELECT ${REPORT_COLUMNS} FROM site_reports r WHERE r.site_id = $1::uuid ORDER BY r.period DESC LIMIT 36`, params: [siteId] },
    {
      text: `SELECT coalesce(nullif(s.report_email, ''), c.email) AS email
               FROM managed_sites s JOIN contacts c ON c.id = s.contact_id WHERE s.id = $1::uuid`,
      params: [siteId],
    },
  ])
  const email = (who[0]?.email as string | null | undefined) ?? null
  return { reports: (reports as Record<string, unknown>[]).map(toReport), recipient: email && EMAIL_RE.test(email) ? email : null }
}

/** Úvod od Kryštofa; jen u konceptu. */
export async function saveReportIntro(id: string, intro: string): Promise<ReportResult> {
  const text = intro.trim().slice(0, 2000)
  const rows = await adminDb`
    UPDATE site_reports SET intro = ${text}, updated_at = now() WHERE id = ${id}::uuid AND status = 'draft' RETURNING id`
  return rows[0] ? { ok: true } : { ok: false, error: 'Odeslanou zprávu už upravit nejde.' }
}

/**
 * Označí koncept k odeslání (komu: e-mail pro zprávy u webu, jinak e-mail
 * kontaktu). Vlastní odeslání udělá fronta po odkladu na Zpět.
 */
export async function markReportForSend(id: string): Promise<ReportResult<{ to: string }>> {
  const rows = await adminDb<{ email: string | null; status: string }>`
    SELECT coalesce(nullif(s.report_email, ''), c.email) AS email, r.status
      FROM site_reports r
      JOIN managed_sites s ON s.id = r.site_id
      JOIN contacts c ON c.id = s.contact_id
     WHERE r.id = ${id}::uuid`
  const row = rows[0]
  if (!row) return { ok: false, error: 'Zpráva nenalezena.' }
  if (row.status !== 'draft') return { ok: false, error: 'Zpráva už odešla.' }
  const to = (row.email ?? '').trim()
  if (!EMAIL_RE.test(to) || to.length > 254) {
    return { ok: false, error: 'U webu ani u klienta není e-mail. Doplňte ho v Upravit (E-mail pro zprávy).' }
  }
  const marked = await adminDb`
    UPDATE site_reports SET send_to = ${to}, updated_at = now() WHERE id = ${id}::uuid AND status = 'draft' RETURNING id`
  return marked[0] ? { ok: true, to } : { ok: false, error: 'Zpráva už odešla.' }
}

/** Zpět: zruší záměr a značku „čeká na odeslání" (odeslanou zprávu vrátit nejde). */
export async function cancelReportSend(id: string): Promise<{ stopped: boolean }> {
  await cancelDeferred('site_report_send', id)
  const rows = await adminDb`
    UPDATE site_reports SET send_to = NULL, updated_at = now() WHERE id = ${id}::uuid AND status = 'draft' AND send_to IS NOT NULL RETURNING id`
  return { stopped: rows.length > 0 }
}

/** Koncepty za měsíc, které jde poslat hned (mají komu). */
export async function readyDraftIds(period: string): Promise<string[]> {
  const rows = await adminDb<{ id: string }>`
    SELECT r.id::text FROM site_reports r
      JOIN managed_sites s ON s.id = r.site_id
      JOIN contacts c ON c.id = s.contact_id
     WHERE r.status = 'draft' AND r.period = ${period} AND r.send_to IS NULL AND s.status = 'active'
       AND coalesce(nullif(s.report_email, ''), c.email) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     ORDER BY s.name
     LIMIT 200`
  return rows.map((r) => r.id)
}

/** Kolik konceptů čeká (pro Dnes a výpis). */
export async function draftReportCount(): Promise<number> {
  if (!(await isReportsReady())) return 0
  const rows = await adminDb<{ n: number }>`
    SELECT count(*)::int AS n FROM site_reports r JOIN managed_sites s ON s.id = r.site_id
     WHERE r.status = 'draft' AND s.status = 'active'`
  return Number(rows[0]?.n ?? 0)
}

/**
 * Obsluha fronty: zprávu nejdřív zabere (koncept → odeslaná s otiskem tokenu),
 * pak pošle e-mail. Když e-mail neprojde, vrátí ji do konceptu a fronta to
 * zkusí znovu. Zrušený záměr (Zpět) nemá `send_to`, takže nic nepošle.
 */
export async function sendReportNow(id: string, today: string = getPragueTodayISO()): Promise<'sent' | 'cancelled'> {
  const { token, hash } = newReportToken()
  const claimed = await adminDb<{ data: unknown; intro: string; send_to: string }>`
    UPDATE site_reports SET status = 'sent', token_hash = ${hash}, sent_at = now(), sent_to = send_to, updated_at = now()
     WHERE id = ${id}::uuid AND status = 'draft' AND send_to IS NOT NULL
       AND EXISTS (SELECT 1 FROM managed_sites s WHERE s.id = site_id AND s.status <> 'ended')
    RETURNING data, intro, send_to`
  const row = claimed[0]
  if (!row) return 'cancelled'
  const data = parseReportData(row.data)
  const mail = data ? reportEmailText({ data, intro: row.intro, url: reportUrl(token), today }) : null
  const res = mail ? await sendPlainEmailWithId({ to: row.send_to, subject: mail.subject, text: mail.text }) : { ok: false }
  if (!res.ok) {
    await adminDb`
      UPDATE site_reports SET status = 'draft', token_hash = NULL, sent_at = NULL, sent_to = NULL, updated_at = now()
       WHERE id = ${id}::uuid AND token_hash = ${hash}`
    throw new Error('E-mail se zprávou neodešel.')
  }
  await adminDb`UPDATE site_reports SET send_to = NULL WHERE id = ${id}::uuid AND token_hash = ${hash}`
  return 'sent'
}

// ─── Veřejný odkaz ────────────────────────────────────────────────────────────

/** Zpráva pro `/zprava/<token>`: jen odeslaná a jen u webu, jehož správa neskončila. */
export async function loadPublicReport(token: string): Promise<{ data: SiteReportData; intro: string; sentAt: string | null } | null> {
  if (!REPORT_TOKEN_RE.test(token)) return null
  if (!(await isReportsReady())) return null
  const rows = await adminDb<{ data: unknown; intro: string; sent_at: string | null }>`
    SELECT r.data, r.intro, r.sent_at::text
      FROM site_reports r JOIN managed_sites s ON s.id = r.site_id
     WHERE r.token_hash = ${reportTokenHash(token)} AND r.status = 'sent' AND s.status <> 'ended'`
  const row = rows[0]
  const data = row ? parseReportData(row.data) : null
  return row && data ? { data, intro: row.intro, sentAt: row.sent_at } : null
}
