import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { DEMO_ACCOUNT_EXT, DemoAdsSource } from '@/lib/admin/ads/demo-source'
import { syncAdsAccount } from '@/lib/admin/ads/sync'
import { loadAdsCreatives, loadAdsLeads, loadAdsOverview } from '@/lib/admin/ads/load'
import { assignLeadToCampaign, removeManualAttribution, restoreManualAttribution, undoAssign } from '@/lib/admin/ads/attributions'
import { pgliteAdminDriver } from './helpers/admin-pglite'
import { ADS_CRM_BASE } from './helpers/ads-crm-schema'

/**
 * Reklamy RK02 (R-205): leady z reklam a jejich cesta CRM proti Postgresu.
 *
 * Hlídá: nepřiřazená poptávka z webu i kontakt z webu; ruční přiřazení
 * ke kampani s časem vzniku poptávky, dvojí přiřazení odmítnuté, Zpět;
 * stav leadu (nový → Hovory → schůzka → zakázka → zaplaceno) a co se
 * nepočítá (schůzka před leadem, telefonát, osobní projekt, nepotvrzená
 * poptávka, storno, cizí měna, faktura po 12 měsících); sloučené kontakty
 * jako jeden člověk s poslední reklamou; součty v Přehledu, trychtýř
 * a čísla CRM u reklamy v galerii.
 */

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/188_reklamy.sql'), 'utf8')
const NOW = new Date('2026-12-20T10:00:00Z')

let db: PGlite
let accountId: string

beforeAll(async () => {
  db = new PGlite()
  await db.exec(ADS_CRM_BASE)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`DELETE FROM ads_attributions; DELETE FROM ads_accounts; DELETE FROM invoices; DELETE FROM meeting_guests;
                 DELETE FROM calendar_events; DELETE FROM client_leads; DELETE FROM projects; DELETE FROM contacts`)
  const r = await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 60, isDemo: true })
  if (!r.ok) throw new Error(r.error)
  accountId = r.accountId
})

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> => (await db.query<T>(sql, params)).rows[0]

async function contact(name: string, extra: { source?: string; createdAt?: string; mergedInto?: string } = {}): Promise<string> {
  const r = await one<{ id: string }>(
    `INSERT INTO contacts (display_name, source, created_at, merged_into) VALUES ($1, $2, $3, $4) RETURNING id::text`,
    [name, extra.source ?? 'manual', extra.createdAt ?? '2026-12-10T09:00:00Z', extra.mergedInto ?? null],
  )
  return r.id
}

async function webLead(contactId: string | null, createdAt = '2026-12-10T09:00:00Z'): Promise<string> {
  const r = await one<{ id: string }>(
    `INSERT INTO projects (client_name, contact_id, source, lead_origin, created_at) VALUES ('Novák', $1, 'vizeon_web', 'vizeon', $2) RETURNING id::text`,
    [contactId, createdAt],
  )
  return r.id
}

const assign = (kind: 'project' | 'contact', targetId: string, campaignExt = 'demo-c1') =>
  assignLeadToCampaign({ accountId, campaignExt, kind, targetId })

describe('nepřiřazené poptávky a ruční přiřazení', () => {
  it('poptávka z webu i kontakt z webu bez poptávky jsou nepřiřazené, po přiřazení zmizí', async () => {
    const novak = await contact('Novák', { source: 'web' })
    const project = await webLead(novak)
    const svoboda = await contact('Svoboda', { source: 'web' })
    await contact('Ručně zadaný', { source: 'manual' })

    let screen = await loadAdsLeads('30', null, NOW)
    if (!screen.available) throw new Error('nedostupné')
    expect(screen.unassigned.map((u) => [u.kind, u.name])).toEqual(
      expect.arrayContaining([
        ['project', 'Novák'],
        ['contact', 'Svoboda'],
      ]),
    )
    expect(screen.unassigned).toHaveLength(2)

    const r = await assign('project', project)
    expect(r.ok).toBe(true)
    const att = await one<{ contact_id: string; web_lead_id: string; captured_at: Date; source: string }>(
      `SELECT contact_id::text, web_lead_id::text, captured_at, source FROM ads_attributions`,
    )
    expect(att).toMatchObject({ contact_id: novak, web_lead_id: project, source: 'manual' })
    expect(att.captured_at.toISOString()).toBe('2026-12-10T09:00:00.000Z')

    screen = await loadAdsLeads('30', null, NOW)
    if (!screen.available) throw new Error('nedostupné')
    expect(screen.unassigned.map((u) => u.name)).toEqual(['Svoboda'])
    expect(screen.leads).toHaveLength(1)
    expect(screen.leads[0]).toMatchObject({ name: 'Novák', campaignName: expect.any(String), state: 'new', source: 'manual' })
    void svoboda
  })

  it('podruhé ani přes druhou cestu přiřadit nejde, cizí kampaň ani nesmysl taky ne', async () => {
    const novak = await contact('Novák', { source: 'web' })
    const project = await webLead(novak)
    expect((await assign('project', project)).ok).toBe(true)
    expect(await assign('contact', novak)).toEqual({ ok: false, error: 'Tahle poptávka už reklamu přiřazenou má.' })
    expect((await assign('contact', await contact('X'), 'neexistuje')).ok).toBe(false)
    expect((await assignLeadToCampaign({ accountId, campaignExt: "x' OR 1=1", kind: 'contact', targetId: novak })).ok).toBe(false)
  })

  it('Zpět po přiřazení ho smaže; zrušení ručního přiřazení jde vrátit se stejným id', async () => {
    const novak = await contact('Novák', { source: 'web' })
    const r = await assign('contact', novak)
    if (!r.ok) throw new Error(r.error)
    expect((await undoAssign(r.id)).ok).toBe(true)
    expect(Number((await one<{ n: number }>(`SELECT count(*)::int AS n FROM ads_attributions`)).n)).toBe(0)

    const again = await assign('contact', novak)
    if (!again.ok) throw new Error(again.error)
    const removed = await removeManualAttribution(again.id)
    if (!removed.ok) throw new Error(removed.error)
    expect((await restoreManualAttribution(removed.snapshot)).ok).toBe(true)
    expect((await one<{ id: string }>(`SELECT id::text FROM ads_attributions`)).id).toBe(again.id)
  })

  it('přiřazení z formuláře Mety zrušit nejde', async () => {
    const novak = await contact('Novák')
    const r = await one<{ id: string }>(
      `INSERT INTO ads_attributions (account_id, contact_id, campaign_ext, source) VALUES ($1, $2, 'demo-c1', 'lead_form') RETURNING id::text`,
      [accountId, novak],
    )
    expect((await removeManualAttribution(r.id)).ok).toBe(false)
  })
})

describe('cesta leadu v CRM', () => {
  async function attributed(name: string, over: { ad?: string; campaign?: string; capturedAt?: string } = {}) {
    const id = await contact(name)
    await db.query(
      `INSERT INTO ads_attributions (account_id, contact_id, campaign_ext, adset_ext, ad_ext, source, captured_at)
       VALUES ($1, $2, $3, 'demo-s1', $4, 'lead_form', $5)`,
      [accountId, id, over.campaign ?? 'demo-c1', over.ad ?? 'demo-a1', over.capturedAt ?? '2026-12-10T09:00:00Z'],
    )
    return id
  }
  const leadOf = async (name: string) => {
    const s = await loadAdsLeads('30', null, NOW)
    if (!s.available) throw new Error('nedostupné')
    return s.leads.find((l) => l.name === name)
  }

  it('nový → Hovory → schůzka → zakázka → zaplaceno', async () => {
    const id = await attributed('Dvořák')
    expect((await leadOf('Dvořák'))?.state).toBe('new')

    await db.query(`INSERT INTO client_leads (contact_id, lead_status) VALUES ($1, 'warm')`, [id])
    expect((await leadOf('Dvořák'))?.state).toBe('calls')

    await db.query(`INSERT INTO calendar_events (contact_id, created_at) VALUES ($1, '2026-12-11T09:00:00Z')`, [id])
    expect((await leadOf('Dvořák'))?.state).toBe('meeting')

    const p = await one<{ id: string }>(`INSERT INTO projects (client_name, contact_id, created_at) VALUES ('Dvořák', $1, '2026-12-12T09:00:00Z') RETURNING id::text`, [id])
    expect((await leadOf('Dvořák'))?.state).toBe('client')

    await db.query(
      `INSERT INTO invoices (project_id, amount, issued_on, paid_on) VALUES ($1, 12000, '2026-12-13', '2026-12-15'), ($1, 3000, '2026-12-14', NULL)`,
      [p.id],
    )
    const lead = await leadOf('Dvořák')
    expect(lead?.state).toBe('paid')
    expect(lead?.revenue).toBe(12000)
  })

  it('nepočítá se: schůzka před leadem, telefonát, blokace, osobní projekt, nepotvrzená poptávka, storno, EUR, faktura po roce', async () => {
    const id = await attributed('Malá')
    await db.query(
      `INSERT INTO calendar_events (contact_id, created_at, appointment_type, event_type) VALUES
        ($1, '2026-12-01T09:00:00Z', 'meeting', 'manual'),
        ($1, '2026-12-11T09:00:00Z', 'call', 'manual'),
        ($1, '2026-12-11T09:00:00Z', NULL, 'block')`,
      [id],
    )
    await db.query(`INSERT INTO projects (client_name, contact_id, project_type, created_at) VALUES ('Malá', $1, 'personal', '2026-12-12T09:00:00Z')`, [id])
    await db.query(`INSERT INTO projects (client_name, contact_id, source, created_at) VALUES ('Malá', $1, 'vizeon_web', '2026-12-12T09:00:00Z')`, [id])
    const client = await one<{ id: string }>(`INSERT INTO projects (client_name, contact_id, created_at) VALUES ('Malá', $1, '2026-12-12T09:00:00Z') RETURNING id::text`, [id])
    await db.query(
      `INSERT INTO invoices (project_id, amount, currency, issued_on, paid_on, cancelled_at) VALUES
        ($1, 1000, 'CZK', '2026-12-13', '2026-12-14', '2026-12-14T10:00:00Z'),
        ($1, 2000, 'EUR', '2026-12-13', '2026-12-14', NULL),
        ($1, 4000, 'CZK', '2028-01-10', '2028-01-11', NULL),
        ($1, 500,  'CZK', '2026-12-13', '2026-12-14', NULL)`,
      [client.id],
    )
    const lead = await leadOf('Malá')
    expect(lead).toMatchObject({ hasMeeting: false, projects: 1, revenue: 500, state: 'paid' })
  })

  it('schůzka u hosta nebo přes řádek Hovorů se počítá, odebraný host ne', async () => {
    const host = await attributed('Host')
    const ev = await one<{ id: string }>(`INSERT INTO calendar_events (created_at) VALUES ('2026-12-11T09:00:00Z') RETURNING id::text`)
    await db.query(`INSERT INTO meeting_guests (event_id, contact_id, removed_at) VALUES ($1, $2, now())`, [ev.id, host])
    expect((await leadOf('Host'))?.hasMeeting).toBe(false)
    await db.query(`UPDATE meeting_guests SET removed_at = NULL`)
    expect((await leadOf('Host'))?.hasMeeting).toBe(true)
  })

  it('sloučené kontakty jsou jeden člověk s poslední reklamou', async () => {
    const root = await contact('Kořen')
    const child = await contact('Starý záznam', { mergedInto: root })
    await db.query(
      `INSERT INTO ads_attributions (account_id, contact_id, campaign_ext, ad_ext, source, captured_at) VALUES
        ($1, $2, 'demo-c1', 'demo-a1', 'utm', '2026-12-05T09:00:00Z'),
        ($1, $3, 'demo-c2', NULL, 'manual', '2026-12-09T09:00:00Z')`,
      [accountId, child, root],
    )
    await db.query(`INSERT INTO calendar_events (contact_id, created_at) VALUES ($1, '2026-12-10T09:00:00Z')`, [child])
    const s = await loadAdsLeads('30', null, NOW)
    if (!s.available) throw new Error('nedostupné')
    expect(s.leads).toHaveLength(1)
    expect(s.leads[0]).toMatchObject({ contactId: root, name: 'Kořen', campaignExt: 'demo-c2', hasMeeting: true })
  })

  it('lead mimo období se nepočítá; den leadu je pražský', async () => {
    await attributed('Loni', { capturedAt: '2026-10-01T09:00:00Z' })
    // 20. 11. 23:30 UTC je v Praze už 21. 11., tedy první den 30denního období.
    await attributed('Půlnoc', { capturedAt: '2026-11-20T23:30:00Z' })
    const s = await loadAdsLeads('30', null, NOW)
    if (!s.available) throw new Error('nedostupné')
    expect(s.leads.map((l) => l.name)).toEqual(['Půlnoc'])
  })

  it('Přehled: leady, schůzky, klienti a tržby, trychtýř a návratnost; galerie ukáže CRM u reklamy', async () => {
    const a = await attributed('A', { ad: 'demo-a1' })
    await attributed('B', { ad: 'demo-a2' })
    await db.query(`INSERT INTO calendar_events (contact_id, created_at) VALUES ($1, '2026-12-11T09:00:00Z')`, [a])
    const p = await one<{ id: string }>(`INSERT INTO projects (client_name, contact_id, created_at) VALUES ('A', $1, '2026-12-12T09:00:00Z') RETURNING id::text`, [a])
    await db.query(`INSERT INTO invoices (project_id, amount, issued_on, paid_on) VALUES ($1, 20000, '2026-12-13', '2026-12-14')`, [p.id])

    const o = await loadAdsOverview('30', null, NOW)
    if (!o.available) throw new Error('nedostupné')
    expect(o.crm).toEqual({ leads: 2, meetings: 1, clients: 1, revenue: 20000 })
    expect(o.previousCrm.leads).toBe(0)
    expect(o.funnel.map((f) => f.value).slice(2)).toEqual([2, 1, 1])
    expect(o.returnOnSpend).toBeCloseTo(20000 / o.totals.spend, 2)

    const g = await loadAdsCreatives('30', null, 'cena', NOW)
    if (!g.available) throw new Error('nedostupné')
    const card = g.cards.find((c) => c.externalId === 'demo-a1')
    expect(card?.crm).toEqual({ leads: 1, meetings: 1, clients: 1, revenue: 20000 })
  })
})

describe('galerie', () => {
  it('ukázková reklama s únavou kreativy má značku Unavená', async () => {
    const g = await loadAdsCreatives('30', null, 'cena', NOW)
    if (!g.available) throw new Error('nedostupné')
    expect(g.cards.find((c) => c.externalId === 'demo-a1')?.badges).toContain('tired')
    expect(g.cards.filter((c) => c.badges.includes('best')).length).toBeGreaterThan(0)
    expect(g.cards.every((c) => c.totals.spend > 0 || c.effectiveStatus === 'ACTIVE')).toBe(true)
  })
})

describe('starší databáze bez sloupce CRM', () => {
  it('chybí-li sloupec CRM (migrace 184), reklamy se ukážou a CRM je prázdné', async () => {
    const old = new PGlite()
    await old.exec(ADS_CRM_BASE)
    await old.exec('ALTER TABLE calendar_events DROP COLUMN appointment_type')
    await old.exec(MIGRATION)
    setAdminDbForTests(pgliteAdminDriver(old, { transactional: true }))
    try {
      const r = await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 40, isDemo: true })
      expect(r.ok).toBe(true)
      const o = await loadAdsOverview('30', null, NOW)
      if (!o.available) throw new Error('nedostupné')
      expect(o.totals.spend).toBeGreaterThan(0)
      expect(o.crm).toEqual({ leads: 0, meetings: 0, clients: 0, revenue: 0 })
      // Nepřiřazené poptávky sloupec z 184 nepotřebují, ukážou se dál.
      await old.query(`INSERT INTO projects (client_name, source, lead_origin, created_at) VALUES ('Web', 'vizeon_web', 'vizeon', '2026-12-10T09:00:00Z')`)
      const l = await loadAdsLeads('30', null, NOW)
      if (!l.available) throw new Error('nedostupné')
      expect(l.leads).toEqual([])
      expect(l.unassigned.map((u) => u.name)).toEqual(['Web'])
    } finally {
      setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
      await old.close()
    }
  }, 30_000)
})
