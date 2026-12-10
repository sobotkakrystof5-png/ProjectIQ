import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Podklady ke schůzce (R-191, RP02): pravidla „Na co se zeptat", e-mail
 * a načtení nad Postgresem (PGlite) se skutečnými migracemi, odeslání hodinu
 * předem nejvýš jednou k danému začátku. Nic se neposílá ven.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, 'migrations', file), 'utf8')

let db: PGlite

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, adminActorEmail: async () => 'admin@example.cz' }))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))

import { setAdminDbForTests, type AdminDriver } from '@/lib/admin/db'
import { saveBriefingSettings } from '@/lib/admin/briefing/load'
import { loadMeetingPrep } from '@/lib/admin/meetings/prep'
import { sendDuePrepEmails } from '@/lib/admin/meetings/prep-send'
import { prepEmail } from '@/lib/admin/meetings/prep-email'
import { moneyTotals, prepQuestions, PREP_MAX_QUESTIONS, type MeetingPrep } from '@/lib/admin/meetings/prep-model'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/* ------------------------------------------------------------------ */
/* Model bez databáze                                                  */
/* ------------------------------------------------------------------ */

const NOW = new Date('2026-12-10T09:00:00Z')

function base(over: Partial<MeetingPrep> = {}): MeetingPrep {
  return {
    meeting: { id: 'e1', title: 'Web pro Studny', startsAt: '2026-12-10T13:00:00Z', endsAt: '2026-12-10T14:00:00Z', meetUrl: 'https://meet.google.com/abc-defg-hij', note: null },
    contact: { id: 'c1', name: 'Jana Nováková', company: 'Studny Novák', email: 'jana@example.cz', phone: '+420777123456', ico: null, source: null },
    history: [],
    research: null,
    offers: [],
    projects: [],
    invoices: [],
    requests: [],
    pastMeetings: [],
    budget: null,
    website: null,
    ...over,
  }
}

const doneResearch = (over: Partial<NonNullable<MeetingPrep['research']>> = {}): NonNullable<MeetingPrep['research']> => ({
  status: 'done',
  createdAt: '2026-12-01T10:00:00Z',
  summary: 'Studnařská firma z Berouna.',
  webState: 'outdated',
  webUrl: 'https://studny.example.cz',
  askClient: [],
  typicalJob: { min: 40000, max: 90000 },
  ...over,
})

describe('Na co se zeptat (D-RP6)', () => {
  it('kontakt bez historie: rozbor, rozpočet a web', () => {
    const q = prepQuestions(base(), NOW).map((x) => x.text)
    expect(q).toEqual([
      'Rozbor firmy chybí. Čím se firma živí, kdo jsou její zákazníci a odkud dnes přicházejí?',
      'S jakým rozpočtem počítá?',
      'Má dnes web? Když ne, kde ho zákazníci hledají?',
    ])
  })

  it('bez kontaktu nic', () => {
    expect(prepQuestions(base({ contact: null }), NOW)).toEqual([])
  })

  it('všechno známé a zaplacené: žádná otázka', () => {
    const prep = base({ research: doneResearch(), budget: 60000 })
    expect(prepQuestions(prep, NOW)).toEqual([])
  })

  it('rozbor říká, že web nemá: zeptat se i se známou adresou z cold callingu', () => {
    const prep = base({ research: doneResearch({ webState: 'none', webUrl: null }), budget: 60000, website: 'https://stary.example.cz' })
    expect(prepQuestions(prep, NOW).map((x) => x.text)).toEqual(['Má dnes web? Když ne, kde ho zákazníci hledají?'])
  })

  it('nabídka neotevřená, nabídka otevřená bez výběru a faktura po splatnosti', () => {
    const prep = base({
      research: doneResearch(),
      offers: [
        { id: 'o1', company: 'Studny', status: 'sent', sentAt: '2026-12-07T10:00:00Z', openCount: 0, lastOpenedAt: null, chosenVariant: null, variants: [] },
        { id: 'o2', company: 'Studny', status: 'sent', sentAt: '2026-12-03T10:00:00Z', openCount: 3, lastOpenedAt: '2026-12-09T18:00:00Z', chosenVariant: null, variants: [] },
        { id: 'o3', company: 'Studny', status: 'accepted', sentAt: '2026-11-03T10:00:00Z', openCount: 1, lastOpenedAt: null, chosenVariant: 'plus', variants: [] },
      ],
      invoices: [
        { id: 'i1', number: '2026004', amount: 12500, currency: 'CZK', dueOn: '2026-12-03', paidOn: null, cancelled: false, sentAt: null, delivery: null },
        { id: 'i2', number: '2026005', amount: 5000, currency: 'CZK', dueOn: '2026-12-01', paidOn: '2026-12-02', cancelled: false, sentAt: null, delivery: null },
        { id: 'i3', number: '2026006', amount: 5000, currency: 'CZK', dueOn: '2026-12-01', paidOn: null, cancelled: true, sentAt: null, delivery: null },
      ],
    })
    const q = prepQuestions(prep, NOW).map((x) => x.text.replace(/\s/g, ' '))
    expect(q).toEqual([
      'Faktura 2026004 je 7 dní po splatnosti (12 500 Kč). Kdy přijde platba?',
      'Nabídku z 7. 12. zatím neotevřel. Dorazila mu?',
      'Nabídku z 3. 12. otevřel 3×, variantu zatím nevybral. Která mu dává smysl a co brání rozhodnutí?',
    ])
  })

  it('otevřené body z minulé schůzky a z rozboru, bez dvojic a nejvýš osm', () => {
    const prep = base({
      research: doneResearch({ askClient: ['Kolik zakázek měsíčně zvládnete?', 'Kdo dnes spravuje web?', 'Máte fotky?', 'Čtvrtá'] }),
      budget: 1,
      pastMeetings: [
        { id: 'p1', title: 'Úvod', at: '2026-12-01T10:00:00Z', summary: 'Probrali jsme web.', openQuestions: ['Kdo dnes spravuje web?', 'Termín spuštění?', 'Třetí'] },
      ],
    })
    const q = prepQuestions(prep, NOW)
    expect(q.map((x) => [x.source, x.text])).toEqual([
      ['meeting', 'Kdo dnes spravuje web?'],
      ['meeting', 'Termín spuštění?'],
      ['research', 'Kolik zakázek měsíčně zvládnete?'],
      ['research', 'Máte fotky?'],
    ])
    const many = base({ research: doneResearch({ askClient: ['a', 'b', 'c'] }), invoices: Array.from({ length: 9 }, (_, i) => ({
      id: `i${i}`, number: `X${i}`, amount: 1, currency: 'CZK', dueOn: '2026-12-01', paidOn: null, cancelled: false, sentAt: null, delivery: null,
    })) })
    expect(prepQuestions(many, NOW)).toHaveLength(PREP_MAX_QUESTIONS)
  })

  it('peníze po měnách se nesčítají a zrušená se nepočítá', () => {
    const inv = (over: Partial<MeetingPrep['invoices'][number]>) => ({
      id: 'x', number: '1', amount: 100, currency: 'CZK', dueOn: null, paidOn: null, cancelled: false, sentAt: null, delivery: null, ...over,
    })
    const t = moneyTotals([inv({ amount: 1000, paidOn: '2026-12-01' }), inv({ amount: 200, currency: 'EUR' }), inv({ amount: 500 }), inv({ amount: 999, cancelled: true })], '2026-12-10')
    expect(t.paid.map((s) => s.replace(/\s/g, ' '))).toEqual(['1 000 Kč'])
    expect(t.unpaid.map((s) => s.replace(/\s/g, ' ')).sort()).toEqual(['200 €', '500 Kč'])
  })
})

describe('e-mail s podklady', () => {
  it('jen čas, jméno a odkaz; bez telefonu a e-mailu klienta; cizí text escapovaný', () => {
    const prep = base({ meeting: { ...base().meeting, title: 'Web <b>pro</b> Studny' } })
    const m = prepEmail(prep, 3, NOW, 'https://www.zakaziq.cz')
    expect(m.subject).toBe('V 14:00: Web <b>pro</b> Studny')
    expect(m.html).toContain('https://www.zakaziq.cz/dashboard/schuzky/e1/podklady')
    expect(m.html).toContain('Web &lt;b&gt;pro&lt;/b&gt; Studny')
    expect(m.html).not.toContain('<b>pro</b>')
    expect(m.html).toContain('https://meet.google.com/abc-defg-hij')
    expect(m.text).toContain('3 body na co se zeptat')
    for (const secret of ['+420777123456', 'jana@example.cz']) {
      expect(m.html).not.toContain(secret)
      expect(m.text).not.toContain(secret)
    }
  })

  it('schůzka po půlnoci, podklady večer předtím: „Zítra"', () => {
    const prep = base({ meeting: { ...base().meeting, startsAt: '2026-12-10T23:30:00Z', endsAt: '2026-12-11T00:30:00Z' } })
    const m = prepEmail(prep, 0, new Date('2026-12-10T22:45:00Z'), 'https://www.zakaziq.cz')
    expect(m.text).toContain('Zítra 0:30–1:30')
  })

  it('odkaz na Meet jen https', () => {
    const prep = base({ meeting: { ...base().meeting, meetUrl: 'javascript:alert(1)' } })
    const m = prepEmail(prep, 0, NOW, 'https://www.zakaziq.cz')
    expect(m.html).not.toContain('javascript:')
    expect(m.html).not.toContain('Připojit se')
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
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, project_url text,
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
CREATE TABLE lead_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL REFERENCES client_leads(id) ON DELETE CASCADE,
  content text NOT NULL, created_at timestamptz DEFAULT now()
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
  '135_doruceni_emailu.sql',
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
  '170_faktura_doruceni.sql',
  '176_ranni_prehled.sql',
]

let rounds = 0
const mailer = vi.fn(async (_m: { to: string; subject: string; html: string; text: string }): Promise<boolean> => true)

async function insertContact(name: string, extra: { merged_into?: string } = {}): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO contacts (display_name, company, merged_into) VALUES ($1, $1, $2) RETURNING id::text`,
    [name, extra.merged_into ?? null],
  )
  return rows[0].id
}

async function insertMeeting(startsAt: Date, contactId: string | null, title = 'Schůzka'): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO calendar_events (title, starts_at, ends_at, meet_url, contact_id)
     VALUES ($1, $2, $3, 'https://meet.google.com/abc-defg-hij', $4) RETURNING id::text`,
    [title, startsAt.toISOString(), new Date(startsAt.getTime() + 3600_000).toISOString(), contactId],
  )
  return rows[0].id
}

describe('podklady nad databází (migrace 177)', () => {
  beforeAll(async () => {
    db = new PGlite()
    await db.exec(SCHEMA)
    for (const name of MIGRATIONS) {
      await db.exec(read(name))
      if (name === '053_invoices.sql') {
        await db.exec('ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS source_invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL;')
      }
    }
    // Idempotence: 177 dvakrát po sobě.
    await db.exec(read('177_podklady_schuzka.sql'))
    await db.exec(read('177_podklady_schuzka.sql'))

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
    await db?.close()
  })

  beforeEach(async () => {
    rounds = 0
    mailer.mockClear()
    mailer.mockImplementation(async () => true)
    process.env.ADMIN_EMAIL = 'kr@example.cz'
    await db.exec('DELETE FROM calendar_events')
    await saveBriefingSettings({ morning: true, prep: true })
  })

  it('migrace 177 přidá sloupce zaboru', async () => {
    const { rows } = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'calendar_events' AND column_name LIKE 'prep_%' ORDER BY 1`,
    )
    expect(rows.map((r) => r.column_name)).toEqual(['prep_sent_at', 'prep_sent_for'])
  })

  it('neexistující schůzka: null; schůzka bez kontaktu: bez podkladů', async () => {
    expect(await loadMeetingPrep('00000000-0000-0000-0000-000000000000')).toBeNull()
    const id = await insertMeeting(new Date(Date.now() + 3600_000), null)
    const prep = await loadMeetingPrep(id)
    expect(prep?.contact).toBeNull()
    expect(prep?.history).toEqual([])
  })

  it('kontakt bez historie: prázdné části a jedno kolo do databáze', async () => {
    const c = await insertContact('Prázdný Kontakt')
    const id = await insertMeeting(new Date(Date.now() + 3600_000), c)
    rounds = 0
    const prep = await loadMeetingPrep(id)
    expect(rounds).toBe(1)
    expect(prep?.contact?.name).toBe('Prázdný Kontakt')
    expect(prep).toMatchObject({ history: [], offers: [], projects: [], invoices: [], requests: [], pastMeetings: [], research: null, budget: null, website: null })
    expect(prepQuestions(prep!, new Date())).toHaveLength(3)
  })

  it('cold hovory, Hovory s poznámkou a sloučený kontakt', async () => {
    const root = await insertContact('Kovarson')
    const child = await insertContact('Kovarson s.r.o.', { merged_into: root })
    const { rows: [lead] } = await db.query<{ id: string }>(
      `INSERT INTO client_leads (company_name, next_action, estimated_value, contact_id) VALUES ('Kovarson', 'Zavolat', 45000, $1) RETURNING id::text`,
      [child],
    )
    await db.query(`INSERT INTO lead_notes (lead_id, content, created_at) VALUES ($1, 'Chce e-shop', now() - interval '1 day')`, [lead.id])
    const { rows: [firm] } = await db.query<{ id: string }>(
      `INSERT INTO cold_leads (company, phone, website, contact_id) VALUES ('Kovarson', '+420777000111', 'https://kovarson.example.cz', $1) RETURNING id::text`,
      [root],
    )
    await db.query(
      `INSERT INTO cold_calls (lead_id, outcome, note, called_at) VALUES ($1, 'no_answer', NULL, now() - interval '5 days'), ($1, 'warm', 'Zájem o web', now() - interval '3 days')`,
      [firm.id],
    )
    const id = await insertMeeting(new Date(Date.now() + 3600_000), child)
    const prep = (await loadMeetingPrep(id))!
    expect(prep.contact?.id).toBe(root)
    expect(prep.budget).toBe(45000)
    expect(prep.website).toBe('https://kovarson.example.cz')
    const texts = prep.history.map((h) => h.text)
    expect(texts).toContain('Chce e-shop')
    expect(texts).toContain('Cold calling: Warm call · Zájem o web')
    expect(texts).toContain('Cold calling: Nezvedl')
    expect(prep.history.map((h) => h.at)).toEqual([...prep.history.map((h) => h.at)].sort().reverse())
    expect(prepQuestions(prep, new Date()).map((q) => q.text)).toEqual([
      'Rozbor firmy chybí. Čím se firma živí, kdo jsou její zákazníci a odkud dnes přicházejí?',
    ])
  })

  it('nabídka, zakázka, faktura po splatnosti s doručením a minulá schůzka se shrnutím', async () => {
    const c = await insertContact('Studny Novák')
    const { rows: [p] } = await db.query<{ id: string }>(
      `INSERT INTO projects (client_name, service_type, price, contact_id) VALUES ('Studny Novák', 'Web', 50000, $1) RETURNING id::text`,
      [c],
    )
    // Nabídka až po zakázce: založení zakázky kontaktu přepne jeho odeslané nabídky na Přijatá (trigger z migrace 174).
    await db.query(
      `INSERT INTO offer_proposals (contact_id, status, company, kind, sent_at, open_count, inputs, value, variants, sent_variants)
       VALUES ($1, 'sent', 'Studny Novák', 'web', now() - interval '3 days', 0, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb,
               '[{"key":"zaklad","name":"Základ","price":30000},{"key":"plus","price":60000}]'::jsonb)`,
      [c],
    )
    await db.query(
      `INSERT INTO invoices (invoice_number, client_name, amount, currency, due_on, issued_on, project_id, sent_at, sent_provider_id)
       VALUES ('2026020', 'Studny', 15000, 'CZK', (now() AT TIME ZONE 'Europe/Prague')::date - 4, current_date - 18, $1, now() - interval '18 days', 'res-1')`,
      [p.id],
    )
    await db.query(`INSERT INTO email_deliveries (provider_id, status, event_at) VALUES ('res-1', 'delivered', now())`)
    await db.query(`INSERT INTO client_requests (project_id, ai_summary) VALUES ($1, 'Vyměnit fotky')`, [p.id])
    const past = await insertMeeting(new Date(Date.now() - 7 * 86400_000), c, 'Úvodní schůzka')
    await db.query(
      `INSERT INTO voice_meetings (title, started_at, contact_id, calendar_event_id, summary) VALUES ('Nahrávka', now() - interval '7 days', $1, $2, $3::jsonb)`,
      [c, past, JSON.stringify({ title: 'Úvod', summary: 'Probrali jsme studny a web.', agreements: [], mySteps: [], clientSteps: [], openQuestions: ['Kdy chce web spustit?'], internalNotes: [] })],
    )
    const id = await insertMeeting(new Date(Date.now() + 3600_000), c, 'Druhá schůzka')
    const prep = (await loadMeetingPrep(id))!
    expect(prep.offers).toHaveLength(1)
    expect(prep.offers[0].variants).toEqual([{ name: 'Základ', price: 30000 }, { name: 'Plus', price: 60000 }])
    expect(prep.projects[0]).toMatchObject({ name: 'Studny Novák · Web', price: 50000 })
    expect(prep.invoices[0]).toMatchObject({ number: '2026020', delivery: 'delivered', paidOn: null })
    expect(prep.requests.map((r) => r.summary)).toEqual(['Vyměnit fotky'])
    expect(prep.pastMeetings[0]).toMatchObject({ id: past, title: 'Úvodní schůzka', summary: 'Probrali jsme studny a web.' })
    const q = prepQuestions(prep, new Date()).map((x) => x.text)
    expect(q[0]).toMatch(/^Faktura 2026020 je 4 dny po splatnosti/)
    expect(q).toContain('Kdy chce web spustit?')
    expect(q.some((t) => t.includes('zatím neotevřel'))).toBe(true)
    expect(q).not.toContain('S jakým rozpočtem počítá?')
  })

  it('e-mail hodinu předem jen jednou, posunutá schůzka znovu, zrušená ani vzdálená nic', async () => {
    const now = new Date()
    const c = await insertContact('Odeslání')
    const soon = await insertMeeting(new Date(now.getTime() + 45 * 60_000), c, 'Za 45 minut')
    const later = await insertMeeting(new Date(now.getTime() + 2 * 3600_000), c, 'Za dvě hodiny')
    await insertMeeting(new Date(now.getTime() + 30 * 60_000), null, 'Bez kontaktu')
    const gone = await insertMeeting(new Date(now.getTime() + 20 * 60_000), c, 'Zrušená')
    await db.query(`DELETE FROM calendar_events WHERE id = $1`, [gone])

    expect(await sendDuePrepEmails(mailer, now)).toEqual({ sent: 1, failed: 0 })
    expect(mailer).toHaveBeenCalledTimes(1)
    expect(mailer.mock.calls[0][0].to).toBe('kr@example.cz')
    expect(mailer.mock.calls[0][0].subject).toContain('Za 45 minut')
    expect(mailer.mock.calls[0][0].html).toContain(`/dashboard/schuzky/${soon}/podklady`)

    // Druhý běh za minutu: nic.
    expect(await sendDuePrepEmails(mailer, new Date(now.getTime() + 60_000))).toEqual({ sent: 0, failed: 0 })

    // Posun o 10 minut: podklady k novému času.
    await db.query(`UPDATE calendar_events SET starts_at = starts_at + interval '10 minutes', ends_at = ends_at + interval '10 minutes' WHERE id = $1`, [soon])
    expect(await sendDuePrepEmails(mailer, new Date(now.getTime() + 2 * 60_000))).toEqual({ sent: 1, failed: 0 })

    // Schůzka za dvě hodiny přijde na řadu až v okně hodiny.
    expect(await sendDuePrepEmails(mailer, new Date(now.getTime() + 61 * 60_000))).toEqual({ sent: 1, failed: 0 })
    expect(mailer.mock.calls.at(-1)?.[0].html).toContain(`/dashboard/schuzky/${later}/podklady`)
    expect(mailer).toHaveBeenCalledTimes(3)
  })

  it('vypnuto v Profilu: nic; bez ADMIN_EMAIL: nic', async () => {
    const c = await insertContact('Vypnuto')
    await insertMeeting(new Date(Date.now() + 30 * 60_000), c)
    await saveBriefingSettings({ morning: true, prep: false })
    expect(await sendDuePrepEmails(mailer)).toEqual({ sent: 0, failed: 0, reason: 'disabled' })
    await saveBriefingSettings({ morning: true, prep: true })
    delete process.env.ADMIN_EMAIL
    expect(await sendDuePrepEmails(mailer)).toEqual({ sent: 0, failed: 0, reason: 'no_recipient' })
    expect(mailer).not.toHaveBeenCalled()
  })

  it('selhání odeslání uvolní zábor a další minuta to zkusí znovu', async () => {
    const c = await insertContact('Selhání')
    await insertMeeting(new Date(Date.now() + 30 * 60_000), c)
    mailer.mockImplementationOnce(async () => false)
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await sendDuePrepEmails(mailer)).toEqual({ sent: 0, failed: 1 })
    err.mockRestore()
    expect(await sendDuePrepEmails(mailer)).toEqual({ sent: 1, failed: 0 })
    expect(await sendDuePrepEmails(mailer)).toEqual({ sent: 0, failed: 0 })
  })
})
