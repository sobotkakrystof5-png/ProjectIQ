import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { MetaApiSource } from '@/lib/admin/ads/meta-source'
import { claimAdsSync, recordAdsMonthlyCosts, syncMetaAccounts } from '@/lib/admin/ads/meta-sync'
import { connectMetaAccount, loadAdsSettings, setAdsAccountActive, setAdsAccountOwner } from '@/lib/admin/ads/accounts'
import { loadAdsCreatives } from '@/lib/admin/ads/load'
import { fetchAdPreview } from '@/lib/admin/ads/preview'
import { pgliteAdminDriver } from './helpers/admin-pglite'
import { ADS_CRM_BASE } from './helpers/ads-crm-schema'
import { fakeMetaGraph, META_ACCOUNT, META_SECRET, META_TOKEN, type FakeGraphOptions } from './helpers/fake-meta-graph'

/**
 * Reklamy RK05 (R-206) proti Postgresu se SQL z migrace 188 a podvrženou Metou.
 *
 * Hlídá: připojit jde jen účet, který Meta vrátí, a připojení hned stáhne
 * čísla; hodinový zábor nepustí dva běhy; frekvence za 7 dní se uloží k reklamě;
 * vypršelý token zapíše chybu k účtu; útrata ukončeného měsíce jde do Nákladů
 * jednou, ne za klientský účet, ne za měsíce před připojením a smazaný náklad
 * se nevrátí; odpojený účet se nesynchronizuje; náhled se stáhne jen z CDN Mety.
 */

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/188_reklamy.sql'), 'utf8')
const NOW = new Date('2026-12-20T10:00:00Z')

const EXTRA = `
CREATE TABLE cron_runs (name text PRIMARY KEY, last_run_at timestamptz NOT NULL, last_ok boolean NOT NULL DEFAULT true, last_error text);
CREATE TABLE costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, amount numeric NOT NULL, cost_type text NOT NULL,
  category text NOT NULL DEFAULT 'all', description text, starts_on date, incurred_on date, currency text NOT NULL DEFAULT 'CZK'
);
CREATE TABLE finance_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount numeric NOT NULL, type text NOT NULL, category text, note text,
  date date NOT NULL, user_id text, source_cost_id uuid REFERENCES costs(id) ON DELETE CASCADE, currency text NOT NULL DEFAULT 'CZK'
);
`

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ADS_CRM_BASE)
  await db.exec(EXTRA)
  await db.exec(MIGRATION)
  await db.exec('INSERT INTO admin_settings (id) VALUES (true)')
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM ads_accounts; DELETE FROM cron_runs; DELETE FROM finance_transactions; DELETE FROM costs; UPDATE admin_settings SET ads_settings = '{}'::jsonb`)
})

const meta = (options: FakeGraphOptions = {}) => {
  const graph = fakeMetaGraph(options)
  return { graph, source: new MetaApiSource({ token: META_TOKEN, appSecret: META_SECRET }, { fetch: graph.fetch, sleep: async () => {} }) }
}
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]
const count = async (sql: string) => Number((await one<{ n: number }>(sql))?.n ?? 0)

describe('připojení účtu', () => {
  it('cizí ID odmítne; známý účet připojí a hned načte kampaně, čísla a frekvenci', async () => {
    const { source } = meta()
    expect(await connectMetaAccount({ externalId: '999' }, { source, now: NOW })).toMatchObject({ ok: false })
    expect(await connectMetaAccount({ externalId: 'nesmysl; DROP' }, { source, now: NOW })).toMatchObject({ ok: false })
    expect(await count('SELECT count(*)::int AS n FROM ads_accounts')).toBe(0)

    const r = await connectMetaAccount({ externalId: `act_${META_ACCOUNT}` }, { source, now: NOW })
    expect(r).toMatchObject({ ok: true })
    const acc = await one<{ external_id: string; is_demo: boolean; active: boolean; owner: string; last_synced_at: Date | null }>(
      'SELECT external_id, is_demo, active, owner, last_synced_at FROM ads_accounts',
    )
    expect(acc).toMatchObject({ external_id: META_ACCOUNT, is_demo: false, active: true, owner: 'self' })
    expect(acc.last_synced_at).not.toBeNull()
    expect(await count('SELECT count(*)::int AS n FROM ads_campaigns')).toBe(1)
    expect(await count(`SELECT count(*)::int AS n FROM ads_insights_daily WHERE level = 'ad'`)).toBe(2)
    const camp = await one<{ lifetime_budget: string }>('SELECT lifetime_budget FROM ads_campaigns')
    expect(Number(camp.lifetime_budget)).toBe(55)
    const ad = await one<{ f: number }>(`SELECT (raw ->> 'frequency7d')::float AS f FROM ads_ads`)
    expect(ad.f).toBeCloseTo(3.912)

    const screen = await loadAdsCreatives('30', null, 'cena', NOW)
    expect(screen.available && screen.cards[0]).toMatchObject({ frequency7d: 3.912, creative: { format: 'video' } })
  })

  it('Nastavení ukáže připojené a další účty z Mety; odpojení a Zpět; vlastník', async () => {
    const { source } = meta()
    const r = await connectMetaAccount({ externalId: META_ACCOUNT }, { source, now: NOW })
    const id = r.ok ? (r.id as string) : ''
    const screen = await loadAdsSettings(source)
    expect(screen.available && screen.configured).toBe(true)
    if (!screen.available) return
    expect(screen.accounts.map((a) => a.externalId)).toEqual([META_ACCOUNT])
    expect(screen.listing?.map((a) => a.externalId)).toContain('2235452130197205')

    expect(await setAdsAccountActive(id, false)).toMatchObject({ ok: true })
    expect(await count('SELECT count(*)::int AS n FROM ads_accounts WHERE active')).toBe(0)
    expect((await syncMetaAccounts({ source, now: NOW, force: true })).ran).toBe(false)
    expect(await setAdsAccountActive(id, true)).toMatchObject({ ok: true })

    expect(await setAdsAccountOwner({ id, owner: 'client' })).toMatchObject({ ok: true })
    expect((await one<{ owner: string }>('SELECT owner FROM ads_accounts')).owner).toBe('client')
    expect(await setAdsAccountOwner({ id, owner: 'nekdo' })).toMatchObject({ ok: false })
  })

  it('bez tokenu: Nastavení řekne, že připojení není nastavené, a připojit nejde', async () => {
    const saved = { t: process.env.META_SYSTEM_USER_TOKEN, s: process.env.META_APP_SECRET }
    delete process.env.META_SYSTEM_USER_TOKEN
    delete process.env.META_APP_SECRET
    try {
      const screen = await loadAdsSettings()
      expect(screen).toMatchObject({ available: true, configured: false, listing: null })
      expect(await connectMetaAccount({ externalId: META_ACCOUNT })).toMatchObject({ ok: false })
      expect(await syncMetaAccounts()).toMatchObject({ ran: false, skipped: 'not_configured' })
    } finally {
      if (saved.t) process.env.META_SYSTEM_USER_TOKEN = saved.t
      if (saved.s) process.env.META_APP_SECRET = saved.s
    }
  })
})

describe('hodinová synchronizace', () => {
  it('zábor: druhý běh do hodiny neprojde, tlačítko jen po minutě', async () => {
    expect(await claimAdsSync(55)).toBe(true)
    expect(await claimAdsSync(55)).toBe(false)
    expect(await claimAdsSync(1)).toBe(false)
    await db.exec(`UPDATE cron_runs SET last_run_at = now() - interval '2 minutes'`)
    expect(await claimAdsSync(55)).toBe(false)
    expect(await claimAdsSync(1)).toBe(true)
  })

  it('synchronizuje připojené účty jednou za hodinu, ukázkový ne', async () => {
    const { source, graph } = meta()
    await connectMetaAccount({ externalId: META_ACCOUNT }, { source, now: NOW })
    await db.exec(`INSERT INTO ads_accounts (provider, external_id, name, is_demo) VALUES ('meta', 'demo-ucet', 'Ukázka', true)`)
    const before = graph.calls.length
    const first = await syncMetaAccounts({ source, now: NOW })
    expect(first).toMatchObject({ ran: true, accounts: 1, failed: 0 })
    expect(graph.calls.length).toBeGreaterThan(before)
    expect(await syncMetaAccounts({ source, now: NOW })).toMatchObject({ ran: false, skipped: 'busy' })
    expect((await one<{ last_ok: boolean }>(`SELECT last_ok FROM cron_runs WHERE name = 'ads-sync'`)).last_ok).toBe(true)
  })

  it('vypršelý token: chyba u účtu, běh hlásí chybu přístupu, čísla zůstanou', async () => {
    const { source } = meta()
    await connectMetaAccount({ externalId: META_ACCOUNT }, { source, now: NOW })
    const rows = await count('SELECT count(*)::int AS n FROM ads_insights_daily')
    const expired = meta({ expiredToken: true }).source
    const r = await syncMetaAccounts({ source: expired, now: NOW, force: true })
    expect(r).toMatchObject({ ran: true, failed: 1, authError: true })
    const acc = await one<{ sync_error: string }>('SELECT sync_error FROM ads_accounts')
    expect(acc.sync_error).toMatch(/^Přístup k Metě neplatí/)
    expect(acc.sync_error).not.toContain(META_TOKEN)
    expect(await count('SELECT count(*)::int AS n FROM ads_insights_daily')).toBe(rows)
    expect((await one<{ last_ok: boolean }>(`SELECT last_ok FROM cron_runs WHERE name = 'ads-sync'`)).last_ok).toBe(false)
  })
})

describe('útrata do Nákladů', () => {
  const days = ['2026-10-30', '2026-11-10', '2026-11-11', '2026-12-18']

  async function connectedSince(created: string, owner: 'self' | 'client' = 'self') {
    const { source } = meta({ days, spendPerDay: '27.50' })
    await connectMetaAccount({ externalId: META_ACCOUNT }, { source, now: NOW })
    await db.query(`UPDATE ads_accounts SET created_at = $1::timestamptz, owner = $2`, [created, owner])
  }

  it('ukončený měsíc od připojení jednou; náklad i výdaj; druhý běh nic', async () => {
    await connectedSince('2026-11-05T10:00:00Z')
    expect(await recordAdsMonthlyCosts(NOW)).toBe(1)
    const cost = await one<{ name: string; amount: string; cost_type: string; incurred_on: Date; currency: string }>(
      'SELECT name, amount, cost_type, incurred_on, currency FROM costs',
    )
    expect(cost).toMatchObject({ name: 'Reklama Meta — listopad 2026', cost_type: 'one_time', currency: 'CZK' })
    expect(Number(cost.amount)).toBe(55)
    const tx = await one<{ amount: string; type: string; date: Date }>('SELECT amount, type, date FROM finance_transactions')
    expect(Number(tx.amount)).toBe(55)
    expect(tx.type).toBe('expense')
    expect(await recordAdsMonthlyCosts(NOW)).toBe(0)
    expect(await count('SELECT count(*)::int AS n FROM costs')).toBe(1)
  })

  it('smazaný náklad se nevrátí; prosinec až od 3. ledna', async () => {
    await connectedSince('2026-11-05T10:00:00Z')
    await recordAdsMonthlyCosts(NOW)
    await db.exec('DELETE FROM costs')
    expect(await recordAdsMonthlyCosts(NOW)).toBe(0)
    expect(await recordAdsMonthlyCosts(new Date('2027-01-02T10:00:00Z'))).toBe(0)
    expect(await recordAdsMonthlyCosts(new Date('2027-01-03T10:00:00Z'))).toBe(1)
    expect((await one<{ name: string }>('SELECT name FROM costs')).name).toBe('Reklama Meta — prosinec 2026')
  })

  it('klientský účet ani měsíce před připojením se nezapisují', async () => {
    await connectedSince('2026-12-01T10:00:00Z')
    expect(await recordAdsMonthlyCosts(NOW)).toBe(0)
    await db.exec(`UPDATE ads_accounts SET owner = 'client', created_at = '2026-10-01'`)
    expect(await recordAdsMonthlyCosts(NOW)).toBe(0)
  })
})

describe('náhled reklamy', () => {
  it('stáhne obrázek uložený u reklamy z CDN Mety; jiný host ani nesmysl ne', async () => {
    const { source } = meta()
    await connectMetaAccount({ externalId: META_ACCOUNT }, { source, now: NOW })
    const ad = await one<{ id: string }>('SELECT id::text FROM ads_ads')
    const asked: string[] = []
    const fake = async (url: string) => {
      asked.push(url)
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } })
    }
    expect(await fetchAdPreview(ad.id, fake)).toMatchObject({ ok: true, contentType: 'image/jpeg' })
    expect(asked[0]).toContain('velky.jpg')
    expect(await fetchAdPreview('nesmysl', fake)).toEqual({ ok: false, status: 404 })

    await db.query(`UPDATE ads_ads SET creative = jsonb_set(creative, '{imageUrl}', '"https://example.com/x.jpg"')`)
    expect(await fetchAdPreview(ad.id, fake)).toEqual({ ok: false, status: 404 })
    expect(asked).toHaveLength(1)

    await db.query(`UPDATE ads_ads SET creative = jsonb_set(creative, '{imageUrl}', '"https://scontent.xx.fbcdn.net/x.jpg"')`)
    const html = async () => new Response('<script>', { status: 200, headers: { 'content-type': 'text/html' } })
    expect(await fetchAdPreview(ad.id, html)).toEqual({ ok: false, status: 502 })
  })
})
