import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * „Postavit a poslat znovu" u firmy od AI asistenta (D-167 v Growth OS)
 * proti skutečnému Postgresu se SQL z migrací 114, 116 a 119.
 *
 * Hlídá se: kdy se tlačítko nabídne, do Growth OS jde jen id firmy a e-mail,
 * odpovědi Growth OS se převedou na důvod, firma se hned přepne na „Ukázka
 * se staví" a e-mail dostane i kontakt.
 */

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
const ensureContact = vi.fn(async (_input: unknown) => 'kontakt-1' as string | null)
const propagateContact = vi.fn(async (_id: string, _prev: unknown) => {})
vi.mock('@/lib/admin/contacts', () => ({ ensureContact: (i: unknown) => ensureContact(i) }))
vi.mock('@/lib/admin/contact-sync', async (orig) => ({
  ...(await orig<typeof import('@/lib/admin/contact-sync')>()),
  propagateContact: (id: string, prev: unknown) => propagateContact(id, prev),
}))

const ROOT = path.resolve(__dirname, '../..')
const migration = (name: string) => fs.readFileSync(path.join(ROOT, 'migrations', name), 'utf8')

import { setAdminDbForTests } from '@/lib/admin/db'
import { ingestOutreachLeads } from '@/lib/admin/outreach'
import { loadContact } from '@/lib/admin/outreach-crm'
import { demoRebuildNeed, DEMO_STUCK_MINUTES } from '@/lib/admin/outreach-demo-rebuild-model'
import { rebuildEndpoint, requestDemoRebuild, type DispatchRebuild } from '@/lib/admin/outreach-demo-rebuild'
import { outreachPayloadSchema } from '@/types/outreach'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL);
CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '', starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL DEFAULT now(),
  meet_url text, invite_status text, invite_to text, invite_provider_id text, outreach_lead_id uuid
);
`

let db: PGlite
let counter = 0
const always = () => true

async function firm(lead: Record<string, unknown> = {}): Promise<{ id: string; externalId: string }> {
  counter += 1
  const externalId = `vizeon-outreach:${1200 + counter}`
  const p = outreachPayloadSchema.parse({
    version: 2,
    leads: [
      {
        external_id: externalId,
        updated_at: '2026-12-10T13:59:24Z',
        company: 'Top-System.cz',
        phone: '+420608905908',
        website: 'http://www.top-system.cz/',
        status: 'accepted',
        attempts: 1,
        ...lead,
      },
    ],
  })
  await ingestOutreachLeads(p.leads, p.version)
  const rows = await db.query<{ id: string }>(`SELECT id::text AS id FROM outreach_leads WHERE external_id = $1`, [externalId])
  return { id: rows.rows[0].id, externalId }
}

function growthOs(code: number | null = 202) {
  const calls: { external_id: string; email: string }[] = []
  const dispatch: DispatchRebuild = async (body) => {
    calls.push(body)
    return code
  }
  return { dispatch, calls }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of ['114_hovory_od_asistenta.sql', '116_ai_asistent_reporty.sql', '119_ai_asistent_crm.sql']) {
    await db.exec(migration(m))
  }
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  ensureContact.mockClear()
  propagateContact.mockClear()
  await db.exec('DELETE FROM outreach_leads;')
})

describe('kdy nabídnout Postavit a poslat znovu', () => {
  const now = new Date('2026-12-10T16:00:00Z')
  const base = { status: 'accepted', demoUrl: null, email: null, doNotCall: false, changedAt: '2026-12-10T15:55:00Z' }

  it('souhlas bez e-mailu hned', () => {
    expect(demoRebuildNeed(base, now)).toBe('no_email')
    expect(demoRebuildNeed({ ...base, status: 'meeting_booked' }, now)).toBe('no_email')
  })

  it('s e-mailem až po limitu stavby', () => {
    expect(demoRebuildNeed({ ...base, email: 'info@firma.cz' }, now)).toBeNull()
    const old = new Date(now.getTime() - (DEMO_STUCK_MINUTES + 1) * 60_000).toISOString()
    expect(demoRebuildNeed({ ...base, email: 'info@firma.cz', changedAt: old }, now)).toBe('stuck')
    expect(demoRebuildNeed({ ...base, status: 'demo_building', email: 'info@firma.cz', changedAt: old }, now)).toBe('stuck')
  })

  it('s ukázkou, bez souhlasu nebo na seznamu nevolat nikdy', () => {
    expect(demoRebuildNeed({ ...base, demoUrl: 'https://navrhy.vizeon.cz/x/' }, now)).toBeNull()
    expect(demoRebuildNeed({ ...base, status: 'declined' }, now)).toBeNull()
    expect(demoRebuildNeed({ ...base, status: 'email_sent' }, now)).toBeNull()
    expect(demoRebuildNeed({ ...base, doNotCall: true }, now)).toBeNull()
  })
})

describe('adresa vstupu v Growth OS', () => {
  const prev = process.env.GROWTH_OS_DEMO_URL
  afterEach(() => {
    process.env.GROWTH_OS_DEMO_URL = prev
  })

  it('stejný server jako ukázka k nabídce, jen https', () => {
    process.env.GROWTH_OS_DEMO_URL = 'https://navrhy.vizeon.cz/api/zakaziq-demo'
    expect(rebuildEndpoint()).toBe('https://navrhy.vizeon.cz/api/zakaziq-rebuild')
    process.env.GROWTH_OS_DEMO_URL = 'http://navrhy.vizeon.cz/api/zakaziq-demo'
    expect(rebuildEndpoint()).toBeNull()
    process.env.GROWTH_OS_DEMO_URL = ''
    expect(rebuildEndpoint()).toBeNull()
  })
})

describe('Postavit a poslat znovu', () => {
  it('pošle id firmy a e-mail, firmu přepne na „staví se" a doplní kontakt', async () => {
    const { id, externalId } = await firm()
    const { dispatch, calls } = growthOs(202)
    const res = await requestDemoRebuild({ outreachId: id, email: ' Info@Top-System.cz ' }, dispatch, always)
    expect(res).toEqual({ ok: true, to: 'info@top-system.cz' })
    expect(calls).toEqual([{ external_id: externalId, email: 'info@top-system.cz' }])

    const row = (await db.query<{ status: string; email: string; source_updated_at: Date }>(
      `SELECT status, email, source_updated_at FROM outreach_leads WHERE id = $1`,
      [id],
    )).rows[0]
    expect(row.status).toBe('demo_building')
    expect(row.email).toBe('info@top-system.cz')
    // Další snímek z Growth OS stav srovná: čas snímku se nemění.
    expect(new Date(row.source_updated_at).toISOString()).toBe('2026-12-10T13:59:24.000Z')

    expect(ensureContact).toHaveBeenCalledWith(expect.objectContaining({ phone: '+420608905908', email: 'info@top-system.cz', source: 'outreach' }))
    expect(propagateContact).toHaveBeenCalledWith('kontakt-1', { email: null, phone: null })

    // Detail hned ukáže „Ukázka se připravuje", ne znovu tlačítko.
    const screen = await loadContact(id)
    expect(screen?.lead.status).toBe('demo_building')
    expect(demoRebuildNeed(screen!.lead, new Date())).toBeNull()
  })

  it('e-mail, který firma má, se nepřepíše', async () => {
    const { id } = await firm({ email: 'stary@firma.cz' })
    await requestDemoRebuild({ outreachId: id, email: 'novy@firma.cz' }, growthOs(202).dispatch, always)
    const row = (await db.query<{ email: string }>(`SELECT email FROM outreach_leads WHERE id = $1`, [id])).rows[0]
    expect(row.email).toBe('stary@firma.cz')
  })

  it('firma s ukázkou, bez souhlasu nebo na seznamu nevolat do Growth OS nejde', async () => {
    const withDemo = await firm({ demo: { url: 'https://navrhy.vizeon.cz/top/', status: 'ready' }, status: 'email_sent' })
    const declined = await firm({ status: 'declined' })
    const dnc = await firm({ do_not_call: true })
    const { dispatch, calls } = growthOs(202)
    expect(await requestDemoRebuild({ outreachId: withDemo.id, email: 'a@b.cz' }, dispatch, always)).toEqual({ ok: false, error: 'has_demo' })
    expect(await requestDemoRebuild({ outreachId: declined.id, email: 'a@b.cz' }, dispatch, always)).toEqual({ ok: false, error: 'not_accepted' })
    expect(await requestDemoRebuild({ outreachId: dnc.id, email: 'a@b.cz' }, dispatch, always)).toEqual({ ok: false, error: 'do_not_call' })
    expect(await requestDemoRebuild({ outreachId: '00000000-0000-0000-0000-000000000000', email: 'a@b.cz' }, dispatch, always)).toEqual({
      ok: false,
      error: 'not_found',
    })
    expect(calls).toHaveLength(0)
  })

  it('bez napojení Growth OS nic nepošle', async () => {
    const { id } = await firm()
    const { dispatch, calls } = growthOs(202)
    expect(await requestDemoRebuild({ outreachId: id, email: 'a@b.cz' }, dispatch, () => false)).toEqual({ ok: false, error: 'not_connected' })
    expect(calls).toHaveLength(0)
  })

  it('odpověď Growth OS se převede na důvod a firma se nepřepne', async () => {
    const cases: [number | null, string][] = [
      [404, 'no_consent'],
      [409, 'do_not_call'],
      [429, 'limit'],
      [502, 'dispatch_failed'],
      [401, 'dispatch_failed'],
      [null, 'dispatch_failed'],
    ]
    for (const [code, error] of cases) {
      const { id } = await firm()
      expect(await requestDemoRebuild({ outreachId: id, email: 'a@b.cz' }, growthOs(code).dispatch, always)).toEqual({ ok: false, error })
      const row = (await db.query<{ status: string }>(`SELECT status FROM outreach_leads WHERE id = $1`, [id])).rows[0]
      expect(row.status).toBe('accepted')
    }
    expect(ensureContact).not.toHaveBeenCalled()
  })

  it('„už se staví" (200) je úspěch', async () => {
    const { id } = await firm()
    expect(await requestDemoRebuild({ outreachId: id, email: 'a@b.cz' }, growthOs(200).dispatch, always)).toEqual({ ok: true, to: 'a@b.cz' })
  })
})
