import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Newsletter ↔ Ecomail (R-217, migrace 209) proti skutečnému Postgresu
 * a podvrženému Ecomailu. Nejdůležitější: kdo se odhlásil, tomu se nesmí psát.
 */

import { setAdminDbForTests } from '@/lib/admin/db'
import { parseTableParams } from '@/lib/admin-table'
import { ecomailTime } from '@/lib/admin/newsletter/ecomail'
import { loadSend, loadSends, loadSubscriber } from '@/lib/admin/newsletter/sends'
import { deleteSubscriber, loadNewsletter, NEWSLETTER_SORT, purgeNewsletterRetention, resetNewsletterReadyForTests, saveSubscriber, setUnsubscribed } from '@/lib/admin/newsletter/store'
import { connectEcomail, LIST_NAME, loadSettings, loadSyncStatus, noteHook, pushNewsletter, syncNewsletter } from '@/lib/admin/newsletter/sync'
import type { NewsletterSubscriberInput } from '@/types/newsletter-subscriber'
import { pgliteAdminDriver } from './helpers/admin-pglite'
import { ECOMAIL_KEY, FakeEcomail } from './helpers/fake-ecomail'

const sqlFile = (f: string) => fs.readFileSync(path.resolve(__dirname, '../../migrations', f), 'utf8')
const SCHEMA = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, merged_into uuid);
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL);
CREATE TABLE meeting_guests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES calendar_events(id) ON DELETE CASCADE, email text, removed_at timestamptz);
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE cron_runs (name text PRIMARY KEY, last_run_at timestamptz NOT NULL, last_ok boolean NOT NULL, last_error text);
`
let db: PGlite
let eco: FakeEcomail

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
/** Čas kampaně tak, jak ho vrací Ecomail: pražský, bez pásma. */
const bare = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso))
/** Jedno přihlášení: stejný čas = tentýž souhlas (dvojklik, opakování). */
const SIGNED = ago(10)
const input = (over: Partial<NewsletterSubscriberInput> = {}): NewsletterSubscriberInput => ({
  email: 'jana@salon.cz', website: 'salon.cz', source: 'homepage', callPromised: false, consentVersion: 'v1', consentText: 'Souhlasím.',
  requestedAt: SIGNED, confirmedAt: SIGNED, ...over,
})
const row = async (email = 'jana@salon.cz') => (await db.query<Record<string, unknown>>(`SELECT * FROM newsletter_subscribers WHERE email = $1`, [email])).rows[0]
const id = async (email?: string) => String((await row(email)).id)
const n = async (table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int n FROM ${table}`)).rows[0].n
const sync = () => syncNewsletter({ force: true, client: eco.client })
/** Další běh: zábor je na minutu, v testu ho posuneme. */
const again = async () => {
  await db.exec(`UPDATE cron_runs SET last_run_at = last_run_at - interval '2 minutes'`)
  return sync()
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(sqlFile('207_newsletter.sql'))
  await db.exec(sqlFile('209_newsletter_ecomail.sql'))
  await db.exec(sqlFile('209_newsletter_ecomail.sql')) // idempotentní
  setAdminDbForTests(pgliteAdminDriver(db))
  resetNewsletterReadyForTests()
})
afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})
beforeEach(async () => {
  await db.exec(`DELETE FROM newsletter_subscribers; DELETE FROM newsletter_sends; DELETE FROM newsletter_ecomail_erase; DELETE FROM admin_settings; DELETE FROM cron_runs; DELETE FROM contacts`)
  eco = new FakeEcomail()
  process.env.ECOMAIL_API_KEY = ECOMAIL_KEY
  process.env.NEXT_PUBLIC_APP_URL = 'https://www.zakaziq.cz'
})

describe('připojení', () => {
  it('založí seznam, nastaví oznámení a podruhé nic nezdvojí', async () => {
    expect(await connectEcomail(eco.client)).toMatchObject({ ok: true, settings: { listId: 7, webhook: true } })
    expect(eco.webhook).toMatch(/^https:\/\/www\.zakaziq\.cz\/api\/public\/ecomail\/[0-9a-f]{64}$/)
    expect(eco.webhook).not.toContain(ECOMAIL_KEY)
    await connectEcomail(eco.client)
    expect(eco.lists).toEqual([{ id: 7, name: LIST_NAME }])
  })
  it('cizí adresu oznámení nepřepíše a špatný klíč řekne lidsky', async () => {
    eco.webhook = 'https://eshop.example/hook'
    expect(await connectEcomail(eco.client)).toMatchObject({ ok: true, settings: { webhook: false } })
    expect(eco.webhook).toBe('https://eshop.example/hook')
    eco.fail = { 'GET /lists': 401 }
    expect(await connectEcomail(eco.client)).toMatchObject({ ok: false, error: expect.stringContaining('klíč nepřijal') })
    expect(await connectEcomail(null)).toMatchObject({ ok: false })
  })
  it('bez připojení se nikam nic neposílá', async () => {
    await saveSubscriber(input())
    expect(await pushNewsletter(eco.client)).toEqual({ sent: 0, failed: 0, erased: 0 })
    expect(await sync()).toEqual({ ran: false, reason: 'not_connected' })
    expect(eco.calls).toEqual([])
  })
})

describe('odběratelé do Ecomailu', () => {
  beforeEach(async () => void (await connectEcomail(eco.client)))

  it('nový odběratel jde do seznamu jednou, uvítací e-mail jen napoprvé', async () => {
    await saveSubscriber(input())
    expect(await pushNewsletter(eco.client)).toMatchObject({ sent: 1 })
    expect(eco.members.get('jana@salon.cz')).toMatchObject({ status: 1, autoresponder: true, custom_fields: { WEB: 'salon.cz', ZDROJ: 'Homepage, pruh dole' } })
    await saveSubscriber(input()) // dvojklik na potvrzení
    expect(await pushNewsletter(eco.client)).toMatchObject({ sent: 0 })
    await saveSubscriber(input({ website: 'novy.cz' }))
    await pushNewsletter(eco.client)
    expect(eco.members.get('jana@salon.cz')).toMatchObject({ autoresponder: false, custom_fields: { WEB: 'novy.cz' } })
  })
  it('odhlášení v adminu odhlásí i v Ecomailu, Zpět ho vrátí', async () => {
    await saveSubscriber(input())
    await pushNewsletter(eco.client)
    await setUnsubscribed(await id(), true)
    await pushNewsletter(eco.client)
    expect(eco.members.get('jana@salon.cz')?.status).toBe(2)
    expect((await row()).unsubscribed_via).toBe('admin')
    await setUnsubscribed(await id(), false)
    await pushNewsletter(eco.client)
    expect(eco.members.get('jana@salon.cz')?.status).toBe(1)
  })
  it('když Ecomail člověka odmítne, zapíše se proč a zkusí se to znovu', async () => {
    await saveSubscriber(input())
    eco.fail = { 'POST /lists/7/subscribe': 422 }
    expect(await pushNewsletter(eco.client)).toMatchObject({ sent: 0, failed: 1 })
    expect(await row()).toMatchObject({ ecomail_state: 'error', ecomail_attempts: 1, ecomail_error: expect.stringContaining('422') })
    eco.fail = {}
    await pushNewsletter(eco.client)
    expect(await row()).toMatchObject({ ecomail_state: 'synced', ecomail_error: null })
  })
  it('výmaz smaže člověka i v Ecomailu, po výpadku z fronty', async () => {
    await saveSubscriber(input())
    await pushNewsletter(eco.client)
    eco.fail = { 'DELETE /subscribers': 500 }
    await deleteSubscriber(await id())
    await expect(pushNewsletter(eco.client)).rejects.toThrow()
    expect(await n('newsletter_ecomail_erase')).toBe(1)
    eco.fail = {}
    expect(await pushNewsletter(eco.client)).toMatchObject({ erased: 1 })
    expect(eco.members.size).toBe(0)
    expect(await n('newsletter_ecomail_erase')).toBe(0)
  })
  it('kdo v Ecomailu nikdy nebyl, do fronty výmazů nejde; kdo se vrátil, se nesmaže', async () => {
    await saveSubscriber(input())
    await deleteSubscriber(await id())
    expect(await n('newsletter_ecomail_erase')).toBe(0)
    await db.exec(`INSERT INTO newsletter_ecomail_erase (email) VALUES ('jana@salon.cz')`)
    await saveSubscriber(input())
    await pushNewsletter(eco.client)
    expect(eco.count('DELETE /subscribers')).toBe(0)
    expect(eco.members.get('jana@salon.cz')?.status).toBe(1)
  })
})

describe('odhlášení z Ecomailu vyhrává', () => {
  beforeEach(async () => {
    await connectEcomail(eco.client)
    await saveSubscriber(input())
    await sync()
  })

  it('odhlášení odkazem v e-mailu i označení jako spam', async () => {
    await saveSubscriber(input({ email: 'petr@dilna.cz' }))
    await again()
    eco.members.set('jana@salon.cz', { status: 2, unsubscribed_at: ago(1) })
    eco.members.set('petr@dilna.cz', { status: 5, unsubscribed_at: null })
    await again()
    expect(await row()).toMatchObject({ unsubscribed_via: 'ecomail', ecomail_state: 'synced' })
    expect(((await row()).unsubscribed_at as Date).toISOString()).toBe(eco.members.get('jana@salon.cz')?.unsubscribed_at)
    expect((await row('petr@dilna.cz')).unsubscribed_via).toBe('spam')
  })
  it('opožděný zápis nevrátí člověka, který se mezitím odhlásil', async () => {
    // Změna webu čeká na předání, člověk se zatím odhlásí v e-mailu.
    await saveSubscriber(input({ website: 'novy.cz' }))
    expect((await row()).ecomail_state).toBe('pending')
    eco.members.set('jana@salon.cz', { status: 2, unsubscribed_at: ago(0.01) })
    await again()
    expect(eco.members.get('jana@salon.cz')?.status).toBe(2)
    expect((await row()).unsubscribed_at).not.toBeNull()
  })
  it('novější souhlas z webu ho naopak vrátí', async () => {
    eco.members.set('jana@salon.cz', { status: 2, unsubscribed_at: ago(3) })
    await again()
    expect(await saveSubscriber(input({ requestedAt: ago(1), confirmedAt: ago(1) }))).toMatchObject({ state: 'returned' })
    await again()
    expect(eco.members.get('jana@salon.cz')?.status).toBe(1)
    expect((await row()).unsubscribed_at).toBeNull()
  })
  it('nedoručitelná adresa se označí, neposílá se na ni a po opravě se značka zruší', async () => {
    eco.members.set('jana@salon.cz', { status: 4, unsubscribed_at: null })
    await again()
    expect((await row()).undeliverable_at).not.toBeNull()
    expect((await row()).unsubscribed_at).toBeNull()
    const before = eco.count('POST /lists/7/subscribe')
    await again()
    expect(eco.count('POST /lists/7/subscribe')).toBe(before)
    eco.members.set('jana@salon.cz', { status: 1, unsubscribed_at: null })
    await again()
    expect((await row()).undeliverable_at).toBeNull()
  })
  it('co se v Ecomailu rozešlo, se srovná podle nás, cizí lidé se jen spočítají', async () => {
    await saveSubscriber(input({ email: 'petr@dilna.cz' }))
    await again()
    await setUnsubscribed(await id('petr@dilna.cz'), true)
    await pushNewsletter(eco.client)
    await db.exec(`UPDATE newsletter_subscribers SET ecomail_synced_at = now() - interval '1 hour'`)
    eco.members.delete('jana@salon.cz') // někdo ji v Ecomailu smazal
    eco.members.set('petr@dilna.cz', { status: 1, unsubscribed_at: null }) // a Petra ručně přihlásil
    eco.members.set('cizi@example.cz', { status: 1, unsubscribed_at: null })
    await again()
    expect(eco.members.get('jana@salon.cz')?.status).toBe(1)
    expect(eco.members.get('petr@dilna.cz')?.status).toBe(2)
    expect((await loadSettings())?.strangers).toBe(1)
    expect(await row('cizi@example.cz')).toBeUndefined()
  })
})

describe('rozesílky a lidé', () => {
  const event = (i: number, type: string, email = 'jana@salon.cz', url: string | null = null) => ({ id: i, event: type, email, url, occured_at: ago(2) })
  beforeEach(async () => {
    await connectEcomail(eco.client)
    await saveSubscriber(input())
    eco.campaigns = [
      { id: 3, title: 'Prosinec', subject: 'Rozbor webu truhláře', sent_at: bare(ago(2)), recipients: 40, archive_url: 'https://foo.ecomailapp.cz/campaigns/render/3/x' },
      { id: 4, title: 'Koncept', subject: 'Zatím ne', sent_at: null, recipients: 0, archive_url: 'javascript:alert(1)' },
    ]
    eco.stats = { 3: { inject: 40, delivery: 38, open: 20, total_open: 31, machine_open: 9, click: 6, bounce: 2, unsub: 1, spam: 0 } }
    eco.log = { 3: [event(1, 'send'), event(2, 'open'), event(3, 'click', 'jana@salon.cz', 'https://vizeon.cz/blog/x?utm_source=newsletter'), event(4, 'click', 'jana@salon.cz', 'https://www.vizeon.cz/blog/x/'), event(5, 'click', 'cizi@example.cz', 'https://vizeon.cz/')] }
  })

  it('načte statistiky, klikání po lidech a cizí lidi vynechá', async () => {
    expect(await sync()).toMatchObject({ ran: true, ok: true, sends: 1 })
    const { campaigns, interested } = await loadSends()
    expect(campaigns).toHaveLength(1)
    expect(campaigns[0]).toMatchObject({ slug: 'r-3', subject: 'Rozbor webu truhláře', delivered: 38, opened: 20, clicked: 6, bounced: 2, unsubscribed: 1, machineOpens: 9 })
    expect(Math.abs(Date.parse(campaigns[0].sentAt!) - Date.parse(ago(2)))).toBeLessThan(5_000)
    expect(interested).toEqual([expect.objectContaining({ email: 'jana@salon.cz', sends: 1, call: 'none' })])
    expect(await n('newsletter_events')).toBe(4)
    const detail = await loadSend('r-3')
    expect(detail?.links).toEqual([{ url: 'vizeon.cz/blog/x', people: 1, clicks: 2 }])
    expect(detail?.people).toEqual([expect.objectContaining({ email: 'jana@salon.cz', type: 'click', count: 2 })])
    expect(await loadSend('r-99')).toBeNull()
    expect(await loadSend("r-3'--")).toBeNull()
  })
  it('druhý běh nic nezdvojí a naváže tam, kde skončil', async () => {
    eco.log[3] = Array.from({ length: 250 }, (_, i) => event(i + 1, i % 2 ? 'open' : 'send'))
    await sync()
    expect(await n('newsletter_events')).toBe(250)
    expect(eco.count('GET /campaigns/3/log')).toBe(3)
    eco.log[3].push(event(251, 'click', 'jana@salon.cz', 'https://vizeon.cz/'))
    await again()
    expect(await n('newsletter_events')).toBe(251)
    expect(eco.count('GET /campaigns/3/log')).toBe(5) // strana 2 a 3, ne od začátku
    // V Ecomailu někoho smazali, záznam se zkrátil: čte se celý, řádky zůstanou jednou.
    eco.log[3] = [...eco.log[3].slice(120), event(252, 'unsub')]
    await again()
    expect(await n('newsletter_events')).toBe(252)
  })
  it('staré rozesílky se znovu nestahují', async () => {
    eco.campaigns[0].sent_at = bare(ago(45))
    await sync()
    await again()
    expect(eco.count('GET /campaigns/3/stats')).toBe(1)
  })
  it('automatizace: otisk místo čísla, cizí seznam ne, výpadek nic neshodí', async () => {
    eco.pipelines = [{ id: 5, name: 'Uvítání', list_id: 7 }, { id: 6, name: 'E-shop', list_id: 99 }]
    eco.pipelineLog = { 5: { 'jana@salon.cz': [{ event: 'open', url: '', occured_at: '2026-12-22 10:15:03', action_id: 'a1' }] } }
    await sync()
    await again()
    expect((await loadSends()).automations).toEqual([expect.objectContaining({ slug: 'a-5', title: 'Uvítání', opened: 2 })])
    expect((await db.query(`SELECT 1 FROM newsletter_events WHERE kind = 'automation'`)).rows).toHaveLength(1)
    eco.fail = { 'GET /pipelines': 403 }
    expect(await again()).toMatchObject({ ok: true })
  })
  it('seznam a detail odběratele ukážou, co s e-maily dělal', async () => {
    await sync()
    const params = parseTableParams({}, { allowed: NEWSLETTER_SORT, defaultSort: 'potvrzeno' })
    expect((await loadNewsletter('odebiraji', params, '')).rows[0]).toMatchObject({ received: 1, opened: 1, clicked: 1, ecomail: 'synced' })
    const detail = await loadSubscriber(await id())
    expect(detail).toMatchObject({ consentText: 'Souhlasím.', earlierConsents: 0 })
    expect(detail?.events.map((e) => e.type).sort()).toEqual(['click', 'click', 'open', 'send'])
  })
  it('retence: chování odhlášených po 30 dnech pryč, doklad souhlasu zůstane a nestáhne se znovu', async () => {
    await sync()
    await db.query(`UPDATE newsletter_subscribers SET unsubscribed_at = now() - interval '31 days', confirmed_at = now() - interval '60 days', requested_at = now() - interval '60 days'`)
    expect(await purgeNewsletterRetention()).toEqual({ subscribers: 0, events: 4 })
    eco.members.set('jana@salon.cz', { status: 2, unsubscribed_at: ago(31) })
    await db.exec(`UPDATE newsletter_sends SET log_seen = 0`)
    await again()
    expect(await n('newsletter_events')).toBe(0)
    expect((await row()).consent_text).toBe('Souhlasím.')
  })
})

describe('kdy běží', () => {
  beforeEach(async () => void (await connectEcomail(eco.client)))
  it('jednou za hodinu, po oznámení dřív, ale ne dvakrát za minutu', async () => {
    const run = () => syncNewsletter({ client: eco.client })
    expect(await run()).toMatchObject({ ran: true })
    expect(await run()).toEqual({ ran: false, reason: 'busy' })
    await noteHook()
    expect(await run()).toEqual({ ran: false, reason: 'busy' })
    await db.exec(`UPDATE cron_runs SET last_run_at = now() - interval '2 minutes' WHERE name = 'newsletter-sync'`)
    expect(await run()).toMatchObject({ ran: true })
    await db.exec(`UPDATE cron_runs SET last_run_at = now() - interval '2 minutes'`)
    expect(await run()).toEqual({ ran: false, reason: 'busy' })
  })
  it('neplatný klíč se zapíše jako chyba, bez klíče a e-mailů v logu', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await saveSubscriber(input())
    eco.fail = { 'GET /lists/7': 401 }
    expect(await sync()).toMatchObject({ ran: true, ok: false, error: expect.stringContaining('klíč') })
    expect(await loadSyncStatus()).toMatchObject({ ok: false, error: expect.stringContaining('klíč') })
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/jana@|ecomail-test-key/)
    log.mockRestore()
  })
})

it('čas bez pásma je pražský, s pásmem UTC', () => {
  expect(ecomailTime('2018-11-15 13:59:21')).toBe('2018-11-15T12:59:21.000Z')
  expect(ecomailTime('2018-11-15T12:59:21.000000Z')).toBe('2018-11-15T12:59:21.000Z')
  expect(ecomailTime('nesmysl')).toBeNull()
})
