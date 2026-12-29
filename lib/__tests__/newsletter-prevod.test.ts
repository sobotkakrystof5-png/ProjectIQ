import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Převod kontaktů do Newsletteru (R-222, migrace 215) proti skutečnému Postgresu.
 * Nejdůležitější: bez zapsaného souhlasu nikdo neodebírá, kontakt vždy zůstává v Kontaktech
 * a kdo se odhlásil nebo odmítl, ten se zpátky nedostane.
 */

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn(async () => ({})) }))

import { recordConsentAction, revokeConsentAction, undoConsentAction, undoRevokeAction } from '@/app/mailing-consent-actions'
import { transferToNewsletterAction, undoTransferAction, waitingContactAction } from '@/app/newsletter-actions'
import { requireAuth } from '@/lib/auth'
import { setAdminDbForTests } from '@/lib/admin/db'
import { recordConsent, revokeConsent } from '@/lib/admin/mailing/consents'
import { resetMailingReadyForTests } from '@/lib/admin/mailing/store'
import {
  eraseSubscriber, isTransferReady, loadNewsletterMarks, loadWaiting, promoteContacts, purgeTransferred,
  resetTransferReadyForTests, transferContacts, undoTransfer,
} from '@/lib/admin/newsletter/contacts'
import { exportSubscribers, purgeNewsletterRetention, resetNewsletterReadyForTests, saveSubscriber, setUnsubscribed } from '@/lib/admin/newsletter/store'
import { transferSummary } from '@/lib/admin/newsletter/transfer-model'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const migration = (name: string) => fs.readFileSync(path.resolve(__dirname, '../../migrations', name), 'utf8')
const SCHEMA = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text, phone text, source text,
  ico text, dic text, address text, note text, merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL, last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz);
CREATE UNIQUE INDEX contacts_email_uq ON contacts (lower(email)) WHERE merged_into IS NULL AND email IS NOT NULL;
CREATE UNIQUE INDEX contacts_phone_uq ON contacts (phone) WHERE merged_into IS NULL AND phone IS NOT NULL;
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text NOT NULL DEFAULT 'new', contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, phone text, company_name text NOT NULL, contact_name text, website text, demo_url text,
  status text NOT NULL DEFAULT 'new', do_not_call boolean NOT NULL DEFAULT false, cold_email_sent_at timestamptz, demo_email_sent_at timestamptz,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, client_lead_id uuid);
CREATE TABLE cold_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, status text NOT NULL DEFAULT 'new');
CREATE TABLE email_deliveries (provider_id text PRIMARY KEY, status text NOT NULL, bounce_type text);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_email text, client_phone text, contact_id uuid, price numeric, lead_pending boolean, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id));
`
let db: PGlite
const run = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows
const contact = async (email: string | null, name = email ?? 'Bez e-mailu') =>
  (await run<{ id: string }>(`INSERT INTO contacts (display_name, email) VALUES ($1, $2) RETURNING id::text`, [name, email]))[0].id
const agree = async (email: string) =>
  (await recordConsent({ email, basis: 'consent', source: 'call', givenAt: '2026-12-12T09:00:00Z', question: 'Můžu psát?', answer: 'Jo, klidně.' }))!
const subscribers = async () => (await run<{ email: string }>(`SELECT email FROM newsletter_subscribers WHERE unsubscribed_at IS NULL ORDER BY email`)).map((r) => r.email)
const waiting = async () => (await loadWaiting())!.map((w) => w.email).sort()
const form = (email: string) => ({ email, basis: 'consent' as const, source: 'call', at: '2026-12-12T10:00', question: 'Můžu psát?', answer: 'Jo.' })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  setAdminDbForTests(pgliteAdminDriver(db))
  for (const f of ['207_newsletter.sql', '209_newsletter_ecomail.sql', '208_mailing.sql', '214_souhlasy_s_emaily.sql']) await db.exec(migration(f))
  resetNewsletterReadyForTests(); resetMailingReadyForTests(); resetTransferReadyForTests()
  // Bez migrace 215 se nic nenabídne a souhlasy fungují dál.
  expect(await isTransferReady()).toBe(false)
  expect(await loadWaiting()).toBeNull()
  expect(await loadNewsletterMarks(['a@x.cz'])).toBeNull()
  expect(await recordConsentAction(form('pred@x.cz'))).toMatchObject({ ok: true })
  await db.exec(migration('215_newsletter_kontakty.sql'))
  await db.exec(migration('215_newsletter_kontakty.sql'))
  expect(await isTransferReady()).toBe(true)
})
afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})
beforeEach(async () => {
  await db.exec(`DELETE FROM newsletter_subscribers; DELETE FROM mailing_consents; DELETE FROM newsletter_ecomail_erase; DELETE FROM mailing_optouts;
    DELETE FROM client_leads; DELETE FROM outreach_leads; DELETE FROM cold_leads; DELETE FROM contacts`)
})

describe('převod', () => {
  it('se souhlasem odebírá hned, bez něj čeká a do Ecomailu ani vývozu se nedostane; kontakty zůstávají', async () => {
    const [a, b, c] = [await contact('Ano@x.cz'), await contact('ceka@x.cz'), await contact(null)]
    await agree('ano@x.cz')
    const r = await transferContacts('kontakty', [a, b, c])
    expect(r).toMatchObject({ subscribed: 1, waiting: 1, noEmail: 1, blocked: 0, already: 0 })
    expect(r.added.sort()).toEqual([a, b].sort())
    expect(await subscribers()).toEqual(['ano@x.cz'])
    expect((await exportSubscribers()).map((s) => s.email)).toEqual(['ano@x.cz'])
    expect(await waiting()).toEqual(['ceka@x.cz'])
    expect(await run(`SELECT id FROM contacts`)).toHaveLength(3)
    const [row] = await run(`SELECT * FROM newsletter_subscribers`)
    expect(row).toMatchObject({ source: 'kontakty', consent_version: 'zapsany-souhlas', consent_text: 'Otázka: Můžu psát?\nOdpověď: Jo, klidně.', ecomail_state: 'pending', call_promised: false })
    expect(await loadNewsletterMarks(['ANO@x.cz', 'ceka@x.cz', 'nikdo@x.cz', null])).toEqual({ 'ano@x.cz': 'odebira', 'ceka@x.cz': 'ceka' })
    // Podruhé se nic nezdvojí.
    expect(await transferContacts('kontakty', [a, b])).toMatchObject({ added: [], already: 2 })
  })

  it('kdo odmítl, má zákaz nebo se odhlásil, toho převod vynechá', async () => {
    const ids = [await contact('odmitl@x.cz'), await contact('zakaz@x.cz'), await contact('odhlaseny@x.cz')]
    await run(`INSERT INTO outreach_leads (email, company_name, status) VALUES ('odmitl@x.cz', 'F', 'declined')`)
    await run(`INSERT INTO mailing_optouts (email, reason) VALUES ('zakaz@x.cz', 'manual')`)
    await saveSubscriber({ email: 'odhlaseny@x.cz', website: null, source: 'blog', callPromised: false, consentVersion: 'v1', consentText: 'Ano', requestedAt: '2026-12-01T10:00:00Z', confirmedAt: '2026-12-01T10:00:00Z' })
    await setUnsubscribed(String((await run(`SELECT id FROM newsletter_subscribers`))[0].id), true)
    for (const e of ['odmitl@x.cz', 'zakaz@x.cz', 'odhlaseny@x.cz']) await agree(e)
    expect(await transferContacts('kontakty', ids)).toMatchObject({ added: [], blocked: 3 })
    expect(await subscribers()).toEqual([])
    expect(await waiting()).toEqual([])
  })

  it('firma od asistenta i řádek z Hovorů dostanou kontakt; odmítnutým a bez e-mailu se nezakládá', async () => {
    const firm = async (email: string | null, status = 'accepted') =>
      (await run<{ id: string }>(`INSERT INTO outreach_leads (email, company_name, website, status) VALUES ($1, 'Topení ' || coalesce($1, '?'), 'topeni.cz', $2) RETURNING id::text`, [email, status]))[0].id
    const f = [await firm('firma@x.cz'), await firm('ne@x.cz', 'do_not_call'), await firm(null)]
    await agree('firma@x.cz')
    expect(await transferContacts('ai-asistent', f)).toMatchObject({ subscribed: 1, waiting: 0, blocked: 1, noEmail: 1 })
    expect(await run(`SELECT display_name, email FROM contacts`)).toEqual([{ display_name: 'Topení firma@x.cz', email: 'firma@x.cz' }])
    expect(await run(`SELECT source, website FROM newsletter_subscribers`)).toEqual([{ source: 'ai-asistent', website: 'topeni.cz' }])
    expect((await run(`SELECT count(contact_id)::int AS n FROM outreach_leads`))[0].n).toBe(1)

    const lead = (await run<{ id: string }>(`INSERT INTO client_leads (company_name, contact_name, email) VALUES ('Salon', 'Jana', 'jana@x.cz') RETURNING id::text`))[0].id
    expect(await transferContacts('hovory', [lead])).toMatchObject({ subscribed: 0, waiting: 1 })
    expect(await run(`SELECT c.display_name, c.company FROM client_leads l JOIN contacts c ON c.id = l.contact_id`)).toEqual([{ display_name: 'Jana', company: 'Salon' }])
    expect((await loadWaiting())![0]).toMatchObject({ name: 'Jana', source: 'hovory', blocked: null })
  })

  it('sloučený kontakt se převádí jako svůj cíl a po sloučení se neukáže dvakrát jako odběratel', async () => {
    const [root, old] = [await contact('root@x.cz'), await contact('old@x.cz')]
    await run(`UPDATE contacts SET merged_into = $1 WHERE id = $2`, [root, old])
    expect(await transferContacts('kontakty', [old, root])).toMatchObject({ added: [root], waiting: 1 })
    expect(await waiting()).toEqual(['root@x.cz'])
  })

  it('Zpět vrátí jen čerstvý převod a kontakt nechá být; přihlášeného z webu se netkne', async () => {
    const [a, b] = [await contact('a@x.cz'), await contact('b@x.cz')]
    await agree('a@x.cz')
    const { added } = await transferContacts('kontakty', [a, b])
    await run(`UPDATE newsletter_subscribers SET ecomail_synced_at = now()`)
    expect(await undoTransfer(added)).toBe(true)
    expect(await subscribers()).toEqual([])
    expect(await waiting()).toEqual([])
    expect(await run(`SELECT email FROM newsletter_ecomail_erase`)).toEqual([{ email: 'a@x.cz' }])
    expect(await run(`SELECT id FROM contacts`)).toHaveLength(2)
    await transferContacts('kontakty', [b])
    await run(`UPDATE newsletter_contacts SET added_at = now() - interval '1 hour'`)
    expect(await undoTransfer([b])).toBe(false)
  })
})

describe('souhlas a odběr', () => {
  it('zápis souhlasu čekajícího zařadí, odvolání odběr zruší a Zpět ho vrátí', async () => {
    await transferContacts('kontakty', [await contact('jana@x.cz')])
    const res = await recordConsentAction(form('jana@x.cz'))
    if (!res.ok) throw new Error(res.error)
    expect(await subscribers()).toEqual(['jana@x.cz'])
    expect(await waiting()).toEqual([])
    await run(`UPDATE newsletter_subscribers SET ecomail_synced_at = now()`)
    expect(await revokeConsentAction(res.id)).toEqual({ ok: true })
    expect(await subscribers()).toEqual([])
    expect(await waiting()).toEqual(['jana@x.cz'])
    expect(await run(`SELECT email FROM newsletter_ecomail_erase`)).toHaveLength(1)
    expect(await undoRevokeAction(res.id)).toEqual({ ok: true })
    expect(await subscribers()).toEqual(['jana@x.cz'])
    expect(await undoConsentAction(res.id)).toEqual({ ok: true })
    expect(await subscribers()).toEqual([])
    expect(await waiting()).toEqual(['jana@x.cz'])
  })

  it('souhlas u nepřevedeného kontaktu do newsletteru nikoho nepřidá', async () => {
    await contact('jen-vlny@x.cz')
    expect(await recordConsentAction(form('jen-vlny@x.cz'))).toMatchObject({ ok: true })
    expect(await subscribers()).toEqual([])
  })

  it('kdo se mezitím přihlásil sám na webu, toho odvolání zapsaného souhlasu neodhlásí', async () => {
    await transferContacts('kontakty', [await contact('web@x.cz')])
    const id = await agree('web@x.cz')
    await promoteContacts()
    await saveSubscriber({ email: 'web@x.cz', website: null, source: 'blog', callPromised: false, consentVersion: '2026-12-24-2', consentText: 'Ano', requestedAt: '2026-12-20T10:00:00Z', confirmedAt: '2026-12-20T10:01:00Z' })
    expect(await revokeConsent(id)).toBe(true)
    expect(await subscribers()).toEqual(['web@x.cz'])
  })

  it('odhlášeného nevrátí ani platný souhlas, ani odvolání, ani úklid po 3 letech', async () => {
    await transferContacts('kontakty', [await contact('konec@x.cz')])
    const id = await agree('konec@x.cz')
    await promoteContacts()
    await setUnsubscribed(String((await run(`SELECT id FROM newsletter_subscribers`))[0].id), true)
    expect(await promoteContacts()).toBe(0)
    await revokeConsent(id)
    expect(await run(`SELECT email FROM newsletter_subscribers WHERE unsubscribed_at IS NOT NULL`)).toHaveLength(1)
    await run(`UPDATE mailing_consents SET revoked_at = NULL`)
    await run(`UPDATE newsletter_subscribers SET unsubscribed_at = now() - interval '4 years'`)
    await purgeTransferred()
    await purgeNewsletterRetention()
    expect(await promoteContacts()).toBe(0)
    expect(await run(`SELECT 1 FROM newsletter_subscribers`)).toHaveLength(0)
    expect(await waiting()).toEqual([])
  })

  it('výmaz odběratele na žádost smaže i vazbu a souhlas, smazaný kontakt odejde i odsud', async () => {
    const id = await contact('vymaz@x.cz')
    await transferContacts('kontakty', [id])
    await agree('vymaz@x.cz')
    await promoteContacts()
    await run(`UPDATE newsletter_subscribers SET ecomail_synced_at = now()`)
    expect(await eraseSubscriber(String((await run(`SELECT id FROM newsletter_subscribers`))[0].id))).toBe(true)
    expect(await promoteContacts()).toBe(0)
    expect([await waiting(), await run(`SELECT 1 FROM mailing_consents`)]).toEqual([[], []])
    expect(await run(`SELECT email FROM newsletter_ecomail_erase`)).toHaveLength(1)
    await transferContacts('kontakty', [id])
    await run(`DELETE FROM contacts WHERE id = $1`, [id])
    expect(await waiting()).toEqual([])
  })
})

describe('akce a texty', () => {
  it('bez přihlášení nic, neplatný vstup větou, čekajícího jde odebrat a vrátit', async () => {
    const id = await contact('akce@x.cz')
    vi.mocked(requireAuth).mockRejectedValueOnce(new Error('Neautorizovaný přístup'))
    await expect(transferToNewsletterAction('kontakty', [id])).rejects.toThrow('Neautorizovaný')
    expect(await transferToNewsletterAction('kontakty', [])).toMatchObject({ ok: false })
    expect(await transferToNewsletterAction('jinde' as never, [id])).toMatchObject({ ok: false })
    expect(await transferToNewsletterAction('kontakty', ["1' OR 1=1"])).toMatchObject({ ok: false })
    expect(await transferToNewsletterAction('kontakty', [id])).toMatchObject({ ok: true, result: { waiting: 1 } })
    expect(await waitingContactAction(id, 'kontakty', false)).toEqual({ ok: true })
    expect(await waiting()).toEqual([])
    expect(await waitingContactAction(id, 'kontakty', true)).toEqual({ ok: true })
    expect(await undoTransferAction([id])).toEqual({ ok: true })
    expect(await waiting()).toEqual([])
  })

  it('oznámení česky skloňuje a řekne, koho vynechalo', () => {
    const base = { added: [], subscribed: 0, waiting: 0, noEmail: 0, blocked: 0, already: 0 }
    expect(transferSummary({ ...base, already: 1 })).toEqual({ title: 'Nikdo nový nepřibyl', description: '1 tam už byl.' })
    expect(transferSummary({ ...base, added: ['1', '2', '3'], subscribed: 1, waiting: 2, noEmail: 1 })).toEqual({
      title: 'Do Newsletteru přibyly 3 kontakty', description: '1 už odebírá, 2 čekají na souhlas, 1 bez e-mailu.',
    })
    expect(transferSummary({ ...base, added: Array(7).fill('x'), waiting: 7 }).title).toBe('Do Newsletteru přibylo 7 kontaktů')
  })
})
