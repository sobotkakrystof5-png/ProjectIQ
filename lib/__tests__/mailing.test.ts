import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordConsentAction } from '@/app/mailing-consent-actions'
import { setAdminDbForTests } from '@/lib/admin/db'
import { parseTableParams } from '@/lib/admin-table'
import { EMPTY_STATS, fillVariables, inSendWindow, linkTarget, renderMail, shouldPause, splitLinks, unknownVariables, waveRecords } from '@/lib/admin/mailing/model'
import { loadConsentState, recordConsent, revokeConsent, undoConsent, undoRevoke } from '@/lib/admin/mailing/consents'
import { processMailing } from '@/lib/admin/mailing/send'
import {
  PEOPLE_SORT, audience, findMessage, getWave, isMailingReady, loadOverview, loadPeople, purgeMailingRetention, recordClick, resetMailingReadyForTests,
  saveWave, scheduleWave, segmentCounts, setManualBlock, setReplied, unscheduleWave, unsubscribeByToken, type WaveInput,
} from '@/lib/admin/mailing/store'
import type { VizeonMail } from '@/lib/admin/vizeon-mail'
import { pgliteAdminDriver } from './helpers/admin-pglite'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn(async () => ({})) }))

/** E-mailové vlny (R-216, migrace 208) a souhlasy (R-220, migrace 214) proti skutečnému Postgresu. */

const migration = (name: string) => fs.readFileSync(path.resolve(__dirname, '../../migrations', name), 'utf8')
const SCHEMA = `
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, company_name text, demo_url text, status text NOT NULL DEFAULT 'new',
  do_not_call boolean NOT NULL DEFAULT false, cold_email_sent_at timestamptz, demo_email_sent_at timestamptz);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, company_name text, lead_status text NOT NULL DEFAULT 'new');
CREATE TABLE cold_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, status text NOT NULL DEFAULT 'new');
CREATE TABLE email_deliveries (provider_id text PRIMARY KEY, status text NOT NULL, bounce_type text);
CREATE TABLE meeting_guests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL DEFAULT gen_random_uuid(), email text, removed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, company text, merged_into uuid);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_email text, contact_id uuid, price numeric, lead_pending boolean, created_at timestamptz NOT NULL DEFAULT now());
`
let db: PGlite
const WEEKDAY = new Date('2026-12-28T10:00:00Z') // pondělí 11:00 v Praze
const run = async (sql: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, params)).rows
const wave = (over: Partial<WaveInput> = {}): WaveInput => ({
  name: 'První', subject: 'Web pro {firma}', body: 'Dobrý den,\n\nukázka: {ukazka}', segments: ['ukazka'], parentId: null, dailyLimit: 40, ...over,
})
/** Zapsaný souhlas (R-220). Bez něj vlna nikomu nic nepošle, proto ho `robot` a `call` zapisují rovnou. */
const agree = (email: string, over: Partial<Parameters<typeof recordConsent>[0]> = {}) =>
  recordConsent({ email: email.toLowerCase(), basis: 'consent', source: 'call', givenAt: '2026-12-12T09:00:00Z', question: 'Můžu psát?', answer: 'Jo, klidně.', ...over })
const robotOnly = (email: string, over: { status?: string; demo?: string | null; dnc?: boolean } = {}) =>
  run(`INSERT INTO outreach_leads (email, company_name, demo_url, status, do_not_call) VALUES ($1, 'Firma ' || $1, $2, $3, $4)`,
    [email, over.demo === undefined ? 'https://navrhy.vizeon.cz/x' : over.demo, over.status ?? 'email_sent', over.dnc ?? false])
const robot = async (...args: Parameters<typeof robotOnly>) => { await robotOnly(...args); await agree(args[0]) }
const callOnly = (email: string, status = 'hot') => run(`INSERT INTO client_leads (email, company_name, lead_status) VALUES ($1, 'Hovor s.r.o.', $2)`, [email, status])
const call = async (...args: Parameters<typeof callOnly>) => { await callOnly(...args); await agree(args[0]) }

const mails: VizeonMail[] = []
const notify = vi.fn(async () => {})
const send = async (mail: VizeonMail) => { mails.push(mail); return { ok: true as const, id: `re-${mails.length}` } }
const tick = (over: Parameters<typeof processMailing>[0] = {}) => processMailing({ now: WEEKDAY, send, notify, ...over })
const launch = async (input: WaveInput = wave()) => {
  const id = (await saveWave(null, input))!
  expect(await scheduleWave(id, '2026-12-28T09:00:00Z')).toBe(true)
  return id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(migration('207_newsletter.sql'))
  await db.exec('CREATE TABLE IF NOT EXISTS admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id))')
  await db.exec(migration('209_newsletter_ecomail.sql'))
  setAdminDbForTests(pgliteAdminDriver(db))
  resetMailingReadyForTests()
  expect(await isMailingReady()).toBe(false)
  expect(await tick()).toBeNull()
  await db.exec(migration('208_mailing.sql'))
  await db.exec(migration('208_mailing.sql'))
  // Bez tabulky souhlasů se neposílá nic, ani vlna naplánovaná dřív.
  expect(await isMailingReady()).toBe(false)
  expect(await tick()).toBeNull()
  expect(await loadConsentState('a@x.cz')).toBeNull()
  await db.exec(migration('214_souhlasy_s_emaily.sql'))
  await db.exec(migration('214_souhlasy_s_emaily.sql'))
})
afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})
beforeEach(async () => {
  mails.length = 0
  notify.mockClear()
  await db.exec(`DELETE FROM mailing_messages; DELETE FROM mailing_consents; DELETE FROM contacts; UPDATE mailing_waves SET parent_id = NULL; DELETE FROM mailing_waves; DELETE FROM mailing_optouts; DELETE FROM outreach_leads; DELETE FROM client_leads;
    DELETE FROM cold_leads; DELETE FROM email_deliveries; DELETE FROM meeting_guests; DELETE FROM projects; DELETE FROM newsletter_subscribers`)
})

const CONSENT = { basis: 'consent' as const, givenAt: '2026-12-12T09:00:00Z' }
describe('text', () => {
  it('odkazy: popisek, holá adresa bez tečky na konci, nic jiného než http(s)', () => {
    expect(splitLinks('A [web](https://vizeon.cz/a) a https://x.cz/b. [zle](javascript:alert(1))').filter((p) => 'url' in p)).toEqual([
      { label: 'web', url: 'https://vizeon.cz/a' }, { label: 'https://x.cz/b', url: 'https://x.cz/b' },
    ])
  })
  it('n-tý odkaz v e-mailu vede tam, kam ho čte přesměrování', () => {
    const body = '{ukazka} a [termín](https://vizeon.cz/t)'
    const to = { company: 'A', demoUrl: 'https://navrhy.vizeon.cz/a' }
    const mail = renderMail({ subject: 's', body }, { ...to, consent: CONSENT }, { track: (i) => `https://z/m/${i}`, unsubscribe: 'https://z/odhlasit' })
    expect(mail.html).toContain('href="https://z/m/1"')
    expect(linkTarget(body, to, 0)).toBe('https://navrhy.vizeon.cz/a')
    expect(linkTarget(body, to, 1)).toBe('https://vizeon.cz/t')
    expect(linkTarget(body, to, 2)).toBeNull()
  })
  it('název firmy se do HTML escapuje a nevyloží jako vzor náhrady', () => {
    const mail = renderMail({ subject: '{firma}', body: '{firma}' }, { company: '<b>$& s.r.o.', demoUrl: null, consent: CONSENT }, { track: String, unsubscribe: 'https://z/o' })
    expect(mail.html).toContain('&lt;b&gt;$&amp; s.r.o.')
    expect(mail.text).toContain('Odhlásit se: https://z/o')
    expect(mail.text).toContain('Píšu vám, protože jste s tím 12. 12. 2026 souhlasili. Obchodní sdělení.')
    expect(fillVariables('x{firma}', { company: null, demoUrl: null })).toBe('x')
    expect(unknownVariables('{firma} {jmeno}')).toEqual(['{jmeno}'])
  })
  it('okno odesílání, zastavení a rekordy', () => {
    expect(inSendWindow(WEEKDAY)).toBe(true)
    expect(inSendWindow(new Date('2026-12-28T17:00:00Z'))).toBe(false)
    expect(inSendWindow(new Date('2026-12-27T10:00:00Z'))).toBe(false)
    expect(shouldPause({ sent: 40, undelivered: 5, complained: 0 })).not.toBeNull()
    expect(shouldPause({ sent: 100, undelivered: 5, complained: 1 })).toBeNull()
    const s = (sent: number, clicked: number, unsubscribed: number) => ({ ...EMPTY_STATS, sent, clicked, unsubscribed })
    const records = waveRecords([{ id: 'a', name: 'A', stats: s(50, 10, 5) }, { id: 'b', name: 'B', stats: s(50, 2, 0) }, { id: 'c', name: 'C', stats: s(5, 5, 0) }])
    expect(records[0]).toMatchObject({ best: { name: 'A' }, worst: { name: 'B' } })
    expect(records.find((r) => r.label === 'Odhlášení')).toMatchObject({ best: { name: 'B' }, worst: { name: 'A' } })
    expect(records.find((r) => r.label === 'Noví klienti')?.worst).toBeNull()
  })
})

describe('komu', () => {
  it('jeden e-mail = jeden člověk; odmítnutí odkudkoli, odhlášení a ruční zákaz vyřadí', async () => {
    await robot('A@x.cz'); await call('a@x.cz'); await call('b@x.cz'); await call('c@x.cz'); await call('d@x.cz'); await call('neni-email')
    await run(`INSERT INTO cold_leads (email, status) VALUES ('B@x.cz', 'not_interested')`)
    await robot('c@x.cz', { status: 'declined', demo: null })
    await setManualBlock('d@x.cz', true)
    expect(await segmentCounts()).toEqual({ ukazka: { ok: 1, missing: 0 }, hovory_hot: { ok: 1, missing: 0 }, souhlas: { ok: 1, missing: 0 } })
    expect((await audience(wave({ segments: ['ukazka', 'hovory_hot'], subject: 's', body: 'b' }))).count).toBe(1)
    const params = parseTableParams({}, { allowed: PEOPLE_SORT, defaultSort: 'email', pageSize: 50, tiebreak: 'x.email' })
    const off = await loadPeople('neposilat', null, '', params)
    expect(off.rows.map((r) => [r.email, r.blocked]).sort()).toEqual([['b@x.cz', 'refused'], ['c@x.cz', 'refused'], ['d@x.cz', 'manual']])
    expect((await loadPeople('posilat', 'hovory_hot', 'a@', params)).matched).toBe(1)
    expect(await setManualBlock('d@x.cz', false)).toBe(true)
  })
  it('kdo jen dostal studený e-mail nebo se nedovolalo, ve skupině ukázek není', async () => {
    await robot('n@x.cz', { status: 'no_answer', demo: null })
    expect((await audience(wave({ subject: 's', body: 'b' }))).count).toBe(0)
  })
  it('{ukazka} v textu = jen lidé s ukázkou', async () => {
    await call('b@x.cz'); await robot('a@x.cz')
    expect((await audience(wave({ segments: ['hovory_hot', 'ukazka'] }))).count).toBe(1)
  })
})

describe('odesílání', () => {
  it('naplánovaná vlna odejde jednou každému, s odhlášením, a skončí', async () => {
    await robot('a@x.cz'); await robot('b@x.cz')
    const id = await launch()
    expect(await tick()).toEqual({ sent: 2, failed: 0, skipped: 0 })
    await tick()
    expect(mails.map((m) => m.to).sort()).toEqual(['a@x.cz', 'b@x.cz'])
    expect(mails[0].headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    expect(new Set(mails.map((m) => m.idempotencyKey)).size).toBe(2)
    expect((await getWave(id))?.status).toBe('done')
    expect(notify).toHaveBeenCalledTimes(1)
  })
  it('před časem, v noci a nad denní strop nic neodejde; plán jde zrušit', async () => {
    await robot('a@x.cz'); await robot('b@x.cz')
    const id = await launch(wave({ dailyLimit: 1 }))
    await tick({ now: new Date('2026-12-28T08:00:00Z') })
    expect(await run('SELECT 1 FROM mailing_messages')).toHaveLength(0)
    await tick({ now: new Date('2026-12-28T22:00:00Z') })
    expect(mails).toHaveLength(0)
    expect(await unscheduleWave(id)).toBe(false)
    await tick(); await tick()
    expect(mails).toHaveLength(1)
  })
  it('kdo se odhlásí mezi spuštěním a odesláním, nedostane nic', async () => {
    await robot('a@x.cz')
    await launch()
    await tick({ now: new Date('2026-12-28T22:00:00Z') })
    await setManualBlock('a@x.cz', true)
    expect(await tick()).toMatchObject({ sent: 0, skipped: 1 })
  })
  it('kdo souhlas odvolá mezi spuštěním a odesláním, nedostane nic', async () => {
    await robot('a@x.cz'); await robot('b@x.cz')
    await launch()
    await tick({ now: new Date('2026-12-28T22:00:00Z') })
    await revokeConsent((await loadConsentState('a@x.cz'))!.consent!.id)
    expect(await tick()).toEqual({ sent: 1, failed: 0, skipped: 1 })
    expect(mails.map((m) => m.to)).toEqual(['b@x.cz'])
    // U odeslané zprávy je vidět, podle kterého souhlasu odešla.
    const [sent] = await run(`SELECT c.email FROM mailing_messages m JOIN mailing_consents c ON c.id = m.consent_id`)
    expect(sent.email).toBe('b@x.cz')
  })
  it('dočasná chyba se zkusí znovu nejvýš třikrát, trvalá hned skončí', async () => {
    await robot('a@x.cz')
    await launch()
    const busy = async () => ({ ok: false as const, error: 'Resend 429: limit' })
    await tick({ send: busy }); await tick({ send: busy })
    expect((await run('SELECT status FROM mailing_messages'))[0].status).toBe('queued')
    expect(await tick({ send: busy })).toMatchObject({ failed: 1 })
  })
  it('spadlá funkce: zpráva se po 10 minutách vrátí do fronty se stejným klíčem', async () => {
    await robot('a@x.cz')
    await launch()
    await expect(tick({ send: async () => { throw new Error('pád') } })).rejects.toThrow()
    await tick()
    expect(mails).toHaveLength(0)
    await run(`UPDATE mailing_messages SET claimed_at = now() - interval '11 minutes'`)
    await tick()
    expect(mails).toHaveLength(1)
  })
  it('dvě stížnosti na spam vlnu zastaví a lidi vyřadí', async () => {
    for (const n of [1, 2, 3, 4, 5]) await robot(`p${n}@x.cz`)
    const id = await launch()
    await tick()
    await run(`INSERT INTO email_deliveries (provider_id, status) VALUES ('re-1', 'complained'), ('re-2', 'complained')`)
    await tick()
    expect((await getWave(id))?.status).toBe('paused')
    expect(mails).toHaveLength(3)
    expect((await segmentCounts()).ukazka.ok).toBe(3)
  })
})

describe('souhlas (R-220)', () => {
  const params = parseTableParams({}, { allowed: PEOPLE_SORT, defaultSort: 'email', pageSize: 50, tiebreak: 'x.email' })
  it('bez zapsaného souhlasu nedostane nic nikdo, ani kdo chtěl ukázku', async () => {
    await robotOnly('ukazka@x.cz'); await callOnly('hovor@x.cz'); await robot('ano@x.cz')
    expect((await audience(wave({ segments: ['ukazka', 'hovory_hot'], subject: 's', body: 'b' }))).count).toBe(1)
    expect((await segmentCounts()).ukazka).toEqual({ ok: 1, missing: 1 })
    const missing = await loadPeople('bez-souhlasu', null, '', params)
    expect(missing.rows.map((r) => r.email).sort()).toEqual(['hovor@x.cz', 'ukazka@x.cz'])
    expect(missing.counts).toEqual({ posilat: 1, 'bez-souhlasu': 2, neposilat: 0 })
    await launch(wave({ segments: ['ukazka', 'hovory_hot'] }))
    await tick(); await tick()
    expect(mails.map((m) => m.to)).toEqual(['ano@x.cz'])
  })
  it('kdo souhlas odvolal, vypadne i z navazující vlny', async () => {
    await robot('a@x.cz'); await robot('b@x.cz')
    const first = await launch()
    await tick(); await tick()
    await revokeConsent((await loadConsentState('a@x.cz'))!.consent!.id)
    expect((await audience(wave({ segments: [], parentId: first }))).count).toBe(1)
  })
  it('souhlas z karty kontaktu má vlastní skupinu, i když člověk v Hovorech není', async () => {
    await run(`INSERT INTO contacts (email, company) VALUES ('Jen@kontakt.cz', 'Salon Jen')`)
    await agree('jen@kontakt.cz')
    const { count, sample } = await audience(wave({ segments: ['souhlas'], body: 'b' }))
    expect(count).toBe(1)
    expect(sample).toMatchObject({ email: 'jen@kontakt.cz', company: 'Salon Jen', consent: { basis: 'consent' } })
  })
  it('zápis, dvojí zápis, odvolání a Zpět', async () => {
    const id = (await agree('a@x.cz'))!
    expect(await agree('a@x.cz')).toBeNull()
    expect(await revokeConsent(id)).toBe(true)
    expect(await revokeConsent(id)).toBe(false)
    expect((await loadConsentState('a@x.cz'))?.consent).toBeNull()
    expect(await undoRevoke(id)).toBe(true)
    expect((await loadConsentState('a@x.cz'))?.consent).toMatchObject({ id, answer: 'Jo, klidně.' })
    await revokeConsent(id)
    const next = (await agree('a@x.cz'))!
    expect(await undoRevoke(id)).toBe(false)
    expect(await undoConsent(next)).toBe(true)
    // Starší zápis už smazat nejde, jen odvolat.
    await run(`UPDATE mailing_consents SET revoked_at = NULL, created_at = now() - interval '1 hour' WHERE id = $1`, [id])
    expect(await undoConsent(id)).toBe(false)
  })
  it('klient = potvrzená zakázka s cenou, i přes kontakt; poptávka ne', async () => {
    await run(`INSERT INTO projects (client_email, price, lead_pending) VALUES ('poptavka@x.cz', 9000, true), ('Klient@x.cz', 25000, false), ('zdarma@x.cz', 0, false)`)
    const [k] = await run(`INSERT INTO contacts (email) VALUES ('pres@kontakt.cz') RETURNING id`)
    await run(`INSERT INTO projects (contact_id, price) VALUES ($1, 100)`, [k.id])
    const is = async (email: string) => (await loadConsentState(email))?.client
    expect([await is('poptavka@x.cz'), await is('klient@x.cz'), await is('zdarma@x.cz'), await is('pres@kontakt.cz')]).toEqual([false, true, false, true])
    await agree('klient@x.cz', { basis: 'client', question: null, answer: 'Políčko ve smlouvě' })
    expect(await segmentCounts()).toEqual({ klienti: { ok: 1, missing: 0 } })
    await launch(wave({ segments: ['klienti'], subject: 's', body: 'b' })); await tick()
    expect(mails[0].text).toContain('protože jste můj klient')
  })
  it('souhlas bez otázky databáze nepřijme', async () => {
    await expect(agree('a@x.cz', { question: null })).rejects.toThrow()
  })
  it('akce: odhlášeného, budoucí čas, cizí výjimku a prázdnou odpověď odmítne', async () => {
    const base = { email: ' A@X.cz ', basis: 'consent' as const, source: 'call', at: '2026-12-12T10:00', question: 'Můžu psát?', answer: 'Ano' }
    expect(await recordConsentAction({ ...base, answer: '  ' })).toMatchObject({ ok: false })
    expect(await recordConsentAction({ ...base, question: '' })).toMatchObject({ ok: false })
    expect(await recordConsentAction({ ...base, at: '2099-01-01T10:00' })).toMatchObject({ ok: false, error: expect.stringContaining('budoucnu') })
    expect(await recordConsentAction({ ...base, basis: 'client' })).toMatchObject({ ok: false, error: expect.stringContaining('zakázka') })
    await run(`INSERT INTO mailing_optouts (email, reason) VALUES ('a@x.cz', 'unsubscribed')`)
    expect(await recordConsentAction(base)).toMatchObject({ ok: false, error: expect.stringContaining('odhlásil') })
    await run('DELETE FROM mailing_optouts')
    expect(await recordConsentAction(base)).toMatchObject({ ok: true })
    expect((await loadConsentState('a@x.cz'))?.consent?.givenAt).toBe('2026-12-12T09:00:00.000Z')
    expect(await recordConsentAction(base)).toMatchObject({ ok: false, error: expect.stringContaining('už souhlas má') })
  })
})

describe('reakce a navazující vlna', () => {
  it('další vlna jde jen tomu, kdo neklikl, neodpověděl a nemá schůzku', async () => {
    for (const n of ['klik', 'odpoved', 'schuzka', 'ticho']) await robot(`${n}@x.cz`)
    const first = await launch()
    await tick(); await tick()
    await run(`UPDATE mailing_messages SET sent_at = now() - interval '1 hour'`)
    const msg = async (email: string) => (await run('SELECT id::text AS id, token::text AS token FROM mailing_messages WHERE email = $1', [email]))[0] as { id: string; token: string }
    await recordClick((await msg('klik@x.cz')).id)
    await setReplied((await msg('odpoved@x.cz')).id, true)
    await run(`INSERT INTO meeting_guests (email) VALUES ('Schuzka@x.cz')`)
    await run(`INSERT INTO projects (client_email, price) VALUES ('schuzka@x.cz', 25000)`)
    expect((await getWave(first))?.stats).toMatchObject({ sent: 4, clicked: 1, replied: 1, meetings: 1, clients: 1, revenue: 25000 })
    mails.length = 0
    const second = await launch(wave({ name: 'Druhá', segments: [], parentId: first }))
    await tick()
    expect(mails.map((m) => m.to)).toEqual(['ticho@x.cz'])
    // Schůzka po dvou vlnách patří jen té poslední před ní.
    await run(`UPDATE mailing_messages SET sent_at = now() - interval '10 minutes' WHERE wave_id = $1`, [second])
    await run(`INSERT INTO meeting_guests (email) VALUES ('ticho@x.cz')`)
    expect((await getWave(first))?.stats.meetings).toBe(1)
    expect((await getWave(second))?.stats.meetings).toBe(1)
    expect((await loadOverview()).waves).toHaveLength(2)
  })
  it('kliknutí hned po odeslání je kontrola serveru a nepočítá se', async () => {
    await robot('a@x.cz'); await launch(); await tick()
    const m = (await run('SELECT id::text AS id FROM mailing_messages'))[0]
    await recordClick(String(m.id))
    expect((await run('SELECT clicked_at FROM mailing_messages'))[0].clicked_at).toBeNull()
  })
  it('odhlášení platí i pro newsletter, započte se vlně a ručně vrátit nejde', async () => {
    await robot('a@x.cz')
    await run(`INSERT INTO newsletter_subscribers (email, source, consent_version, consent_text, requested_at, confirmed_at) VALUES ('a@x.cz', 'blog', 'v1', 'Souhlasím', now(), now())`)
    const id = await launch(); await tick()
    const token = String((await run('SELECT token::text AS token FROM mailing_messages'))[0].token)
    expect(await unsubscribeByToken(token)).toBe(true)
    expect(await unsubscribeByToken(token)).toBe(true)
    expect(await unsubscribeByToken('00000000-0000-4000-8000-000000000000')).toBe(false)
    expect((await findMessage(token))?.unsubscribed).toBe(true)
    expect((await run('SELECT unsubscribed_at FROM newsletter_subscribers'))[0].unsubscribed_at).not.toBeNull()
    // Ecomail se to musí dozvědět taky (R-217).
    expect((await run('SELECT ecomail_state, unsubscribed_via FROM newsletter_subscribers'))[0]).toEqual({ ecomail_state: 'pending', unsubscribed_via: 'ecomail' })
    expect((await getWave(id))?.stats.unsubscribed).toBe(1)
    expect(await setManualBlock('a@x.cz', false)).toBe(false)
    expect((await loadConsentState('a@x.cz'))?.blocked).toBe('unsubscribed')
    expect(await segmentCounts()).toEqual({})
  })
  it('doklad o souhlasu zmizí 3 roky po odvolání nebo odhlášení, platný zůstane', async () => {
    for (const n of ['plati', 'odvolany', 'odhlaseny', 'nedavno']) await agree(`${n}@x.cz`)
    await run(`UPDATE mailing_consents SET revoked_at = now() - interval '4 years' WHERE email = 'odvolany@x.cz'`)
    await run(`UPDATE mailing_consents SET revoked_at = now() - interval '1 year' WHERE email = 'nedavno@x.cz'`)
    await run(`INSERT INTO mailing_optouts (email, reason, created_at) VALUES ('odhlaseny@x.cz', 'unsubscribed', now() - interval '4 years')`)
    await purgeMailingRetention()
    expect((await run('SELECT email FROM mailing_consents ORDER BY email')).map((r) => r.email)).toEqual(['nedavno@x.cz', 'plati@x.cz'])
  })
  it('úklid smaže zprávy po 3 letech, zákaz zůstane', async () => {
    await robot('a@x.cz'); await launch(); await tick()
    await setManualBlock('a@x.cz', true)
    await run(`UPDATE mailing_messages SET created_at = now() - interval '4 years'`)
    expect(await purgeMailingRetention()).toBe(1)
    expect(await run('SELECT 1 FROM mailing_optouts')).toHaveLength(1)
  })
})
