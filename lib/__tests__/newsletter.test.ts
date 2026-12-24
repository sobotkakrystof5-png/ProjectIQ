import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

/**
 * Newsletter z vizeon.cz (R-215, migrace 207) proti skutečnému Postgresu:
 * jeden e-mail = jeden řádek, důkaz souhlasu, stav hovoru, vývoz a retence.
 */

import { setAdminDbForTests } from '@/lib/admin/db'
import { parseTableParams } from '@/lib/admin-table'
import { callIntro, parseFallbackMail, parseView, subscribersCsv, type NewsletterView } from '@/lib/admin/newsletter/model'
import {
  deleteSubscriber,
  exportSubscribers,
  isNewsletterReady,
  loadNewsletter,
  NEWSLETTER_SORT,
  purgeNewsletterRetention,
  resetNewsletterReadyForTests,
  saveSubscriber,
  setCallDone,
  setUnsubscribed,
} from '@/lib/admin/newsletter/store'
import { newsletterSubscriberSchema, type NewsletterSubscriberInput } from '@/types/newsletter-subscriber'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const MIGRATION = ['207_newsletter.sql', '209_newsletter_ecomail.sql'].map((f) => fs.readFileSync(path.resolve(__dirname, '../../migrations', f), 'utf8')).join('\n')
const SCHEMA = `
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id));
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, merged_into uuid);
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL);
CREATE TABLE meeting_guests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  email text, removed_at timestamptz);
`

let db: PGlite

const input = (over: Partial<NewsletterSubscriberInput> = {}): NewsletterSubscriberInput => ({
  email: 'jana@salon.cz',
  website: 'salon.cz',
  source: 'homepage',
  callPromised: false,
  consentVersion: '2026-12-24',
  consentText: 'Souhlasím se zasíláním newsletteru.',
  requestedAt: '2026-12-20T10:00:00.000Z',
  confirmedAt: '2026-12-20T10:05:00.000Z',
  ...over,
})
const row = async (email = 'jana@salon.cz') =>
  (await db.query<Record<string, unknown>>(`SELECT * FROM newsletter_subscribers WHERE email = $1`, [email])).rows[0]
const load = (view: NewsletterView = 'odebiraji', query = '', search: Record<string, string> = {}) =>
  loadNewsletter(view, parseTableParams(search, { allowed: NEWSLETTER_SORT, defaultSort: 'potvrzeno', pageSize: 50, tiebreak: 'x.id' }), query)
const meeting = async (email: string, from: string) => {
  const event = (await db.query<{ id: string }>(`INSERT INTO calendar_events (title, starts_at, ends_at)
    VALUES ('Hovor', now() + $1::interval, now() + $1::interval + interval '20 min') RETURNING id`, [from])).rows[0].id
  await db.query(`INSERT INTO meeting_guests (event_id, email) VALUES ($1, $2)`, [event, email])
  return event
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  setAdminDbForTests(pgliteAdminDriver(db))
})
afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

describe('bez migrací 207 a 209', () => {
  it('řekne, že není připraveno, a úklid nic nedělá', async () => {
    resetNewsletterReadyForTests()
    expect(await isNewsletterReady()).toBe(false)
    expect(await purgeNewsletterRetention()).toBeNull()
  })
})

describe('s migracemi 207 a 209', () => {
  beforeAll(async () => {
    await db.exec(MIGRATION)
    await db.exec(MIGRATION) // idempotentní
    resetNewsletterReadyForTests()
  })
  beforeEach(async () => {
    await db.exec(`DELETE FROM newsletter_subscribers; DELETE FROM calendar_events; DELETE FROM contacts`)
  })

  describe('zápis', () => {
    it('nový odběratel i se zněním souhlasu', async () => {
      expect(await isNewsletterReady()).toBe(true)
      expect(await saveSubscriber(input())).toEqual({ state: 'new', callNew: false })
      expect(await row()).toMatchObject({ website: 'salon.cz', source: 'homepage', consent_text: 'Souhlasím se zasíláním newsletteru.', consent_history: [], unsubscribed_at: null })
    })

    it('stejné přihlášení podruhé (dvojklik, opakování po výpadku) nic nezmění', async () => {
      await saveSubscriber(input({ callPromised: true }))
      const before = await row()
      expect(await saveSubscriber(input({ callPromised: true, confirmedAt: '2026-12-20T10:09:00.000Z' }))).toEqual({ state: 'known', callNew: false })
      const after = await row()
      expect(after.confirmed_at).toEqual(before.confirmed_at)
      expect(after.consent_history).toEqual([])
    })

    it('nové přihlášení zapíše nový souhlas, starý zůstane v historii a web se nesmaže', async () => {
      await saveSubscriber(input())
      const again = input({ website: null, source: 'skore', callPromised: true, consentVersion: 'v2', consentText: 'Nové znění.',
        requestedAt: '2026-12-22T08:00:00.000Z', confirmedAt: '2026-12-22T08:01:00.000Z' })
      expect(await saveSubscriber(again)).toEqual({ state: 'known', callNew: true })
      const r = await row()
      expect(r).toMatchObject({ website: 'salon.cz', source: 'skore', consent_version: 'v2', call_promised: true })
      expect(r.consent_history).toEqual([expect.objectContaining({ source: 'homepage', version: '2026-12-24', text: 'Souhlasím se zasíláním newsletteru.' })])
      expect((await db.query(`SELECT 1 FROM newsletter_subscribers`)).rows).toHaveLength(1)
    })

    it('slíbený hovor nezmizí, když se člověk přihlásí znovu bez něj', async () => {
      await saveSubscriber(input({ callPromised: true }))
      await saveSubscriber(input({ requestedAt: '2026-12-22T08:00:00.000Z', confirmedAt: '2026-12-22T08:01:00.000Z' }))
      expect((await row()).call_promised).toBe(true)
    })

    it('odhlášeného vrátí jen novější souhlas, ne opakovaný starý', async () => {
      await saveSubscriber(input())
      await db.query(`UPDATE newsletter_subscribers SET unsubscribed_at = '2026-12-21T00:00:00Z'`)
      expect(await saveSubscriber(input())).toEqual({ state: 'known', callNew: false })
      expect((await row()).unsubscribed_at).not.toBeNull()

      const fresh = input({ requestedAt: '2026-12-22T08:00:00.000Z', confirmedAt: '2026-12-22T08:01:00.000Z' })
      expect(await saveSubscriber(fresh)).toEqual({ state: 'returned', callNew: false })
      const r = await row()
      expect(r.unsubscribed_at).toBeNull()
      expect((r.consent_history as { unsubscribed_at: string }[])[0].unsubscribed_at).toContain('2026-12-21')
    })
  })

  describe('výpis a hovory', () => {
    it('čeká → domluvený → proběhl podle kalendáře, bez slibu nic', async () => {
      await saveSubscriber(input({ callPromised: true }))
      await saveSubscriber(input({ email: 'petr@dilna.cz', source: 'blog' }))
      let screen = await load()
      expect(screen.counts).toEqual({ odebiraji: 2, hovor: 1, odhlaseni: 0 })
      expect(screen.rows.map((r) => [r.email, r.call]).sort()).toEqual([['jana@salon.cz', 'waiting'], ['petr@dilna.cz', 'none']])

      const event = await meeting('Jana@Salon.cz', '2 days')
      await meeting('petr@dilna.cz', '2 days')
      screen = await load()
      expect(screen).toMatchObject({ counts: { hovor: 0 }, planned: 1, done: 0 })
      expect(screen.rows.find((r) => r.email === 'jana@salon.cz')?.callAt).not.toBeNull()

      await db.query(`UPDATE calendar_events SET starts_at = '2026-12-21T09:00:00Z', ends_at = '2026-12-21T09:20:00Z' WHERE id = $1`, [event])
      expect(await load()).toMatchObject({ counts: { hovor: 0 }, planned: 0, done: 1 })
    })

    it('zrušený host ani schůzka z doby před přihlášením se nepočítá', async () => {
      await saveSubscriber(input({ callPromised: true }))
      const event = await meeting('jana@salon.cz', '2 days')
      await db.query(`UPDATE meeting_guests SET removed_at = now() WHERE event_id = $1`, [event])
      const old = await meeting('jana@salon.cz', '1 day')
      await db.query(`UPDATE calendar_events SET starts_at = '2026-12-01T09:00:00Z', ends_at = '2026-12-01T09:20:00Z' WHERE id = $1`, [old])
      expect((await load('hovor')).rows).toHaveLength(1)
    })

    it('ruční označení hovoru jde vrátit a bez slibu nejde', async () => {
      await saveSubscriber(input({ callPromised: true }))
      const id = String((await row()).id)
      expect(await setCallDone(id, true)).toBe(true)
      expect((await load()).rows[0]).toMatchObject({ call: 'done' })
      expect(await setCallDone(id, false)).toBe(true)
      expect((await load()).rows[0]).toMatchObject({ call: 'waiting', callAt: null })
      await saveSubscriber(input({ email: 'petr@dilna.cz' }))
      expect(await setCallDone(String((await row('petr@dilna.cz')).id), true)).toBe(false)
    })

    it('odhlášený se slíbeným hovorem na hovor čeká dál, v odběratelích už není', async () => {
      await saveSubscriber(input({ callPromised: true }))
      expect(await setUnsubscribed(String((await row()).id), true)).toBe(true)
      const screen = await load()
      expect(screen.rows).toEqual([])
      expect(screen.counts).toEqual({ odebiraji: 0, hovor: 1, odhlaseni: 1 })
      expect(screen.sources).toEqual([{ source: 'homepage', count: 1 }])
    })

    it('hledá v e-mailu i webu, zástupné znaky bere doslova a najde kontakt', async () => {
      await saveSubscriber(input())
      await saveSubscriber(input({ email: 'petr@dilna.cz', website: null }))
      await db.query(`INSERT INTO contacts (email) VALUES ('Jana@salon.cz')`)
      const found = await load('odebiraji', 'SALON')
      expect(found.matched).toBe(1)
      expect(found.rows[0].contactId).toMatch(/^[0-9a-f-]{36}$/)
      expect((await load('odebiraji', '%')).matched).toBe(0)
    })

    it('řadí jen podle povolených sloupců', async () => {
      await saveSubscriber(input())
      await saveSubscriber(input({ email: 'adam@web.cz' }))
      expect((await load('odebiraji', '', { sort: 'email', dir: 'asc' })).rows.map((r) => r.email)).toEqual(['adam@web.cz', 'jana@salon.cz'])
      expect((await load('odebiraji', '', { sort: 'x; DROP TABLE contacts' })).rows).toHaveLength(2)
    })
  })

  it('vývoz pro Ecomail je bez odhlášených', async () => {
    await saveSubscriber(input())
    await saveSubscriber(input({ email: 'petr@dilna.cz' }))
    await setUnsubscribed(String((await row('petr@dilna.cz')).id), true)
    expect((await exportSubscribers()).map((r) => r.email)).toEqual(['jana@salon.cz'])
  })

  it('výmaz smaže řádek, retence jen odhlášené starší 3 let', async () => {
    await saveSubscriber(input())
    await saveSubscriber(input({ email: 'petr@dilna.cz' }))
    await saveSubscriber(input({ email: 'eva@studio.cz' }))
    expect(await deleteSubscriber(String((await row()).id))).toBe(true)
    await db.query(`UPDATE newsletter_subscribers SET unsubscribed_at = now() - interval '3 years 1 day' WHERE email = 'petr@dilna.cz'`)
    await db.query(`UPDATE newsletter_subscribers SET unsubscribed_at = now() - interval '2 years' WHERE email = 'eva@studio.cz'`)
    expect(await purgeNewsletterRetention()).toMatchObject({ subscribers: 1 })
    expect((await db.query(`SELECT email FROM newsletter_subscribers`)).rows).toEqual([{ email: 'eva@studio.cz' }])
  })
})

describe('CSV, pozvánka a pohled', () => {
  it('uvozovky, čárky a vzorce v CSV', () => {
    const csv = subscribersCsv([{ email: '=cmd@x.cz', website: 'a,"b".cz', source: 'homepage', confirmedAt: '2026-12-20T10:05:00.000Z' }])
    expect(csv.split('\r\n')).toEqual([
      '"email","web","zdroj","souhlas_potvrzen"',
      `"'=cmd@x.cz","a,""b"".cz","Homepage, pruh dole","2026-12-20"`,
    ])
  })
  it('pozvánka i bez webu, neznámý pohled = odebírají', () => {
    expect(callIntro('salon.cz')).toContain('projdeme spolu zdarma váš web salon.cz a')
    expect(callIntro(null)).toContain('projdeme spolu zdarma váš web a')
    expect(parseView('nesmysl')).toBe('odebiraji')
  })
})

describe('záložní e-mail z webu', () => {
  // Přesně tak, jak ho skládá web (src/lib/server/emaily.ts, novyOdberatel).
  const MAIL = [
    'E-mail: jana@salon.cz',
    'Web: https://salon.cz',
    'Slíbený hovor: ano, napište mu termín',
    'Odkud: Homepage, pruh dole',
    'Přihlášeno: 2026-12-20T10:00:00.000Z',
    'Potvrzeno: 2026-12-20T10:05:00.000Z',
    'Verze souhlasu: 2026-12-24',
    'Znění souhlasu: Souhlasím se zasíláním: rady a nabídky.',
  ]
  it('přečte text i hodnoty na dalším řádku', () => {
    const expected = { email: 'jana@salon.cz', website: 'https://salon.cz', source: 'homepage', callPromised: true, consentText: 'Souhlasím se zasíláním: rady a nabídky.' }
    expect(newsletterSubscriberSchema.parse(parseFallbackMail(MAIL.join('\n')))).toMatchObject(expected)
    const table = MAIL.map((l) => l.replace(': ', '\n\n')).join('\n')
    expect(newsletterSubscriberSchema.parse(parseFallbackMail(table))).toMatchObject(expected)
  })
  it('bez souhlasu nebo z jiného textu se nezapíše', () => {
    expect(parseFallbackMail('Dobrý den, posílám fakturu.')).toBeNull()
    expect(newsletterSubscriberSchema.safeParse(parseFallbackMail(MAIL.slice(0, 7).join('\n'))).success).toBe(false)
  })
})
