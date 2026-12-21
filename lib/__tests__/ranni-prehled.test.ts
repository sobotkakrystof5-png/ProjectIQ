import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Ranní přehled (R-190, RP01): model bez databáze, text e-mailu, dotazy proti
 * Postgresu (PGlite) se skutečnými migracemi a odeslání nejvýš jednou denně.
 * Nic se neposílá ven — Resend je podvržený.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite
const mail = vi.fn(async (_m: unknown) => ({ ok: true as const, id: 'resend-1' }))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, adminActorEmail: async () => 'admin@example.cz' }))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/admin/vizeon-mail', () => ({ sendVizeonMail: (m: unknown) => mail(m), vizeonMailConfigured: () => true }))

import { setAdminDbForTests, type AdminDriver } from '@/lib/admin/db'
import {
  BRIEFING_MAX_LINES,
  briefingCounts,
  briefingSubject,
  buildBriefing,
  classifyOffer,
  isBriefingEmpty,
  todayExtras,
  type BriefingInput,
} from '@/lib/admin/briefing/model'
import { briefingEmail } from '@/lib/admin/briefing/email'
import { loadBriefing, loadBriefingSettings, saveBriefingSettings } from '@/lib/admin/briefing/load'
import { sendMorningBriefing } from '@/lib/admin/briefing/send'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/* ------------------------------------------------------------------ */
/* Model bez databáze                                                   */
/* ------------------------------------------------------------------ */

// Středa 9. 12. 2026, 7:05 v Praze (zima, UTC+1).
const NOW = new Date('2026-12-09T06:05:00Z')
const TODAY = '2026-12-09'

const input = (over: Partial<BriefingInput> = {}): BriefingInput => ({
  today: TODAY,
  now: NOW,
  meetings: [],
  coldCallbacks: [],
  leadCalls: [],
  offers: [],
  overdueInvoices: [],
  dueToday: [],
  drafts: { count: 0, deposits: 0 },
  requests: [],
  coldYesterday: null,
  ...over,
})

const offer = (over: Partial<BriefingInput['offers'][number]> = {}) => ({
  id: 'o1',
  company: 'Studny Novák',
  contactId: 'c1',
  href: '/dashboard/kontakty/c1',
  sentAt: '2026-12-01T10:00:00Z',
  lastOpenedAt: null,
  openCount: 0,
  ...over,
})

describe('ranní přehled — model', () => {
  it('prázdný den = prázdný přehled, e-mail nejde', () => {
    const b = buildBriefing(input())
    expect(b.sections).toEqual([])
    expect(isBriefingEmpty(b)).toBe(true)
  })

  it('samotný včerejší cold calling e-mail nespustí, na Dnes je', () => {
    const b = buildBriefing(input({ coldYesterday: { calls: 24, meetings: 2, goal: 30 } }))
    expect(b.sections.map((s) => s.key)).toEqual(['cold'])
    expect(isBriefingEmpty(b)).toBe(true)
    expect(todayExtras(b)[0].text).toBe('24 hovorů, 2 domluvené schůzky')
    expect(todayExtras(b)[0].detail).toBe('Cíl je 30 hovorů za den.')
    // Bez hovoru i schůzky se sekce vůbec neukáže.
    expect(buildBriefing(input({ coldYesterday: { calls: 0, meetings: 0, goal: 30 } })).sections).toEqual([])
  })

  it('pořadí sekcí je pevné a prázdné se vynechají', () => {
    const b = buildBriefing(
      input({
        coldYesterday: { calls: 31, meetings: 1, goal: 30 },
        requests: [{ id: 'r1', clientName: 'Pekárna U Mostu', summary: 'Chtějí změnit fotky' }],
        drafts: { count: 2, deposits: 1 },
        meetings: [{ id: 'm1', at: '2026-12-09T09:30:00Z', title: 'Web pro kadeřnictví', who: 'Jana', href: '/dashboard/schuzky', joinUrl: 'https://meet.google.com/abc' }],
        leadCalls: [{ id: 'l1', company: 'Kovarson', action: 'Zavolat', date: TODAY, time: '10:00', contactId: null, href: '/dashboard/calls' }],
      }),
    )
    expect(b.sections.map((s) => s.key)).toEqual(['meetings', 'calls', 'money', 'requests', 'cold'])
    expect(b.sections[0].lines[0].text).toBe('10:30 · Web pro kadeřnictví')
    expect(b.sections[2].lines[0].text).toBe('2 koncepty faktur čekají na schválení')
    expect(b.sections[2].lines[0].detail).toBe('Z toho 1 záloha z přijaté nabídky.')
    expect(b.sections[4].lines[0].detail).toBe('Denní cíl splněný.')
    expect(isBriefingEmpty(b)).toBe(false)
  })

  it('horká nabídka = otevřená za 48 h a bez výběru; bez reakce = 3. a 7. den', () => {
    const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString()
    expect(classifyOffer(offer({ lastOpenedAt: at(47), openCount: 2 }), NOW, TODAY)).toBe('hot')
    expect(classifyOffer(offer({ lastOpenedAt: at(49), openCount: 2 }), NOW, TODAY)).toBeNull()
    // Počítá se pražský den: 5. 12. ve 23:30 UTC je v Praze už 6. 12. 0:30, tedy 3. den.
    expect(classifyOffer(offer({ sentAt: '2026-12-05T23:30:00Z' }), NOW, TODAY)).toBe('quiet')
    // 5. 12. ve 22:30 UTC je v Praze ještě 5. 12. 23:30, tedy 4. den.
    expect(classifyOffer(offer({ sentAt: '2026-12-05T22:30:00Z' }), NOW, TODAY)).toBeNull()
    expect(classifyOffer(offer({ sentAt: '2026-12-02T08:00:00Z' }), NOW, TODAY)).toBe('quiet')
    expect(classifyOffer(offer({ sentAt: '2026-12-04T08:00:00Z' }), NOW, TODAY)).toBeNull()
    // Horká má přednost před „bez reakce".
    expect(classifyOffer(offer({ sentAt: '2026-12-06T08:00:00Z', lastOpenedAt: at(2), openCount: 1 }), NOW, TODAY)).toBe('hot')
  })

  it('horká nabídka jde do Komu volat, bez reakce do vlastní sekce; kontakt se nezdvojí', () => {
    const b = buildBriefing(
      input({
        offers: [
          offer({ id: 'hot', contactId: 'c1', lastOpenedAt: '2026-12-09T05:15:00Z', openCount: 3 }),
          offer({ id: 'quiet', company: 'Reality Dvořák', contactId: 'c2', sentAt: '2026-12-06T09:00:00Z' }),
        ],
        leadCalls: [
          { id: 'l1', company: 'Studny Novák', action: 'Poslat nabídku', date: TODAY, time: null, contactId: 'c1', href: '/dashboard/calls' },
          { id: 'l2', company: 'Tesařství Kos', action: null, date: '2026-12-07', time: '09:00', contactId: 'c3', href: '/dashboard/calls' },
        ],
      }),
    )
    const calls = b.sections.find((s) => s.key === 'calls')!
    expect(calls.lines.map((l) => [l.kind, l.text])).toEqual([
      ['hot_offer', 'Studny Novák'],
      ['lead_call', 'Tesařství Kos'],
    ])
    expect(calls.lines[0].detail).toBe('Klient otevřel nabídku dnes v 6:15 (už 3×), zatím nevybral. Zavolejte, dokud je čerstvá.')
    expect(calls.lines[1].detail).toBe('Ozvat se · zmeškané, mělo být po 7. 12.')
    const offers = b.sections.find((s) => s.key === 'offers')!
    expect(offers.lines[0].detail).toBe('Odeslaná před 3 dny, klient ji zatím neotevřel.')
  })

  it('letní čas a půlnoc v Praze: zmeškané podle pražského dne, ne UTC', () => {
    // Pondělí 30. 3. 2026, 0:30 v Praze (letní čas, UTC+2) = neděle 22:30 UTC.
    const now = new Date('2026-03-29T22:30:00Z')
    const b = buildBriefing({
      ...input(),
      today: '2026-03-30',
      now,
      coldCallbacks: [
        // Neděle 23:30 Praha = 21:30 UTC → zmeškané.
        { id: 'c1', company: 'Barber Pepa', at: '2026-03-29T21:30:00Z', href: '/x' },
        // Pondělí 0:15 Praha = neděle 22:15 UTC → dnes, ne zmeškané.
        { id: 'c2', company: 'Nehty Lucie', at: '2026-03-29T22:15:00Z', href: '/y' },
      ],
    })
    const calls = b.sections.find((s) => s.key === 'calls')!
    expect(calls.lines.map((l) => l.detail)).toEqual([
      'Cold calling · zmeškané, mělo být včera v 23:30',
      'Cold calling · zavolat znovu v 0:15',
    ])
  })

  it('víc řádků než se vejde = „a další N", počet zůstává celý', () => {
    const many = Array.from({ length: BRIEFING_MAX_LINES + 3 }, (_, i) => ({ id: `r${i}`, clientName: `Klient ${i}`, summary: null }))
    const s = buildBriefing(input({ requests: many })).sections[0]
    expect(s.lines).toHaveLength(BRIEFING_MAX_LINES)
    expect(s.more).toBe(3)
    expect(s.count).toBe(BRIEFING_MAX_LINES + 3)
  })

  it('předmět a počty pro Dnes', () => {
    const b = buildBriefing(
      input({
        meetings: [
          { id: 'm1', at: '2026-12-09T09:00:00Z', title: 'A', who: null, href: '/s', joinUrl: null },
          { id: 'm2', at: '2026-12-09T13:00:00Z', title: 'B', who: null, href: '/s', joinUrl: null },
        ],
        overdueInvoices: [{ id: 'i1', number: '2026004', clientName: 'Novák', dueOn: '2026-12-01', amount: 12500, currency: 'CZK' }],
        coldYesterday: { calls: 5, meetings: 0, goal: 30 },
      }),
    )
    expect(briefingSubject(b)).toBe('Dnes 9. 12.: 2 schůzky, 1 věc k penězům')
    expect(briefingCounts(b).map((c) => c.label)).toEqual(['2 schůzky', '1 věc k penězům'])
    expect(b.sections[1].lines[0].detail?.replace(/\s/g, ' ')).toBe('12 500 Kč · 8 dní po splatnosti')
  })

  it('Dnes neopakuje schůzky, Hovory, cold calling, faktury po splatnosti ani požadavky', () => {
    const b = buildBriefing(
      input({
        meetings: [{ id: 'm1', at: '2026-12-09T09:00:00Z', title: 'A', who: null, href: '/s', joinUrl: null }],
        coldCallbacks: [{ id: 'c1', company: 'Barber', at: '2026-12-09T08:00:00Z', href: '/x' }],
        leadCalls: [{ id: 'l1', company: 'Kovarson', action: null, date: TODAY, time: null, contactId: null, href: '/c' }],
        overdueInvoices: [{ id: 'i1', number: '1', clientName: null, dueOn: '2026-12-01', amount: 1, currency: 'CZK' }],
        dueToday: [{ id: 'i2', number: '2', clientName: null, dueOn: TODAY, amount: 1, currency: 'CZK' }],
        drafts: { count: 1, deposits: 0 },
        requests: [{ id: 'r1', clientName: 'X', summary: null }],
        offers: [offer({ lastOpenedAt: '2026-12-09T05:00:00Z', openCount: 1 })],
      }),
    )
    expect(todayExtras(b).map((l) => l.kind)).toEqual(['hot_offer', 'draft', 'due_invoice'])
  })
})

describe('ranní přehled — e-mail', () => {
  const b = buildBriefing(
    input({
      meetings: [{ id: 'm1', at: '2026-12-09T09:00:00Z', title: 'Web <b>pro</b> salon', who: 'Jana', href: '/dashboard/schuzky', joinUrl: 'https://meet.google.com/abc-defg-hij' }],
      requests: [{ id: 'r1', clientName: 'Pekárna & syn', summary: null }],
    }),
  )

  it('odkazy jsou absolutní, texty escapované, Meet jen přes https', () => {
    const m = briefingEmail(b, 'https://www.zakaziq.cz')
    expect(m.subject).toBe('Dnes 9. 12.: 1 schůzka, 1 požadavek klienta')
    expect(m.html).toContain('href="https://www.zakaziq.cz/dashboard/schuzky"')
    expect(m.html).toContain('href="https://meet.google.com/abc-defg-hij"')
    expect(m.html).toContain('Web &lt;b&gt;pro&lt;/b&gt; salon')
    expect(m.html).toContain('Pekárna &amp; syn')
    expect(m.html).not.toContain('<b>pro</b>')
    expect(m.text).toContain('• 10:00 · Web <b>pro</b> salon – Jana\n  https://www.zakaziq.cz/dashboard/schuzky')
  })

  it('odkaz na Meet s cizím schématem se vynechá', () => {
    const bad = buildBriefing(input({ meetings: [{ id: 'm', at: '2026-12-09T09:00:00Z', title: 'X', who: null, href: '/s', joinUrl: 'javascript:alert(1)' }] }))
    expect(briefingEmail(bad, 'https://www.zakaziq.cz').html).not.toContain('javascript:')
  })
})

/* ------------------------------------------------------------------ */
/* Databáze                                                            */
/* ------------------------------------------------------------------ */

const SCHEMA = `
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL, company text, email text, phone text, source text, ico text, dic text,
  merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL,
  last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO admin_settings (id) VALUES (true);
CREATE TABLE client_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL, contact_name text, phone text, email text,
  lead_status text NOT NULL DEFAULT 'new',
  next_action text, next_action_type text, next_action_date date, next_action_time time,
  notes text, estimated_value numeric,
  reminder_day_before_sent boolean DEFAULT false, reminder_2h_before_sent boolean DEFAULT false,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  updated_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text, client_phone text,
  service_type text, description text, notes text, status text NOT NULL DEFAULT 'new', source text, lead_origin text,
  price numeric, deposit_amount numeric, deposit_paid boolean NOT NULL DEFAULT false, paid boolean NOT NULL DEFAULT false,
  progress integer NOT NULL DEFAULT 0, project_type text NOT NULL DEFAULT 'client',
  public_token uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz DEFAULT now(), lead_confirmed boolean NOT NULL DEFAULT false,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  lead_pending boolean GENERATED ALWAYS AS (source IS NOT NULL AND source <> 'manual' AND NOT lead_confirmed) STORED
);
CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL, description text,
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  event_type text NOT NULL DEFAULT 'manual' CHECK (event_type IN ('manual', 'block')),
  lead_origin text, project_id uuid,
  lead_id uuid REFERENCES client_leads(id) ON DELETE SET NULL,
  consultation_slot_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE voice_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid, title text, started_at timestamptz NOT NULL, ended_at timestamptz,
  status text NOT NULL DEFAULT 'done', contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  summary jsonb, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE client_leads ADD COLUMN calendar_event_id uuid REFERENCES calendar_events(id) ON DELETE SET NULL;
CREATE TABLE finance_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, amount numeric NOT NULL, type text NOT NULL,
  category text NOT NULL, note text, date date NOT NULL DEFAULT current_date, declared boolean NOT NULL DEFAULT false,
  source_project_id uuid, created_at timestamptz DEFAULT now()
);
CREATE TABLE project_web_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
);
CREATE TABLE project_web_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  key_id uuid, kind text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE client_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  raw_text text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'new', ai_summary text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consultation_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  scheduled_at timestamptz NOT NULL, channel text NOT NULL DEFAULT 'phone', client_wish text NOT NULL DEFAULT ''
);
`

const MIGRATIONS = [
  '114_hovory_od_asistenta.sql',
  '115_schuzky_google_meet.sql',
  '128_schuzky_pripominky.sql',
  '157_ucast_na_schuzce.sql',
  '158_fronta_odkladu.sql',
  '159_zruseni_schuzky.sql',
  '162_schuzky_hoste.sql',
  '053_invoices.sql',
  '107_fakturace_vystavovani.sql',
  '117_faktury_koncepty.sql',
  '132_faktura_druh.sql',
  '136_navrhovac_rozbor.sql',
  '137_navrhovac_fronta.sql',
  '142_navrhovac_nabidky.sql',
  '174_nabidka_zakazka.sql',
  '148_provoz_hlidani.sql',
  '165_cold_calling.sql',
  '171_cold_denni_cil.sql',
  '173_cold_rucni_upravy.sql',
  // Smlouvy (R-205): povinnosti v sekci „Ze smluv“.
  '190_smlouvy.sql',
]

let rounds = 0

describe('ranní přehled nad databází (migrace 176)', () => {
  const realNow = Date.now

  beforeAll(async () => {
    db = new PGlite()
    await db.exec(SCHEMA)
    for (const name of MIGRATIONS) {
      if (name === '053_invoices.sql') {
        await db.exec(read(name))
        await db.exec('ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS source_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL;')
        continue
      }
      await db.exec(read(name))
    }
    // Idempotence: 176 dvakrát po sobě.
    await db.exec(read('176_ranni_prehled.sql'))
    await db.exec(read('176_ranni_prehled.sql'))

    const inner = pgliteAdminDriver(db)
    const counting: AdminDriver = {
      async transaction(queries) {
        rounds++
        return inner.transaction(queries)
      },
    }
    setAdminDbForTests(counting)
  })

  afterAll(async () => {
    setAdminDbForTests(null)
    Date.now = realNow
    await db?.close()
  })

  beforeEach(() => {
    rounds = 0
    mail.mockClear()
    process.env.ADMIN_EMAIL = 'kr@example.cz'
  })

  it('migrace 176 přidá sloupec briefing a nastavení platí výchozí „zapnuto"', async () => {
    const cols = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'admin_settings' AND column_name = 'briefing'`,
    )
    expect(cols.rows).toHaveLength(1)
    expect(await loadBriefingSettings()).toEqual({ morning: true, prep: true })
    expect(await saveBriefingSettings({ morning: false, prep: true })).toEqual({ ok: true })
    expect(await loadBriefingSettings()).toEqual({ morning: false, prep: true })
    expect(await saveBriefingSettings({ morning: true, prep: true })).toEqual({ ok: true })
  })

  it('prázdná databáze: přehled je prázdný a stojí jeden požadavek', async () => {
    const now = new Date()
    const b = await loadBriefing(now)
    expect(rounds).toBe(1)
    expect(isBriefingEmpty(b)).toBe(true)
  })

  it('skládá sekce ze skutečných tabulek', async () => {
    const now = new Date()
    const nowIso = now.toISOString()
    const { rows: [contact] } = await db.query<{ id: string }>(`INSERT INTO contacts (display_name, company) VALUES ('Jana Nováková', 'Studny Novák') RETURNING id::text`)
    const { rows: [project] } = await db.query<{ id: string }>(`INSERT INTO projects (client_name) VALUES ('Pekárna U Mostu') RETURNING id::text`)

    // Hovory: dnes (Praha) a jeden už vyřízený.
    await db.query(
      `INSERT INTO client_leads (company_name, next_action, next_action_date, lead_status) VALUES
         ('Kovarson', 'Zavolat kvůli nabídce', (now() AT TIME ZONE 'Europe/Prague')::date, 'warm'),
         ('Hotovo s.r.o.', 'Nic', (now() AT TIME ZONE 'Europe/Prague')::date, 'converted')`,
    )
    // Nabídka otevřená před hodinou, bez výběru → horká.
    await db.query(
      `INSERT INTO offer_proposals (contact_id, status, company, kind, sent_at, opened_at, last_opened_at, open_count, inputs, value, variants)
       VALUES ($1, 'sent', 'Studny Novák', 'web', now() - interval '2 days', now() - interval '1 hour', now() - interval '1 hour', 2, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb)`,
      [contact.id],
    )
    // Faktury: po splatnosti, splatná dnes, zaplacená (nesmí se ukázat).
    await db.query(
      `INSERT INTO invoices (invoice_number, client_name, amount, currency, due_on, paid_on, issued_on) VALUES
         ('2026010', 'Novák', 12500, 'CZK', (now() AT TIME ZONE 'Europe/Prague')::date - 5, NULL, current_date - 20),
         ('2026011', 'Dvořák', 8000, 'CZK', (now() AT TIME ZONE 'Europe/Prague')::date, NULL, current_date - 14),
         ('2026012', 'Kos', 1000, 'CZK', (now() AT TIME ZONE 'Europe/Prague')::date - 9, (now() AT TIME ZONE 'Europe/Prague')::date, current_date - 30)`,
    )
    await db.query(`INSERT INTO client_requests (project_id, raw_text, ai_summary) VALUES ($1, 'x', 'Chtějí nové fotky')`, [project.id])
    // Cold calling: Zavolat znovu před hodinou (dnes nebo zmeškané).
    await db.exec(
      `INSERT INTO cold_lists (name) VALUES ('Seznam A');
       INSERT INTO cold_leads (list_id, company, phone, status, next_call_at)
       SELECT id, 'Barber Pepa', '+420777111222', 'callback', now() - interval '1 hour' FROM cold_lists LIMIT 1;`,
    )

    const b = await loadBriefing(now)
    expect(rounds).toBe(1)
    const keys = b.sections.map((s) => s.key)
    expect(keys).toEqual(['calls', 'money', 'requests'])
    const calls = b.sections[0].lines.map((l) => [l.kind, l.text])
    expect(calls).toEqual([
      ['hot_offer', 'Studny Novák'],
      ['lead_call', 'Kovarson'],
      ['cold_call', 'Barber Pepa'],
    ])
    expect(b.sections[1].lines.map((l) => l.text)).toEqual(['Faktura 2026010 · Novák', 'Faktura 2026011 · Dvořák'])
    expect(b.sections[1].lines[0].detail?.replace(/\s/g, ' ')).toBe('12 500 Kč · 5 dní po splatnosti')
    expect(b.sections[1].lines[1].detail?.replace(/\s/g, ' ')).toBe('8 000 Kč · splatná dnes')
    expect(b.sections[2].lines[0]).toMatchObject({ text: 'Pekárna U Mostu', detail: 'Chtějí nové fotky' })
    expect(nowIso).toBeTruthy()
  })

  it('odešle nejvýš jednou za den; vypnutý nebo před sedmou neodešle nic', async () => {
    const now = new Date()
    const prague = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', hourCycle: 'h23' }).format(now))
    // Před 7:00 Praha (5:30 UTC v zimě = 6:30 Praha) nic.
    expect(await sendMorningBriefing(async () => true, new Date('2026-12-09T05:30:00Z'))).toEqual({ sent: false, reason: 'too_early' })

    await saveBriefingSettings({ morning: false, prep: true })
    const at8 = new Date('2026-12-09T07:00:00Z')
    expect(await sendMorningBriefing(async () => true, at8)).toEqual({ sent: false, reason: 'disabled' })
    await saveBriefingSettings({ morning: true, prep: true })

    // Data jsou z předchozího testu, přehled tedy není prázdný. Čas „teď" musí být
    // po sedmé, jinak by test v noci skončil na too_early.
    const when = prague >= 7 ? now : at8
    const sender = vi.fn(async (_m: { to: string; subject: string; html: string; text: string }) => true)
    const first = await sendMorningBriefing(sender, when)
    if (prague >= 7) {
      expect(first).toMatchObject({ sent: true })
      expect(sender).toHaveBeenCalledTimes(1)
      expect(sender.mock.calls[0][0].to).toBe('kr@example.cz')
      expect(sender.mock.calls[0][0].subject).toMatch(/^Dnes \d+\. \d+\.: /)
    }
    const second = await sendMorningBriefing(sender, when)
    expect(second).toEqual({ sent: false, reason: 'already_sent' })
    expect(sender).toHaveBeenCalledTimes(prague >= 7 ? 1 : first.sent ? 1 : 0)
  })

  it('nepovedené odeslání zábor uvolní, další běh to zkusí znovu', async () => {
    await db.query(`DELETE FROM cron_runs WHERE name = 'morning-brief'`)
    const at8 = new Date(Date.now())
    const prague = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', hourCycle: 'h23' }).format(at8))
    if (prague < 7) return
    expect(await sendMorningBriefing(async () => false, at8)).toEqual({ sent: false, reason: 'send_failed' })
    const ok = vi.fn(async () => true)
    expect(await sendMorningBriefing(ok, at8)).toMatchObject({ sent: true })
    expect(ok).toHaveBeenCalledTimes(1)
  })

  it('posílá přes Resend z adresy upozornění (podvržený)', async () => {
    const { sendBriefingEmail } = await import('@/lib/email')
    expect(await sendBriefingEmail({ to: 'kr@example.cz', subject: 'S', html: '<p>x</p>', text: 'x' })).toBe(true)
    expect(mail).toHaveBeenCalledWith(expect.objectContaining({ to: 'kr@example.cz', from: 'ZakazIQ <info@vizeon.cz>' }))
  })
})

describe('route /api/cron/ranni-prehled', () => {
  it('bez klíče vrátí 401 a nic neodešle', async () => {
    mail.mockClear()
    process.env.MORNING_BRIEF_SECRET = 'tajny-klic-pro-test-1234567890'
    process.env.CRON_SECRET = 'jiny-klic-pro-test-1234567890'
    const { GET, POST } = await import('@/app/api/cron/ranni-prehled/route')
    const { NextRequest } = await import('next/server')
    const res = await GET(new NextRequest('https://www.zakaziq.cz/api/cron/ranni-prehled'))
    expect(res.status).toBe(401)
    const bad = await POST(
      new NextRequest('https://www.zakaziq.cz/api/cron/ranni-prehled', { method: 'POST', headers: { authorization: 'Bearer spatny' } }),
    )
    expect(bad.status).toBe(401)
    expect(mail).not.toHaveBeenCalled()
  })
})
