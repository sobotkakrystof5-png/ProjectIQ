import 'server-only'
import { createHash } from 'crypto'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { addDays, pragueToday } from '@/lib/ws/time'
import { journalChanges, journalInsertQuery, journalSnapshotQuery } from './journal-store'
import { recordAdsSyncFailure, refreshAdsAlerts } from './alerts-store'
import { attributionBackfillQueries } from './lead-intake'
import type { AdsSource, SourceAd, SourceAdset, SourceCampaign, SourceDailyRow } from './source'

/**
 * Synchronizace Reklam (R-205, plán oddíl 12): zdroj → struktura účtu → denní
 * čísla. Všechno jedním požadavkem v jedné transakci: buď se uloží celý
 * snímek, nebo nic. Položky, které zdroj už nevrátil, dostanou `removed_at`
 * (nemažou se — čísla a deník na ně odkazují).
 *
 * Meta čísla zpětně opravuje, proto se pokaždé přepíše posledních 28 dní.
 */

export const ADS_RESYNC_DAYS = 28

export type AdsSyncResult =
  | { ok: true; accountId: string; campaigns: number; adsets: number; ads: number; rows: number }
  | { ok: false; error: string }

/**
 * Chyba zdroje se ukládá k účtu a píše do logu. Chyba sítě může nést adresu
 * s `access_token` nebo samotný token Mety (začíná „EAA"), proto se skryje.
 */
export function redactSourceError(message: string): string {
  return message
    .replace(/(access_token|appsecret_proof|client_secret)=[^&\s"']+/gi, '$1=[skryto]')
    .replace(/\bEAA[A-Za-z0-9]{20,}/g, '[skryto]')
    .slice(0, 400)
}

/** Otisk nastavení položky; deník změn (RK03) porovná otisk se starým. */
export function settingsHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
}

const campaignSettings = (c: SourceCampaign) => [c.status, c.dailyBudget, c.lifetimeBudget, c.bidStrategy, c.objective, c.stopAt]
const adsetSettings = (s: SourceAdset) => [s.status, s.dailyBudget, s.lifetimeBudget, s.optimizationGoal, s.targeting, s.stopAt]
const adSettings = (a: SourceAd) => [a.status, a.creative]

export async function syncAdsAccount(
  source: AdsSource,
  accountExternalId: string,
  options: { now?: Date; days?: number; isDemo?: boolean } = {},
): Promise<AdsSyncResult> {
  const provider = 'meta'
  const today = pragueToday(options.now ?? new Date())
  const from = addDays(today, -((options.days ?? ADS_RESYNC_DAYS) - 1))

  let account, structure, rows: SourceDailyRow[]
  try {
    account = await source.getAccount(accountExternalId)
    structure = await source.fetchStructure(accountExternalId)
    rows = await source.fetchInsights(accountExternalId, from, today)
  } catch (err) {
    const auth = (err as { auth?: unknown })?.auth === true
    const detail = err instanceof Error ? redactSourceError(err.message) : 'Neznámá chyba zdroje'
    const message = (auth ? `Přístup k Metě neplatí. ${detail}` : detail).slice(0, 400)
    console.error('[reklamy] synchronizace selhala při čtení zdroje', source.kind, message)
    await adminDb`UPDATE ads_accounts SET sync_error = ${message} WHERE provider = ${provider} AND external_id = ${accountExternalId}`.catch(() => {})
    await recordAdsSyncFailure(provider, accountExternalId, message, options.now).catch((e) => console.error('[reklamy] upozornění na chybu se nezapsalo', e))
    return {
      ok: false,
      error: auth
        ? 'Přístup k Metě neplatí nebo vypršel. Je potřeba nový token (Reklamy › Nastavení).'
        : 'Data se ze zdroje nepodařilo načíst. Zkuste to za chvíli znovu.',
    }
  }
  // Frekvence za 7 dní (únava kreativy). Když se nenačte, čísla se uloží i tak.
  let frequency: Record<string, number> | null = null
  if (source.fetchRecentFrequency) {
    frequency = await source.fetchRecentFrequency(accountExternalId).catch((err) => {
      console.warn('[reklamy] frekvence za 7 dní se nenačetla', err instanceof Error ? redactSourceError(err.message) : 'chyba')
      return null
    })
  }

  const campaignJson = JSON.stringify(
    structure.campaigns.map((c) => ({
      external_id: c.externalId,
      name: c.name.slice(0, 400),
      objective: c.objective,
      status: c.status,
      effective_status: c.effectiveStatus,
      daily_budget: c.dailyBudget,
      lifetime_budget: c.lifetimeBudget,
      bid_strategy: c.bidStrategy,
      start_at: c.startAt,
      stop_at: c.stopAt,
      created_at_source: c.createdAt,
      settings_hash: settingsHash(campaignSettings(c)),
    })),
  )
  const adsetJson = JSON.stringify(
    structure.adsets.map((s) => ({
      external_id: s.externalId,
      campaign_ext: s.campaignExternalId,
      name: s.name.slice(0, 400),
      status: s.status,
      effective_status: s.effectiveStatus,
      optimization_goal: s.optimizationGoal,
      daily_budget: s.dailyBudget,
      lifetime_budget: s.lifetimeBudget,
      targeting: s.targeting,
      start_at: s.startAt,
      stop_at: s.stopAt,
      settings_hash: settingsHash(adsetSettings(s)),
    })),
  )
  const adJson = JSON.stringify(
    structure.ads.map((a) => ({
      external_id: a.externalId,
      adset_ext: a.adsetExternalId,
      name: a.name.slice(0, 400),
      status: a.status,
      effective_status: a.effectiveStatus,
      creative: a.creative,
      settings_hash: settingsHash(adSettings(a)),
    })),
  )
  const rowJson = JSON.stringify(
    rows.map((r) => ({
      level: r.level,
      external_id: r.externalId,
      day: r.day,
      spend: r.spend,
      impressions: r.impressions,
      reach: r.reach,
      clicks: r.clicks,
      link_clicks: r.linkClicks,
      results: r.results,
      result_type: r.resultType,
      leads: r.leads,
      frequency: r.frequency,
    })),
  )
  // Deník změn (RK03): porovnat uložený stav se zdrojem; chyba deník jen přeskočí.
  const journal: AdminQuery[] = []
  try {
    const [snapshot] = await adminDb.batch([journalSnapshotQuery(provider, accountExternalId)])
    const changes = journalChanges(snapshot, structure)
    if (changes.length > 0) journal.push(journalInsertQuery(provider, accountExternalId, changes, options.now ?? new Date()))
  } catch (err) {
    console.error('[reklamy] deník změn se nepodařilo porovnat', err)
  }

  const campaignExts = structure.campaigns.map((c) => c.externalId)
  const adsetExts = structure.adsets.map((s) => s.externalId)
  const adExts = structure.ads.map((a) => a.externalId)

  try {
    const result = await adminDb.batch([
      q`INSERT INTO ads_accounts (provider, external_id, name, currency, timezone, is_demo)
        VALUES (${provider}, ${account.externalId}, ${account.name.slice(0, 200)}, ${account.currency}, ${account.timezone}, ${options.isDemo === true})
        ON CONFLICT (provider, external_id) DO UPDATE
          SET name = EXCLUDED.name, currency = EXCLUDED.currency, timezone = EXCLUDED.timezone
        RETURNING id::text`,
      q`INSERT INTO ads_campaigns (account_id, external_id, name, objective, status, effective_status, daily_budget,
                                   lifetime_budget, bid_strategy, start_at, stop_at, created_at_source, settings_hash, removed_at, synced_at)
        SELECT (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId}), x.external_id, x.name, x.objective, x.status, x.effective_status,
               x.daily_budget, x.lifetime_budget, x.bid_strategy, x.start_at, x.stop_at, x.created_at_source, x.settings_hash, NULL, now()
        FROM jsonb_to_recordset(${campaignJson}::jsonb) AS x(
          external_id text, name text, objective text, status text, effective_status text, daily_budget numeric,
          lifetime_budget numeric, bid_strategy text, start_at timestamptz, stop_at timestamptz,
          created_at_source timestamptz, settings_hash text)
        ON CONFLICT (account_id, external_id) DO UPDATE SET
          name = EXCLUDED.name, objective = EXCLUDED.objective, status = EXCLUDED.status,
          effective_status = EXCLUDED.effective_status, daily_budget = EXCLUDED.daily_budget,
          lifetime_budget = EXCLUDED.lifetime_budget, bid_strategy = EXCLUDED.bid_strategy,
          start_at = EXCLUDED.start_at, stop_at = EXCLUDED.stop_at, created_at_source = EXCLUDED.created_at_source,
          settings_hash = EXCLUDED.settings_hash, removed_at = NULL, synced_at = now()`,
      q`UPDATE ads_campaigns SET removed_at = now()
        WHERE account_id = (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId})
          AND removed_at IS NULL AND NOT (external_id = ANY(${campaignExts}::text[]))`,
      q`INSERT INTO ads_adsets (account_id, campaign_id, external_id, name, status, effective_status, optimization_goal,
                                daily_budget, lifetime_budget, targeting, start_at, stop_at, settings_hash, removed_at, synced_at)
        SELECT c.account_id, c.id, x.external_id, x.name, x.status, x.effective_status, x.optimization_goal,
               x.daily_budget, x.lifetime_budget, coalesce(x.targeting, '{}'::jsonb), x.start_at, x.stop_at, x.settings_hash, NULL, now()
        FROM jsonb_to_recordset(${adsetJson}::jsonb) AS x(
          external_id text, campaign_ext text, name text, status text, effective_status text, optimization_goal text,
          daily_budget numeric, lifetime_budget numeric, targeting jsonb, start_at timestamptz, stop_at timestamptz, settings_hash text)
        JOIN ads_campaigns c ON c.external_id = x.campaign_ext
         AND c.account_id = (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId})
        ON CONFLICT (account_id, external_id) DO UPDATE SET
          campaign_id = EXCLUDED.campaign_id, name = EXCLUDED.name, status = EXCLUDED.status,
          effective_status = EXCLUDED.effective_status, optimization_goal = EXCLUDED.optimization_goal,
          daily_budget = EXCLUDED.daily_budget, lifetime_budget = EXCLUDED.lifetime_budget, targeting = EXCLUDED.targeting,
          start_at = EXCLUDED.start_at, stop_at = EXCLUDED.stop_at, settings_hash = EXCLUDED.settings_hash,
          removed_at = NULL, synced_at = now()`,
      q`UPDATE ads_adsets SET removed_at = now()
        WHERE account_id = (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId})
          AND removed_at IS NULL AND NOT (external_id = ANY(${adsetExts}::text[]))`,
      q`INSERT INTO ads_ads (account_id, adset_id, external_id, name, status, effective_status, creative, settings_hash, removed_at, synced_at)
        SELECT s.account_id, s.id, x.external_id, x.name, x.status, x.effective_status, coalesce(x.creative, '{}'::jsonb), x.settings_hash, NULL, now()
        FROM jsonb_to_recordset(${adJson}::jsonb) AS x(
          external_id text, adset_ext text, name text, status text, effective_status text, creative jsonb, settings_hash text)
        JOIN ads_adsets s ON s.external_id = x.adset_ext
         AND s.account_id = (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId})
        ON CONFLICT (account_id, external_id) DO UPDATE SET
          adset_id = EXCLUDED.adset_id, name = EXCLUDED.name, status = EXCLUDED.status,
          effective_status = EXCLUDED.effective_status, creative = EXCLUDED.creative,
          settings_hash = EXCLUDED.settings_hash, removed_at = NULL, synced_at = now()`,
      q`UPDATE ads_ads SET removed_at = now()
        WHERE account_id = (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId})
          AND removed_at IS NULL AND NOT (external_id = ANY(${adExts}::text[]))`,
      q`INSERT INTO ads_insights_daily (account_id, level, external_id, day, spend, impressions, reach, clicks, link_clicks,
                                        results, result_type, leads, frequency, synced_at)
        SELECT (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId}),
               x.level, x.external_id, x.day, x.spend, x.impressions, x.reach, x.clicks, x.link_clicks,
               x.results, x.result_type, x.leads, x.frequency, now()
        FROM jsonb_to_recordset(${rowJson}::jsonb) AS x(
          level text, external_id text, day date, spend numeric, impressions integer, reach integer, clicks integer,
          link_clicks integer, results integer, result_type text, leads integer, frequency numeric)
        ON CONFLICT (account_id, level, external_id, day) DO UPDATE SET
          spend = EXCLUDED.spend, impressions = EXCLUDED.impressions, reach = EXCLUDED.reach, clicks = EXCLUDED.clicks,
          link_clicks = EXCLUDED.link_clicks, results = EXCLUDED.results, result_type = EXCLUDED.result_type,
          leads = EXCLUDED.leads, frequency = EXCLUDED.frequency, synced_at = now()`,
      ...(frequency
        ? [
            q`UPDATE ads_ads SET raw = CASE WHEN ${JSON.stringify(frequency)}::jsonb ? external_id
                                            THEN jsonb_set(raw, '{frequency7d}', (${JSON.stringify(frequency)}::jsonb) -> external_id)
                                            ELSE raw - 'frequency7d' END
              WHERE account_id = (SELECT id FROM ads_accounts WHERE provider = ${provider} AND external_id = ${accountExternalId})`,
          ]
        : []),
      ...journal,
      // Poptávky z webu s ID reklamy, která tehdy ještě nebyla synchronizovaná (RK06).
      ...attributionBackfillQueries(provider, accountExternalId),
      q`UPDATE ads_accounts SET last_synced_at = now(), sync_error = NULL
        WHERE provider = ${provider} AND external_id = ${accountExternalId}`,
    ])
    const accountId = String((result[0][0] as { id: string }).id)
    // Upozornění (RK03) až po uložení; jejich chyba synchronizaci neshodí.
    await refreshAdsAlerts(accountId, options.now).catch((e) => console.error('[reklamy] upozornění se nepodařilo přepočítat', e))
    return { ok: true, accountId, campaigns: campaignExts.length, adsets: adsetExts.length, ads: adExts.length, rows: rows.length }
  } catch (err) {
    console.error('[reklamy] synchronizace selhala při zápisu', err)
    return { ok: false, error: 'Data se nepodařilo uložit. Zkuste to za chvíli znovu.' }
  }
}
