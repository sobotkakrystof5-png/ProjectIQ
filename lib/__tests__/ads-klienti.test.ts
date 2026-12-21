import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Reklamy RK07 (R-205): reklamy pro klienty a Conversions API.
 *
 * Hlídá: výpočet a věty měsíční zprávy, čtení zmrazeného snímku, měsíce;
 * migraci 189 dvakrát po sobě; účet klienta u zakázky; koncept, zveřejnění
 * (snímek + zpráva v „Co se dělo"), Zpět a že klient vidí jen zprávy svých
 * zakázek; připomínku na Dnes; události pro Metu (okno 7 dní, otisky místo
 * e-mailu, bez leadů z formulářů), zapnutí jen s potvrzením a odeslání
 * jednou, chybu bez tokenu.
 */

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setPortalDriverForTests, type PortalDriver, type PortalRow } from '@/lib/portal/db'
import { DEMO_ACCOUNT_EXT, DemoAdsSource } from '@/lib/admin/ads/demo-source'
import { syncAdsAccount } from '@/lib/admin/ads/sync'
import {
  buildClientReport,
  clientReportSentences,
  dueReportMonth,
  finishedReportMonths,
  parseClientReport,
  reportMonthLabel,
  type ClientReportDayRow,
} from '@/lib/admin/ads/client-report-model'
import {
  loadClientReportsScreen,
  publishClientReport,
  reportsDueQuery,
  saveClientReportNote,
  setAdsAccountClient,
  unpublishClientReport,
} from '@/lib/admin/ads/client-reports'
import { buildCapiEvents, hashEmail, hashPhone, sendCapiEvents, setCapiEnabled, type CapiCandidate } from '@/lib/admin/ads/capi'
import { loadProjectAdsReports } from '@/lib/portal/ads-reports'
import { pgliteAdminDriver } from './helpers/admin-pglite'
import { ADS_CRM_BASE } from './helpers/ads-crm-schema'

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')
const NOW = new Date('2026-12-21T10:00:00Z')

const CA = 'aaaaaaaa-0000-4000-8000-000000000001'
const CB = 'bbbbbbbb-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'

let db: PGlite
let accountId: string

const portalDriver: PortalDriver = {
  async transaction(queries) {
    await db.exec('BEGIN')
    try {
      await db.exec('SET LOCAL ROLE portal_app')
      const out: PortalRow[][] = []
      for (const q of queries) out.push((await db.query(q.text, [...q.params])).rows as PortalRow[])
      await db.exec('COMMIT')
      return out
    } catch (err) {
      await db.exec('ROLLBACK')
      throw err
    }
  },
}

/** Klientský prostor nastaví `app.client_id` sám (portalDb); tady ho dáme do transakce. */
async function asClient(clientId: string, memberId: string, projectId: string) {
  const original = portalDriver.transaction
  portalDriver.transaction = async (queries) =>
    original([{ text: "SELECT set_config('app.client_id', $1, true)", params: [clientId] }, ...queries]).then((r) => r.slice(1))
  try {
    return await loadProjectAdsReports(clientId, memberId, projectId)
  } finally {
    portalDriver.transaction = original
  }
}

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> => (await db.query<T>(sql, params)).rows[0]

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ADS_CRM_BASE)
  await db.exec(`
    ALTER TABLE contacts ADD COLUMN email text, ADD COLUMN phone text;
    ALTER TABLE projects ADD COLUMN description text, ADD COLUMN status text NOT NULL DEFAULT 'in_progress',
      ADD COLUMN progress integer NOT NULL DEFAULT 0, ADD COLUMN deadline date, ADD COLUMN project_url text,
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
    CREATE TABLE project_web_keys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, revoked_at timestamptz);
    CREATE TABLE project_web_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE cron_runs (name text PRIMARY KEY, last_run_at timestamptz, last_ok boolean, last_error text);
    INSERT INTO admin_settings (id) VALUES (true);
    CREATE ROLE portal_app NOLOGIN;
  `)
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await db.exec(read('migrations', '188_reklamy.sql'))
  for (let i = 0; i < 2; i++) await db.exec(read('migrations', '189_reklamy_klienti.sql'))
  await db.exec('GRANT USAGE ON SCHEMA portal TO portal_app')
  await db.query(`INSERT INTO projects (id, client_name, service_type) VALUES ($1, 'Kavárna U Lípy', 'reklamy'), ($2, 'Pekárna B', 'web')`, [PA, PB])
  await db.query(`INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')`, [CA, CB])
  await db.query('SELECT portal.link_project($1, $2)', [CA, PA])
  await db.query('SELECT portal.link_project($1, $2)', [CB, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES
      ($1, $2, 'sb-a', 'jana@example.cz', 'Jana', 'owner'), ($3, $4, 'sb-b', 'eva@example.cz', 'Eva', 'owner')`,
    [MA, CA, MB, CB],
  )
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
  setPortalDriverForTests(portalDriver)
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setPortalDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM ads_client_reports; DELETE FROM ads_capi_sent; DELETE FROM project_activity; DELETE FROM ads_attributions;
    DELETE FROM ads_accounts; DELETE FROM invoices; DELETE FROM calendar_events; DELETE FROM project_web_events; DELETE FROM project_web_keys;
    UPDATE admin_settings SET ads_settings = '{}'::jsonb;`)
  const r = await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 60, isDemo: true })
  if (!r.ok) throw new Error(r.error)
  accountId = r.accountId
  // Klientské funkce ukázkový účet vynechávají; tady jde o skutečný účet klienta.
  await db.query(`UPDATE ads_accounts SET is_demo = false, external_id = '1234567890' WHERE id = $1`, [accountId])
})

// ─── Model ──────────────────────────────────────────────────────────────────

const row = (day: string, over: Partial<ClientReportDayRow> = {}): ClientReportDayRow => ({
  externalId: 'c1',
  day,
  spend: 100,
  impressions: 1000,
  linkClicks: 20,
  results: 20,
  resultType: 'link_click',
  leads: 0,
  ...over,
})

describe('měsíční zpráva — výpočet a věty', () => {
  it('sečte kampaně, spočítá dny s útratou a vypíše kampaně podle útraty', () => {
    const d = buildClientReport({
      month: '2026-11',
      currency: 'CZK',
      rows: [row('2026-11-02'), row('2026-11-03', { spend: 50.5, linkClicks: 5 }), row('2026-11-03', { externalId: 'c2', spend: 300, linkClicks: 40 })],
      previousRows: [],
      names: new Map([['c1', 'Podzim'], ['c2', 'Vánoce']]),
      web: null,
    })
    expect(d).toMatchObject({ spend: 450.5, impressions: 3000, linkClicks: 65, activeDays: 2, previousMonth: null })
    expect(d.campaigns.map((c) => c.name)).toEqual(['Vánoce', 'Podzim'])
    expect(d.sentences[0].replace(/\s/g, ' ')).toBe('Reklamy se lidem ukázaly 3 000krát a na odkaz v nich kliklo 65krát.')
    expect(d.sentences.join(' ')).toContain('Nejvíc kliknutí přinesla kampaň „Vánoce“.')
    expect(d.sentences.join(' ')).not.toMatch(/CTR|CPC/)
  })

  it('bez útraty řekne, že reklamy neběžely; poptávky z webu přizná, že nejsou jen z reklam', () => {
    expect(
      clientReportSentences({
        month: '2026-11', currency: 'CZK', spend: 0, impressions: 0, linkClicks: 0, results: 0, resultType: null, metaLeads: 0,
        activeDays: 0, previousMonth: null, campaigns: [], web: { requests: 2, orders: 0, previous: 1 },
      }),
    ).toEqual(['Tento měsíc reklamy neběžely.', 'Z vašeho webu přišly 2 poptávky.'])
    const d = buildClientReport({ month: '2026-11', currency: 'CZK', rows: [row('2026-11-02')], previousRows: [], names: new Map(), web: { requests: 3, orders: 1, previous: 0 } })
    expect(d.sentences.join(' ')).toContain('Počítáme všechny poptávky z webu, ne jen ty od lidí z reklam.')
  })

  it('srovnání s minulým měsícem až od 20 kliknutí v obou', () => {
    const base = { month: '2026-11', currency: 'CZK', names: new Map(), web: null }
    const few = buildClientReport({ ...base, rows: [row('2026-11-02')], previousRows: [row('2026-10-02', { linkClicks: 10 })] })
    expect(few.sentences.join(' ')).not.toContain('Proti minulému měsíci')
    const many = buildClientReport({ ...base, rows: [row('2026-11-02', { linkClicks: 40 })], previousRows: [row('2026-10-02', { linkClicks: 20 })] })
    expect(many.sentences.join(' ')).toContain('Proti minulému měsíci přišlo z reklam o 100 % víc kliknutí a jedno kliknutí zlevnilo o 50 %')
  })

  it('zmrazený snímek se čte opatrně: chybějící pole = nula, cizí měsíc = nic', () => {
    expect(parseClientReport({ month: '2026-13' })).toBeNull()
    expect(parseClientReport(null)).toBeNull()
    const p = parseClientReport({ month: '2026-11', spend: 'x', campaigns: [{ name: '' }], sentences: ['Ahoj', 5] })
    expect(p).toMatchObject({ spend: 0, currency: 'CZK', campaigns: [{ name: 'Kampaň bez názvu' }], sentences: ['Ahoj'], web: null })
  })

  it('měsíce: jen ukončené od začátku dat, připomínka až od 3. dne', () => {
    expect(finishedReportMonths('2026-12-21', '2026-10-05')).toEqual(['2026-11', '2026-10'])
    expect(finishedReportMonths('2026-01-10', null, 2)).toEqual(['2025-12', '2025-11'])
    expect(dueReportMonth('2026-12-02')).toBeNull()
    expect(dueReportMonth('2026-12-03')).toBe('2026-11')
    expect(reportMonthLabel('2026-11')).toBe('listopad 2026')
  })
})

// ─── Databáze ───────────────────────────────────────────────────────────────

describe('migrace 189 a účet klienta', () => {
  it('migrace jde pustit znovu a portal_app smí jen funkci, ne tabulky', async () => {
    await db.exec(read('migrations', '189_reklamy_klienti.sql'))
    const grants = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.role_table_grants WHERE grantee = 'portal_app' AND table_name IN ('ads_client_reports', 'ads_capi_sent')`,
    )
    expect(grants.rows).toEqual([])
    const fn = await one<{ ok: boolean }>(`SELECT has_function_privilege('portal_app', 'portal.ads_reports(uuid)', 'EXECUTE') AS ok`)
    expect(fn.ok).toBe(true)
  })

  it('účet k zakázce převezme klienta; osobní projekt ani ukázkový účet ne', async () => {
    expect(await setAdsAccountClient({ id: accountId, projectId: PA })).toMatchObject({ ok: true, message: expect.stringContaining('Kavárna U Lípy · reklamy') })
    expect(await one(`SELECT owner, project_id::text FROM ads_accounts WHERE id = $1`, [accountId])).toEqual({ owner: 'client', project_id: PA })
    await db.query(`UPDATE projects SET project_type = 'personal' WHERE id = $1`, [PB])
    expect(await setAdsAccountClient({ id: accountId, projectId: PB })).toMatchObject({ ok: false })
    await db.query(`UPDATE projects SET project_type = 'client' WHERE id = $1`, [PB])
    expect(await setAdsAccountClient({ id: accountId, projectId: null })).toMatchObject({ ok: true })
    expect(await one(`SELECT project_id FROM ads_accounts WHERE id = $1`, [accountId])).toEqual({ project_id: null })
    expect(await setAdsAccountClient({ id: 'x', projectId: null })).toMatchObject({ ok: false })
  })
})

describe('zpráva pro klienta', () => {
  beforeEach(async () => {
    await setAdsAccountClient({ id: accountId, projectId: PA })
  })

  it('koncept je živý náhled, zveřejnění zmrazí čísla, založí zprávu v Co se dělo a Zpět vše vrátí', async () => {
    const screen = await loadClientReportsScreen(null, null, NOW)
    if (!screen.available) throw new Error('nedostupné')
    expect(screen.months[0]).toMatchObject({ month: '2026-11', state: 'none' })
    expect(screen.preview?.spend).toBeGreaterThan(0)

    expect(await saveClientReportNote({ accountId, month: '2026-11', note: '  Přidali jsme video.  ' }, NOW)).toMatchObject({ ok: true })
    expect(await saveClientReportNote({ accountId, month: '2026-12', note: '' }, NOW)).toMatchObject({ ok: false })

    const pub = await publishClientReport({ accountId, month: '2026-11', note: 'Přidali jsme video.' }, NOW)
    expect(pub).toMatchObject({ ok: true })
    const stored = await one<{ status: string; data: { spend: number }; activity_id: string | null }>(
      `SELECT status, data, activity_id::text FROM ads_client_reports WHERE account_id = $1`,
      [accountId],
    )
    expect(stored.status).toBe('published')
    expect(stored.data.spend).toBe(screen.preview?.spend)
    const act = await one<{ title: string; body: string }>(`SELECT title, body FROM portal.activity WHERE id = $1`, [stored.activity_id])
    expect(act.title).toBe('Zpráva o reklamách za listopad 2026')
    expect(act.body).toContain('Přidali jsme video.')

    // Pozdější oprava Mety zveřejněnou zprávu nezmění.
    await db.query(`UPDATE ads_insights_daily SET spend = spend * 2 WHERE account_id = $1`, [accountId])
    const again = await loadClientReportsScreen(accountId, '2026-11', NOW)
    expect(again.available && again.preview?.spend).toBe(stored.data.spend)

    expect(await publishClientReport({ accountId, month: '2026-11', note: '' }, NOW)).toMatchObject({ ok: false })
    expect(await saveClientReportNote({ accountId, month: '2026-11', note: 'jiné' }, NOW)).toMatchObject({ ok: false })

    expect(await unpublishClientReport(pub.ok ? pub.id : '')).toMatchObject({ ok: true })
    expect(await one(`SELECT status, note FROM ads_client_reports WHERE account_id = $1`, [accountId])).toEqual({ status: 'draft', note: 'Přidali jsme video.' })
    expect((await db.query(`SELECT 1 FROM portal.activity`)).rows).toHaveLength(0)
  })

  it('klient vidí jen zveřejněné zprávy svých zakázek', async () => {
    await publishClientReport({ accountId, month: '2026-11', note: 'Pro Janu' }, NOW)
    const mine = await asClient(CA, MA, PA)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ month: '2026-11', note: 'Pro Janu' })
    expect(await asClient(CB, MB, PA)).toEqual([])
    // Člen jiného klienta s cizím ID člena neprojde.
    await expect(asClient(CB, MA, PA)).rejects.toMatchObject({ code: 'P0002' })
  })

  it('Dnes připomene klienta s útratou v minulém měsíci bez zveřejněné zprávy', async () => {
    const count = async () => Number((await db.query<{ n: number }>(reportsDueQuery(NOW).text, [...reportsDueQuery(NOW).params])).rows[0].n)
    expect(await count()).toBe(1)
    await publishClientReport({ accountId, month: '2026-11', note: '' }, NOW)
    expect(await count()).toBe(0)
    expect((await db.query(reportsDueQuery(new Date('2026-12-02T10:00:00Z')).text)).rows[0]).toEqual({ n: 0 })
  })
})

// ─── Conversions API ────────────────────────────────────────────────────────

const candidate = (over: Partial<CapiCandidate> = {}): CapiCandidate => ({
  attributionId: 'att-1',
  accountId: 'acc-1',
  source: 'utm',
  capturedAt: new Date('2026-12-19T10:00:00Z'),
  fbclid: 'IwAR1234567890abcdef',
  externalLeadId: null,
  contactId: 'kontakt-1',
  email: ' Jana@Example.cz ',
  phone: '+420 777 111 222',
  meetingAt: new Date('2026-12-20T10:00:00Z'),
  paid: [{ id: 'inv-1', amount: 15000, currency: 'CZK', paidOn: '2026-12-20' }],
  ...over,
})

describe('Conversions API — události', () => {
  it('otisky místo e-mailu a telefonu, Lead + Schedule + Purchase v okně 7 dní', () => {
    const events = buildCapiEvents([candidate()], { since: new Date('2026-12-01T00:00:00Z'), now: NOW })
    expect(events.map((e) => e.event_name)).toEqual(['Lead', 'Schedule', 'Purchase'])
    const json = JSON.stringify(events)
    expect(json).not.toContain('Example')
    expect(json).not.toContain('777')
    expect(events[0].user_data.em).toEqual([hashEmail('jana@example.cz')])
    expect(events[0].user_data.ph).toEqual([hashPhone('420777111222')])
    expect(events[2].custom_data).toMatchObject({ value: 15000, currency: 'CZK' })
  })

  it('lead z formuláře Mety se neposílá (Meta ho zná), jen co se s ním stalo dál; staré a před zapnutím ne', () => {
    const events = buildCapiEvents([candidate({ source: 'lead_form', externalLeadId: '987654321' })], { since: new Date('2026-12-01'), now: NOW })
    expect(events.map((e) => e.event_name)).toEqual(['Schedule', 'Purchase'])
    expect(events[0].user_data.lead_id).toBe('987654321')
    expect(buildCapiEvents([candidate()], { since: new Date('2026-12-21T00:00:00Z'), now: NOW })).toEqual([])
    const old = candidate({ capturedAt: new Date('2026-12-01'), meetingAt: new Date('2026-12-02'), paid: [{ id: 'x', amount: 5, currency: 'EUR', paidOn: '2026-12-20' }] })
    expect(buildCapiEvents([old], { since: new Date('2026-11-01'), now: NOW })).toEqual([])
  })

  it('bez čehokoli, podle čeho Meta člověka pozná, nic', () => {
    expect(buildCapiEvents([candidate({ email: null, phone: 'abc', fbclid: null })], { since: new Date('2026-12-01'), now: NOW })).toEqual([])
  })
})

describe('Conversions API — zapnutí a odeslání', () => {
  const config = { datasetId: '1122334455', token: 'TAJNY-TOKEN', appSecret: 'tajemstvi', testCode: null }

  async function leadWithPurchase() {
    await db.query(`UPDATE ads_accounts SET owner = 'self' WHERE id = $1`, [accountId])
    const c = await one<{ id: string }>(`INSERT INTO contacts (display_name, email, phone) VALUES ('Jana', 'jana@example.cz', '+420777111222') RETURNING id::text`)
    await db.query(`INSERT INTO ads_attributions (account_id, contact_id, source, captured_at, campaign_ext) VALUES ($1, $2, 'utm', $3, 'demo-c1')`, [
      accountId,
      c.id,
      '2026-12-19T09:00:00Z',
    ])
    const p = await one<{ id: string }>(`INSERT INTO projects (client_name, contact_id, created_at) VALUES ('Jana', $1, '2026-12-19T12:00:00Z') RETURNING id::text`, [c.id])
    await db.query(`INSERT INTO invoices (project_id, amount, issued_on, paid_on) VALUES ($1, 12000, '2026-12-19', '2026-12-20')`, [p.id])
  }

  it('bez potvrzení ochrany údajů ani bez přístupu na serveru nejde zapnout', async () => {
    expect(await setCapiEnabled({ enabled: true })).toMatchObject({ ok: false })
    delete process.env.META_CAPI_DATASET_ID
    expect(await setCapiEnabled({ enabled: true, privacyConfirmed: true })).toMatchObject({ ok: false, error: expect.stringContaining('chybí přístup') })
  })

  it('vypnuté nic neposílá; zapnuté pošle jednou a token není v adrese', async () => {
    await leadWithPurchase()
    const calls: { url: string; body: Record<string, unknown> }[] = []
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ events_received: 2 }), { status: 200 })
    }
    expect(await sendCapiEvents({ now: NOW, config, fetch })).toMatchObject({ ran: false, skipped: 'disabled' })

    process.env.META_CAPI_DATASET_ID = config.datasetId
    process.env.META_CAPI_TOKEN = config.token
    try {
      expect(await setCapiEnabled({ enabled: true, privacyConfirmed: true }, new Date('2026-12-18T00:00:00Z'))).toMatchObject({ ok: true })
    } finally {
      delete process.env.META_CAPI_DATASET_ID
      delete process.env.META_CAPI_TOKEN
    }
    expect(await sendCapiEvents({ now: NOW, config, fetch })).toMatchObject({ ran: true, sent: 2, failed: 0 })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toMatch(/^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/1122334455\/events$/)
    expect(calls[0].url).not.toContain('TAJNY')
    expect((calls[0].body.data as { event_name: string }[]).map((e) => e.event_name)).toEqual(['Lead', 'Purchase'])
    expect(JSON.stringify(calls[0].body.data)).not.toContain('jana@')

    expect(await sendCapiEvents({ now: NOW, config, fetch })).toMatchObject({ ran: true, sent: 0 })
    expect(calls).toHaveLength(1)
    expect(await one(`SELECT count(*)::int AS n FROM ads_capi_sent WHERE sent_at IS NOT NULL`)).toEqual({ n: 2 })
  })

  it('odmítnutí Metou se zapíše bez tokenu a příště se zkusí znovu', async () => {
    await leadWithPurchase()
    await db.query(`UPDATE admin_settings SET ads_settings = jsonb_build_object('capi', jsonb_build_object('enabled', true, 'since', '2026-12-18T00:00:00Z'))`)
    const bad = async () => new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token TAJNY-TOKEN' } }), { status: 400 })
    expect(await sendCapiEvents({ now: NOW, config, fetch: bad })).toMatchObject({ sent: 0, failed: 2 })
    const err = await one<{ last_error: string; sent_at: null }>(`SELECT last_error, sent_at FROM ads_capi_sent LIMIT 1`)
    expect(err.sent_at).toBeNull()
    expect(err.last_error).not.toContain('TAJNY')
    const ok = async () => new Response('{}', { status: 200 })
    expect(await sendCapiEvents({ now: NOW, config, fetch: ok })).toMatchObject({ sent: 2 })
  })

  it('klientský účet se do Mety neposílá', async () => {
    await leadWithPurchase()
    await db.query(`UPDATE ads_accounts SET owner = 'client' WHERE id = $1`, [accountId])
    await db.query(`UPDATE admin_settings SET ads_settings = jsonb_build_object('capi', jsonb_build_object('enabled', true, 'since', '2026-12-18T00:00:00Z'))`)
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }))
    expect(await sendCapiEvents({ now: NOW, config, fetch })).toMatchObject({ ran: true, sent: 0 })
    expect(fetch).not.toHaveBeenCalled()
  })
})
