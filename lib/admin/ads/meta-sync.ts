import 'server-only'
import { randomUUID } from 'crypto'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { addDays, pragueToday } from '@/lib/ws/time'
import { metaConfig } from './meta-config'
import { MetaApiSource } from './meta-source'
import type { AdsSource } from './source'
import { syncAdsAccount } from './sync'
import { pullRecentMetaLeads } from './lead-ads'
import { sendCapiEvents } from './capi'

/**
 * Synchronizace skutečných účtů Mety (R-206, RK05, plán oddíl 12).
 *
 * - Spouští ji minutový spouštěč (`/api/cron/meeting-reminders`, pg_cron)
 *   nejvýš jednou za `ADS_SYNC_EVERY_MINUTES` a tlačítko Synchronizovat teď.
 *   Zábor v `cron_runs` (`ads-sync`) hlídá, aby neběžely dvě naráz.
 * - Nový účet dostane `ADS_BACKFILL_DAYS` dní historie, další běhy přepisují
 *   posledních 28 dní (Meta čísla zpětně opravuje).
 * - Po synchronizaci se útrata ukončených měsíců vlastních účtů zapíše do
 *   Nákladů (`recordAdsMonthlyCosts`), každý měsíc jednou.
 */

export const ADS_SYNC_EVERY_MINUTES = 55
export const ADS_BACKFILL_DAYS = 120
/** Útrata měsíce se zapíše až tento den dalšího měsíce (Meta mezitím dopočítá poslední dny). */
export const ADS_COST_FROM_DAY = 3
const GUARD = 'ads-sync'

/** Zabere běh, pokud poslední začal před víc než `minutes` minutami. Bez tabulky `cron_runs` (migrace 148) pustí. */
export async function claimAdsSync(minutes: number): Promise<boolean> {
  try {
    const rows = await adminDb`
      INSERT INTO cron_runs (name, last_run_at, last_ok) VALUES (${GUARD}, now(), true)
      ON CONFLICT (name) DO UPDATE SET last_run_at = now()
      WHERE cron_runs.last_run_at < now() - make_interval(mins => ${minutes}::int)
      RETURNING name
    `
    return rows.length > 0
  } catch (err) {
    if (isMissingSchema(err)) return true
    throw err
  }
}

async function finishAdsSync(ok: boolean, error: string | null): Promise<void> {
  await adminDb`UPDATE cron_runs SET last_ok = ${ok}, last_error = ${error} WHERE name = ${GUARD}`.catch(() => null)
}

export interface MetaSyncSummary {
  ran: boolean
  /** Proč neběžela: `not_configured` = chybí token, `busy` = běžela před chvílí. */
  skipped?: 'not_configured' | 'busy'
  accounts: number
  failed: number
  /** Chyba přístupu (token) u některého účtu. */
  authError: boolean
  costs: number
  /** Nové leady z formulářů Mety dotažené při synchronizaci (RK06). */
  leads: number
  /** Události odeslané do Mety přes Conversions API (RK07); 0, když je vypnuté. */
  capi?: number
}

export interface MetaSyncOptions {
  /** Ruční běh z tlačítka: zábor jen proti dvojkliku (1 minuta). */
  force?: boolean
  now?: Date
  /** Zdroj (testy); jinak Marketing API z env. */
  source?: AdsSource
  /** Kolik ms smí běh trvat, než přestane brát další účty (spouštěč má limit 60 s). */
  budgetMs?: number
}

export async function syncMetaAccounts(options: MetaSyncOptions = {}): Promise<MetaSyncSummary> {
  const empty: MetaSyncSummary = { ran: false, accounts: 0, failed: 0, authError: false, costs: 0, leads: 0 }
  const config = metaConfig()
  const source = options.source ?? (config ? new MetaApiSource(config) : null)
  if (!source) return { ...empty, skipped: 'not_configured' }

  let accounts: { external_id: string; synced: boolean }[]
  try {
    accounts = await adminDb<{ external_id: string; synced: boolean }>`
      SELECT external_id, (last_synced_at IS NOT NULL) AS synced FROM ads_accounts
      WHERE active AND NOT is_demo AND provider = 'meta' ORDER BY last_synced_at NULLS FIRST`
  } catch (err) {
    if (isMissingSchema(err)) return empty
    throw err
  }
  if (accounts.length === 0) return empty
  if (!(await claimAdsSync(options.force ? 1 : ADS_SYNC_EVERY_MINUTES))) return { ...empty, skipped: 'busy' }

  const started = Date.now()
  const summary: MetaSyncSummary = { ran: true, accounts: 0, failed: 0, authError: false, costs: 0, leads: 0 }
  for (const a of accounts) {
    if (options.budgetMs !== undefined && Date.now() - started > options.budgetMs) break
    const result = await syncAdsAccount(source, a.external_id, { now: options.now, days: a.synced ? undefined : ADS_BACKFILL_DAYS })
    summary.accounts++
    if (!result.ok) {
      summary.failed++
      if (result.error.startsWith('Přístup k Metě')) summary.authError = true
      continue
    }
    // Leady z formulářů, které webhook nedoručil (RK06). Chyba synchronizaci neshodí.
    const pulled = await pullRecentMetaLeads(source, result.accountId, options.now).catch((err) => ({
      created: 0,
      error: err instanceof Error ? err.message.slice(0, 200) : 'chyba',
    }))
    summary.leads += pulled.created
    if (pulled.error) console.warn('[reklamy] leady z formulářů se nedotáhly', pulled.error)
  }
  summary.costs = await recordAdsMonthlyCosts(options.now).catch((err) => {
    console.error('[reklamy] zápis útraty do Nákladů selhal', err instanceof Error ? err.message : 'chyba')
    return 0
  })
  // Výsledky z CRM zpátky do Mety (RK07), jen když je Kryštof zapnul. Chyba synchronizaci neshodí.
  summary.capi = await sendCapiEvents({ now: options.now })
    .then((r) => {
      if (r.failed > 0) console.warn('[reklamy] Conversions API: část událostí Meta nepřijala', r.failed)
      return r.sent
    })
    .catch((err) => {
      console.error('[reklamy] Conversions API selhalo', err instanceof Error ? err.message.slice(0, 200) : 'chyba')
      return 0
    })
  await finishAdsSync(summary.failed === 0, summary.failed ? `${summary.failed} z ${summary.accounts} účtů selhalo` : null)
  return summary
}

// ─── Útrata do Nákladů ──────────────────────────────────────────────────────

const monthLabel = (month: string): string =>
  new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`))

/** Poslední den měsíce `YYYY-MM`. */
const monthEnd = (month: string): string => addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1)

/**
 * Za každý vlastní účet (`owner = 'self'`, u klientů platí klient) a každý
 * ukončený měsíc od připojení účtu jeden jednorázový náklad „Reklama Meta —
 * {měsíc}" a výdaj ve financích. Co se zapsalo, si pamatuje
 * `admin_settings.ads_settings.costs_recorded` ve stejném příkazu jako zápis,
 * takže se nic nezdvojí a náklad, který Kryštof smaže, se znovu neobjeví.
 * Měsíce před připojením se nezapisují (mohly být zapsané ručně). Do Nákladů
 * jdou jen CZK a EUR.
 */
export async function recordAdsMonthlyCosts(now: Date = new Date()): Promise<number> {
  const today = pragueToday(now)
  const thisMonth = today.slice(0, 7)
  const prevMonth = addDays(`${thisMonth}-01`, -1).slice(0, 7)
  const lastClosed = Number(today.slice(8, 10)) >= ADS_COST_FROM_DAY ? prevMonth : addDays(`${prevMonth}-01`, -1).slice(0, 7)

  let rows: { account_id: string; name: string; external_id: string; currency: string; month: string; spend: number }[]
  try {
    rows = await adminDb`
      SELECT a.id::text AS account_id, a.name, a.external_id, a.currency, to_char(i.day, 'YYYY-MM') AS month, sum(i.spend)::float AS spend
      FROM ads_accounts a
      JOIN ads_insights_daily i ON i.account_id = a.id AND i.level = 'campaign'
      WHERE NOT a.is_demo AND a.owner = 'self' AND a.currency IN ('CZK', 'EUR')
        AND i.day >= date_trunc('month', a.created_at AT TIME ZONE 'Europe/Prague')::date
        AND i.day <= ${monthEnd(lastClosed)}::date
      GROUP BY a.id, a.name, a.external_id, a.currency, month
      HAVING sum(i.spend) > 0
      ORDER BY month, a.created_at
    `
  } catch (err) {
    if (isMissingSchema(err)) return 0
    throw err
  }

  let written = 0
  for (const r of rows) {
    const key = `${r.account_id}:${r.month}`
    const costId = randomUUID()
    const name = `Reklama Meta — ${monthLabel(r.month)}`
    const amount = Math.round(r.spend * 100) / 100
    const date = monthEnd(r.month)
    const description = `Útrata za reklamy z účtu ${r.name} (${r.external_id}) podle Mety. Zapsáno automaticky ze sekce Reklamy.`
    const [inserted] = await adminDb.batch([
      q`WITH claim AS (
          UPDATE admin_settings
          SET ads_settings = jsonb_set(coalesce(ads_settings, '{}'::jsonb), '{costs_recorded}',
                coalesce(ads_settings -> 'costs_recorded', '{}'::jsonb) || jsonb_build_object(${key}::text, ${costId}::text))
          WHERE NOT (coalesce(ads_settings -> 'costs_recorded', '{}'::jsonb) ? ${key}::text)
          RETURNING 1
        ), cost AS (
          INSERT INTO costs (id, name, amount, cost_type, category, description, starts_on, incurred_on, currency)
          SELECT ${costId}::uuid, ${name}, ${amount}::numeric, 'one_time', 'all', ${description}, ${date}::date, ${date}::date, ${r.currency}
          FROM claim
          RETURNING id
        )
        INSERT INTO finance_transactions (amount, type, category, note, date, user_id, source_cost_id, currency)
        SELECT ${amount}::numeric, 'expense', 'náklady', ${name}, ${date}::date, NULL, id, ${r.currency} FROM cost
        RETURNING source_cost_id`,
    ])
    if (inserted.length > 0) written++
  }
  return written
}
