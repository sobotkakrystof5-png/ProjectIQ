import 'server-only'
import { z } from 'zod'
import { adminDb } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { metaConfig } from './meta-config'
import { MetaApiError, MetaApiSource, metaAccountId } from './meta-source'
import type { AdsSource, SourceAccountListing } from './source'
import { redactSourceError, syncAdsAccount } from './sync'
import { ADS_BACKFILL_DAYS } from './meta-sync'
import { PROJECT_LABEL_SQL } from './client-reports'

/**
 * Reklamy › Nastavení › Účty (R-206, RK05). Připojit jde jen účet, který
 * systémový uživatel Mety opravdu vidí (seznam se pokaždé načte z Mety, ID
 * z formuláře se jen porovná). Odpojení účet skryje a zastaví synchronizaci,
 * čísla zůstanou (Zpět ho vrátí).
 */

export interface AdsConnectedAccount {
  id: string
  externalId: string
  name: string
  currency: string
  owner: 'self' | 'client'
  /** Zakázka klienta, ke které účet patří (RK07). */
  projectId: string | null
  projectLabel: string | null
  active: boolean
  lastSyncedAt: string | null
  syncError: string | null
}

export type AdsSettingsScreen =
  | { available: false }
  | {
      available: true
      configured: boolean
      accounts: AdsConnectedAccount[]
      /** Účty z Mety; `null`, když se seznam nenačetl nebo chybí token. */
      listing: SourceAccountListing[] | null
      listError: string | null
      lastRun: { at: string | null; ok: boolean | null; error: string | null } | null
    }

const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : null)

function sourceOrNull(source?: AdsSource): AdsSource | null {
  if (source) return source
  const config = metaConfig()
  return config ? new MetaApiSource(config) : null
}

function listErrorMessage(err: unknown): string {
  if (err instanceof MetaApiError && err.auth) return 'Přístup k Metě neplatí nebo vypršel. Je potřeba vytvořit nový token systémového uživatele.'
  return 'Seznam účtů se z Mety nepodařilo načíst. Zkuste to za chvíli znovu.'
}

export async function loadAdsSettings(source?: AdsSource): Promise<AdsSettingsScreen> {
  let rows: Record<string, unknown>[][]
  try {
    rows = await adminDb.batch([
      {
        text: `SELECT a.id::text, a.external_id, a.name, a.currency, a.owner, a.active, a.last_synced_at, a.sync_error,
                      a.project_id::text, CASE WHEN p.id IS NULL THEN NULL ELSE ${PROJECT_LABEL_SQL('p')} END AS project_label
               FROM ads_accounts a LEFT JOIN projects p ON p.id = a.project_id
               WHERE NOT a.is_demo ORDER BY a.active DESC, a.created_at`,
        params: [],
      },
    ])
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
  let lastRun: { at: string | null; ok: boolean | null; error: string | null } | null = null
  try {
    const run = (await adminDb`SELECT last_run_at, last_ok, last_error FROM cron_runs WHERE name = 'ads-sync'`)[0]
    if (run) lastRun = { at: iso(run.last_run_at), ok: run.last_ok === null ? null : Boolean(run.last_ok), error: typeof run.last_error === 'string' ? run.last_error : null }
  } catch {
    lastRun = null
  }
  const accounts: AdsConnectedAccount[] = rows[0].map((r) => ({
    id: String(r.id),
    externalId: String(r.external_id),
    name: String(r.name),
    currency: String(r.currency),
    owner: r.owner === 'client' ? 'client' : 'self',
    projectId: typeof r.project_id === 'string' ? r.project_id : null,
    projectLabel: typeof r.project_label === 'string' ? r.project_label : null,
    active: r.active === true,
    lastSyncedAt: iso(r.last_synced_at),
    syncError: typeof r.sync_error === 'string' ? r.sync_error : null,
  }))

  const src = sourceOrNull(source)
  if (!src?.listAccounts) return { available: true, configured: false, accounts, listing: null, listError: null, lastRun }
  try {
    const listing = await src.listAccounts()
    return { available: true, configured: true, accounts, listing, listError: null, lastRun }
  } catch (err) {
    console.error('[reklamy] seznam účtů z Mety se nenačetl', err instanceof Error ? redactSourceError(err.message) : 'chyba')
    return { available: true, configured: true, accounts, listing: null, listError: listErrorMessage(err), lastRun }
  }
}

export type AdsAccountResult = { ok: true; message: string; id?: string } | { ok: false; error: string }

const ConnectInput = z.object({ externalId: z.string().trim().regex(/^(act_)?\d{1,30}$/) })

/** Připojí účet z Mety a hned stáhne 120 dní historie. */
export async function connectMetaAccount(input: unknown, deps: { source?: AdsSource; now?: Date } = {}): Promise<AdsAccountResult> {
  const parsed = ConnectInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Tenhle účet neznáme.' }
  const src = sourceOrNull(deps.source)
  if (!src?.listAccounts) return { ok: false, error: 'Připojení k Metě ještě není nastavené (chybí token na serveru).' }
  const ext = metaAccountId(parsed.data.externalId)

  let listing: SourceAccountListing[]
  try {
    listing = await src.listAccounts()
  } catch (err) {
    return { ok: false, error: listErrorMessage(err) }
  }
  const found = listing.find((a) => a.externalId === ext)
  if (!found) return { ok: false, error: 'K tomuhle účtu nemá připojení do Mety přístup. Přidejte ho systémovému uživateli ve Vizeonu.' }

  try {
    await adminDb`
      INSERT INTO ads_accounts (provider, external_id, name, currency, timezone, owner, is_demo, active)
      VALUES ('meta', ${ext}, ${found.name.slice(0, 200)}, ${found.currency}, ${found.timezone}, 'self', false, true)
      ON CONFLICT (provider, external_id) DO UPDATE SET active = true, name = EXCLUDED.name`
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: 'Reklamy čekají na nastavení databáze (migrace 188).' }
    throw err
  }
  const result = await syncAdsAccount(src, ext, { now: deps.now, days: ADS_BACKFILL_DAYS })
  if (!result.ok) return { ok: false, error: `Účet je připojený, ale čísla se zatím nenačetla. ${result.error}` }
  return {
    ok: true,
    id: result.accountId,
    message: `Účet ${found.name} je připojený: ${result.campaigns} ${result.campaigns === 1 ? 'kampaň' : result.campaigns >= 2 && result.campaigns <= 4 ? 'kampaně' : 'kampaní'}.`,
  }
}

const IdInput = z.string().uuid()

/** Odpojit (`active = false`) nebo vrátit. Ukázkový účet se tu nemění (má vlastní tlačítko). */
export async function setAdsAccountActive(id: unknown, active: boolean): Promise<AdsAccountResult> {
  const parsed = IdInput.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Účet se nenašel.' }
  const rows = await adminDb`UPDATE ads_accounts SET active = ${active} WHERE id = ${parsed.data}::uuid AND NOT is_demo RETURNING name`
  if (!rows[0]) return { ok: false, error: 'Účet se nenašel.' }
  return { ok: true, id: parsed.data, message: active ? `Účet ${String(rows[0].name)} je zpátky.` : `Účet ${String(rows[0].name)} je odpojený. Čísla zůstala.` }
}

const OwnerInput = z.object({ id: z.string().uuid(), owner: z.enum(['self', 'client']) })

/** Čí je účet: vlastní útrata jde do Nákladů, klientská ne (platí klient). Zakázku klienta vybírá `setAdsAccountClient` (RK07). */
export async function setAdsAccountOwner(input: unknown): Promise<AdsAccountResult> {
  const parsed = OwnerInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Neplatná volba.' }
  const { id, owner } = parsed.data
  const rows = await adminDb`
    UPDATE ads_accounts SET owner = ${owner},
      contact_id = CASE WHEN ${owner} = 'self' THEN NULL ELSE contact_id END,
      project_id = CASE WHEN ${owner} = 'self' THEN NULL ELSE project_id END
    WHERE id = ${id}::uuid AND NOT is_demo RETURNING id`
  if (!rows[0]) return { ok: false, error: 'Účet se nenašel.' }
  return { ok: true, id, message: owner === 'self' ? 'Útrata účtu se bude zapisovat do Nákladů.' : 'Účet patří klientovi, útrata se do Nákladů nezapisuje.' }
}
