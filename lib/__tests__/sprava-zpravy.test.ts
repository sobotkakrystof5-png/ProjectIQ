import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Správa webů SW04 (R-213): měsíční zpráva o webu. Koncept jednou za měsíc,
 * zmrazená čísla, nic neodejde bez klepnutí, neuhodnutelný odkaz s 404 po
 * ukončení správy a klient vidí jen své weby (PGlite, role portal_app).
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite
const sent: { to: string; subject: string; text: string }[] = []
let mailOk = true

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/email', () => ({
  sendPlainEmailWithId: async (m: { to: string; subject: string; text: string }) => {
    if (!mailOk) return { ok: false, id: null }
    sent.push(m)
    return { ok: true, id: 're_1' }
  },
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { setPortalDriverForTests, type PortalDriver, type PortalRow } from '@/lib/portal/db'
import { resetSitesReadyForTests } from '@/lib/admin/sites/queries'
import {
  cancelReportSend,
  computeReportData,
  listSiteReports,
  loadPublicReport,
  markReportForSend,
  prepareMonthlyReports,
  prepareSiteReport,
  readyDraftIds,
  refreshReportData,
  resetReportsReadyForTests,
  saveReportIntro,
  sendReportNow,
} from '@/lib/admin/sites/reports'
import { parseReportData, previousPeriod, reportEmailText } from '@/lib/admin/sites/report-model'
import { reportTokenHash } from '@/lib/admin/sites/report-token'
import { loadClientSites } from '@/lib/portal/managed-sites'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const CA = 'aaaaaaaa-0000-4000-8000-0000000000a0'
const CB = 'bbbbbbbb-0000-4000-8000-0000000000b0'
const MA = 'aaaaaaaa-0000-4000-8000-0000000000a2'
const MB = 'bbbbbbbb-0000-4000-8000-0000000000b2'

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

async function asClient<T>(clientId: string, fn: () => Promise<T>): Promise<T> {
  const original = portalDriver.transaction
  portalDriver.transaction = async (queries) =>
    original([{ text: "SELECT set_config('app.client_id', $1, true)", params: [clientId] }, ...queries]).then((r) => r.slice(1))
  try {
    return await fn()
  } finally {
    portalDriver.transaction = original
  }
}

const tokenFrom = (text: string) => /\/zprava\/([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? null

let contactA = ''
let projectA = ''
let projectB = ''
let siteA = ''
let siteB = ''

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text,
      phone text, ico text, dic text, address text, source text NOT NULL DEFAULT 'manual', last_seen_at timestamptz, merged_into uuid);
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, description text, project_url text,
      status text NOT NULL DEFAULT 'in_progress', progress integer NOT NULL DEFAULT 0, deadline date,
      updated_at timestamptz NOT NULL DEFAULT now(), contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
    CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text, amount numeric, paid_on date);
    CREATE TABLE invoice_recurring (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL DEFAULT 'x', active boolean NOT NULL DEFAULT true,
      day_of_month integer NOT NULL DEFAULT 1, client_email text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE invoice_drafts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recurring_id uuid, period text, status text NOT NULL DEFAULT 'draft',
      invoice_id uuid, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE project_web_keys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      prefix text NOT NULL DEFAULT 'x', revoked_at timestamptz);
    CREATE TABLE project_web_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
    CREATE ROLE portal_app NOLOGIN;
  `)
  await db.exec(read('093_project_activity.sql'))
  await db.exec(read('095_portal_schema.sql'))
  for (const f of ['192_sprava_webu.sql', '193_sprava_hlidani.sql', '194_sprava_zpravy.sql', '194_sprava_zpravy.sql']) await db.exec(read(f))
  await db.exec('GRANT USAGE ON SCHEMA portal TO portal_app')
  setAdminDbForTests(pgliteAdminDriver(db))
  setPortalDriverForTests(portalDriver)
  resetSitesReadyForTests()
  resetReportsReadyForTests()
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setPortalDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM site_reports; DELETE FROM site_work_log; DELETE FROM site_checks; DELETE FROM site_incidents;
    DELETE FROM managed_sites; DELETE FROM portal.members; DELETE FROM portal.projects; DELETE FROM portal.clients;
    DELETE FROM project_web_events; DELETE FROM projects; DELETE FROM contacts;`)
  contactA = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name, email) VALUES ('Jana', 'jana@kavarna.cz') RETURNING id::text`)).rows[0].id
  const contactB = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name, email) VALUES ('Eva', 'eva@pekarna.cz') RETURNING id::text`)).rows[0].id
  projectA = (await db.query<{ id: string }>(`INSERT INTO projects (client_name, contact_id) VALUES ('Kavárna', $1) RETURNING id::text`, [contactA])).rows[0].id
  projectB = (await db.query<{ id: string }>(`INSERT INTO projects (client_name, contact_id) VALUES ('Pekárna', $1) RETURNING id::text`, [contactB])).rows[0].id
  siteA = (
    await db.query<{ id: string }>(
      `INSERT INTO managed_sites (contact_id, project_id, name, url, domain, started_on) VALUES ($1, $2, 'Kavárna', 'https://kavarna.cz', 'kavarna.cz', '2026-10-01') RETURNING id::text`,
      [contactA, projectA],
    )
  ).rows[0].id
  siteB = (
    await db.query<{ id: string }>(
      `INSERT INTO managed_sites (contact_id, project_id, name, url, domain, started_on) VALUES ($1, $2, 'Pekárna', 'https://pekarna.cz', 'pekarna.cz', '2026-10-01') RETURNING id::text`,
      [contactB, projectB],
    )
  ).rows[0].id
  sent.length = 0
  mailOk = true
})

/** Kontroly, výpadek, deník a poptávky v listopadu 2026 (CET, UTC+1). */
async function seedNovember(siteId: string, projectId: string) {
  const ins = (at: string, ok: boolean) => db.query(`INSERT INTO site_checks (site_id, checked_at, kind, ok) VALUES ($1, $2, 'uptime', $3)`, [siteId, at, ok])
  await ins('2026-10-31T23:30:00Z', true) // v Praze už 1. 11.
  await ins('2026-11-10T10:00:00Z', false)
  await ins('2026-11-20T10:00:00Z', true)
  await ins('2026-11-30T23:30:00Z', true) // v Praze už 1. 12., do listopadu nepatří
  await db.query(`INSERT INTO site_incidents (site_id, started_at, ended_at, cause) VALUES ($1, '2026-11-10T10:00:00Z', '2026-11-10T10:45:00Z', 'Web vrací chybu 503')`, [siteId])
  await db.query(`INSERT INTO site_checks (site_id, checked_at, kind, ok, detail) VALUES ($1, '2026-11-15T10:00:00Z', 'pagespeed', true, '{"mobile":{"score":71},"desktop":{"score":95}}')`, [siteId])
  await db.query(
    `INSERT INTO site_work_log (site_id, done_on, kind, text, minutes, visible_to_client) VALUES
      ($1, '2026-11-05', 'edit', 'Nový ceník', 30, true),
      ($1, '2026-11-12', 'article', 'Článek o zimní kávě', 0, true),
      ($1, '2026-11-20', 'other', 'Interní poznámka', 20, false),
      ($1, '2026-12-02', 'edit', 'Prosincová úprava', 15, true)`,
    [siteId],
  )
  await db.query(`INSERT INTO project_web_events (project_id, kind, created_at) VALUES ($1, 'poptavka', '2026-11-03T10:00:00Z'), ($1, 'objednavka', '2026-11-04T10:00:00Z')`, [projectId])
  await db.query(`INSERT INTO project_web_events (project_id, kind, is_test, created_at) VALUES ($1, 'poptavka', true, '2026-11-05T10:00:00Z')`, [projectId])
}

describe('čísla zprávy', () => {
  it('za pražský měsíc: kontroly, výpadek, rychlost, jen viditelný deník, poptávky', async () => {
    await seedNovember(siteA, projectA)
    const data = await computeReportData(siteA, '2026-11')
    expect(data).toMatchObject({
      v: 1,
      period: '2026-11',
      domain: 'kavarna.cz',
      uptime: { total: 3, failed: 1, pct: 66.66 },
      incidents: { count: 1, minutes: 45 },
      pagespeed: { mobile: 71, desktop: 95 },
      minutes: 30,
      articles: 1,
      includedMinutes: 60,
      includedArticles: 4,
      leads: { poptavky: 1, objednavky: 1 },
    })
    expect(data?.work.map((w) => w.text)).toEqual(['Nový ceník', 'Článek o zimní kávě'])
    expect(parseReportData(JSON.parse(JSON.stringify(data)))).toEqual(data)
  })

  it('předchozí měsíc a text e-mailu', () => {
    expect(previousPeriod('2026-12-01')).toBe('2026-11')
    expect(previousPeriod('2027-01-15')).toBe('2026-12')
    const data = parseReportData({ v: 1, period: '2026-11', domain: 'kavarna.cz', uptime: {}, incidents: {} })!
    const mail = reportEmailText({ data, intro: 'Ceník je venku.', url: 'https://www.zakaziq.cz/zprava/x', today: '2026-12-01' })
    expect(mail.subject).toBe('Váš web kavarna.cz v listopadu')
    expect(mail.text).toContain('dařilo v listopadu.')
    expect(mail.text).toContain('Ceník je venku.')
    expect(mail.text).toContain('https://www.zakaziq.cz/zprava/x')
    expect(mail.text).not.toMatch(/[—–]/)
    expect(parseReportData({ v: 2 })).toBeNull()
  })
})

describe('koncept a odeslání', () => {
  it('koncept vznikne jednou za měsíc; nový web po začátku měsíce a pozastavený ne', async () => {
    await db.query(`INSERT INTO managed_sites (contact_id, name, url, domain, started_on) VALUES ($1, 'Nový', 'https://novy.cz', 'novy.cz', '2026-12-05')`, [contactA])
    await db.query(`INSERT INTO managed_sites (contact_id, name, url, domain, status) VALUES ($1, 'Stojí', 'https://stoji.cz', 'stoji.cz', 'paused')`, [contactA])
    expect(await prepareMonthlyReports('2026-12-01')).toBe(2)
    expect(await prepareMonthlyReports('2026-12-01')).toBe(0)
    expect(await prepareMonthlyReports('2026-12-20')).toBe(0)
    const periods = (await db.query<{ period: string; n: number }>(`SELECT period, count(*)::int AS n FROM site_reports GROUP BY period`)).rows
    expect(periods).toEqual([{ period: '2026-11', n: 2 }])
    expect(await prepareMonthlyReports('2027-01-01')).toBe(3)
    expect(sent).toHaveLength(0)
  })

  it('nic neodejde bez klepnutí a Zpět odeslání zastaví', async () => {
    await prepareMonthlyReports('2026-12-01')
    const report = (await listSiteReports(siteA))!.reports[0]
    expect(await sendReportNow(report.id)).toBe('cancelled')
    expect(await markReportForSend(report.id)).toEqual({ ok: true, to: 'jana@kavarna.cz' })
    expect(await cancelReportSend(report.id)).toEqual({ stopped: true })
    expect(await sendReportNow(report.id)).toBe('cancelled')
    expect(sent).toHaveLength(0)
    expect((await listSiteReports(siteA))!.reports[0]).toMatchObject({ status: 'draft', sendTo: null })
  })

  it('po odeslání se čísla ani úvod nemění; nepovedený e-mail vrátí koncept', async () => {
    await seedNovember(siteA, projectA)
    await prepareMonthlyReports('2026-12-01')
    const report = (await listSiteReports(siteA))!.reports.find((r) => r.siteId === siteA)!
    expect(await saveReportIntro(report.id, '  Ceník je venku.  ')).toEqual({ ok: true })
    await markReportForSend(report.id)

    mailOk = false
    await expect(sendReportNow(report.id, '2026-12-01')).rejects.toThrow()
    expect((await listSiteReports(siteA))!.reports[0]).toMatchObject({ status: 'draft', sentAt: null })

    mailOk = true
    expect(await sendReportNow(report.id, '2026-12-01')).toBe('sent')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'jana@kavarna.cz', subject: 'Váš web kavarna.cz v listopadu' })
    expect(sent[0].text).toContain('Ceník je venku.')
    const after = (await listSiteReports(siteA))!.reports[0]
    expect(after).toMatchObject({ status: 'sent', sentTo: 'jana@kavarna.cz', sendTo: null, intro: 'Ceník je venku.' })

    const before = JSON.stringify(after.data)
    await db.query(`INSERT INTO site_work_log (site_id, done_on, kind, text, minutes) VALUES ($1, '2026-11-28', 'edit', 'Pozdní zápis', 50)`, [siteA])
    expect(await refreshReportData(report.id)).toMatchObject({ ok: false })
    expect(await saveReportIntro(report.id, 'jiný')).toMatchObject({ ok: false })
    expect(await prepareSiteReport(siteA, '2026-12-10')).toMatchObject({ ok: false })
    expect(await prepareMonthlyReports('2026-12-02')).toBe(0)
    expect(JSON.stringify((await listSiteReports(siteA))!.reports[0].data)).toBe(before)
    expect(await sendReportNow(report.id)).toBe('cancelled')
    expect(sent).toHaveLength(1)
  })

  it('hromadně jen koncepty s e-mailem', async () => {
    await db.query(`UPDATE contacts SET email = NULL WHERE display_name = 'Eva'`)
    await prepareMonthlyReports('2026-12-01')
    const ready = await readyDraftIds('2026-11')
    expect(ready).toHaveLength(1)
    const reports = (await listSiteReports(siteB))!
    expect(reports.recipient).toBeNull()
    expect(await markReportForSend(reports.reports[0].id)).toMatchObject({ ok: false })
    await db.query(`UPDATE managed_sites SET report_email = 'majitel@pekarna.cz' WHERE id = $1`, [siteB])
    expect(await readyDraftIds('2026-11')).toHaveLength(2)
  })
})

describe('odkaz /zprava/<token>', () => {
  it('neuhodnutelný, v databázi jen otisk, koncept ani ukončená správa nic neukážou', async () => {
    await prepareMonthlyReports('2026-12-01')
    const report = (await listSiteReports(siteA))!.reports[0]
    await markReportForSend(report.id)
    await sendReportNow(report.id, '2026-12-01')
    const token = tokenFrom(sent[0].text)!
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const stored = (await db.query<Record<string, unknown>>(`SELECT * FROM site_reports WHERE id = $1`, [report.id])).rows[0]
    expect(JSON.stringify(stored)).not.toContain(token)
    expect(stored.token_hash).toBe(reportTokenHash(token))

    expect(await loadPublicReport(token)).toMatchObject({ data: { domain: 'kavarna.cz', period: '2026-11' } })
    expect(await loadPublicReport(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'))).toBeNull()
    expect(await loadPublicReport('kratky')).toBeNull()
    expect(await loadPublicReport(`${token}' OR '1'='1`)).toBeNull()

    // Koncept druhého webu nemá odkaz vůbec.
    expect((await db.query(`SELECT token_hash FROM site_reports WHERE site_id = $1`, [siteB])).rows[0]).toEqual({ token_hash: null })

    await db.query(`UPDATE managed_sites SET status = 'ended' WHERE id = $1`, [siteA])
    expect(await loadPublicReport(token)).toBeNull()
  })

  it('dva tokeny se neopakují', async () => {
    await prepareMonthlyReports('2026-12-01')
    for (const id of [siteA, siteB]) {
      const r = (await listSiteReports(id))!.reports[0]
      await markReportForSend(r.id)
      await sendReportNow(r.id, '2026-12-01')
    }
    const tokens = sent.map((m) => tokenFrom(m.text))
    expect(new Set(tokens).size).toBe(2)
  })
})

describe('klientský prostor', () => {
  it('klient vidí jen své weby a jen odeslané zprávy', async () => {
    await db.query(`INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')`, [CA, CB])
    await db.query('SELECT portal.link_project($1, $2)', [CA, projectA])
    await db.query('SELECT portal.link_project($1, $2)', [CB, projectB])
    await db.query(
      `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES
        ($1, $2, 'sb-a', 'jana@kavarna.cz', 'Jana', 'owner'), ($3, $4, 'sb-b', 'eva@pekarna.cz', 'Eva', 'owner')`,
      [MA, CA, MB, CB],
    )
    await db.query(`INSERT INTO site_checks (site_id, checked_at, kind, ok) VALUES ($1, now(), 'uptime', true), ($1, now(), 'uptime', false)`, [siteA])
    await prepareMonthlyReports('2026-12-01')
    const ra = (await listSiteReports(siteA))!.reports[0]
    await markReportForSend(ra.id)
    await sendReportNow(ra.id, '2026-12-01')

    const a = await asClient(CA, () => loadClientSites(CA, MA))
    expect(a.map((s) => s.domain)).toEqual(['kavarna.cz'])
    expect(a[0]).toMatchObject({ monthPct: 50, paused: false, downSince: null })
    expect(a[0].reports.map((r) => r.period)).toEqual(['2026-11'])

    const b = await asClient(CB, () => loadClientSites(CB, MB))
    expect(b.map((s) => s.domain)).toEqual(['pekarna.cz'])
    expect(b[0].reports).toEqual([])

    // Cizí člen v prostoru klienta A nic nevidí (funkce ověřuje členství).
    await expect(asClient(CA, () => loadClientSites(CA, MB))).rejects.toThrow()

    // Ukončená správa z prostoru zmizí.
    await db.query(`UPDATE managed_sites SET status = 'ended' WHERE id = $1`, [siteA])
    expect(await asClient(CA, () => loadClientSites(CA, MA))).toEqual([])
  })

  it('portal_app smí jen funkce, ne tabulky správy', async () => {
    const tables = (
      await db.query(`SELECT table_name FROM information_schema.role_table_grants WHERE grantee = 'portal_app' AND table_name IN ('site_reports', 'managed_sites', 'site_checks')`)
    ).rows
    expect(tables).toEqual([])
    const fn = (await db.query<{ a: boolean; b: boolean }>(
      `SELECT has_function_privilege('portal_app', 'portal.site_reports_for(uuid)', 'EXECUTE') AS a,
              has_function_privilege('portal_app', 'portal.managed_sites_for(uuid)', 'EXECUTE') AS b`,
    )).rows[0]
    expect(fn).toEqual({ a: true, b: true })
  })
})
