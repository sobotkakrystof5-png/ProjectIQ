import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Hlídání webů ve správě (R-211, SW02): kontroly s podvrženou sítí (DNS, HTTPS,
 * TLS, RDAP) a výpadky, upozornění a SMS proti PGlite s migracemi 192 a 193.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  ProbeTimeout,
  checkDomain,
  checkUptime,
  daysUntil,
  expiryLevel,
  registrableDomain,
  resetRdapBootstrapForTests,
  type Probe,
} from '@/lib/admin/sites/checks'
import { runSiteChecks, type MonitorDeps } from '@/lib/admin/sites/monitor'
import { resetSitesReadyForTests, loadSitesToday, getSite } from '@/lib/admin/sites/queries'
import { resetDraftsReadyForTests } from '@/lib/admin/invoice-drafts'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const PUBLIC_IP = '93.184.216.34'
const publicDns = async () => [PUBLIC_IP]

function probeReturning(...statuses: (number | Error)[]): Probe & { calls: { method: string; address: string }[] } {
  const calls: { method: string; address: string }[] = []
  const fn: Probe = async (target, method) => {
    calls.push({ method, address: target.address })
    const next = statuses.length > 1 ? statuses.shift()! : statuses[0]
    if (next instanceof Error) throw next
    return next
  }
  return Object.assign(fn, { calls })
}

/* ------------------------------------------------------------------ */
/* Kontroly bez databáze                                               */
/* ------------------------------------------------------------------ */

describe('dostupnost', () => {
  it('2xx i 3xx běží; přesměrování se nesleduje, ani když míří dovnitř sítě', async () => {
    const ok = probeReturning(200)
    expect(await checkUptime('https://kavarna.cz', { resolve: publicDns, probe: ok })).toMatchObject({ ok: true, status: 200, cause: null })
    const redirect = probeReturning(301)
    expect(await checkUptime('https://kavarna.cz', { resolve: publicDns, probe: redirect })).toMatchObject({ ok: true, status: 301 })
    // Jeden požadavek na ověřenou veřejnou IP, cíl přesměrování (třeba http://127.0.0.1) se nikdy neotevře.
    expect(redirect.calls).toEqual([{ method: 'HEAD', address: PUBLIC_IP }])
  })

  it('HEAD 405 zkusí GET, chyba serveru je výpadek', async () => {
    const probe = probeReturning(405, 200)
    expect(await checkUptime('https://kavarna.cz', { resolve: publicDns, probe })).toMatchObject({ ok: true, status: 200 })
    expect(probe.calls.map((c) => c.method)).toEqual(['HEAD', 'GET'])
    expect(await checkUptime('https://kavarna.cz', { resolve: publicDns, probe: probeReturning(503) })).toMatchObject({
      ok: false,
      status: 503,
      cause: 'Web vrací chybu 503',
    })
  })

  it('časový limit, neplatný certifikát a odmítnuté spojení mají vlastní příčinu', async () => {
    const cases: [Error, string][] = [
      [new ProbeTimeout(), 'Web neodpověděl do 10 s'],
      [Object.assign(new Error('certificate has expired'), { code: 'CERT_HAS_EXPIRED' }), 'Neplatný certifikát SSL'],
      [Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }), 'Server odmítl spojení'],
      [new Error('socket hang up'), 'Web neodpovídá'],
    ]
    for (const [err, cause] of cases) {
      expect(await checkUptime('https://kavarna.cz', { resolve: publicDns, probe: probeReturning(err) })).toMatchObject({ ok: false, cause })
    }
  })

  it('SSRF: localhost, soukromá IP a název, který se přeloží dovnitř, se vůbec neotevřou', async () => {
    const probe = probeReturning(200)
    for (const [url, dns] of [
      ['https://localhost', publicDns],
      ['https://10.0.0.5', publicDns],
      ['https://[::1]/', publicDns],
      ['https://kavarna.cz', async () => ['192.168.1.10']],
      ['https://kavarna.cz', async () => [PUBLIC_IP, '127.0.0.1']],
      ['https://kavarna.cz', async () => ['169.254.169.254']],
    ] as const) {
      const r = await checkUptime(url, { resolve: dns, probe })
      expect(r.ok, url).toBe(false)
      expect(r.cause).toMatch(/vnitřní sítě|není platná/)
    }
    expect(probe.calls).toEqual([])
    expect(await checkUptime('http://kavarna.cz', { resolve: publicDns, probe })).toMatchObject({ ok: false })
    expect(await checkUptime('https://kavarna.cz', { resolve: async () => [], probe })).toMatchObject({
      ok: false,
      cause: 'Adresa webu se nepřeložila (DNS)',
    })
    expect(probe.calls).toEqual([])
  })
})

describe('doména a konec platnosti', () => {
  it('registrovaná doména a dny do konce', () => {
    expect(registrableDomain('shop.kavarna.cz')).toBe('kavarna.cz')
    expect(registrableDomain('kavarna.cz')).toBe('kavarna.cz')
    expect(registrableDomain('www.shop.example.co.uk')).toBe('example.co.uk')
    expect(daysUntil('2027-01-05', '2026-12-31')).toBe(5)
    expect(expiryLevel('2027-03-01', '2026-12-31')).toBeNull()
    expect(expiryLevel('2027-01-20', '2026-12-31')).toBe(30)
    expect(expiryLevel('2027-01-05', '2026-12-31')).toBe(7)
    expect(expiryLevel('2026-12-01', '2026-12-31')).toBe(7)
    expect(expiryLevel(null, '2026-12-31')).toBeNull()
  })

  it('RDAP: .cz z rdap.nic.cz, ostatní podle IANA, datum z události expiration', async () => {
    resetRdapBootstrapForTests()
    const urls: string[] = []
    const fake = (async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      if (url === 'https://data.iana.org/rdap/dns.json') {
        return new Response(JSON.stringify({ services: [[['com', 'net'], ['https://rdap.verisign.com/com/v1/']]] }))
      }
      return new Response(JSON.stringify({ events: [{ eventAction: 'registration', eventDate: '2010-01-01T00:00:00Z' }, { eventAction: 'expiration', eventDate: '2027-05-04T12:00:00Z' }] }))
    }) as typeof fetch
    expect(await checkDomain('shop.kavarna.cz', { fetch: fake })).toEqual({ validTo: '2027-05-04', ok: true })
    expect(await checkDomain('example.com', { fetch: fake })).toEqual({ validTo: '2027-05-04', ok: true })
    expect(urls).toEqual([
      'https://rdap.nic.cz/domain/kavarna.cz',
      'https://data.iana.org/rdap/dns.json',
      'https://rdap.verisign.com/com/v1/domain/example.com',
    ])
    expect(await checkDomain('example.xyz', { fetch: fake })).toEqual({ validTo: null, ok: false })
    const broken = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch
    expect(await checkDomain('kavarna.cz', { fetch: broken })).toEqual({ validTo: null, ok: false })
  })
})

describe('route', () => {
  it('bez klíče 401', async () => {
    const { GET } = await import('@/app/api/cron/sprava-kontrola/route')
    const res = await GET(new NextRequest('http://localhost/api/cron/sprava-kontrola'))
    expect(res.status).toBe(401)
    const wrong = await GET(new NextRequest('http://localhost/api/cron/sprava-kontrola', { headers: { authorization: 'Bearer spatne' } }))
    expect(wrong.status).toBe(401)
  })
})

/* ------------------------------------------------------------------ */
/* Výpadky nad databází                                                */
/* ------------------------------------------------------------------ */

const T0 = Date.parse('2026-12-21T09:00:00Z')
const MIN = 60_000

describe('výpadky, upozornění a SMS (migrace 193)', () => {
  let clock = T0
  const notes: { type: string; title: string; body?: string }[] = []
  const sms: { to: string; text: string }[] = []
  let siteId = ''

  function deps(probe: Probe, extra: Partial<MonitorDeps> = {}): MonitorDeps {
    return {
      now: () => clock,
      resolve: publicDns,
      probe,
      readCert: async () => ({ validTo: '2027-09-01', valid: true }),
      fetch: (async () => new Response(JSON.stringify({ events: [{ eventAction: 'expiration', eventDate: '2028-01-01T00:00:00Z' }] }))) as unknown as typeof fetch,
      notify: async (n) => {
        notes.push(n)
      },
      sms: async (m) => {
        sms.push(m)
        return { ok: true }
      },
      phone: '420777000111',
      pagespeedKey: null,
      ...extra,
    }
  }
  const run = async (probe: Probe, extra: Partial<MonitorDeps> = {}) => {
    const summary = await runSiteChecks({ deps: deps(probe, extra) })
    clock += 15 * MIN
    return summary
  }

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`
      CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text,
        phone text, ico text, dic text, address text, source text NOT NULL DEFAULT 'manual', last_seen_at timestamptz, merged_into uuid);
      CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, description text, project_url text,
        contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
      CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
      CREATE TABLE invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text, amount numeric, paid_on date);
      CREATE TABLE invoice_recurring (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL DEFAULT 'x', active boolean NOT NULL DEFAULT true,
        day_of_month integer NOT NULL DEFAULT 1, client_email text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE invoice_drafts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recurring_id uuid, period text, status text NOT NULL DEFAULT 'draft',
        invoice_id uuid, created_at timestamptz NOT NULL DEFAULT now());
    `)
    await db.exec(`
      CREATE TABLE IF NOT EXISTS project_web_keys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        prefix text NOT NULL DEFAULT 'x', revoked_at timestamptz);
      CREATE TABLE IF NOT EXISTS project_web_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        kind text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
    `)
    for (const f of ['192_sprava_webu.sql', '192_sprava_webu.sql', '193_sprava_hlidani.sql', '193_sprava_hlidani.sql']) await db.exec(read(f))
    setAdminDbForTests(pgliteAdminDriver(db))
    resetSitesReadyForTests()
    resetDraftsReadyForTests()
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    await db.close()
  })

  beforeEach(async () => {
    await db.exec(`DELETE FROM site_incidents; DELETE FROM site_checks; DELETE FROM managed_sites; DELETE FROM contacts;`)
    const c = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Jana') RETURNING id::text`)).rows[0].id
    siteId = (
      await db.query<{ id: string }>(
        `INSERT INTO managed_sites (contact_id, name, url, domain) VALUES ($1, 'Kavárna', 'https://kavarna.cz', 'kavarna.cz') RETURNING id::text`,
        [c],
      )
    ).rows[0].id
    notes.length = 0
    sms.length = 0
    clock = T0
  })

  it('2 neúspěchy → 1 výpadek, 1 upozornění, 1 SMS; třetí nic; obnovení výpadek uzavře', async () => {
    await run(probeReturning(503))
    expect(notes.filter((n) => n.type === 'site_down')).toHaveLength(0)
    expect((await db.query(`SELECT count(*)::int AS n FROM site_incidents`)).rows[0]).toEqual({ n: 0 })

    const second = await run(probeReturning(503))
    expect(second).toMatchObject({ checked: 1, down: 1, opened: 1, sms: 1 })
    expect(notes.filter((n) => n.type === 'site_down')).toEqual([
      { type: 'site_down', title: 'Web kavarna.cz nejde', body: 'Web vrací chybu 503', link: `/dashboard/sprava/${siteId}` },
    ])
    expect(sms).toEqual([{ to: '+420777000111', text: 'ZakazIQ: web kavarna.cz nejde. Web vrací chybu 503' }])
    const incident = (await db.query<{ started_at: Date; sms: boolean }>(`SELECT started_at, sms_sent_at IS NOT NULL AS sms FROM site_incidents`)).rows
    // Výpadek začal prvním neúspěchem, ne až upozorněním.
    expect(new Date(incident[0].started_at).toISOString()).toBe(new Date(T0).toISOString())
    expect(incident[0].sms).toBe(true)

    const third = await run(probeReturning(new ProbeTimeout()))
    expect(third).toMatchObject({ down: 1, opened: 0, sms: 0 })
    expect(notes.filter((n) => n.type === 'site_down')).toHaveLength(1)
    expect(sms).toHaveLength(1)
    const site = await getSite(siteId)
    expect(site?.downSince).not.toBeNull()
    expect(site?.failCause).toBe('Web neodpověděl do 10 s')
    expect((await loadSitesToday('2026-12-21'))?.down.map((d) => d.domain)).toEqual(['kavarna.cz'])

    const back = await run(probeReturning(200))
    expect(back).toMatchObject({ recovered: 1 })
    expect(notes.find((n) => n.type === 'site_up')).toMatchObject({ title: 'Web kavarna.cz zase běží', body: 'Výpadek trval 45 min.' })
    const closed = await getSite(siteId)
    expect(closed).toMatchObject({ downSince: null, consecutiveFails: 0, failCause: null })
    expect(closed?.incidents[0].endedAt).not.toBeNull()
    expect(await loadSitesToday('2026-12-21')).toBeNull()

    // Druhý výpadek týž den: upozornění ano, SMS už ne (nejvýš 1 na web a den).
    await run(probeReturning(500))
    await run(probeReturning(500))
    expect(notes.filter((n) => n.type === 'site_down')).toHaveLength(2)
    expect(sms).toHaveLength(1)
  })

  it('vypnuté SMS u webu: upozornění ano, SMS ne', async () => {
    await db.query(`UPDATE managed_sites SET monitor_sms = false`)
    await run(probeReturning(500))
    await run(probeReturning(500))
    expect(notes.filter((n) => n.type === 'site_down')).toHaveLength(1)
    expect(sms).toHaveLength(0)
  })

  it('pozastavený web a web kontrolovaný před chvílí se nekontrolují', async () => {
    await db.query(`UPDATE managed_sites SET status = 'paused'`)
    expect(await runSiteChecks({ deps: deps(probeReturning(200)) })).toMatchObject({ checked: 0 })
    await db.query(`UPDATE managed_sites SET status = 'active', last_checked_at = to_timestamp($1)`, [(T0 - 5 * MIN) / 1000])
    expect(await runSiteChecks({ deps: deps(probeReturning(200)) })).toMatchObject({ checked: 0 })
  })

  it('SSL a doména jednou denně, varování 30 a 7 dní předem každé jednou', async () => {
    const soon = { readCert: async () => ({ validTo: '2027-01-15', valid: true }) }
    await run(probeReturning(200), soon)
    expect(notes.filter((n) => n.type === 'site_expiry').map((n) => n.title)).toEqual([expect.stringMatching(/^Certifikát SSL u kavarna.cz končí za \d+ dn/)])
    // Za 15 minut se SSL znovu nečte a varování se neopakuje.
    await run(probeReturning(200), soon)
    expect(notes.filter((n) => n.type === 'site_expiry')).toHaveLength(1)
    const checks = (await db.query<{ kind: string; n: number }>(`SELECT kind, count(*)::int AS n FROM site_checks GROUP BY kind ORDER BY kind`)).rows
    expect(checks).toEqual([
      { kind: 'domain', n: 1 },
      { kind: 'ssl', n: 1 },
      { kind: 'uptime', n: 2 },
    ])
    const site = await getSite(siteId)
    expect(site).toMatchObject({ sslValidTo: '2027-01-15', domainValidTo: '2028-01-01' })
  })

  it('dávka se vejde do limitu: po rozpočtu se nové weby nezačínají', async () => {
    const c = (await db.query<{ id: string }>(`SELECT id::text FROM contacts LIMIT 1`)).rows[0].id
    for (let i = 0; i < 11; i++) {
      await db.query(`INSERT INTO managed_sites (contact_id, name, url, domain) VALUES ($1, $2, $3, $4)`, [c, `Web ${i}`, `https://web${i}.cz`, `web${i}.cz`])
    }
    const slow: Probe = async () => {
      clock += 10_000
      return 200
    }
    const summary = await runSiteChecks({ budgetMs: 25_000, deps: deps(slow, { readCert: async () => ({ validTo: '2027-09-01', valid: true }) }) })
    expect(summary!.checked + summary!.skipped).toBe(12)
    expect(summary!.skipped).toBeGreaterThan(0)
    expect(summary!.checked).toBeLessThan(12)
  })
})
