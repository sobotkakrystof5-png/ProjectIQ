import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * GDPR kontaktu v adminu (plán Z3, migrace 156) proti skutečnému Postgresu:
 * výmaz na žádost (zakázky anonymní, peníze a faktury beze změny), export
 * a denní retence firem od Growth OS a předávacích dokumentů.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

vi.mock('@/lib/db', () => ({ sql: async () => [] }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { eraseContact, exportContactData, purgeContactRetention } from '@/lib/admin/contact-gdpr'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text, phone text,
  ico text, dic text, note text, address text, source text NOT NULL DEFAULT 'manual', last_seen_at timestamptz,
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz);
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
  notes text, contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE lead_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid REFERENCES client_leads(id) ON DELETE CASCADE, content text);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text, client_email text, client_phone text, company text,
  notes text, description text, project_url text, handover jsonb, status text NOT NULL DEFAULT 'new', price numeric,
  public_token uuid DEFAULT gen_random_uuid(), closed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
CREATE TABLE consultation_slots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  scheduled_at timestamptz, client_wish text, client_email text, channel_other_text text, meeting_link text,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
CREATE TABLE calendar_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, description text,
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  lead_id uuid REFERENCES client_leads(id) ON DELETE SET NULL, consultation_slot_id uuid, outreach_lead_id uuid,
  meet_url text, google_event_id text, invite_to text, invite_subject text, invite_body text, invite_demo_url text,
  invite_sent_at timestamptz, meeting_phone text, client_title text, client_note text);
CREATE TABLE meeting_reminders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES calendar_events(id) ON DELETE CASCADE, status text);
CREATE TABLE notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type text, title text, body text, link text);
CREATE TABLE project_memory (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scope text, ref_id uuid, kind text, text text, created_at timestamptz DEFAULT now());
CREATE TABLE invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number text, issued_on date, amount numeric, currency text, status text,
  client_name text, client_email text, project_id uuid REFERENCES projects(id) ON DELETE SET NULL, contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
CREATE TABLE finance_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount numeric, source_project_id uuid REFERENCES projects(id) ON DELETE SET NULL);
CREATE TABLE client_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  source text, raw_text text, status text, created_at timestamptz DEFAULT now());
CREATE TABLE project_surveys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  nps smallint, reference_text text, improve_text text, reviewer_role text, consent boolean);
CREATE TABLE storage_deletions (path text PRIMARY KEY, bucket text NOT NULL, queued_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE project_documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  kind text, title text, storage_path text, uploaded_by text);
CREATE TABLE outreach_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_id text UNIQUE, company_name text, contact_name text,
  phone text, email text, research jsonb, source_updated_at timestamptz, received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz, admin_changed_at timestamptz, contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
CREATE TABLE outreach_calls (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_external_id text, called_at timestamptz, result text, summary text, transcript jsonb);
CREATE TABLE voice_meetings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, started_at timestamptz, summary jsonb,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL);
CREATE TABLE voice_meeting_turns (meeting_id uuid NOT NULL REFERENCES voice_meetings(id) ON DELETE CASCADE, track text, start_ms int, text text);
CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  status text, company text, variants jsonb, sent_at timestamptz, created_at timestamptz DEFAULT now());
`

const MIGRATION = fs.readFileSync(path.join(ROOT, 'migrations/156_gdpr_kontakt.sql'), 'utf8')
// Cold calling (R-179): tabulky z 165, výmaz a souhrn z 167.
const COLD = ['165_cold_calling.sql', '167_cold_retence.sql'].map((f) => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8'))
// Síť kontaktů (R-199): 185 přepíše výmaz tak, aby bral i dřívější adresy.
const NETWORK = fs.readFileSync(path.join(ROOT, 'migrations', '185_kontakty_sit.sql'), 'utf8')
// Reklamy (R-206, RK06): přiřazení k reklamě nese fbclid a ID leadu z formuláře Mety.
const ADS = fs.readFileSync(path.join(ROOT, 'migrations', '188_reklamy.sql'), 'utf8')
// Správa webů (R-210): weby a deník kontaktu, pravidelná faktura webu (117 zjednodušeně).
const SITES = fs.readFileSync(path.join(ROOT, 'migrations', '192_sprava_webu.sql'), 'utf8')
const SITE_WATCH = fs.readFileSync(path.join(ROOT, 'migrations', '193_sprava_hlidani.sql'), 'utf8')
// Newsletter (R-215): odběr podle e-mailu kontaktu.
const NEWSLETTER = ['207_newsletter.sql', '209_newsletter_ecomail.sql'].map((f) => fs.readFileSync(path.join(ROOT, 'migrations', f), 'utf8')).join('\n')
const RECURRING = `
CREATE TABLE invoice_recurring (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL, counterparty jsonb NOT NULL, client_email text NOT NULL DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]', day_of_month integer NOT NULL DEFAULT 1, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE invoice_drafts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recurring_id uuid REFERENCES invoice_recurring(id) ON DELETE SET NULL,
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE, counterparty jsonb NOT NULL, status text NOT NULL DEFAULT 'draft');
`

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params)).rows[0]
}

let A: string, A2: string, B: string, P: string, PB: string, E: string, CJ: string
const EMAIL = 'jana.smazana@example.cz'

async function seed() {
  await db.exec(`DELETE FROM contact_addresses; DELETE FROM ads_attributions; DELETE FROM newsletter_subscribers; DELETE FROM newsletter_ecomail_erase`)
  for (const t of ['cold_stats_monthly', 'cold_calls', 'cold_leads', 'notifications', 'meeting_reminders', 'calendar_events', 'project_memory', 'invoices', 'finance_transactions',
    'client_requests', 'project_surveys', 'project_documents', 'storage_deletions', 'consultation_slots', 'lead_notes', 'client_leads',
    'outreach_calls', 'outreach_leads', 'voice_meeting_turns', 'voice_meetings', 'offer_proposals', 'projects', 'contacts']) {
    await db.exec(`DELETE FROM ${t}`)
  }
  A = (await one<{ id: string }>(`INSERT INTO contacts (display_name, email, phone) VALUES ('Jana Smazaná', $1, '+420777000111') RETURNING id`, [EMAIL])).id
  A2 = (await one<{ id: string }>(`INSERT INTO contacts (display_name, email, merged_into) VALUES ('Jana S.', 'jana@firma.cz', $1) RETURNING id`, [A])).id
  B = (await one<{ id: string }>(`INSERT INTO contacts (display_name, email) VALUES ('Petr Zůstává', 'petr@example.cz') RETURNING id`)).id

  P = (await one<{ id: string }>(`INSERT INTO projects (client_name, client_email, client_phone, notes, handover, price, status, contact_id)
    VALUES ('Jana Smazaná', $1, '+420777000111', 'volat po 17h', '{"admin":"jana"}', 30000, 'paid', $2) RETURNING id`, [EMAIL, A])).id
  PB = (await one<{ id: string }>(`INSERT INTO projects (client_name, client_email, price, contact_id) VALUES ('Petr', 'petr@example.cz', 5000, $1) RETURNING id`, [B])).id
  await db.query(`INSERT INTO finance_transactions (amount, source_project_id) VALUES (30000, $1), (5000, $2)`, [P, PB])
  await db.query(`INSERT INTO invoices (number, amount, currency, status, client_name, client_email, project_id, contact_id)
    VALUES ('2026001', 30000, 'CZK', 'paid', 'Jana Smazaná', $1, $2, $3)`, [EMAIL, P, A])

  // Hovor bez vazby, jen se stejným e-mailem (sloučený kontakt).
  const lead = (await one<{ id: string }>(`INSERT INTO client_leads (company_name, contact_name, email) VALUES ('Jana', 'Jana', 'JANA@firma.cz') RETURNING id`)).id
  await db.query(`INSERT INTO lead_notes (lead_id, content) VALUES ($1, 'chce web do jara')`, [lead])
  await db.query(`INSERT INTO client_leads (company_name, email, contact_id) VALUES ('Petr', 'petr@example.cz', $1)`, [B])
  // Lead z formuláře Mety jen přes Hovory (bez vazby na kontakt) a lead z webu u cizího kontaktu.
  await db.query(`INSERT INTO ads_attributions (client_lead_id, source, external_lead_id, fbclid) VALUES ($1, 'lead_form', '9001', 'IwAR-jana')`, [lead])
  await db.query(`INSERT INTO ads_attributions (contact_id, source, fbclid) VALUES ($1, 'utm', 'IwAR-petr')`, [B])

  E = (await one<{ id: string }>(`INSERT INTO calendar_events (title, starts_at, ends_at, project_id, google_event_id, meet_url, invite_to, meeting_phone)
    VALUES ('Schůzka – Jana Smazaná', now() + interval '1 day', now() + interval '1 day 30 min', $1, 'g-123', 'https://meet.google.com/x', $2, '+420777000111') RETURNING id`, [P, EMAIL])).id
  await db.query(`INSERT INTO meeting_reminders (event_id, status) VALUES ($1, 'pending')`, [E])
  await db.query(`INSERT INTO client_requests (project_id, raw_text) VALUES ($1, 'Jana chce změnit barvy')`, [P])
  await db.query(`INSERT INTO project_surveys (project_id, nps, reference_text, consent) VALUES ($1, 10, 'Jana: skvělá práce', true)`, [P])
  await db.query(`INSERT INTO project_documents (project_id, kind, title, storage_path, uploaded_by) VALUES
    ($1, 'podklad', 'logo.png', 'docs/a/logo.png', 'client'), ($1, 'smlouva', 'Smlouva', 'docs/a/smlouva.pdf', 'admin')`, [P])
  await db.query(`INSERT INTO project_memory (scope, ref_id, text) VALUES ('project', $1, 'Jana preferuje e-mail'), ('project', $2, 'Petr ráno')`, [P, PB])
  await db.query(`INSERT INTO notifications (type, title, link) VALUES ('x', 'Jana zaplatila', $1), ('x', 'Petr', $2)`,
    [`/dashboard/${P}`, `/dashboard/${PB}`])
  await db.query(`INSERT INTO outreach_leads (external_id, company_name, email, contact_id) VALUES ('ext-1', 'Jana s.r.o.', $1, $2)`, [EMAIL, A])
  await db.query(`INSERT INTO outreach_calls (lead_external_id, transcript) VALUES ('ext-1', '[{"text":"Dobrý den, Jana"}]')`)
  const vm = (await one<{ id: string }>(`INSERT INTO voice_meetings (title, contact_id) VALUES ('Schůzka s Janou', $1) RETURNING id`, [A])).id
  await db.query(`INSERT INTO voice_meeting_turns (meeting_id, track, start_ms, text) VALUES ($1, 'other', 0, 'Jsem Jana')`, [vm])
  await db.query(`INSERT INTO offer_proposals (contact_id, company) VALUES ($1, 'Jana s.r.o.')`, [A])

  // Cold calling: firma podle telefonu kontaktu, firma předaná do Hovorů (jen přes Hovory) a cizí firma.
  CJ = (await one<{ id: string }>(`INSERT INTO cold_leads (company, contact_name, phone, status, last_call_at)
    VALUES ('Jana Kadeřnictví', 'Jana', '+420777000111', 'not_interested', now()) RETURNING id`)).id
  await db.query(`INSERT INTO cold_calls (lead_id, outcome, note, industry_key) VALUES ($1, 'no_answer', NULL, 'kadernictvi'),
    ($1, 'not_interested', 'Jana nemá zájem', 'kadernictvi')`, [CJ])
  await db.query(`INSERT INTO cold_leads (company, phone, email, status, client_lead_id)
    VALUES ('Salon u Jany', '+420605000999', NULL, 'do_not_call', $1)`, [lead])
  await db.query(`INSERT INTO cold_leads (company, phone, status) VALUES ('Petrova dílna', '+420606111222', 'new')`)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION) // idempotentní
  for (const sql of [...COLD, ...COLD]) await db.exec(sql)
  await db.exec(NETWORK)
  await db.exec(NETWORK)
  await db.exec(`CREATE TABLE IF NOT EXISTS admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id))`)
  await db.exec(ADS)
  await db.exec(RECURRING)
  await db.exec(SITES)
  await db.exec(SITE_WATCH)
  await db.exec(NEWSLETTER)
  setAdminDbForTests(pgliteAdminDriver(db))
})
afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})
beforeEach(seed)

describe('Výmaz kontaktu na žádost (Z3)', () => {
  it('smaže kontakt i sloučený, zakázku anonymizuje, peníze a fakturu nechá', async () => {
    const deleted: string[] = []
    const result = await eraseContact(A2, { deleteGoogle: async (id) => void deleted.push(id) })
    expect(result.ok).toBe(true)
    expect(deleted).toEqual(['g-123'])

    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM contacts WHERE id IN ($1, $2)`, [A, A2])).n).toBe(0)
    const project = await one<Record<string, unknown>>(`SELECT * FROM projects WHERE id = $1`, [P])
    expect(project).toMatchObject({ client_name: 'Smazaný klient', client_email: null, client_phone: null, notes: null, handover: null, contact_id: null })
    expect(Number(project.price)).toBe(30000)
    expect((await one<{ s: string }>(`SELECT sum(amount)::text s FROM finance_transactions`)).s).toBe('35000')
    expect(await one(`SELECT client_name, client_email FROM invoices WHERE number = '2026001'`)).toEqual({ client_name: 'Jana Smazaná', client_email: EMAIL })

    const event = await one<Record<string, unknown>>(`SELECT * FROM calendar_events WHERE id = $1`, [E])
    expect(event).toMatchObject({ title: 'Schůzka se smazaným klientem', invite_to: null, meeting_phone: null, google_event_id: null, meet_url: null })
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM meeting_reminders`)).n).toBe(0)
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM lead_notes`)).n).toBe(0)
    expect(await one(`SELECT reference_text, consent, nps FROM project_surveys`)).toEqual({ reference_text: null, consent: false, nps: 10 })
    expect((await db.query(`SELECT title FROM project_documents ORDER BY title`)).rows).toEqual([{ title: 'Smlouva' }])
    expect((await db.query(`SELECT path FROM storage_deletions`)).rows).toEqual([{ path: 'docs/a/logo.png' }])
    for (const t of ['outreach_leads', 'outreach_calls', 'voice_meetings', 'voice_meeting_turns', 'offer_proposals', 'client_requests']) {
      expect((await one<{ n: number }>(`SELECT count(*)::int n FROM ${t}`)).n, t).toBe(0)
    }
  })

  it('jinde po člověku nezůstane e-mail, jméno ani telefon (kromě faktury)', async () => {
    await eraseContact(A, { deleteGoogle: async () => {} })
    const tables = (await db.query<{ t: string }>(`SELECT table_name t FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'invoices'`)).rows
    for (const { t } of tables) {
      const dump = (await db.query<{ j: string }>(`SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]')::text j FROM ${t} x`)).rows[0].j.toLowerCase()
      expect(dump, t).not.toContain('jana')
      expect(dump, t).not.toContain('777000111')
    }
  })

  it('cizí kontakt zůstane celý', async () => {
    await eraseContact(A, { deleteGoogle: async () => {} })
    expect(await one(`SELECT display_name FROM contacts WHERE id = $1`, [B])).toEqual({ display_name: 'Petr Zůstává' })
    expect(await one(`SELECT client_name FROM projects WHERE id = $1`, [PB])).toEqual({ client_name: 'Petr' })
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM client_leads`)).n).toBe(1)
    expect((await db.query(`SELECT text FROM project_memory`)).rows).toEqual([{ text: 'Petr ráno' }])
    expect((await db.query(`SELECT title FROM notifications`)).rows).toEqual([{ title: 'Petr' }])
  })

  it('cold calling: firma podle telefonu i přes Hovory pryč celá, i Nevolat; čísla v souhrnu, cizí firma zůstane', async () => {
    const result = await eraseContact(A, { deleteGoogle: async () => {} })
    expect(result).toMatchObject({ ok: true, counts: { cold_leads: 2 } })
    expect((await db.query(`SELECT company FROM cold_leads`)).rows).toEqual([{ company: 'Petrova dílna' }])
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM cold_calls`)).n).toBe(0)
    const stats = await one<{ calls: number; reached: number; firms: number }>(
      `SELECT sum(calls)::int calls, sum(reached)::int reached, sum(firms)::int firms FROM cold_stats_monthly`)
    expect(stats).toEqual({ calls: 2, reached: 1, firms: 1 })
  })

  it('bere i dřívější adresu kontaktu, ale ne tu, kterou má i jiný kontakt (R-199)', async () => {
    await db.query(`SELECT contacts_remember_address($1, 'email', 'jana.drive@example.cz', 'hovory')`, [A])
    await db.query(`SELECT contacts_remember_address($1, 'email', 'spolecna@example.cz', 'hovory')`, [A])
    await db.query(`SELECT contacts_remember_address($1, 'email', 'spolecna@example.cz', 'hovory')`, [B])
    await db.exec(`INSERT INTO client_leads (company_name, email) VALUES ('Jana dřív', 'jana.drive@example.cz'), ('Společná', 'spolecna@example.cz')`)
    await eraseContact(A, { deleteGoogle: async () => {} })
    expect((await db.query(`SELECT company_name FROM client_leads ORDER BY company_name`)).rows).toEqual([
      { company_name: 'Petr' },
      { company_name: 'Společná' },
    ])
    expect((await db.query(`SELECT value FROM contact_addresses WHERE contact_id = $1 ORDER BY value`, [B])).rows).toEqual([
      { value: 'petr@example.cz' },
      { value: 'spolecna@example.cz' },
    ])
  })

  it('reklamy: přiřazení přes Hovory podle e-mailu pryč, cizí zůstane (RK06)', async () => {
    const result = await eraseContact(A, { deleteGoogle: async () => {} })
    expect(result).toMatchObject({ ok: true, counts: { ads_attributions: 1 } })
    expect((await db.query(`SELECT fbclid FROM ads_attributions`)).rows).toEqual([{ fbclid: 'IwAR-petr' }])
  })

  it('správa webů: web sloučeného kontaktu, deník, pravidelná faktura a koncept pryč, cizí web zůstane (R-210)', async () => {
    const rec = (await one<{ id: string }>(`INSERT INTO invoice_recurring (label, counterparty) VALUES ('Správa webu jana.cz', '{"name":"Jana Smazaná"}') RETURNING id`)).id
    await db.query(`INSERT INTO invoice_drafts (recurring_id, counterparty, status) VALUES ($1, '{"name":"Jana Smazaná"}', 'draft')`, [rec])
    const site = (await one<{ id: string }>(`INSERT INTO managed_sites (contact_id, name, url, domain, invoice_recurring_id)
      VALUES ($1, 'Web Jany', 'https://jana.cz', 'jana.cz', $2) RETURNING id`, [A2, rec])).id
    await db.query(`INSERT INTO site_work_log (site_id, kind, text, minutes) VALUES ($1, 'edit', 'Jana chtěla nový telefon v patičce', 15)`, [site])
    await db.query(`INSERT INTO managed_sites (contact_id, name, url, domain) VALUES ($1, 'Web Petra', 'https://petr.cz', 'petr.cz')`, [B])

    const exported = await exportContactData(A)
    expect(exported?.sections.weby_ve_sprave).toHaveLength(1)
    expect(exported?.sections.denik_spravy).toEqual([expect.objectContaining({ web: 'Web Jany', kind: 'edit', minutes: 15 })])

    const result = await eraseContact(A, { deleteGoogle: async () => {} })
    expect(result).toMatchObject({ ok: true, counts: { managed_sites: 1 } })
    expect((await db.query(`SELECT name FROM managed_sites`)).rows).toEqual([{ name: 'Web Petra' }])
    expect((await db.query(`SELECT count(*)::int AS n FROM site_work_log`)).rows[0]).toEqual({ n: 0 })
    expect((await db.query(`SELECT count(*)::int AS n FROM invoice_recurring`)).rows[0]).toEqual({ n: 0 })
    expect((await db.query(`SELECT count(*)::int AS n FROM invoice_drafts`)).rows[0]).toEqual({ n: 0 })
  })

  it('newsletter: odběr pod hlavní, sloučenou i dřívější adresou pryč, cizí a sdílený zůstane (R-215)', async () => {
    await db.query(`SELECT contacts_remember_address($1, 'email', 'jana.drive@example.cz', 'hovory')`, [A])
    for (const id of [A, B]) await db.query(`SELECT contacts_remember_address($1, 'email', 'spolecna@example.cz', 'hovory')`, [id])
    for (const email of [EMAIL, 'jana@firma.cz', 'jana.drive@example.cz', 'spolecna@example.cz', 'petr@example.cz']) {
      await db.query(`INSERT INTO newsletter_subscribers (email, source, call_promised, consent_version, consent_text, requested_at, confirmed_at, ecomail_synced_at)
        VALUES ($1, 'homepage', false, 'v1', 'Souhlasím.', now(), now(), CASE WHEN $1 = 'jana@firma.cz' THEN NULL ELSE now() END)`, [email])
    }
    await db.query(`INSERT INTO newsletter_sends (kind, ecomail_id, title) VALUES ('campaign', 3, 'Prosinec') ON CONFLICT DO NOTHING`)
    await db.query(`INSERT INTO newsletter_events (event_key, subscriber_id, kind, ecomail_id, type, url, occurred_at)
      SELECT 'c:1', id, 'campaign', 3, 'click', 'https://vizeon.cz/', now() FROM newsletter_subscribers WHERE email = $1`, [EMAIL])
    const exported = await exportContactData(A)
    expect(exported?.sections.newsletter).toHaveLength(3)
    expect(exported?.sections.newsletter_aktivita).toEqual([expect.objectContaining({ type: 'click', url: 'https://vizeon.cz/' })])
    let pushed = 0
    const result = await eraseContact(A, { deleteGoogle: async () => {}, pushNewsletter: async () => void pushed++ })
    expect(pushed).toBe(1)
    // Do fronty výmazů v Ecomailu jen ti, které Ecomail zná.
    expect((await db.query(`SELECT email FROM newsletter_ecomail_erase ORDER BY email`)).rows).toEqual([{ email: 'jana.drive@example.cz' }, { email: EMAIL }])
    expect(result).toMatchObject({ ok: true, counts: { newsletter: 3, cold_leads: 2 } })
    expect((await db.query(`SELECT email FROM newsletter_subscribers ORDER BY email`)).rows).toEqual([
      { email: 'petr@example.cz' }, { email: 'spolecna@example.cz' },
    ])
  })

  it('e-mailové vlny: zprávy kontaktu pryč, zákaz posílání a cizí zprávy zůstanou (R-216)', async () => {
    await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', '208_mailing.sql'), 'utf8'))
    const email = String((await db.query<{ email: string }>(`SELECT lower(email) AS email FROM contacts WHERE id = $1`, [A])).rows[0].email)
    await db.query(`WITH w AS (INSERT INTO mailing_waves (name, subject, body) VALUES ('V', 's', 'b') RETURNING id)
      INSERT INTO mailing_messages (wave_id, email, segment) SELECT w.id, e, 'ukazka' FROM w, unnest(ARRAY[$1, 'cizi@jinde.cz']) e`, [email])
    await db.query(`INSERT INTO mailing_optouts (email, reason) VALUES ($1, 'unsubscribed')`, [email])
    // Doklady o souhlasu (R-220) jdou do exportu a s výmazem zmizí, cizí zůstane.
    await db.exec(fs.readFileSync(path.join(ROOT, 'migrations', '214_souhlasy_s_emaily.sql'), 'utf8'))
    await db.query(`INSERT INTO mailing_consents (email, basis, source, given_at, question, answer)
      SELECT e, 'consent', 'call', now(), 'Můžu psát?', 'Ano' FROM unnest(ARRAY[$1, 'cizi@jinde.cz']) e`, [email])
    expect((await exportContactData(A))?.sections.souhlasy_s_emaily).toEqual([expect.objectContaining({ email, answer: 'Ano' })])
    expect((await exportContactData(A))?.sections.emaily_z_vln).toHaveLength(1)
    expect(await eraseContact(A, { deleteGoogle: async () => {} })).toMatchObject({ ok: true, counts: { cold_leads: 2 } })
    expect((await db.query(`SELECT email FROM mailing_messages`)).rows).toEqual([{ email: 'cizi@jinde.cz' }])
    expect((await db.query(`SELECT email FROM mailing_optouts`)).rows).toHaveLength(1)
    expect((await db.query(`SELECT email FROM mailing_consents`)).rows).toEqual([{ email: 'cizi@jinde.cz' }])
  })

  it('neexistující kontakt a chyba Googlu výmaz neshodí', async () => {
    expect(await eraseContact('00000000-0000-0000-0000-000000000000')).toEqual({ ok: false, error: 'Kontakt už neexistuje.' })
    const result = await eraseContact(A, { deleteGoogle: async () => { throw new Error('google') } })
    expect(result).toMatchObject({ ok: true, googleFailed: 1 })
  })
})

describe('Export údajů kontaktu', () => {
  it('obsahuje kontakt, sloučený, hovory podle e-mailu, zakázku, fakturu, přepisy a nabídky', async () => {
    const data = (await exportContactData(A2))!
    expect(data.contacts.map((c) => c.display_name).sort()).toEqual(['Jana S.', 'Jana Smazaná'])
    expect(data.sections.hovory).toHaveLength(1)
    expect(data.sections.poznamky_k_hovorum).toHaveLength(1)
    expect(data.sections.zakazky).toHaveLength(1)
    expect(data.sections.zakazky[0]).not.toHaveProperty('public_token')
    expect(data.sections.faktury).toHaveLength(1)
    expect(data.sections.hovory_ai_asistenta).toHaveLength(1)
    expect(JSON.stringify(data.sections.schuzky_voice)).toContain('Jsem Jana')
    expect(data.sections.nabidky).toHaveLength(1)
    expect(data.sections.cold_calling_firmy.map((f) => f.company).sort()).toEqual(['Jana Kadeřnictví', 'Salon u Jany'])
    expect(data.sections.cold_calling_hovory).toHaveLength(2)
    expect(JSON.stringify(data.sections.cold_calling_hovory)).toContain('Jana nemá zájem')
    expect(data.sections.reklamy).toHaveLength(1)
    expect(data.sections.reklamy[0]).toMatchObject({ source: 'lead_form', fbclid: 'IwAR-jana', meta_lead_id: '9001' })
    expect(JSON.stringify(data)).not.toContain('Petr')
  })
  it('neexistující kontakt vrátí null', async () => {
    expect(await exportContactData('00000000-0000-0000-0000-000000000000')).toBeNull()
  })
})

describe('Retence (D-Z3)', () => {
  it('firma od Growth OS a její kontakt bez zakázky po 12 měsících pryč, se zakázkou zůstane', async () => {
    const old = `now() - interval '13 months'`
    const g1 = (await one<{ id: string }>(`INSERT INTO contacts (display_name, source, created_at, updated_at) VALUES ('Stará firma', 'growth-os', ${old}, ${old}) RETURNING id`)).id
    const g2 = (await one<{ id: string }>(`INSERT INTO contacts (display_name, source, created_at, updated_at) VALUES ('Klient z robota', 'growth-os', ${old}, ${old}) RETURNING id`)).id
    await db.query(`INSERT INTO projects (client_name, contact_id) VALUES ('Klient z robota', $1)`, [g2])
    await db.query(`INSERT INTO outreach_leads (external_id, company_name, received_at, source_updated_at, updated_at) VALUES ('ext-old', 'Stará', ${old}, ${old}, ${old})`)
    await db.query(`INSERT INTO outreach_calls (lead_external_id) VALUES ('ext-old')`)
    await db.query(`UPDATE projects SET status = 'done', handover = '{"x":1}', updated_at = now() - interval '4 years' WHERE id = $1`, [PB])

    const r = await purgeContactRetention()
    expect(r).toMatchObject({ outreach_leads: 1, contacts: 1, handover: 1 })
    expect((await db.query(`SELECT id FROM contacts WHERE id = $1`, [g1])).rows).toHaveLength(0)
    expect((await db.query(`SELECT id FROM contacts WHERE id = $1`, [g2])).rows).toHaveLength(1)
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM outreach_leads`)).n).toBe(1) // ext-1 je čerstvá
    expect((await one<{ n: number }>(`SELECT count(*)::int n FROM outreach_calls WHERE lead_external_id = 'ext-old'`)).n).toBe(0)
    expect(await one(`SELECT handover FROM projects WHERE id = $1`, [P])).toEqual({ handover: { admin: 'jana' } })
  })
})
