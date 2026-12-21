import fs from 'fs'
import path from 'path'
import { createHmac } from 'crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Reklamy RK06 (R-205): leady z formulářů Mety a poptávky z webu se značkami.
 *
 * Hlídá: rozpoznání značek z reklamy (a co z reklamy není), stav značek
 * u odkazu; podpis webhooku, výběr `leadgen_id`, odpovědi formuláře; zápis
 * leadu do Hovorů a přiřazení jednou i při opakovaném doručení a souběhu;
 * přiřazení poptávky z webu podle ID reklamy, kampaně nebo názvu, doplnění
 * po synchronizaci; dotažení leadů při synchronizaci; výmaz a export kontaktu.
 */

const mocks = vi.hoisted(() => ({
  db: null as unknown as { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<{ id: string }> }> },
  notifications: [] as Array<{ type: string; title: string }>,
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/notifications', () => ({
  createNotification: async (n: { type: string; title: string }) => {
    mocks.notifications.push(n)
  },
}))
// Kontakty mají vlastní testy (R-141, R-199); tady stačí, že lead kontakt dostane.
vi.mock('@/lib/admin/contacts', () => ({
  ensureContact: async (input: { name: string | null; email?: string | null; phone?: string | null; source?: string }) => {
    const name = input.name ?? input.email ?? input.phone
    if (!name) return null
    const found = input.email
      ? (await mocks.db.query(`SELECT id::text FROM contacts WHERE email = $1`, [input.email])).rows[0]
      : undefined
    if (found) return found.id
    const r = await mocks.db.query(`INSERT INTO contacts (display_name, email, phone, source) VALUES ($1, $2, $3, $4) RETURNING id::text`, [
      name,
      input.email ?? null,
      input.phone ?? null,
      input.source ?? 'manual',
    ])
    return r.rows[0].id
  },
}))

import { setAdminDbForTests, adminDb } from '@/lib/admin/db'
import { DEMO_ACCOUNT_EXT, DemoAdsSource } from '@/lib/admin/ads/demo-source'
import { syncAdsAccount } from '@/lib/admin/ads/sync'
import { adsTrackingFrom, ADS_URL_TAGS, urlTagsState } from '@/lib/admin/ads/tracking'
import { attributionBackfillQueries, recordWebLeadAttribution } from '@/lib/admin/ads/lead-intake'
import {
  handleLeadgenWebhook,
  ingestMetaLead,
  leadContactFrom,
  leadgenIdsFrom,
  leadNote,
  pullRecentMetaLeads,
  verifyMetaSignature,
  verifyToken,
} from '@/lib/admin/ads/lead-ads'
import { mapMetaLead, type MetaLead } from '@/lib/admin/ads/meta-source'
import { loadContactAd } from '@/lib/admin/ads/contact-ad'
import { loadAdsLeadSources } from '@/lib/admin/ads/lead-sources'
import { pgliteAdminDriver } from './helpers/admin-pglite'
import { ADS_CRM_BASE } from './helpers/ads-crm-schema'

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/188_reklamy.sql'), 'utf8')
const NOW = new Date('2026-12-20T10:00:00Z')
const SECRET = 'tajny-klic-aplikace'
const AD_ID = '120210000000001'

let db: PGlite
let accountId: string

beforeAll(async () => {
  db = new PGlite()
  mocks.db = db as unknown as typeof mocks.db
  await db.exec(ADS_CRM_BASE)
  await db.exec(`
    ALTER TABLE contacts ADD COLUMN email text, ADD COLUMN phone text;
    ALTER TABLE client_leads ADD COLUMN company_name text, ADD COLUMN contact_name text, ADD COLUMN phone text,
      ADD COLUMN email text, ADD COLUMN next_action text, ADD COLUMN next_action_date date,
      ADD COLUMN next_action_type text, ADD COLUMN notes text;
  `)
  await db.exec(MIGRATION)
  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  mocks.notifications.length = 0
  await db.exec(`DELETE FROM ads_attributions; DELETE FROM ads_accounts; DELETE FROM client_leads; DELETE FROM projects; DELETE FROM contacts`)
  const r = await syncAdsAccount(new DemoAdsSource(NOW), DEMO_ACCOUNT_EXT, { now: NOW, days: 30, isDemo: true })
  if (!r.ok) throw new Error(r.error)
  accountId = r.accountId
  // Ukázková reklama s číselným ID jako ve skutečné Metě.
  await db.query(`UPDATE ads_ads SET external_id = $1 WHERE external_id = 'demo-a1'`, [AD_ID])
  await db.query(`UPDATE ads_insights_daily SET external_id = $1 WHERE level = 'ad' AND external_id = 'demo-a1'`, [AD_ID])
})

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> => (await db.query<T>(sql, params)).rows[0]
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`

function lead(over: Partial<MetaLead> = {}): MetaLead {
  return {
    id: '9001',
    createdTime: '2026-12-20T09:30:00+0000',
    adId: AD_ID,
    adsetId: null,
    campaignId: null,
    formId: '777',
    isOrganic: false,
    fields: { full_name: 'Jana Nováková', email: 'jana@example.cz', phone_number: '+420777111222', kdy_vam_volat: 'odpoledne' },
    ...over,
  }
}

async function webLead(createdAt = '2026-12-19T08:00:00Z'): Promise<{ projectId: string; contactId: string }> {
  const c = await one<{ id: string }>(`INSERT INTO contacts (display_name, source) VALUES ('Petr Web', 'web') RETURNING id::text`)
  const p = await one<{ id: string }>(
    `INSERT INTO projects (client_name, contact_id, source, lead_origin, created_at) VALUES ('Petr Web', $1, 'vizeon_web', 'vizeon', $2) RETURNING id::text`,
    [c.id, createdAt],
  )
  return { projectId: p.id, contactId: c.id }
}

describe('značky z odkazu reklamy', () => {
  it('pozná poptávku z Mety podle zdroje nebo fbclid, jinou ne', () => {
    expect(adsTrackingFrom({ utm_source: 'meta', utm_campaign: '123456', utm_content: AD_ID })).toMatchObject({
      campaignRef: '123456',
      adRef: AD_ID,
      utm: { source: 'meta', campaign: '123456', content: AD_ID },
    })
    expect(adsTrackingFrom({ utm_source: 'Instagram' })).not.toBeNull()
    expect(adsTrackingFrom({ fbclid: 'IwAR0abc' })).toMatchObject({ fbclid: 'IwAR0abc', campaignRef: null, adRef: null })
    expect(adsTrackingFrom({ utm_source: 'google', utm_campaign: 'x' })).toBeNull()
    expect(adsTrackingFrom({})).toBeNull()
    expect(adsTrackingFrom(null)).toBeNull()
  })

  it('ID reklamy jen číselné, řídicí znaky pryč', () => {
    const t = adsTrackingFrom({ utm_source: 'fb', utm_content: 'Video s Kubou', utm_campaign: 'Zimní\u0000akce\n' })
    expect(t?.adRef).toBeNull()
    expect(t?.campaignRef).toBe('Zimní akce')
  })

  it('stav značek u odkazu reklamy', () => {
    expect(urlTagsState(ADS_URL_TAGS)).toBe('ok')
    expect(urlTagsState('utm_source=facebook&utm_content={{ad.id}}')).toBe('ok')
    expect(urlTagsState('utm_source=meta&utm_campaign={{campaign.id}}')).toBe('partial')
    expect(urlTagsState('')).toBe('missing')
    expect(urlTagsState(null)).toBe('missing')
  })
})

describe('webhook: podpis a tvar', () => {
  it('podpis sedí jen se stejným tělem a klíčem', () => {
    const body = '{"object":"page"}'
    expect(verifyMetaSignature(body, sign(body), SECRET)).toBe(true)
    expect(verifyMetaSignature(body + ' ', sign(body), SECRET)).toBe(false)
    expect(verifyMetaSignature(body, sign(body, 'jiny'), SECRET)).toBe(false)
    expect(verifyMetaSignature(body, 'sha1=abc', SECRET)).toBe(false)
    expect(verifyMetaSignature(body, null, SECRET)).toBe(false)
    expect(verifyMetaSignature(body, sign(body), '')).toBe(false)
  })

  it('ověřovací token', () => {
    expect(verifyToken('abc', 'abc')).toBe(true)
    expect(verifyToken('abd', 'abc')).toBe(false)
    expect(verifyToken('abc', undefined)).toBe(false)
    expect(verifyToken(null, 'abc')).toBe(false)
  })

  it('vybere leadgen_id jen z pole leadgen stránky, bez opakování', () => {
    const payload = {
      object: 'page',
      entry: [
        { id: '1', time: 1, changes: [{ field: 'leadgen', value: { leadgen_id: '9001', ad_id: AD_ID } }, { field: 'feed', value: { leadgen_id: '5' } }] },
        { id: '1', time: 2, changes: [{ field: 'leadgen', value: { leadgen_id: 9002 } }, { field: 'leadgen', value: { leadgen_id: '9001' } }] },
        { id: '1', time: 3, changes: [{ field: 'leadgen', value: { leadgen_id: 'x; drop' } }] },
      ],
    }
    expect(leadgenIdsFrom(payload)).toEqual(['9001', '9002'])
    expect(leadgenIdsFrom({ ...payload, object: 'user' })).toEqual([])
    expect(leadgenIdsFrom('nic')).toEqual([])
  })

  it('odpovědi formuláře: jméno, kontakt, vlastní otázky', () => {
    const c = leadContactFrom({ first_name: 'Jana', last_name: 'Nováková', EMAIL: 'jana@example.cz', company_name: 'Salon J', kdy_vam_volat: ' odpoledne ' })
    expect(c).toMatchObject({ name: 'Jana Nováková', email: 'jana@example.cz', company: 'Salon J', phone: null })
    expect(c.answers).toEqual([{ question: 'kdy vam volat', answer: 'odpoledne' }])
    const note = leadNote({ when: NOW, campaign: 'Zima', ad: 'Video', answers: c.answers })
    expect(note).toContain('Lead z formuláře Mety (20. 12. 2026): kampaň „Zima", reklama „Video"')
    expect(note).toContain('kdy vam volat: odpoledne')
  })

  it('lead z Graph API: ID jen číselná, pole ořezaná', () => {
    const l = mapMetaLead({ id: '9001', ad_id: AD_ID, campaign_id: 'x', field_data: [{ name: 'email', values: ['a@b.cz'] }, { name: 'bez' }], is_organic: false })
    expect(l).toMatchObject({ id: '9001', adId: AD_ID, campaignId: null, fields: { email: 'a@b.cz' } })
    expect(mapMetaLead({ id: 'abc' })).toBeNull()
  })
})

describe('lead z formuláře Mety → Hovory a přiřazení', () => {
  it('založí kontakt, řádek v Hovorech a přiřazení s celou cestou reklamy', async () => {
    const r = await ingestMetaLead(lead(), { now: NOW })
    expect(r.status).toBe('created')
    const cl = await one<Record<string, unknown>>(`SELECT * FROM client_leads`)
    expect(cl).toMatchObject({ company_name: 'Jana Nováková', email: 'jana@example.cz', lead_status: 'warm', next_action: 'Zavolat — lead z reklamy', next_action_type: 'call' })
    expect(String(cl.notes)).toContain('kdy vam volat: odpoledne')
    const a = await one<Record<string, unknown>>(`SELECT account_id::text, campaign_ext, adset_ext, ad_ext, source, external_lead_id, client_lead_id::text, contact_id FROM ads_attributions`)
    expect(a).toMatchObject({ account_id: accountId, campaign_ext: 'demo-c1', adset_ext: 'demo-s1', ad_ext: AD_ID, source: 'lead_form', external_lead_id: '9001', client_lead_id: cl.id })
    expect(a.contact_id).toBe(cl.contact_id)
  })

  it('opakované i souběžné doručení nic nezdvojí', async () => {
    const [x, y] = await Promise.all([ingestMetaLead(lead(), { now: NOW }), ingestMetaLead(lead(), { now: NOW })])
    expect([x.status, y.status].sort()).toEqual(['created', 'duplicate'])
    expect((await ingestMetaLead(lead(), { now: NOW })).status).toBe('duplicate')
    expect(await one(`SELECT count(*)::int AS n FROM client_leads`)).toEqual({ n: 1 })
    expect(await one(`SELECT count(*)::int AS n FROM ads_attributions`)).toEqual({ n: 1 })
  })

  it('reklama, kterou synchronizace ještě nezná: uloží ID, účet doplní další synchronizace', async () => {
    await ingestMetaLead(lead({ id: '9010', adId: '120299999999999' }), { now: NOW })
    expect(await one(`SELECT account_id, ad_ext FROM ads_attributions`)).toEqual({ account_id: null, ad_ext: '120299999999999' })
    await db.query(`UPDATE ads_ads SET external_id = '120299999999999' WHERE external_id = 'demo-a3'`)
    await adminDb.batch(attributionBackfillQueries('meta', DEMO_ACCOUNT_EXT))
    expect(await one(`SELECT account_id::text, campaign_ext, adset_ext FROM ads_attributions`)).toEqual({
      account_id: accountId,
      campaign_ext: 'demo-c1',
      adset_ext: 'demo-s2',
    })
  })

  it('webhook: špatný podpis 401, platný uloží a vrátí, co vzniklo', async () => {
    const body = JSON.stringify({ object: 'page', entry: [{ id: '1', changes: [{ field: 'leadgen', value: { leadgen_id: '9001' } }] }] })
    const source = { fetchLead: vi.fn(async (id: string) => lead({ id })) }
    expect((await handleLeadgenWebhook(body, sign(body, 'jiny'), { appSecret: SECRET, source, now: NOW })).status).toBe(401)
    expect(source.fetchLead).not.toHaveBeenCalled()
    const ok = await handleLeadgenWebhook(body, sign(body), { appSecret: SECRET, source, now: NOW })
    expect(ok).toMatchObject({ status: 200, duplicates: 0, created: [{ name: 'Jana Nováková' }] })
    const again = await handleLeadgenWebhook(body, sign(body), { appSecret: SECRET, source, now: NOW })
    expect(again).toMatchObject({ status: 200, duplicates: 1, created: [] })
  })

  it('webhook: chyba Mety = 500, ať Meta doručení zopakuje', async () => {
    const body = JSON.stringify({ object: 'page', entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: '9001' } }] }] })
    const source = { fetchLead: async () => { throw new Error('Meta: (#200) chybí leads_retrieval access_token=EAAtajnytokentajnytokentajny') } }
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await handleLeadgenWebhook(body, sign(body), { appSecret: SECRET, source, now: NOW })
    expect(r.status).toBe(500)
    expect(JSON.stringify(errors.mock.calls)).not.toContain('EAAtajny')
    errors.mockRestore()
  })

  it('synchronizace dotáhne leady reklam s leady za 3 dny a dá vědět do zvonku', async () => {
    await db.query(`UPDATE ads_insights_daily SET leads = 0`)
    await db.query(`UPDATE ads_insights_daily SET leads = 1 WHERE level = 'ad' AND external_id = $1 AND day = '2026-12-19'`, [AD_ID])
    const fetchAdLeads = vi.fn(async (_adId: string, _since: number) => [lead({ id: '9100' }), lead({ id: '9101', fields: { full_name: 'Karel', email: 'karel@example.cz' } })])
    const r = await pullRecentMetaLeads({ fetchAdLeads }, accountId, NOW)
    expect(r).toEqual({ created: 2, error: null })
    expect(fetchAdLeads).toHaveBeenCalledTimes(1)
    expect(fetchAdLeads.mock.calls[0][0]).toBe(AD_ID)
    expect(mocks.notifications.map((n) => n.type)).toEqual(['ads_lead', 'ads_lead'])
    expect((await pullRecentMetaLeads({ fetchAdLeads }, accountId, NOW)).created).toBe(0)
  })

  it('chyba při dotažení synchronizaci neshodí a token neprozradí', async () => {
    await db.query(`UPDATE ads_insights_daily SET leads = 1 WHERE level = 'ad' AND external_id = $1`, [AD_ID])
    const r = await pullRecentMetaLeads({ fetchAdLeads: async () => { throw new Error('Meta: chyba access_token=EAAtajnytokentajnytokentajny') } }, accountId, NOW)
    expect(r.created).toBe(0)
    expect(r.error).toContain('[skryto]')
    expect(r.error).not.toContain('EAAtajny')
  })
})

describe('poptávka z webu se značkami', () => {
  it('podle ID reklamy celá cesta a čas poptávky', async () => {
    const { projectId, contactId } = await webLead()
    expect(await recordWebLeadAttribution(projectId, { utm_source: 'meta', utm_campaign: 'demo-c1', utm_content: AD_ID, fbclid: 'IwAR1' })).toBe('saved')
    const a = await one<Record<string, unknown>>(`SELECT account_id::text, campaign_ext, adset_ext, ad_ext, source, fbclid, utm, contact_id::text, web_lead_id::text, captured_at FROM ads_attributions`)
    expect(a).toMatchObject({ account_id: accountId, campaign_ext: 'demo-c1', adset_ext: 'demo-s1', ad_ext: AD_ID, source: 'utm', fbclid: 'IwAR1', contact_id: contactId, web_lead_id: projectId })
    expect(a.utm).toMatchObject({ source: 'meta', content: AD_ID })
    expect(new Date(String(a.captured_at)).toISOString()).toBe('2026-12-19T08:00:00.000Z')
    // Druhé zavolání (opakované after) nic nezdvojí.
    expect(await recordWebLeadAttribution(projectId, { utm_source: 'meta', utm_content: AD_ID })).toBe('skipped')
  })

  it('podle názvu kampaně, když v značkách není ID', async () => {
    const { projectId } = await webLead()
    const name = (await one<{ name: string }>(`SELECT name FROM ads_campaigns WHERE external_id = 'demo-c2'`)).name
    await recordWebLeadAttribution(projectId, { utm_source: 'facebook', utm_campaign: name.toUpperCase() })
    expect(await one(`SELECT campaign_ext, ad_ext FROM ads_attributions`)).toEqual({ campaign_ext: 'demo-c2', ad_ext: null })
  })

  it('poptávka bez značek z reklamy se nepřiřadí', async () => {
    const { projectId } = await webLead()
    expect(await recordWebLeadAttribution(projectId, { utm_source: 'google', utm_campaign: 'demo-c1' })).toBe('skipped')
    expect(await recordWebLeadAttribution(projectId, undefined)).toBe('skipped')
    expect(await one(`SELECT count(*)::int AS n FROM ads_attributions`)).toEqual({ n: 0 })
  })
})

describe('karta kontaktu a Nastavení', () => {
  it('karta kontaktu ukáže přiřazení s kampaní, jinak kampaně k ručnímu přiřazení', async () => {
    const { contactId } = await webLead()
    let card = await loadContactAd(contactId)
    expect(card?.attributions).toEqual([])
    expect(card?.account?.id).toBe(accountId)
    expect(card?.account?.campaigns.map((c) => c.externalId)).toContain('demo-c1')

    await ingestMetaLead(lead({ fields: { full_name: 'Petr Web' } }), { now: NOW })
    const leadContact = (await one<{ contact_id: string }>(`SELECT contact_id::text FROM client_leads`)).contact_id
    card = await loadContactAd(leadContact)
    expect(card?.attributions).toHaveLength(1)
    expect(card?.attributions[0]).toMatchObject({ source: 'lead_form', campaignName: expect.any(String) })
  })

  it('Odkud se berou leady: počty za 30 dní a reklamy bez značek', async () => {
    await ingestMetaLead(lead(), { now: NOW })
    const { projectId } = await webLead()
    await recordWebLeadAttribution(projectId, { fbclid: 'IwAR9' })
    const s = await loadAdsLeadSources(null)
    expect(s.available).toBe(true)
    expect(s.webhookUrl).toMatch(/\/api\/public\/reklamy\/meta-leady$/)
    expect(s.stats.utm.count).toBe(1)
    expect(s.runningAds).toBeGreaterThan(0)
    expect(s.adsWithoutTags.length).toBeLessThanOrEqual(s.runningAds)
  })
})
