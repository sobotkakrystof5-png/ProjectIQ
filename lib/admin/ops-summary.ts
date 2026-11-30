import 'server-only'
import { q } from '@/lib/ws/db'
import { adminDb } from '@/lib/ws/admin/db'
import { GRACE_DAYS } from '@/lib/ws/billing'
import { CRON_MAX_AGE_HOURS, type CronName } from '@/lib/admin/cron-runs'
import { purgeOldCspReports } from '@/lib/admin/csp-reports'

// Denní souhrn provozu pro Kryštofa (SP04, D-S5 = vlastní souhrn bez nové
// závislosti). Jednou denně z cronu `send-reminders`: co se za 24 h stalo ve
// Workspace a jestli něco neběží. Jen počty a názvy účtů (firem) — žádné
// jméno, e-mail ani telefon zákazníka firmy. Když je vše v pořádku, jedna věta.

const DAY_MS = 24 * 60 * 60 * 1000
const TICK_STALE_MIN = 15
const NAMES_MAX = 10

type Named = { name: string; at?: Date | null }

export type OpsSummaryData = {
  since: Date
  /** Workspace se nepodařilo načíst (chyba DB). */
  wsError: boolean
  newAccounts: Named[]
  subscriptionsByStatus: Record<string, number>
  cancelled: Named[]
  paymentFailed: Named[]
  graceAccounts: Named[]
  stripeUnprocessed: { type: string; n: number }[]
  resendUnprocessed: number
  emailFailed: { reason: string; n: number }[]
  emailOverdue: number
  intake: { ok: number; serverErrors: number; limited: number }
  trialsEnding: Named[]
  /** null = tabulka cron_runs ještě není (migrace 148). */
  crons: { name: CronName; lastRunAt: Date | null; ok: boolean | null }[] | null
  remindersTickAt: Date | null | undefined
  adminEmailProblems: number | null
  csp: { total: number; top: { directive: string; source: string; path: string; n: number }[] } | null
}

const asDate = (v: unknown): Date | null => (v instanceof Date ? v : typeof v === 'string' ? new Date(v) : null)
const num = (v: unknown): number => Number(v ?? 0) || 0

function isMissingSchema(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703' || code === '3F000'
}

/** Jeden dotaz, který smí chybět (tabulka adminu z pozdější migrace). */
async function tolerant<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}

export async function loadOpsSummary(now: Date = new Date()): Promise<OpsSummaryData> {
  const since = new Date(now.getTime() - DAY_MS)
  const sinceIso = since.toISOString()
  const nowIso = now.toISOString()

  const data: OpsSummaryData = {
    since,
    wsError: false,
    newAccounts: [],
    subscriptionsByStatus: {},
    cancelled: [],
    paymentFailed: [],
    graceAccounts: [],
    stripeUnprocessed: [],
    resendUnprocessed: 0,
    emailFailed: [],
    emailOverdue: 0,
    intake: { ok: 0, serverErrors: 0, limited: 0 },
    trialsEnding: [],
    crons: null,
    remindersTickAt: undefined,
    adminEmailProblems: null,
    csp: null,
  }

  try {
    const [newAcc, subs, cancelled, failed, grace, stripe, resend, emailFailed, overdue, intake, trials] = await adminDb.batch([
      q`SELECT name, created_at AS at FROM ws.accounts WHERE created_at >= ${sinceIso}::timestamptz ORDER BY created_at LIMIT ${NAMES_MAX + 1}`,
      q`SELECT status, count(*)::int AS n FROM ws.subscriptions GROUP BY status`,
      q`SELECT a.name, s.updated_at AS at FROM ws.subscriptions s JOIN ws.accounts a ON a.id = s.account_id
        WHERE s.updated_at >= ${sinceIso}::timestamptz AND (s.status = 'canceled' OR s.cancel_at_period_end)
        ORDER BY s.updated_at LIMIT ${NAMES_MAX + 1}`,
      q`SELECT coalesce(a.name, 'neznámý účet') AS name, e.received_at AS at FROM ws.stripe_events e
        LEFT JOIN ws.accounts a ON a.id = e.account_id
        WHERE e.type = 'invoice.payment_failed' AND e.received_at >= ${sinceIso}::timestamptz
        ORDER BY e.received_at LIMIT ${NAMES_MAX + 1}`,
      q`SELECT a.name, s.past_due_since AS at FROM ws.subscriptions s JOIN ws.accounts a ON a.id = s.account_id
        WHERE s.status = 'past_due' ORDER BY s.past_due_since NULLS LAST LIMIT ${NAMES_MAX + 1}`,
      q`SELECT type, count(*)::int AS n FROM ws.stripe_events
        WHERE processed_at IS NULL AND received_at < ${nowIso}::timestamptz - interval '10 minutes' GROUP BY type ORDER BY type`,
      q`SELECT count(*)::int AS n FROM ws.webhook_events
        WHERE source = 'resend' AND processed_at IS NULL AND received_at < ${nowIso}::timestamptz - interval '10 minutes'`,
      // Důvod jen jako kategorie: last_error u chyby odeslání může nést text od poskytovatele.
      q`SELECT CASE WHEN last_error IN ('bounced', 'bounced_soft', 'complained', 'failed', 'suppressed') THEN last_error ELSE 'send_error' END AS reason,
               count(*)::int AS n
        FROM ws.outbound_messages WHERE status = 'failed' AND updated_at >= ${sinceIso}::timestamptz GROUP BY 1 ORDER BY 1`,
      q`SELECT count(*)::int AS n FROM ws.outbound_messages
        WHERE status IN ('queued', 'sending') AND next_attempt_at < ${nowIso}::timestamptz - interval '1 hour'`,
      q`SELECT count(*) FILTER (WHERE status < 400)::int AS ok,
               count(*) FILTER (WHERE status >= 500)::int AS server_errors,
               count(*) FILTER (WHERE status = 429)::int AS limited
        FROM ws.intake_log WHERE created_at >= ${sinceIso}::timestamptz AND NOT is_test`,
      q`SELECT a.name, s.current_period_end AS at FROM ws.subscriptions s JOIN ws.accounts a ON a.id = s.account_id
        WHERE s.status = 'trialing' AND NOT s.cancel_at_period_end
          AND s.current_period_end BETWEEN ${nowIso}::timestamptz AND ${nowIso}::timestamptz + interval '3 days'
        ORDER BY s.current_period_end LIMIT ${NAMES_MAX + 1}`,
    ])
    const named = (rows: Record<string, unknown>[]): Named[] =>
      rows.map((r) => ({ name: String(r.name ?? ''), at: asDate(r.at) }))
    data.newAccounts = named(newAcc)
    data.subscriptionsByStatus = Object.fromEntries(subs.map((r) => [String(r.status), num(r.n)]))
    data.cancelled = named(cancelled)
    data.paymentFailed = named(failed)
    data.graceAccounts = named(grace)
    data.stripeUnprocessed = stripe.map((r) => ({ type: String(r.type), n: num(r.n) }))
    data.resendUnprocessed = num(resend[0]?.n)
    data.emailFailed = emailFailed.map((r) => ({ reason: String(r.reason), n: num(r.n) }))
    data.emailOverdue = num(overdue[0]?.n)
    data.intake = { ok: num(intake[0]?.ok), serverErrors: num(intake[0]?.server_errors), limited: num(intake[0]?.limited) }
    data.trialsEnding = named(trials)
  } catch (err) {
    console.error('ops.summary: Workspace se nepodařilo načíst', { code: (err as { code?: string })?.code ?? 'unknown' })
    data.wsError = true
  }

  const [crons, tick, adminMail, csp] = await Promise.all([
    tolerant(async () => {
      const rows = await adminDb`SELECT name, last_run_at, last_ok FROM cron_runs`
      const byName = new Map(rows.map((r) => [String(r.name), r]))
      return (Object.keys(CRON_MAX_AGE_HOURS) as CronName[])
        .filter((name) => name !== 'send-reminders')
        .map((name) => {
          const r = byName.get(name)
          return { name, lastRunAt: r ? asDate(r.last_run_at) : null, ok: r ? Boolean(r.last_ok) : null }
        })
    }).catch(() => null),
    tolerant(async () => ({ at: asDate((await adminDb`SELECT reminders_tick_at FROM admin_settings WHERE id`)[0]?.reminders_tick_at) })).catch(
      () => null,
    ),
    tolerant(async () =>
      num(
        (
          await adminDb`SELECT count(*)::int AS n FROM email_deliveries
            WHERE status IN ('bounced', 'failed', 'suppressed', 'complained') AND event_at >= ${sinceIso}::timestamptz`
        )[0]?.n,
      ),
    ).catch(() => null),
    tolerant(async () => {
      const rows = await adminDb`
        SELECT directive, source, path, sum(count)::int AS n FROM csp_reports
        WHERE last_at >= ${sinceIso}::timestamptz GROUP BY 1, 2, 3 ORDER BY n DESC, directive LIMIT 6`
      const totalRow = await adminDb`SELECT coalesce(sum(count), 0)::int AS n FROM csp_reports WHERE last_at >= ${sinceIso}::timestamptz`
      return {
        total: num(totalRow[0]?.n),
        top: rows.slice(0, 5).map((r) => ({ directive: String(r.directive), source: String(r.source), path: String(r.path), n: num(r.n) })),
      }
    }).catch(() => null),
  ])
  data.crons = crons
  // undefined = tabulka/sloupec chybí (nic se nehlásí), null = spouštěč nikdy neběžel.
  data.remindersTickAt = tick === null ? undefined : tick.at
  data.adminEmailProblems = adminMail
  data.csp = csp
  return data
}

// ——— Text e-mailu ———

const PRAGUE_DATE = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric' })
const PRAGUE_DATETIME = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const STATUS_LABEL: Record<string, string> = {
  trialing: 've zkušební době',
  active: 'placených',
  past_due: 'nezaplacených',
  unpaid: 'nezaplacených (po lhůtě)',
  canceled: 'zrušených',
  incomplete: 'nedokončených',
  incomplete_expired: 'propadlých',
  paused: 'pozastavených',
}

const EMAIL_REASON: Record<string, string> = {
  bounced: 'adresa neexistuje',
  bounced_soft: 'dočasně nedoručeno',
  complained: 'označeno jako spam',
  failed: 'poskytovatel odmítl',
  suppressed: 'adresa zablokovaná',
  send_error: 'chyba při odesílání',
}

const CRON_LABEL: Record<CronName, string> = {
  'send-reminders': 'připomínky a souhrn',
  'tax-news': 'daňové novinky',
  'ws-segments': 'skupiny zákazníků',
  'ws-email': 'e-maily Workspace',
  'ws-gdpr': 'GDPR a rušení účtů',
  'client-retention': 'úklid starých dat',
}

function names(list: Named[]): string {
  const shown = list.slice(0, NAMES_MAX).map((x) => x.name)
  return list.length > NAMES_MAX ? `${shown.join(', ')} a další` : shown.join(', ')
}

export type OpsSummaryText = { subject: string; text: string; problems: number }

export function formatOpsSummary(d: OpsSummaryData, now: Date = new Date()): OpsSummaryText {
  const problems: string[] = []
  const info: string[] = []

  if (d.wsError) problems.push('Data Workspace se nepodařilo načíst. Podívejte se do logů Vercelu (ops.summary).')

  if (d.paymentFailed.length) {
    problems.push(`Nepovedená platba (${d.paymentFailed.length}): ${names(d.paymentFailed)}.`)
  }
  for (const g of d.graceAccounts.slice(0, NAMES_MAX)) {
    const since = g.at ?? now
    const end = new Date(since.getTime() + GRACE_DAYS * DAY_MS)
    problems.push(`${g.name}: nezaplaceno od ${PRAGUE_DATE.format(since)}, od ${PRAGUE_DATE.format(end)} jen čtení.`)
  }
  const stripeTotal = d.stripeUnprocessed.reduce((s, x) => s + x.n, 0)
  if (stripeTotal) {
    problems.push(
      `Události ze Stripe, které se nezpracovaly (${stripeTotal}): ${d.stripeUnprocessed.map((x) => `${x.type} ${x.n}×`).join(', ')}. Webhook nejspíš padá.`,
    )
  }
  if (d.resendUnprocessed) problems.push(`Hlášení z Resendu, která se nezpracovala: ${d.resendUnprocessed}.`)
  const failedTotal = d.emailFailed.reduce((s, x) => s + x.n, 0)
  if (failedTotal) {
    problems.push(
      `Nedoručené e-maily Workspace (${failedTotal}): ${d.emailFailed.map((x) => `${EMAIL_REASON[x.reason] ?? x.reason} ${x.n}×`).join(', ')}.`,
    )
  }
  if (d.emailOverdue) problems.push(`E-maily Workspace čekají na odeslání déle než hodinu: ${d.emailOverdue}.`)
  if (d.adminEmailProblems) problems.push(`Nedoručené e-maily z adminu (faktury, pozvánky): ${d.adminEmailProblems}. Detail v kalendáři a fakturách.`)
  if (d.intake.serverErrors) problems.push(`Poptávky z webů skončily chybou serveru: ${d.intake.serverErrors}×.`)
  if (d.intake.limited) info.push(`Poptávky z webů zastavené limitem (moc pokusů z jednoho místa): ${d.intake.limited}×.`)

  if (d.crons) {
    for (const c of d.crons) {
      const maxAgeMs = CRON_MAX_AGE_HOURS[c.name] * 60 * 60 * 1000
      if (!c.lastRunAt) {
        if (c.name === 'tax-news') continue // týdenní, první záznam může přijít až za týden
        problems.push(`Cron „${CRON_LABEL[c.name]}" zatím nezapsal žádný běh.`)
      } else if (c.ok === false) {
        problems.push(`Cron „${CRON_LABEL[c.name]}" naposledy spadl (${PRAGUE_DATETIME.format(c.lastRunAt)}).`)
      } else if (now.getTime() - c.lastRunAt.getTime() > maxAgeMs) {
        problems.push(`Cron „${CRON_LABEL[c.name]}" neběžel od ${PRAGUE_DATETIME.format(c.lastRunAt)}.`)
      }
    }
  } else {
    info.push('Záznam běhu cronů zatím chybí (migrace 148 není v databázi).')
  }
  if (d.remindersTickAt === null) {
    problems.push('Spouštěč připomínek schůzek ještě nikdy neběžel.')
  } else if (d.remindersTickAt && now.getTime() - d.remindersTickAt.getTime() > TICK_STALE_MIN * 60 * 1000) {
    problems.push(
      `Spouštěč připomínek schůzek stojí od ${PRAGUE_DATETIME.format(d.remindersTickAt)} (úloha zakaziq-meeting-reminders v Supabase).`,
    )
  }

  if (d.csp && d.csp.total) {
    const top = d.csp.top.map((t) => `${t.directive} ← ${t.source.replace(/^[a-z]+:\/\//, '')} na ${t.path} (${t.n}×)`).join('; ')
    problems.push(`Prohlížeče nahlásily zablokovaný obsah (CSP) ${d.csp.total}×: ${top}.`)
  } else if (!d.csp) {
    info.push('Hlášení CSP zatím nejde číst (migrace 148 není v databázi).')
  }

  // Jen pro informaci — nic se nepokazilo.
  if (d.newAccounts.length) info.push(`Nové účty (${d.newAccounts.length}): ${names(d.newAccounts)}.`)
  if (d.cancelled.length) info.push(`Zrušené nebo rušené předplatné (${d.cancelled.length}): ${names(d.cancelled)}.`)
  if (d.trialsEnding.length) {
    const list = d.trialsEnding
      .slice(0, NAMES_MAX)
      .map((t) => `${t.name} (${t.at ? PRAGUE_DATE.format(t.at) : '?'})`)
      .join(', ')
    info.push(`Zkušební doba končí do 3 dnů: ${list}. Můžete jim napsat osobně.`)
  }
  if (d.intake.ok) info.push(`Přijaté poptávky z webů: ${d.intake.ok}.`)
  const subs = Object.entries(d.subscriptionsByStatus)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${STATUS_LABEL[s] ?? s}`)
  if (subs.length) info.push(`Předplatná celkem: ${subs.join(', ')}.`)

  const day = PRAGUE_DATE.format(now)
  if (problems.length === 0 && info.length === 0) {
    return { subject: `Provoz ZakazIQ ${day}: v pořádku`, text: 'Za posledních 24 hodin je v provozu všechno v pořádku.', problems: 0 }
  }

  const parts: string[] = []
  if (problems.length) {
    parts.push(`Co zkontrolovat (${problems.length}):\n${problems.map((p) => `• ${p}`).join('\n')}`)
  } else {
    parts.push('Za posledních 24 hodin se nic nepokazilo.')
  }
  if (info.length) parts.push(`Pro informaci:\n${info.map((p) => `• ${p}`).join('\n')}`)
  parts.push('Souhrn posílá ZakazIQ jednou denně ráno. Počítá posledních 24 hodin.')

  const subject = problems.length
    ? `Provoz ZakazIQ ${day}: ${problems.length} ${problems.length === 1 ? 'věc' : problems.length < 5 ? 'věci' : 'věcí'} ke kontrole`
    : `Provoz ZakazIQ ${day}: v pořádku`
  return { subject, text: parts.join('\n\n'), problems: problems.length }
}

export type OpsSummaryMailer = (mail: { to: string; subject: string; text: string }) => Promise<boolean>

const PRAGUE_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', hourCycle: 'h23' })

/** Souhrn chodí ráno od 7:00 pražského času, ne o půlnoci. */
export const OPS_SUMMARY_FROM_HOUR = 7
const OPS_GUARD = 'ops-summary'

/**
 * Jednou za pražský den: atomicky si „zabere" dnešní odeslání v `cron_runs`.
 * Cron `send-reminders` smí volat kdokoli (i externí spouštěč po 15 minutách),
 * souhrn kvůli tomu nesmí chodit víckrát za den. Bez migrace 148 (chybí
 * tabulka) se chová jako dřív, tedy pošle.
 */
async function claimToday(): Promise<boolean> {
  try {
    const rows = await adminDb`
      INSERT INTO cron_runs (name, last_run_at, last_ok) VALUES (${OPS_GUARD}, now(), true)
      ON CONFLICT (name) DO UPDATE SET last_run_at = now(), last_ok = true
      WHERE (cron_runs.last_run_at AT TIME ZONE 'Europe/Prague')::date < (now() AT TIME ZONE 'Europe/Prague')::date
      RETURNING name
    `
    return rows.length > 0
  } catch (err) {
    if (isMissingSchema(err)) return true
    throw err
  }
}

/** Odeslání se nepovedlo: dnešní zábor se uvolní, ať to další běh zkusí znovu. */
async function releaseClaim(): Promise<void> {
  await adminDb`UPDATE cron_runs SET last_run_at = now() - interval '2 days' WHERE name = ${OPS_GUARD}`.catch(() => null)
}

/** Načte, složí a pošle souhrn na ADMIN_EMAIL. Bez adresy nic. Nejvýš jednou denně, od 7:00 pražského času. */
export async function sendDailyOpsSummary(mailer: OpsSummaryMailer, now: Date = new Date()): Promise<{ sent: boolean; problems: number }> {
  const to = process.env.ADMIN_EMAIL
  if (!to) return { sent: false, problems: 0 }
  if (Number(PRAGUE_HOUR.format(now)) < OPS_SUMMARY_FROM_HOUR) return { sent: false, problems: 0 }
  if (!(await claimToday())) return { sent: false, problems: 0 }
  try {
    const data = await loadOpsSummary(now)
    const summary = formatOpsSummary(data, now)
    const sent = await mailer({ to, subject: summary.subject, text: summary.text })
    if (!sent) await releaseClaim()
    await tolerant(() => purgeOldCspReports(now)).catch(() => null)
    return { sent, problems: summary.problems }
  } catch (err) {
    await releaseClaim()
    throw err
  }
}
