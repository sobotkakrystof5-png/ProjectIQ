import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Upomínka k faktuře po splatnosti (R-223): text podle stavu, panel v detailu
 * a odeslání proti Postgresu (PGlite) se skutečnými migracemi 180 a 216.
 * Nic neodchází ven: e-mail, PDF, zvonek i zápis adresy jsou podvržené.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

const notifications = vi.fn(async (_n: { type: string; title: string; body?: string; link?: string }) => {})
const remember = vi.fn(async (_id: string, _to: string) => {})
vi.mock('@/lib/notifications', () => ({ createNotification: (n: never) => notifications(n) }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/invoice-pdf/render', () => ({ renderInvoicePdf: async () => Buffer.from('pdf-vystavene') }))
vi.mock('@/lib/email', () => ({ sendInvoiceEmail: async () => ({ ok: true, id: 'nepouzito' }) }))
vi.mock('@/lib/admin/invoice-send', () => ({ rememberRecipient: (id: string, to: string) => remember(id, to) }))
vi.mock('@/lib/admin/invoice-issue', () => ({
  loadIssuedInvoiceForPdf: async () => ({
    invoice: {
      number: '2026008', amount: 10000, currency: 'CZK', dueOn: '2026-12-29',
      counterparty: { name: 'Jan Novák' }, issuer: { name: 'Kryštof Sobotka' },
    },
    filename: 'faktura-2026008.pdf',
  }),
  loadIssuerProfile: async () => ({ profile: { name: 'Kryštof Sobotka' }, configured: true }),
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { handleAdminResendEvent } from '@/lib/admin/email-deliveries'
import { buildOverdueEmail, czDays, overdueLevel, reminderKindLabel } from '@/lib/admin/invoice-reminders/overdue'
import { loadOverduePanel, resetOverdueReadyForTests, sendOverdueReminder } from '@/lib/admin/invoice-reminders/overdue-store'
import { sendDueInvoiceReminders } from '@/lib/admin/invoice-reminders/send'
import { loadRemindersOverview } from '@/lib/admin/invoice-reminders/store'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const TODAY = '2027-01-01'
const NOW = new Date('2027-01-01T19:34:00Z')

const email = {
  level: 1, number: '2026008', amount: 10000, currency: 'CZK', dueOn: '2026-12-29', daysOverdue: 3,
  issuerName: 'Kryštof Sobotka', alreadySent: true, previousOn: null,
}

describe('text upomínky', () => {
  it('první řekne částku, splatnost a kolik dní uplynulo', () => {
    const out = buildOverdueEmail(email)
    expect(out.subject).toBe('Upomínka: faktura 2026008 je po splatnosti')
    expect(out.text.replace(/\u00a0/g, ' ')).toContain('faktura 2026008 na 10 000 Kč byla splatná 29. 12. 2026')
    expect(out.text).toContain('Dnes je 3 dny po splatnosti')
    expect(out.text).toContain('posílám znovu v příloze')
    expect(out.text.endsWith('Kryštof Sobotka')).toBe(true)
  })

  it('faktura, která z adminu neodešla, se neposílá „znovu"', () => {
    expect(buildOverdueEmail({ ...email, alreadySent: false }).text).not.toContain('znovu')
  })

  it('další navazuje na předchozí', () => {
    const out = buildOverdueEmail({ ...email, level: 2, daysOverdue: 12, previousOn: '2027-01-01' })
    expect(out.subject).toBe('2. upomínka: faktura 2026008 je 12 dní po splatnosti')
    expect(out.text).toContain('navazuju na upomínku z 1. 1. 2027')
  })

  it('skloňování dnů a druhy', () => {
    expect([1, 2, 4, 5, 21, 22].map(czDays)).toEqual(['1 den', '2 dny', '4 dny', '5 dní', '21 dní', '22 dní'])
    expect(overdueLevel('before_due')).toBeNull()
    expect(reminderKindLabel('before_due')).toBe('Připomínka')
    expect(reminderKindLabel('overdue_3')).toBe('3. upomínka')
  })
})

const SCHEMA = `
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text);
CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text NOT NULL,
  project_id uuid REFERENCES projects(id), client_name text, issued_on date NOT NULL, due_on date, paid_on date,
  amount numeric NOT NULL, currency text NOT NULL DEFAULT 'CZK', pdf_data bytea, pdf_filename text,
  direction text NOT NULL DEFAULT 'issued', number_seq integer, cancelled_at timestamptz, sent_at timestamptz,
  client_email text, sent_provider_id text, issuer jsonb
);
CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, ends_at timestamptz NOT NULL,
  invite_to text, invite_provider_id text, invite_status text
);
CREATE TABLE email_deliveries (
  provider_id text PRIMARY KEY, status text NOT NULL, event_at timestamptz NOT NULL,
  bounce_type text, updated_at timestamptz NOT NULL DEFAULT now()
);
`

const send = vi.fn(async (_m: { to: string; subject: string; text: string; pdfs: { filename: string; content: Buffer }[] }) => ({
  ok: true, id: 'up-1' as string | null,
}))
const render = vi.fn(async () => Buffer.from('pdf-vystavene'))

async function addInvoice(over: Record<string, unknown> = {}): Promise<string> {
  const row = {
    invoice_number: '2026008', client_name: 'Jan Novák', issued_on: '2026-12-15', due_on: '2026-12-29', paid_on: null,
    amount: 10000, number_seq: 8, cancelled_at: null, sent_at: '2027-01-01T18:00:00Z', client_email: 'klient@example.cz',
    issuer: JSON.stringify({ name: 'Kryštof Sobotka', bank: 'CZ6508000000192000145399' }), pdf_data: null, ...over,
  }
  const keys = Object.keys(row)
  const res = await db.query<{ id: string }>(
    `INSERT INTO invoices (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id::text`,
    Object.values(row),
  )
  return res.rows[0].id
}

const post = (id: string, level = 1, now = NOW) =>
  sendOverdueReminder(id, { to: 'klient@example.cz', subject: 'Předmět', text: 'Text', level }, { now, send, render })

const rows = async () =>
  (await db.query<{ kind: string; status: string; attempts: number; provider_id: string | null }>(
    `SELECT kind, status, attempts, provider_id FROM invoice_reminders ORDER BY kind`,
  )).rows

const migration = (name: string) => fs.readFileSync(path.join(ROOT, 'migrations', name), 'utf8')

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(migration('180_pripominky_faktur.sql'))
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  send.mockReset().mockResolvedValue({ ok: true, id: 'up-1' })
  render.mockClear()
  notifications.mockClear()
  remember.mockClear()
  resetOverdueReadyForTests()
  await db.exec('DELETE FROM invoice_reminders; DELETE FROM invoices; DELETE FROM email_deliveries;')
})

describe('bez migrace 216', () => {
  it('panel to řekne a nic neodejde', async () => {
    const id = await addInvoice()
    expect(await loadOverduePanel(id, TODAY)).toMatchObject({ ready: false, next: null })
    expect(await post(id)).toMatchObject({ ok: false, status: 503 })
    expect(send).not.toHaveBeenCalled()
  })
})

describe('s migrací 216', () => {
  beforeAll(async () => {
    await db.exec(migration('216_upominka_po_splatnosti.sql'))
    await db.exec(migration('216_upominka_po_splatnosti.sql')) // idempotence
  })

  it('panel jen u nezaplacené faktury po splatnosti', async () => {
    expect(await loadOverduePanel(await addInvoice({ due_on: TODAY }), TODAY)).toBeNull()
    expect(await loadOverduePanel(await addInvoice({ paid_on: '2026-12-30' }), TODAY)).toBeNull()
    expect(await loadOverduePanel(await addInvoice({ cancelled_at: NOW.toISOString() }), TODAY)).toBeNull()
    expect(await loadOverduePanel(await addInvoice({ due_on: null }), TODAY)).toBeNull()
    expect(await loadOverduePanel(await addInvoice(), TODAY)).toMatchObject({
      ready: true, daysLabel: '3 dny', neverSent: false, missingAccount: false, history: [],
      invoiceSentLabel: '1. 1. 2027 v 19:00', next: { level: 1, email: 'klient@example.cz' },
    })
  })

  it('upozorní na chybějící účet, neodeslanou fakturu a nahranou bez PDF', async () => {
    const id = await addInvoice({ sent_at: null, issuer: JSON.stringify({ name: 'K', bank: '' }) })
    const panel = await loadOverduePanel(id, TODAY)
    expect(panel).toMatchObject({ neverSent: true, missingAccount: true })
    expect(panel?.next?.text).not.toContain('platební údaje')
    const archive = await addInvoice({ number_seq: null, issuer: null, sent_at: null })
    expect(await loadOverduePanel(archive, TODAY)).toMatchObject({ next: null, blocked: expect.stringContaining('PDF') })
  })

  it('odešle jednou s PDF, druhá navazuje na první', async () => {
    const id = await addInvoice()
    expect(await post(id)).toEqual({ ok: true, number: '2026008', level: 1 })
    expect(send.mock.calls[0][0]).toMatchObject({ to: 'klient@example.cz', subject: 'Předmět', pdfs: [{ filename: 'faktura-2026008.pdf' }] })
    expect(remember).toHaveBeenCalledWith(id, 'klient@example.cz')
    // Dvojklik / stará stránka.
    expect(await post(id)).toMatchObject({ ok: false, status: 409 })
    expect(send).toHaveBeenCalledTimes(1)

    const panel = await loadOverduePanel(id, '2027-01-10')
    expect(panel).toMatchObject({ history: [{ label: '1. upomínka', state: { label: 'Odesláno' } }], next: { level: 2 } })
    expect(panel?.next?.text).toContain('navazuju na upomínku z')
    send.mockResolvedValue({ ok: true, id: 'up-2' })
    expect(await post(id, 2)).toMatchObject({ ok: true, level: 2 })
    expect((await rows()).map((r) => r.kind)).toEqual(['overdue_1', 'overdue_2'])
  })

  it('dva souběžné požadavky pošlou jednu', async () => {
    const id = await addInvoice()
    const results = await Promise.all([post(id), post(id)])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('zaplacená ani nesplatná faktura upomínku nedostane', async () => {
    expect(await post(await addInvoice({ paid_on: '2026-12-30' }))).toMatchObject({ ok: false, status: 409 })
    expect(await post(await addInvoice({ due_on: '2027-01-01' }))).toMatchObject({ ok: false, status: 409 })
    expect(send).not.toHaveBeenCalled()
  })

  it('nepovedená jde zkusit znovu jako táž upomínka', async () => {
    const id = await addInvoice()
    send.mockResolvedValue({ ok: false, id: null })
    expect(await post(id)).toMatchObject({ ok: false, status: 502 })
    expect(await loadOverduePanel(id, TODAY)).toMatchObject({ history: [{ state: { label: 'Neodešla' } }], next: { level: 1 } })
    send.mockResolvedValue({ ok: true, id: 'up-3' })
    expect(await post(id)).toMatchObject({ ok: true })
    expect(await rows()).toEqual([{ kind: 'overdue_1', status: 'sent', attempts: 2, provider_id: 'up-3' }])
  })

  it('vrácená se nepočítá: zvonek, a znovu jde poslat první', async () => {
    const id = await addInvoice()
    await post(id)
    await handleAdminResendEvent(
      {
        type: 'email.bounced', created_at: new Date().toISOString(),
        data: {
          email_id: 'up-1', from: 'Kryštof Sobotka | VIZEON <krystof@vizeon.cz>', to: ['klient@example.cz'],
          subject: 'Upomínka', tags: { zakaziq: 'admin' }, bounce: { type: 'Permanent' },
        },
      },
      { notify: notifications },
    )
    expect(notifications).toHaveBeenCalledWith(expect.objectContaining({ title: '1. upomínka faktury 2026008 nedorazila' }))
    expect(await loadOverduePanel(id, TODAY)).toMatchObject({ history: [{ state: { label: 'Nedorazila' } }], next: { level: 1 } })
    send.mockResolvedValue({ ok: true, id: 'up-4' })
    expect(await post(id)).toMatchObject({ ok: true, level: 1 })
    expect(await loadOverduePanel(id, TODAY)).toMatchObject({ next: { level: 2 } })
  })

  it('připomínka den předem dál funguje a výpis rozliší upomínku', async () => {
    await post(await addInvoice())
    await addInvoice({ invoice_number: '2026009', due_on: '2027-01-02' })
    send.mockResolvedValue({ ok: true, id: 'pred-1' })
    expect(await sendDueInvoiceReminders({ now: NOW, send, render, notify: notifications })).toMatchObject({ sent: 1 })
    const data = await loadRemindersOverview({ today: TODAY })
    expect(data.ready && data.sent.map((r) => [r.number, r.kindLabel]).sort()).toEqual([
      ['2026008', '1. upomínka'],
      ['2026009', 'Připomínka'],
    ])
  })
})
