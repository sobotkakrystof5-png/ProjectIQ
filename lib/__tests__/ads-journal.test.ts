import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setAdminDbForTests } from '@/lib/admin/db'
import { DEMO_ACCOUNT_EXT, DemoAdsSource } from '@/lib/admin/ads/demo-source'
import { syncAdsAccount } from '@/lib/admin/ads/sync'
import { refreshAdsAlerts } from '@/lib/admin/ads/alerts-store'
import { adsAlertsCountQuery } from '@/lib/admin/ads/alerts-count'
import { demoJournalQuery } from '@/lib/admin/ads/journal-store'
import { loadAdsAlerts, loadAdsJournal, loadAdsSettingsScreen, loadAdsToday } from '@/lib/admin/ads/journal-load'
import { loadAdsCampaigns, loadAdsEntity } from '@/lib/admin/ads/load'
import { adminDb } from '@/lib/admin/db'
import {
  addManualChange,
  confirmOutcome,
  createLearning,
  saveAdsSettings,
  setAlertDismissed,
  undoOutcome,
  updateChangeNotes,
  updateLearning,
} from '@/lib/admin/ads/manage'
import type { AdsSource, SourceStructure } from '@/lib/admin/ads/source'
import { pgliteAdminDriver } from './helpers/admin-pglite'
import { ADS_CRM_BASE } from './helpers/ads-crm-schema'

/**
 * Reklamy RK03 proti Postgresu se SQL z migrace 188: deník změn ze
 * synchronizace, upozornění po synchronizaci (vznik, skrytí na 7 dní,
 * samo vyřešené), chyba synchronizace, posun vyhodnocení a úpravy deníku,
 * poznatků a nastavení.
 */

const ROOT = path.resolve(__dirname, '../..')
const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/188_reklamy.sql'), 'utf8')
const NOW = new Date('2026-12-20T10:00:00Z')

let db: PGlite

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
  await db.exec(`DELETE FROM ads_learnings; DELETE FROM ads_attributions; DELETE FROM ads_accounts;
                 DELETE FROM lead_notes; DELETE FROM client_leads; DELETE FROM contacts; DELETE FROM admin_settings;`)
})

/** Zdroj s upravenou strukturou (změny, které by udělal člověk v Metě). */
function edited(edit: (s: SourceStructure) => SourceStructure): AdsSource {
  const demo = new DemoAdsSource(NOW)
  return {
    kind: 'demo',
    getAccount: () => demo.getAccount(),
    fetchStructure: async () => edit(await demo.fetchStructure()),
    fetchInsights: (acc, from, to) => demo.fetchInsights(acc, from, to),
  }
}

const sync = (source: AdsSource = new DemoAdsSource(NOW), now = NOW) =>
  syncAdsAccount(source, DEMO_ACCOUNT_EXT, { now, days: 60, isDemo: true })

const accountId = async () => (await db.query<{ id: string }>('SELECT id::text FROM ads_accounts')).rows[0].id
const changes = async () =>
  (
    await db.query<{ level: string; external_id: string; kind: string; before: Record<string, unknown>; after: Record<string, unknown>; review_due: string | null; source: string }>(
      `SELECT level, external_id, kind, before, after, review_due::text, source FROM ads_changes ORDER BY level, external_id`,
    )
  ).rows
const alerts = async () =>
  (await db.query<{ id: string; rule: string; external_id: string; status: string }>(`SELECT id::text, rule, external_id, status FROM ads_alerts ORDER BY rule, external_id`)).rows

describe('deník ze synchronizace', () => {
  it('první synchronizace nic nezapíše, další zapíše změny jednou za položku', async () => {
    await sync()
    expect(await changes()).toEqual([])

    await sync(
      edited((s) => ({
        campaigns: s.campaigns
          .filter((c) => c.externalId !== 'demo-c4')
          .map((c) => (c.externalId === 'demo-c1' ? { ...c, dailyBudget: 300, status: 'PAUSED' } : c)),
        adsets: s.adsets.filter((x) => x.campaignExternalId !== 'demo-c4'),
        ads: s.ads
          .filter((a) => a.adsetExternalId !== 'demo-s5')
          .map((a) => (a.externalId === 'demo-a2' ? { ...a, creative: { ...a.creative, body: 'Nový text' } } : a)),
      })),
    )
    const rows = await changes()
    expect(rows.map((r) => `${r.level}:${r.external_id}:${r.kind}`)).toEqual(['ad:demo-a2:creative', 'campaign:demo-c1:status', 'campaign:demo-c4:removed'])
    const c1 = rows.find((r) => r.external_id === 'demo-c1')!
    expect(c1.before).toMatchObject({ status: 'ACTIVE', daily_budget: 250 })
    expect(c1.after).toMatchObject({ status: 'PAUSED', daily_budget: 300 })
    expect(c1.review_due).toBe('2026-12-27')
    expect(c1.source).toBe('sync')
    expect(rows.find((r) => r.kind === 'removed')!.review_due).toBeNull()

    // Stejný stav podruhé = žádný nový záznam.
    await sync(
      edited((s) => ({
        campaigns: s.campaigns.filter((c) => c.externalId !== 'demo-c4').map((c) => (c.externalId === 'demo-c1' ? { ...c, dailyBudget: 300, status: 'PAUSED' } : c)),
        adsets: s.adsets.filter((x) => x.campaignExternalId !== 'demo-c4'),
        ads: s.ads.filter((a) => a.adsetExternalId !== 'demo-s5').map((a) => (a.externalId === 'demo-a2' ? { ...a, creative: { ...a.creative, body: 'Nový text' } } : a)),
      })),
    )
    expect(await changes()).toHaveLength(3)
  })

  it('změna u přijatého doporučení se k němu připojí a doporučení je hotové', async () => {
    await sync()
    const acc = await accountId()
    const rec = (
      await db.query<{ id: string }>(
        `WITH r AS (INSERT INTO ads_reviews (account_id, period_from, period_to, source, summary) VALUES ($1, '2026-12-01', '2026-12-19', 'manual', 'x') RETURNING id)
         INSERT INTO ads_recommendations (review_id, title, target_level, target_ext, status, decided_at)
         SELECT id, 'Zvednout rozpočet', 'campaign', 'demo-c1', 'accepted', now() FROM r RETURNING id::text`,
        [acc],
      )
    ).rows[0].id
    await sync(edited((s) => ({ ...s, campaigns: s.campaigns.map((c) => (c.externalId === 'demo-c1' ? { ...c, dailyBudget: 400 } : c)) })))
    const linked = (await db.query<{ recommendation_id: string }>(`SELECT recommendation_id::text FROM ads_changes`)).rows
    expect(linked).toEqual([{ recommendation_id: rec }])
    expect((await db.query<{ status: string }>(`SELECT status FROM ads_recommendations`)).rows[0].status).toBe('done')
  })
})

describe('upozornění', () => {
  it('drahý lead podle limitu; skryté se neopakuje, vypnuté se vyřeší', async () => {
    await sync()
    const acc = await accountId()
    expect(await saveAdsSettings({ monthlyBudget: null, maxCpl: 1, targetCostPerClient: null, avgDealValue: null, disabledAlerts: [] })).toMatchObject({ ok: true })
    await refreshAdsAlerts(acc, NOW)
    const first = await alerts()
    const expensive = first.filter((a) => a.rule === 'expensive_lead')
    expect(expensive.length).toBeGreaterThan(0)
    expect(expensive.every((a) => a.status === 'open')).toBe(true)

    // Druhý přepočet nic nezdvojí.
    await refreshAdsAlerts(acc, NOW)
    expect((await alerts()).length).toBe(first.length)

    // Skryté se do 7 dní neozve.
    expect(await setAlertDismissed(expensive[0].id, true)).toEqual({ ok: true })
    await refreshAdsAlerts(acc, new Date('2026-12-22T10:00:00Z'))
    const again = (await alerts()).filter((a) => a.rule === 'expensive_lead' && a.external_id === expensive[0].external_id)
    expect(again.every((a) => a.status !== 'open')).toBe(true)

    // Vypnuté pravidlo = otevřená upozornění se vyřeší.
    await saveAdsSettings({ monthlyBudget: null, maxCpl: 1, targetCostPerClient: null, avgDealValue: null, disabledAlerts: ['expensive_lead'] })
    await refreshAdsAlerts(acc, NOW)
    expect((await alerts()).filter((a) => a.rule === 'expensive_lead' && a.status === 'open')).toEqual([])
  })

  it('rozpočet za měsíc nad 100 % a nastavení nesmaže jiné klíče', async () => {
    await sync()
    await db.exec(`INSERT INTO admin_settings (id, ads_settings) VALUES (true, '{"context":"kadeřnictví"}'::jsonb)`)
    await saveAdsSettings({ monthlyBudget: 100, maxCpl: null, targetCostPerClient: null, avgDealValue: null, disabledAlerts: [] })
    const stored = (await db.query<{ s: Record<string, unknown> }>(`SELECT ads_settings AS s FROM admin_settings`)).rows[0].s
    expect(stored).toMatchObject({ context: 'kadeřnictví', monthlyBudget: 100 })
    await refreshAdsAlerts(await accountId(), NOW)
    const budget = (await alerts()).filter((a) => a.rule.startsWith('budget'))
    expect(budget.map((a) => a.rule)).toEqual(['budget_100'])
  })

  it('lead bez reakce po 24 h; poznámka v Hovorech ho vyřeší', async () => {
    await sync()
    const acc = await accountId()
    const contact = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Jana') RETURNING id::text`)).rows[0].id
    await db.query(
      `INSERT INTO ads_attributions (account_id, contact_id, campaign_ext, source, captured_at) VALUES ($1, $2, 'demo-c1', 'manual', '2026-12-18T09:00:00Z')`,
      [acc, contact],
    )
    await refreshAdsAlerts(acc, NOW)
    expect((await alerts()).filter((a) => a.rule === 'lead_no_response' && a.status === 'open')).toHaveLength(1)
    // Jméno se v upozornění neukládá, načte se z kontaktu.
    const stored = (await db.query<{ detail: Record<string, unknown> }>(`SELECT detail FROM ads_alerts WHERE rule = 'lead_no_response'`)).rows[0].detail
    expect(stored.name).toBeUndefined()
    expect((await loadAdsAlerts(null, NOW)).find((a) => a.rule === 'lead_no_response')?.detail.name).toBe('Jana')

    const lead = (await db.query<{ id: string }>(`INSERT INTO client_leads (contact_id) VALUES ($1) RETURNING id::text`, [contact])).rows[0].id
    await db.query(`INSERT INTO lead_notes (lead_id, content, created_at) VALUES ($1, 'Volal jsem', '2026-12-19T09:00:00Z')`, [lead])
    await refreshAdsAlerts(acc, NOW)
    expect((await alerts()).filter((a) => a.rule === 'lead_no_response').map((a) => a.status)).toEqual(['resolved'])
  })

  it('chyba synchronizace dá upozornění, další úspěšná ho vyřeší', async () => {
    await sync()
    const broken: AdsSource = {
      kind: 'meta',
      getAccount: async () => {
        throw new Error('token expired')
      },
      fetchStructure: async () => ({ campaigns: [], adsets: [], ads: [] }),
      fetchInsights: async () => [],
    }
    await syncAdsAccount(broken, DEMO_ACCOUNT_EXT, { now: NOW })
    await syncAdsAccount(broken, DEMO_ACCOUNT_EXT, { now: NOW })
    expect((await alerts()).filter((a) => a.rule === 'sync').map((a) => a.status)).toEqual(['open'])
    await sync()
    expect((await alerts()).filter((a) => a.rule === 'sync').map((a) => a.status)).toEqual(['resolved'])
  })
})

describe('vyhodnocení a úpravy deníku', () => {
  it('změna bez dat na závěr dostane pozdější termín', async () => {
    await sync()
    const acc = await accountId()
    // Pozastavená kampaň bez čísel: po 7 dnech není s čím srovnat.
    await db.query(
      `INSERT INTO ads_changes (account_id, level, external_id, kind, source, detected_at, review_due) VALUES ($1, 'campaign', 'demo-c4', 'budget', 'manual', '2026-12-12T10:00:00Z', '2026-12-19')`,
      [acc],
    )
    await refreshAdsAlerts(acc, NOW)
    const due = (await db.query<{ review_due: string }>(`SELECT review_due::text FROM ads_changes`)).rows[0].review_due
    expect(due).toBe('2026-12-27')
  })

  it('ruční záznam, poznámky, potvrzení se Zpět a poznatek ze záznamu', async () => {
    await sync()
    const acc = await accountId()
    expect(await addManualChange({ accountId: acc, level: 'campaign', externalId: 'neni', kind: 'other', description: 'x' })).toMatchObject({ ok: false })
    expect(await addManualChange({ accountId: acc, level: 'account', externalId: 'demo-c1', kind: 'other', description: 'x' })).toMatchObject({ ok: false })
    const added = await addManualChange(
      { accountId: acc, level: 'campaign', externalId: 'demo-c1', kind: 'other', description: 'Nová cena na webu', why: 'Test ceny' },
      NOW,
    )
    if (!added.ok) throw new Error(added.error)
    const row = (await changes())[0]
    expect(row).toMatchObject({ source: 'manual', kind: 'other', review_due: '2026-12-27', after: { popis: 'Nová cena na webu' } })

    expect(await updateChangeNotes({ id: added.id, why: '  ', expected: 'Víc poptávek' })).toEqual({ ok: true })
    const notes = (await db.query<{ why: string | null; expected: string }>(`SELECT why, expected FROM ads_changes`)).rows[0]
    expect(notes).toEqual({ why: null, expected: 'Víc poptávek' })

    expect(await confirmOutcome({ id: added.id, outcome: 'worked', note: null })).toEqual({ ok: true })
    expect(await confirmOutcome({ id: added.id, outcome: 'nesmysl' })).toMatchObject({ ok: false })
    expect(await undoOutcome(added.id)).toEqual({ ok: true })
    expect((await db.query<{ outcome: string | null }>(`SELECT outcome FROM ads_changes`)).rows[0].outcome).toBeNull()

    const learning = await createLearning({ accountId: acc, text: 'Levnější cena nese víc poptávek', evidence: 'Cena za lead 300 → 200 Kč', changeId: added.id })
    if (!learning.ok) throw new Error(learning.error)
    expect((await db.query<{ learning_id: string }>(`SELECT learning_id::text FROM ads_changes`)).rows[0].learning_id).toBe(learning.id)
    expect(await updateLearning({ id: learning.id, confidence: 'repeated' })).toEqual({ ok: true })
    expect(await updateLearning({ id: learning.id, active: false })).toEqual({ ok: true })
    const l = (await db.query<{ confidence: string; active: boolean; text: string }>(`SELECT confidence, active, text FROM ads_learnings`)).rows[0]
    expect(l).toEqual({ confidence: 'repeated', active: false, text: 'Levnější cena nese víc poptávek' })
  })
})

describe('obrazovky', () => {
  it('Deník: ukázkové záznamy, vyhodnocení, položky k ručnímu záznamu a poznatky', async () => {
    await sync()
    const acc = await accountId()
    await adminDb.batch([demoJournalQuery(acc, NOW)])
    await adminDb.batch([demoJournalQuery(acc, NOW)]) // podruhé nic nepřidá
    await createLearning({ accountId: acc, text: 'Poznatek' })
    const screen = await loadAdsJournal(null, NOW)
    if (!screen.available) throw new Error('nedostupné')
    expect(screen.entries).toHaveLength(3)
    const budget = screen.entries.find((e) => e.kind === 'budget')!
    expect(budget.name).toBeTruthy()
    expect(budget.review?.state).toBe('ready')
    expect(screen.entries.find((e) => e.kind === 'creative')!.review).toBeNull()
    expect(screen.items.filter((i) => i.level === 'campaign').length).toBe(4)
    expect(screen.learnings.map((l) => l.text)).toEqual(['Poznatek'])
  })

  it('upozornění na Přehledu, stará synchronizace jen u skutečného účtu, odznak a Dnes', async () => {
    expect(await loadAdsToday(NOW)).toBeNull()
    await sync()
    const acc = await accountId()
    const alerts = await loadAdsAlerts(null, NOW)
    expect(alerts.some((a) => a.rule === 'fatigue')).toBe(true)
    expect(alerts.some((a) => a.virtual)).toBe(false)

    await db.query(`UPDATE ads_accounts SET is_demo = false, last_synced_at = now() - interval '30 hours'`)
    const stale = await loadAdsAlerts(null, new Date())
    expect(stale[0]).toMatchObject({ rule: 'sync', virtual: true })
    const [count] = await adminDb.batch([adsAlertsCountQuery()])
    expect(Number(count[0].count)).toBe(alerts.length + 1)

    await adminDb.batch([demoJournalQuery(acc, NOW)]) // ukázkový deník jen u ukázkového účtu
    await db.query(`UPDATE ads_accounts SET is_demo = true`)
    await adminDb.batch([demoJournalQuery(acc, NOW)])
    const today = await loadAdsToday(NOW)
    expect(today).toMatchObject({ alertCount: alerts.length, reviewsDue: 2 })
    expect(today!.withoutWhy).toBe(1)
    expect(today!.alerts.length).toBeLessThanOrEqual(3)
  })

  it('Nastavení, Kampaně s čísly z CRM a panel se změnami', async () => {
    await sync()
    const acc = await accountId()
    const settings = await loadAdsSettingsScreen(null)
    expect(settings.available && settings.settings.maxCpl).toBeNull()

    const contact = (await db.query<{ id: string }>(`INSERT INTO contacts (display_name) VALUES ('Jana') RETURNING id::text`)).rows[0].id
    await db.query(`INSERT INTO ads_attributions (account_id, contact_id, campaign_ext, adset_ext, source, captured_at) VALUES ($1, $2, 'demo-c1', 'demo-s1', 'manual', '2026-12-18T09:00:00Z')`, [acc, contact])
    const campaigns = await loadAdsCampaigns('30', null, 'all', NOW)
    if (!campaigns.available) throw new Error('nedostupné')
    expect(campaigns.crm['campaign:demo-c1']).toMatchObject({ leads: 1 })
    expect(campaigns.crm['adset:demo-s1']).toMatchObject({ leads: 1 })

    await addManualChange({ accountId: acc, level: 'campaign', externalId: 'demo-c1', kind: 'budget', description: 'Víc peněz' }, NOW)
    const panel = await loadAdsEntity(acc, 'campaign', 'demo-c1', '30', NOW)
    expect(panel?.crm.leads).toBe(1)
    expect(panel?.changes.map((c) => c.after?.popis)).toEqual(['Víc peněz'])
  })
})
