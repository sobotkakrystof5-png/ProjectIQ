import 'server-only'
import { adminDb } from '@/lib/admin/db'
import { createNotification } from '@/lib/notifications'
import { sendSms, smsConfigured } from '@/lib/admin/sms'
import { normalizePhone } from '@/lib/contacts/normalize'
import { isSitesReady } from './queries'
import {
  PAGESPEED_EVERY_MS,
  PAGESPEED_RETRY_MS,
  checkDomain,
  checkPageSpeed,
  checkSsl,
  checkUptime,
  daysUntil,
  expiryLevel,
  pagespeedKey,
  type CheckDeps,
  type UptimeResult,
} from './checks'
import { formatMinutes } from './model'

/**
 * Hlídání webů ve správě (R-211, SW02). Volá ho každých 15 minut pg_cron přes
 * `/api/cron/sprava-kontrola`. Jeden běh:
 *  - dostupnost webů, které jsou na řadě (nejdéle nekontrolované, souběžně 5),
 *  - jednou denně SSL a doménu,
 *  - výpadek až po 2 neúspěších po sobě: upozornění ve zvonku a SMS (nejvýš 1 na web a den),
 *  - po obnovení uzavře výpadek a dá vědět, jak dlouho trval,
 *  - SSL a doménu hlásí 30 a 7 dní před koncem, každou úroveň jednou.
 * Běh se vejde do limitu: nové weby nezačne po `budgetMs`, zbytek vezme další běh.
 */

export type MonitorDeps = CheckDeps & {
  notify?: typeof createNotification
  sms?: (input: { to: string; text: string }) => Promise<{ ok: boolean }>
  /** Telefon pro SMS o výpadku (jinak `ADMIN_PHONE`). */
  phone?: string | null
  /** Klíč PageSpeed (jinak `PAGESPEED_API_KEY`); `null` = měření přeskočit. */
  pagespeedKey?: string | null
}

export type MonitorSummary = {
  checked: number
  down: number
  opened: number
  recovered: number
  sms: number
  warnings: number
  skipped: number
  /** Změřené weby v PageSpeed (nejvýš 1 za běh). */
  pagespeed: number
}

type DueSite = {
  id: string
  name: string
  url: string
  domain: string
  consecutive_fails: number
  fail_since: string | null
  monitor_sms: boolean
  ssl_valid_to: string | null
  ssl_checked_ms: number | null
  ssl_warned: string | null
  domain_valid_to: string | null
  domain_checked_ms: number | null
  domain_warned: string | null
}

const RECHECK_MINUTES = 10

/** Pražské datum (YYYY-MM-DD) okamžiku běhu, ať varování počítá se stejnými hodinami jako kontrola. */
const pragueDate = (ms: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date(ms))
const DAILY_HOURS = 20
const CONCURRENCY = 5

export async function runSiteChecks(
  opts: { limit?: number; budgetMs?: number; deps?: MonitorDeps } = {},
): Promise<MonitorSummary | null> {
  if (!(await isSitesReady())) return null
  const deps = opts.deps ?? {}
  const clock = deps.now ?? Date.now
  const started = clock()
  const budget = opts.budgetMs ?? 45_000
  const summary: MonitorSummary = { checked: 0, down: 0, opened: 0, recovered: 0, sms: 0, warnings: 0, skipped: 0, pagespeed: 0 }

  const due = await adminDb<DueSite>`
    SELECT s.id::text, s.name, s.url, s.domain, s.consecutive_fails, s.fail_since::text, s.monitor_sms,
           to_char(s.ssl_valid_to, 'YYYY-MM-DD') AS ssl_valid_to, (extract(epoch FROM s.ssl_checked_at) * 1000)::float8 AS ssl_checked_ms, s.ssl_warned,
           to_char(s.domain_valid_to, 'YYYY-MM-DD') AS domain_valid_to, (extract(epoch FROM s.domain_checked_at) * 1000)::float8 AS domain_checked_ms, s.domain_warned
      FROM managed_sites s
     WHERE s.status = 'active' AND s.url IS NOT NULL AND s.domain IS NOT NULL
       AND (s.last_checked_at IS NULL OR s.last_checked_at < to_timestamp(${clock() / 1000}) - make_interval(mins => ${RECHECK_MINUTES}))
     ORDER BY s.last_checked_at NULLS FIRST
     LIMIT ${opts.limit ?? 40}`

  let next = 0
  const worker = async () => {
    while (next < due.length) {
      if (clock() - started > budget) {
        summary.skipped += due.length - next
        next = due.length
        return
      }
      const site = due[next++]
      try {
        await checkOne(site, deps, summary)
      } catch (err) {
        console.error('[správa] kontrola webu selhala:', err instanceof Error ? err.message : 'unknown')
      }
    }
  }
  // PageSpeed (SW03): nejvýš jeden web za běh, souběžně s dostupností. Měření trvá
  // desítky sekund, při 96 bězích za den stačí na týdenní rytmus i pro desítky webů.
  const key = deps.pagespeedKey !== undefined ? deps.pagespeedKey : pagespeedKey()
  const pagespeed = key
    ? measureOnePageSpeed(key, deps, summary).catch((err) => {
        console.error('[správa] PageSpeed selhal:', err instanceof Error ? err.message : 'unknown')
      })
    : Promise.resolve()
  await Promise.all([...Array.from({ length: Math.min(CONCURRENCY, due.length) }, worker), pagespeed])
  return summary
}

async function checkOne(site: DueSite, deps: MonitorDeps, summary: MonitorSummary): Promise<void> {
  const nowMs = (deps.now ?? Date.now)()
  const nowIso = new Date(nowMs).toISOString()
  const uptime = await checkUptime(site.url, deps)
  summary.checked += 1
  await recordUptime(site, uptime, nowIso, deps, summary)

  const stale = (at: number | null) => at === null || nowMs - Number(at) > DAILY_HOURS * 3600_000
  const today = pragueDate(nowMs)
  if (stale(site.ssl_checked_ms)) {
    const ssl = await checkSsl(site.url, deps)
    await adminDb.batch([
      {
        text: `INSERT INTO site_checks (site_id, checked_at, kind, ok, detail) VALUES ($1::uuid, $2::timestamptz, 'ssl', $3, $4::jsonb)`,
        params: [site.id, nowIso, ssl.ok && ssl.valid, JSON.stringify({ validTo: ssl.validTo, valid: ssl.valid })],
      },
      {
        text: `UPDATE managed_sites SET ssl_checked_at = $2::timestamptz, ssl_valid_to = coalesce($3::date, ssl_valid_to) WHERE id = $1::uuid`,
        params: [site.id, nowIso, ssl.validTo],
      },
    ])
    const validTo = ssl.validTo ?? site.ssl_valid_to
    summary.warnings += await warnExpiry(site, 'ssl', validTo, site.ssl_warned, today, deps)
  }
  if (stale(site.domain_checked_ms)) {
    const dom = await checkDomain(site.domain, deps)
    await adminDb.batch([
      {
        text: `INSERT INTO site_checks (site_id, checked_at, kind, ok, detail) VALUES ($1::uuid, $2::timestamptz, 'domain', $3, $4::jsonb)`,
        params: [site.id, nowIso, dom.ok, JSON.stringify({ validTo: dom.validTo })],
      },
      {
        text: `UPDATE managed_sites SET domain_checked_at = $2::timestamptz, domain_valid_to = coalesce($3::date, domain_valid_to) WHERE id = $1::uuid`,
        params: [site.id, nowIso, dom.validTo],
      },
    ])
    const validTo = dom.validTo ?? site.domain_valid_to
    summary.warnings += await warnExpiry(site, 'domain', validTo, site.domain_warned, today, deps)
  }
}

async function recordUptime(
  site: DueSite,
  r: UptimeResult,
  nowIso: string,
  deps: MonitorDeps,
  summary: MonitorSummary,
): Promise<void> {
  const notify = deps.notify ?? createNotification
  const [, updated] = await adminDb.batch([
    {
      text: `INSERT INTO site_checks (site_id, checked_at, kind, ok, status_code, ms, detail)
             VALUES ($1::uuid, $2::timestamptz, 'uptime', $3, $4, $5, $6::jsonb)`,
      params: [site.id, nowIso, r.ok, r.status, r.ms, r.cause ? JSON.stringify({ cause: r.cause }) : null],
    },
    {
      text: r.ok
        ? `UPDATE managed_sites SET last_checked_at = $2::timestamptz, last_ok_at = $2::timestamptz,
                  consecutive_fails = 0, fail_since = NULL, last_fail_cause = NULL
             WHERE id = $1::uuid RETURNING consecutive_fails, fail_since::text`
        : `UPDATE managed_sites SET last_checked_at = $2::timestamptz, last_fail_at = $2::timestamptz,
                  consecutive_fails = consecutive_fails + 1, fail_since = coalesce(fail_since, $2::timestamptz),
                  last_fail_cause = $3
             WHERE id = $1::uuid RETURNING consecutive_fails, fail_since::text`,
      params: r.ok ? [site.id, nowIso] : [site.id, nowIso, r.cause],
    },
  ])
  const row = updated[0] as { consecutive_fails: number; fail_since: string | null } | undefined
  if (!row) return

  if (r.ok) {
    const closed = await adminDb<{ started_ms: number }>`
      UPDATE site_incidents SET ended_at = ${nowIso}::timestamptz
       WHERE site_id = ${site.id}::uuid AND ended_at IS NULL
      RETURNING (extract(epoch FROM started_at) * 1000)::float8 AS started_ms`
    if (closed[0]) {
      summary.recovered += 1
      const minutes = Math.max(1, Math.round((Date.parse(nowIso) - Number(closed[0].started_ms)) / 60_000))
      await notify({
        type: 'site_up',
        title: `Web ${site.domain} zase běží`,
        body: `Výpadek trval ${formatMinutes(minutes)}.`,
        link: `/dashboard/sprava/${site.id}`,
      })
    }
    return
  }

  summary.down += 1
  if (Number(row.consecutive_fails) < 2) return
  const opened = await adminDb<{ id: string }>`
    INSERT INTO site_incidents (site_id, started_at, cause)
    VALUES (${site.id}::uuid, ${row.fail_since ?? nowIso}::timestamptz, ${r.cause?.slice(0, 200) ?? null})
    ON CONFLICT (site_id) WHERE ended_at IS NULL DO NOTHING
    RETURNING id::text`
  const incidentId = opened[0]?.id
  if (!incidentId) return
  summary.opened += 1
  await notify({
    type: 'site_down',
    title: `Web ${site.domain} nejde`,
    body: r.cause ?? 'Web neodpovídá.',
    link: `/dashboard/sprava/${site.id}`,
  })

  let smsSent = false
  if (site.monitor_sms) {
    const already = await adminDb<{ n: number }>`
      SELECT count(*)::int AS n FROM site_incidents
       WHERE site_id = ${site.id}::uuid AND sms_sent_at IS NOT NULL
         AND (sms_sent_at AT TIME ZONE 'Europe/Prague')::date = (${nowIso}::timestamptz AT TIME ZONE 'Europe/Prague')::date`
    const phone = normalizePhone(deps.phone !== undefined ? deps.phone : (process.env.ADMIN_PHONE ?? null))
    const canSend = deps.sms ? true : smsConfigured()
    if (Number(already[0]?.n ?? 0) === 0 && phone && canSend) {
      const send = deps.sms ?? sendSms
      const res = await send({ to: phone, text: `ZakazIQ: web ${site.domain} nejde. ${r.cause ?? ''}`.trim() })
      smsSent = res.ok
      if (res.ok) summary.sms += 1
    }
  }
  await adminDb`
    UPDATE site_incidents SET notified_at = ${nowIso}::timestamptz, sms_sent_at = ${smsSent ? nowIso : null}::timestamptz
     WHERE id = ${incidentId}::uuid`
}

/**
 * Zabere jeden web, kterému PageSpeed propadl (nikdy, nebo `nextAt` už nastal), změří ho
 * a uloží. Zábor posune `nextAt` o hodinu, aby ho souběžný běh nevzal podruhé.
 */
async function measureOnePageSpeed(key: string, deps: MonitorDeps, summary: MonitorSummary): Promise<void> {
  const nowMs = (deps.now ?? Date.now)()
  const nowIso = new Date(nowMs).toISOString()
  const claimed = await adminDb<{ id: string; url: string }>`
    UPDATE managed_sites SET last_pagespeed = coalesce(last_pagespeed, '{}'::jsonb)
           || jsonb_build_object('nextAt', ${new Date(nowMs + 3600_000).toISOString()}::text)
     WHERE id = (
       SELECT id FROM managed_sites
        WHERE status = 'active' AND url IS NOT NULL
          AND (last_pagespeed->>'nextAt' IS NULL OR (last_pagespeed->>'nextAt')::timestamptz <= ${nowIso}::timestamptz)
        ORDER BY last_pagespeed->>'nextAt' NULLS FIRST
        LIMIT 1
        FOR UPDATE SKIP LOCKED)
    RETURNING id::text, url`
  const site = claimed[0]
  if (!site) return
  const run = await checkPageSpeed(site.url, key, deps)
  const doneMs = (deps.now ?? Date.now)()
  const doneIso = new Date(doneMs).toISOString()
  const scores = { mobile: run.mobile, desktop: run.desktop }
  await adminDb.batch([
    {
      text: `INSERT INTO site_checks (site_id, checked_at, kind, ok, detail) VALUES ($1::uuid, $2::timestamptz, 'pagespeed', $3, $4::jsonb)`,
      params: [site.id, doneIso, run.ok, JSON.stringify(scores)],
    },
    run.ok
      ? {
          text: `UPDATE managed_sites SET last_pagespeed = $2::jsonb WHERE id = $1::uuid`,
          params: [site.id, JSON.stringify({ at: doneIso, nextAt: new Date(doneMs + PAGESPEED_EVERY_MS).toISOString(), ...scores })],
        }
      : {
          // Nepovedlo se: předchozí čísla zůstanou, zkusí se zítra.
          text: `UPDATE managed_sites SET last_pagespeed = coalesce(last_pagespeed, '{}'::jsonb)
                   || jsonb_build_object('nextAt', $2::text, 'failedAt', $3::text) WHERE id = $1::uuid`,
          params: [site.id, new Date(doneMs + PAGESPEED_RETRY_MS).toISOString(), doneIso],
        },
  ])
  if (run.ok) summary.pagespeed += 1
}

const EXPIRY_LABEL = { ssl: 'Certifikát SSL', domain: 'Doména' } as const

/** Varování 30 a 7 dní předem, každá úroveň jednou na jedno datum konce. Vrací 1, když odešlo. */
async function warnExpiry(
  site: DueSite,
  kind: 'ssl' | 'domain',
  validTo: string | null,
  warned: string | null,
  today: string,
  deps: MonitorDeps,
): Promise<number> {
  const level = expiryLevel(validTo, today)
  if (!level || !validTo) return 0
  const key = `${validTo}:${level}`
  if (warned === key) return 0
  const days = daysUntil(validTo, today)
  const when = days < 0 ? 'už vypršel' : days === 0 ? 'končí dnes' : `končí za ${days} ${days === 1 ? 'den' : days <= 4 ? 'dny' : 'dní'}`
  const notify = deps.notify ?? createNotification
  await notify({
    type: 'site_expiry',
    title: `${EXPIRY_LABEL[kind]} u ${site.domain} ${kind === 'domain' && days < 0 ? 'už vypršela' : when}`,
    body: `Platí do ${Number(validTo.slice(8, 10))}. ${Number(validTo.slice(5, 7))}. ${validTo.slice(0, 4)}.`,
    link: `/dashboard/sprava/${site.id}`,
  })
  if (kind === 'ssl') await adminDb`UPDATE managed_sites SET ssl_warned = ${key} WHERE id = ${site.id}::uuid`
  else await adminDb`UPDATE managed_sites SET domain_warned = ${key} WHERE id = ${site.id}::uuid`
  return 1
}

/** Retence kontrol (D-SW12): 13 měsíců kvůli ročnímu srovnání. */
export async function purgeOldSiteChecks(): Promise<number> {
  if (!(await isSitesReady())) return 0
  const rows = await adminDb`DELETE FROM site_checks WHERE checked_at < now() - interval '13 months' RETURNING 1`
  return rows.length
}
