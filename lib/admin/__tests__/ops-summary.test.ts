import fs from 'fs'
import path from 'path'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { WsDriver, WsRow } from '@/lib/ws/db'
import { setAdminDriverForTests } from '@/lib/ws/admin/db'
import { createWsTestDb, ids } from '@/lib/ws/__tests__/helpers/ws-pglite'

vi.mock('server-only', () => ({}))

import { formatOpsSummary, loadOpsSummary, sendDailyOpsSummary, type OpsSummaryData } from '../ops-summary'
import { recordCronRun, withCronRun } from '../cron-runs'
import { MAX_ROWS_PER_DAY, purgeOldCspReports, recordCspViolations } from '../csp-reports'

// Denní souhrn provozu (SP04) nad skutečným schématem ws + migrace 148.
// Admin čte jako vlastník tabulek (PGlite superuser = DATABASE_URL v adminu).

let db: PGlite
const A = ids('a')
const B = ids('b')
const MIGRATION_148 = fs.readFileSync(path.join(process.cwd(), 'migrations', '148_provoz_hlidani.sql'), 'utf8')

function ownerDriver(pg: PGlite): WsDriver {
  return {
    transaction: (queries) =>
      pg.transaction(async (tx) => {
        const out: WsRow[][] = []
        for (const x of queries) out.push((await tx.query<WsRow>(x.text, [...x.params])).rows)
        return out
      }),
  }
}

const exec = (sql: string) => db.exec(sql)
const HOUR = 60 * 60 * 1000

beforeAll(async () => {
  ;({ db } = await createWsTestDb())
  await exec(MIGRATION_148)
  await exec(MIGRATION_148) // idempotence
  setAdminDriverForTests(ownerDriver(db))
}, 60_000)

afterAll(async () => {
  setAdminDriverForTests(null)
  await db?.close()
})

async function allCronsRan(): Promise<void> {
  for (const name of ['ws-segments', 'ws-email', 'ws-gdpr', 'client-retention', 'tax-news'] as const) await recordCronRun(name, true)
}

describe('migrace 148', () => {
  it('projde dvakrát a vytvoří obě tabulky', async () => {
    const rows = (await db.query<{ t: string }>(
      `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('csp_reports', 'cron_runs') ORDER BY 1`,
    )).rows
    expect(rows.map((r) => r.t)).toEqual(['cron_runs', 'csp_reports'])
  })
})

describe('souhrn provozu — klidný den', () => {
  it('bez problémů: žádná věc ke kontrole', async () => {
    await allCronsRan()
    // „zítra" — nové účty ze seedu už jsou mimo 24 h, fronta e-mailů se čeká až za hodinu.
    const now = new Date(Date.now() + 26 * HOUR)
    await db.query(`UPDATE ws.outbound_messages SET next_attempt_at = $1`, [new Date(now.getTime() + HOUR).toISOString()])
    await db.query(`UPDATE cron_runs SET last_run_at = $1`, [new Date(now.getTime() - HOUR).toISOString()])
    const data = await loadOpsSummary(now)
    expect(data.wsError).toBe(false)
    const out = formatOpsSummary(data, now)
    expect(out.problems).toBe(0)
    expect(out.subject).toMatch(/v pořádku$/)
    expect(out.text).toContain('nic nepokazilo')
    expect(out.text).toContain('2 ve zkušební době')
  })

  it('úplně prázdná data = jedna věta', () => {
    const empty: OpsSummaryData = {
      since: new Date(),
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
      crons: [],
      remindersTickAt: undefined,
      adminEmailProblems: null,
      csp: { total: 0, top: [] },
    }
    const out = formatOpsSummary(empty)
    expect(out.text).toBe('Za posledních 24 hodin je v provozu všechno v pořádku.')
    expect(out.problems).toBe(0)
  })
})

describe('souhrn provozu — den s chybami', () => {
  it('nahlásí platby, webhooky, e-maily, poptávky, crony a CSP, bez osobních údajů zákazníků', async () => {
    const now = new Date()
    const old = new Date(now.getTime() - 2 * HOUR).toISOString()
    await exec(`
      INSERT INTO ws.stripe_events (id, type, account_id, received_at, processed_at)
        VALUES ('evt_fail1', 'invoice.payment_failed', '${A.account}', now() - interval '1 hour', now()),
               ('evt_stuck1', 'customer.subscription.updated', '${B.account}', now() - interval '30 minutes', NULL);
      UPDATE ws.subscriptions SET status = 'past_due', past_due_since = now() - interval '2 days' WHERE account_id = '${B.account}';
      UPDATE ws.subscriptions SET current_period_end = now() + interval '2 days' WHERE account_id = '${A.account}';
      INSERT INTO ws.outbound_messages (account_id, business_id, customer_id, type, to_address, status, last_error)
        VALUES ('${A.account}', '${A.business}', '${A.customer}', 'reminder', 'zakaznik@example.cz', 'failed', 'bounced'),
               ('${A.account}', '${A.business}', '${A.customer}', 'reminder', 'zakaznik@example.cz', 'failed', 'SMTP 550 zakaznik@example.cz rejected');
      UPDATE ws.outbound_messages SET next_attempt_at = '${old}' WHERE status = 'queued';
      INSERT INTO ws.intake_log (account_id, business_id, channel, status) VALUES ('${A.account}', '${A.business}', 'page', 500), ('${A.account}', '${A.business}', 'page', 429);
    `)
    await allCronsRan()
    await recordCronRun('ws-email', false, 'TypeError')
    await recordCspViolations([
      { directive: 'script-src-elem', source: 'https://cdn.example.com', path: '/w/:id', disposition: 'enforce' },
      { directive: 'script-src-elem', source: 'https://cdn.example.com', path: '/w/:id', disposition: 'enforce' },
    ])

    const data = await loadOpsSummary(now)
    const out = formatOpsSummary(data, now)
    expect(out.problems).toBeGreaterThanOrEqual(7)
    expect(out.subject).toMatch(/ke kontrole$/)
    expect(out.text).toContain('Nepovedená platba (1): Firma a')
    expect(out.text).toContain('Firma b: nezaplaceno od')
    expect(out.text).toContain('customer.subscription.updated 1×')
    expect(out.text).toContain('adresa neexistuje 1×')
    expect(out.text).toContain('chyba při odesílání 1×')
    expect(out.text).toContain('čekají na odeslání déle než hodinu: 2')
    expect(out.text).toContain('chybou serveru: 1×')
    expect(out.text).toContain('„e-maily Workspace" naposledy spadl')
    expect(out.text).toContain('CSP) 2×: script-src-elem ← cdn.example.com na /w/:id (2×)')
    expect(out.text).toContain('Zkušební doba končí do 3 dnů: Firma a')
    // Žádné údaje zákazníků firem — jen názvy účtů.
    expect(out.text).not.toContain('zakaznik@example.cz')
    expect(out.text).not.toContain('Zákazník')
    expect(out.text).not.toContain('SMTP 550')
  })

  it('cron, který dlouho neběžel nebo nikdy, je problém (týdenní ne hned)', async () => {
    await db.query(`DELETE FROM cron_runs`)
    await recordCronRun('ws-gdpr', true)
    const later = new Date(Date.now() + 30 * HOUR)
    const out = formatOpsSummary(await loadOpsSummary(later), later)
    expect(out.text).toContain('„GDPR a rušení účtů" neběžel od')
    expect(out.text).toContain('„skupiny zákazníků" zatím nezapsal žádný běh')
    expect(out.text).not.toContain('daňové novinky')
  })
})

describe('záznam běhu cronu', () => {
  it('withCronRun zapíše úspěch i pád a výjimku pustí dál', async () => {
    await withCronRun('ws-segments', async () => 1)
    await expect(withCronRun('client-retention', async () => { throw new RangeError('x') })).rejects.toThrow('x')
    const rows = (await db.query<{ name: string; last_ok: boolean; last_error: string | null }>(
      `SELECT name, last_ok, last_error FROM cron_runs WHERE name IN ('ws-segments', 'client-retention') ORDER BY name`,
    )).rows
    expect(rows).toEqual([
      { name: 'client-retention', last_ok: false, last_error: 'RangeError' },
      { name: 'ws-segments', last_ok: true, last_error: null },
    ])
  })
})

describe('hlášení CSP v databázi', () => {
  it('stejná kombinace se jen počítá, strop nových řádků za den drží', async () => {
    await db.query(`DELETE FROM csp_reports`)
    const v = { directive: 'img-src', source: 'data', path: '/w/:id', disposition: 'enforce' as const }
    await recordCspViolations([v, v, v])
    const one = (await db.query<{ n: number; c: number }>(`SELECT count(*)::int AS n, sum(count)::int AS c FROM csp_reports`)).rows[0]
    expect(one).toEqual({ n: 1, c: 3 })

    await db.query(
      `INSERT INTO csp_reports (day, directive, source, path) SELECT (now() AT TIME ZONE 'Europe/Prague')::date, 'img-src', 'x' || g, '/p' FROM generate_series(1, ${MAX_ROWS_PER_DAY}) g`,
    )
    await recordCspViolations([{ ...v, path: '/novy' }, v])
    const after = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM csp_reports`)).rows[0]
    expect(after.n).toBe(MAX_ROWS_PER_DAY + 1) // nová kombinace přes strop neprošla
    const known = (await db.query<{ count: number }>(`SELECT count FROM csp_reports WHERE source = 'data'`)).rows[0]
    expect(known.count).toBe(4) // známá se dál počítá
  })

  it('úklid smaže hlášení starší 90 dnů', async () => {
    await db.query(`INSERT INTO csp_reports (day, directive, source, path) VALUES (current_date - 120, 'img-src', 'stare', '/')`)
    await purgeOldCspReports()
    const n = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM csp_reports WHERE source = 'stare'`)).rows[0]
    expect(n.n).toBe(0)
  })
})

describe('odeslání souhrnu', () => {
  it('pošle na ADMIN_EMAIL; bez adresy nic', async () => {
    const mails: { to: string; subject: string }[] = []
    const mailer = async (m: { to: string; subject: string; text: string }) => {
      mails.push(m)
      return true
    }
    vi.stubEnv('ADMIN_EMAIL', '')
    expect(await sendDailyOpsSummary(mailer)).toEqual({ sent: false, problems: 0 })
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.cz')
    await exec(`DELETE FROM cron_runs WHERE name = 'ops-summary'`)
    const res = await sendDailyOpsSummary(mailer, new Date('2030-01-16T10:00:00Z'))
    expect(res.sent).toBe(true)
    expect(mails).toHaveLength(1)
    expect(mails[0].to).toBe('admin@example.cz')
    expect(mails[0].subject).toMatch(/^Provoz ZakazIQ /)
    vi.unstubAllEnvs()
  })

  it('pošle nejvýš jednou za den a ne před 7:00 pražského času', async () => {
    const mails: string[] = []
    const mailer = async (m: { subject: string }) => (mails.push(m.subject), true)
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.cz')
    await exec(`DELETE FROM cron_runs WHERE name = 'ops-summary'`)
    // noc (00:10 Praha = 23:10 UTC předchozího dne): nic
    expect((await sendDailyOpsSummary(mailer, new Date('2030-01-14T23:10:00Z'))).sent).toBe(false)
    expect(mails).toHaveLength(0)
    // ráno projde jednou, další volání po 15 minutách ne
    expect((await sendDailyOpsSummary(mailer, new Date('2030-01-15T07:00:00Z'))).sent).toBe(true)
    for (let i = 1; i <= 4; i++) {
      expect((await sendDailyOpsSummary(mailer, new Date(Date.parse('2030-01-15T07:00:00Z') + i * 15 * 60_000))).sent).toBe(false)
    }
    expect(mails).toHaveLength(1)
    vi.unstubAllEnvs()
  })

  it('neúspěšné odeslání uvolní zábor a další běh to zkusí znovu', async () => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.cz')
    await exec(`DELETE FROM cron_runs WHERE name = 'ops-summary'`)
    const now = new Date('2030-01-15T08:00:00Z')
    expect((await sendDailyOpsSummary(async () => false, now)).sent).toBe(false)
    expect((await sendDailyOpsSummary(async () => true, now)).sent).toBe(true)
    vi.unstubAllEnvs()
  })
})
