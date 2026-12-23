import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Připomínka splatnosti faktury den předem (R-194): pravidla bez databáze,
 * odeslání proti Postgresu (PGlite) se skutečnou migrací 180, záložka
 * Finance › Připomínky, nedoručení z webhooku a cron. Nic neodchází ven:
 * e-mail, PDF i zvonek jsou podvržené.
 */

const ROOT = path.resolve(__dirname, '../..')
let db: PGlite

const notifications = vi.fn(async (_n: { type: string; title: string; body?: string; link?: string }) => {})
vi.mock('@/lib/notifications', () => ({ createNotification: (n: never) => notifications(n) }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/invoice-pdf/render', () => ({ renderInvoicePdf: async () => Buffer.from('pdf-vystavene') }))
vi.mock('@/lib/email', () => ({ sendInvoiceEmail: async () => ({ ok: true, id: 'resend-cron' }) }))
vi.mock('@/lib/admin/invoice-issue', () => ({
  loadIssuedInvoiceForPdf: async (id: string) => {
    const res = await db.query<{ invoice_number: string; amount: number; currency: string; due_on: string; client_name: string }>(
      `SELECT invoice_number, amount::float AS amount, currency, due_on::text, client_name FROM invoices WHERE id = $1`,
      [id],
    )
    const row = res.rows[0]
    if (!row) return null
    return {
      invoice: {
        number: row.invoice_number,
        amount: row.amount,
        currency: row.currency,
        dueOn: row.due_on,
        counterparty: { name: row.client_name },
        issuer: { name: 'Kryštof Sobotka' },
      },
      filename: `faktura-${row.invoice_number}.pdf`,
    }
  },
  loadIssuerProfile: async () => ({ profile: { name: 'Kryštof Sobotka' }, configured: true }),
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { invoiceEmailValues, renderInvoiceEmail } from '@/lib/admin/invoice-email-template'
import {
  DEFAULT_REMINDER_TEMPLATE,
  parseReminderSettings,
  reminderPlan,
  reminderStateView,
  type ReminderInvoice,
} from '@/lib/admin/invoice-reminders/model'
import {
  loadReminderSettings,
  loadRemindersOverview,
  pragueStamp,
  resetRemindersReadyForTests,
  saveReminderSettings,
  setInvoiceRemindersOff,
} from '@/lib/admin/invoice-reminders/store'
import { sendDueInvoiceReminders } from '@/lib/admin/invoice-reminders/send'
import { handleAdminResendEvent } from '@/lib/admin/email-deliveries'
import { GET as cronGET } from '@/app/api/cron/invoice-reminders/route'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/* ------------------------------------------------------------------ */
/* Pravidla bez databáze                                               */
/* ------------------------------------------------------------------ */

const TODAY = '2026-12-12'

const inv = (over: Partial<ReminderInvoice> = {}): ReminderInvoice => ({
  issuedOn: '2026-11-30',
  dueOn: '2026-12-13',
  paidOn: null,
  cancelled: false,
  amount: 12500,
  remindersOff: false,
  email: 'klient@example.cz',
  issuedHere: true,
  sentAt: '2026-11-30 10:00:00+00',
  hasStoredPdf: false,
  ...over,
})

describe('kdy připomínka odejde', () => {
  it('den před splatností je čas, dřív je naplánovaná', () => {
    expect(reminderPlan(inv(), TODAY)).toEqual({ kind: 'due' })
    expect(reminderPlan(inv({ dueOn: '2026-12-20' }), TODAY)).toEqual({ kind: 'scheduled', on: '2026-12-19' })
  })

  it('v den splatnosti ještě ano (výpadek), po splatnosti už ne', () => {
    expect(reminderPlan(inv({ dueOn: TODAY }), TODAY)).toEqual({ kind: 'due' })
    expect(reminderPlan(inv({ dueOn: '2026-12-11' }), TODAY)).toEqual({ kind: 'passed' })
  })

  it('zaplacená, stornovaná, nulová a vypnutá faktura nic nedostane', () => {
    expect(reminderPlan(inv({ paidOn: '2026-12-10' }), TODAY).kind).toBe('paid')
    expect(reminderPlan(inv({ cancelled: true }), TODAY).kind).toBe('cancelled')
    expect(reminderPlan(inv({ amount: 0 }), TODAY).kind).toBe('nothing_to_pay')
    expect(reminderPlan(inv({ remindersOff: true }), TODAY).kind).toBe('off')
    expect(reminderPlan(inv({ dueOn: null }), TODAY).kind).toBe('no_due_date')
  })

  it('bez e-mailu, bez odeslání a bez PDF nejde', () => {
    expect(reminderPlan(inv({ email: null }), TODAY).kind).toBe('no_email')
    expect(reminderPlan(inv({ email: 'neni-email' }), TODAY).kind).toBe('no_email')
    expect(reminderPlan(inv({ sentAt: null }), TODAY).kind).toBe('not_sent')
    expect(reminderPlan(inv({ issuedHere: false, sentAt: null }), TODAY).kind).toBe('no_pdf')
    // Nahraná s PDF: odeslání z adminu nevidíme, připomínka jde.
    expect(reminderPlan(inv({ issuedHere: false, sentAt: null, hasStoredPdf: true }), TODAY).kind).toBe('due')
  })

  it('splatnost den po vystavení připomínku nemá', () => {
    expect(reminderPlan(inv({ issuedOn: TODAY }), TODAY).kind).toBe('too_short')
    expect(reminderPlan(inv({ issuedOn: '2026-12-11' }), TODAY).kind).toBe('due')
  })

  it('výchozí nastavení je zapnuto s výchozím textem; poškozený text spadne na výchozí', () => {
    expect(parseReminderSettings(null)).toMatchObject({ enabled: true, custom: false })
    expect(parseReminderSettings({ enabled: false })).toMatchObject({ enabled: false, custom: false })
    expect(parseReminderSettings({ enabled: true, template: { subject: '', body: 'x' } })).toMatchObject({ custom: false })
    expect(
      parseReminderSettings({ enabled: true, template: { subject: 'Faktura {cislo}', body: 'Ahoj' } }),
    ).toMatchObject({ custom: true, template: { subject: 'Faktura {cislo}' } })
  })

  it('výchozí text dosadí údaje faktury', () => {
    const out = renderInvoiceEmail(
      DEFAULT_REMINDER_TEMPLATE,
      invoiceEmailValues({
        number: '2026005',
        amount: 12500,
        currency: 'CZK',
        dueOn: '2026-12-13',
        counterpartyName: 'Jan Novák',
        issuerName: 'Kryštof Sobotka',
      }),
    )
    expect(out.subject).toBe('Připomínka: faktura 2026005 je splatná 13. 12. 2026')
    expect(out.text).toContain('faktura 2026005 na 12 500 Kč je splatná 13. 12. 2026')
    expect(out.text.endsWith('Kryštof Sobotka')).toBe(true)
  })

  it('štítek: odeslaná podle doručení, vypnuté připomínky řeknou proč', () => {
    const record = { status: 'sent' as const, attempts: 1, sentAt: '12. 12. 2026 v 8:03', error: null, deliveryStatus: 'delivered' }
    expect(reminderStateView({ kind: 'due' }, record, true).label).toBe('Doručeno')
    expect(reminderStateView({ kind: 'due' }, { ...record, deliveryStatus: 'bounced' }, true).label).toBe('Nedorazila')
    expect(reminderStateView({ kind: 'scheduled', on: '2026-12-19' }, null, true).label).toBe('Odejde 19. 12. 2026 dopoledne')
    expect(reminderStateView({ kind: 'scheduled', on: '2026-12-19' }, null, false).label).toBe('Připomínky jsou vypnuté')
    expect(reminderStateView({ kind: 'due' }, { ...record, status: 'unknown' }, true).tone).toBe('danger')
  })

  it('čas odeslání v Praze, i s mikrosekundami z databáze', () => {
    expect(pragueStamp('2026-12-12 07:03:12.123456+00')).toBe('12. 12. 2026 v 8:03')
    expect(pragueStamp('2026-07-01T07:03:00Z')).toBe('1. 7. 2026 v 9:03')
  })
})

/* ------------------------------------------------------------------ */
/* Databáze                                                             */
/* ------------------------------------------------------------------ */

const SCHEMA = `
CREATE TABLE admin_settings (id boolean PRIMARY KEY DEFAULT true CHECK (id), updated_at timestamptz);
INSERT INTO admin_settings (id) VALUES (true);
CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text);
CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  client_name text,
  issued_on date NOT NULL,
  due_on date,
  paid_on date,
  amount numeric NOT NULL,
  currency text NOT NULL DEFAULT 'CZK',
  pdf_data bytea,
  pdf_filename text,
  direction text NOT NULL DEFAULT 'issued',
  number_seq integer,
  cancelled_at timestamptz,
  sent_at timestamptz,
  client_email text,
  sent_provider_id text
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

// Sobota 12. 12. 2026, 8:05 v Praze — den před splatností 13. 12.
const NOW = new Date('2026-12-12T07:05:00Z')
const send = vi.fn(
  async (_m: { to: string; subject: string; text: string; pdfs: { filename: string; content: Buffer }[] }): Promise<{
    ok: boolean
    id: string | null
  }> => ({ ok: true, id: 'resend-1' }),
)
const render = vi.fn(async () => Buffer.from('pdf-vystavene'))

let seq = 0
async function addInvoice(over: {
  number?: string
  dueOn?: string
  issuedOn?: string
  paidOn?: string | null
  cancelled?: boolean
  amount?: number
  sent?: boolean
  clientEmail?: string | null
  projectEmail?: string | null
  archivePdf?: boolean
  off?: boolean
} = {}): Promise<string> {
  seq += 1
  const number = over.number ?? `2026${String(seq).padStart(3, '0')}`
  let projectId: string | null = null
  if (over.projectEmail !== undefined) {
    const p = await db.query<{ id: string }>(
      `INSERT INTO projects (client_name, client_email) VALUES ('Novák', $1) RETURNING id::text`,
      [over.projectEmail],
    )
    projectId = p.rows[0].id
  }
  const archive = over.archivePdf === true
  const res = await db.query<{ id: string }>(
    `INSERT INTO invoices (invoice_number, project_id, client_name, issued_on, due_on, paid_on, amount, number_seq,
                           cancelled_at, sent_at, client_email, pdf_data, pdf_filename, reminders_off)
     VALUES ($1, $2, 'Jan Novák', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING id::text`,
    [
      number,
      projectId,
      over.issuedOn ?? '2026-11-29',
      over.dueOn ?? '2026-12-13',
      over.paidOn ?? null,
      over.amount ?? 12500,
      archive ? null : seq,
      over.cancelled ? '2026-12-01T10:00:00Z' : null,
      archive || over.sent === false ? null : '2026-11-29T10:00:00Z',
      over.clientEmail === undefined ? 'klient@example.cz' : over.clientEmail,
      archive ? Buffer.from('pdf-nahrane') : null,
      archive ? 'nahrana.pdf' : null,
      over.off === true,
    ],
  )
  return res.rows[0].id
}

async function reminderRows() {
  return (
    await db.query<{ invoice_number: string; status: string; attempts: number; to_email: string; provider_id: string | null; subject: string | null }>(
      `SELECT i.invoice_number, r.status, r.attempts, r.to_email, r.provider_id, r.subject
         FROM invoice_reminders r JOIN invoices i ON i.id = r.invoice_id ORDER BY i.invoice_number`,
    )
  ).rows
}

const run = (over: { now?: Date; limit?: number } = {}) =>
  sendDueInvoiceReminders({ now: over.now ?? NOW, limit: over.limit, send, render, notify: notifications })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  const migration = fs.readFileSync(path.join(ROOT, 'migrations', '180_pripominky_faktur.sql'), 'utf8')
  await db.exec(migration)
  await db.exec(migration) // idempotence
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(() => setAdminDbForTests(null))

beforeEach(async () => {
  send.mockClear()
  send.mockImplementation(async () => ({ ok: true, id: 'resend-1' }))
  render.mockClear()
  notifications.mockClear()
  resetRemindersReadyForTests()
  await db.exec(`
    DELETE FROM invoice_reminders; DELETE FROM invoices; DELETE FROM projects; DELETE FROM email_deliveries;
    UPDATE admin_settings SET invoice_reminders = NULL;
  `)
})

describe('odeslání připomínek', () => {
  it('pošle den před splatností jednou, s PDF, na adresu, kam šla faktura', async () => {
    await addInvoice({ number: '2026005', clientEmail: 'faktury@novak.cz', projectEmail: 'jan@novak.cz' })
    const first = await run()
    expect(first).toMatchObject({ ready: true, enabled: true, candidates: 1, sent: 1, failed: 0 })
    expect(send).toHaveBeenCalledTimes(1)
    const mail = send.mock.calls[0][0]
    expect(mail.to).toBe('faktury@novak.cz')
    expect(mail.subject).toBe('Připomínka: faktura 2026005 je splatná 13. 12. 2026')
    expect(mail.pdfs).toHaveLength(1)
    expect(mail.pdfs[0].filename).toBe('faktura-2026005.pdf')
    expect(await reminderRows()).toEqual([
      expect.objectContaining({ invoice_number: '2026005', status: 'sent', attempts: 1, provider_id: 'resend-1' }),
    ])
    expect(notifications).toHaveBeenCalledWith(expect.objectContaining({ type: 'invoice_reminder_sent' }))

    // Druhý běh téhož dne (nebo v den splatnosti) už nic nepošle.
    send.mockClear()
    expect(await run()).toMatchObject({ candidates: 0, sent: 0 })
    expect(await run({ now: new Date('2026-12-13T07:05:00Z') })).toMatchObject({ sent: 0 })
    expect(send).not.toHaveBeenCalled()
  })

  it('bez e-mailu u faktury vezme e-mail ze zakázky', async () => {
    await addInvoice({ clientEmail: null, projectEmail: 'jan@novak.cz' })
    await run()
    expect(send.mock.calls[0][0].to).toBe('jan@novak.cz')
  })

  it('zaplacená, stornovaná, vypnutá, neodeslaná, nulová a vzdálená faktura nic nedostane', async () => {
    await addInvoice({ paidOn: '2026-12-10' })
    await addInvoice({ cancelled: true })
    await addInvoice({ off: true })
    await addInvoice({ sent: false })
    await addInvoice({ amount: 0 })
    await addInvoice({ dueOn: '2026-12-20' })
    await addInvoice({ clientEmail: null })
    await addInvoice({ issuedOn: '2026-12-12' })
    expect(await run()).toMatchObject({ candidates: 0, sent: 0 })
    expect(send).not.toHaveBeenCalled()
    expect(await reminderRows()).toEqual([])
  })

  it('vypnuté připomínky neposílají nic', async () => {
    await addInvoice()
    await saveReminderSettings({ enabled: false, template: null })
    expect(await run()).toMatchObject({ ready: true, enabled: false, sent: 0 })
    expect(send).not.toHaveBeenCalled()
  })

  it('vlastní text připomínky se použije', async () => {
    await addInvoice({ number: '2026007' })
    await saveReminderSettings({ enabled: true, template: { subject: 'Zítra splatnost {cislo}', body: 'Ahoj {odberatel}' } })
    await run()
    expect(send.mock.calls[0][0]).toMatchObject({ subject: 'Zítra splatnost 2026007', text: 'Ahoj Jan Novák' })
  })

  it('nahraná faktura jde s uloženým PDF', async () => {
    await addInvoice({ archivePdf: true })
    await run()
    expect(render).not.toHaveBeenCalled()
    const pdf = send.mock.calls[0][0].pdfs[0]
    expect(pdf.filename).toBe('nahrana.pdf')
    expect(pdf.content.toString()).toBe('pdf-nahrane')
  })

  it('nepovedené odeslání zkusí v den splatnosti znovu, po splatnosti už ne', async () => {
    await addInvoice({ number: '2026009' })
    send.mockImplementation(async () => ({ ok: false, id: null }))
    expect(await run()).toMatchObject({ sent: 0, failed: 1 })
    expect((await reminderRows())[0]).toMatchObject({ status: 'failed', attempts: 1 })
    expect(notifications).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'invoice_reminder_failed', body: expect.stringContaining('Zítra dopoledne') }),
    )

    send.mockImplementation(async () => ({ ok: true, id: 'resend-2' }))
    expect(await run({ now: new Date('2026-12-13T07:05:00Z') })).toMatchObject({ sent: 1 })
    expect((await reminderRows())[0]).toMatchObject({ status: 'sent', attempts: 2, provider_id: 'resend-2' })

    send.mockClear()
    expect(await run({ now: new Date('2026-12-14T07:05:00Z') })).toMatchObject({ candidates: 0 })
    expect(send).not.toHaveBeenCalled()
  })

  it('PDF, které se nepovede vyrobit, nepošle e-mail bez přílohy', async () => {
    await addInvoice()
    render.mockImplementationOnce(async () => {
      throw new Error('chromium')
    })
    expect(await run()).toMatchObject({ sent: 0, failed: 1 })
    expect(send).not.toHaveBeenCalled()
  })

  it('přerušené odesílání se znovu samo neposílá a dá vědět', async () => {
    const id = await addInvoice({ number: '2026011' })
    await db.query(
      `INSERT INTO invoice_reminders (invoice_id, due_on, status, started_at) VALUES ($1, '2026-12-13', 'sending', now() - interval '1 hour')`,
      [id],
    )
    const result = await run()
    expect(result).toMatchObject({ interrupted: 1, sent: 0 })
    expect(send).not.toHaveBeenCalled()
    expect((await reminderRows())[0].status).toBe('unknown')
    expect(notifications).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'invoice_reminder_failed', title: expect.stringContaining('2026011') }),
    )
    // Další běh už ji neřeší.
    notifications.mockClear()
    expect(await run()).toMatchObject({ interrupted: 0, sent: 0 })
  })

  it('zaplacení mezi výběrem a odesláním připomínku zastaví (podmínka při zabrání)', async () => {
    const id = await addInvoice()
    // Simulace: výběr proběhl, pak někdo označil zaplaceno → zabrání nic nevrátí.
    await db.query(`UPDATE invoices SET paid_on = '2026-12-12' WHERE id = $1`, [id])
    const claimed = await db.query(
      `INSERT INTO invoice_reminders (invoice_id, kind, due_on, status, attempts, to_email)
       SELECT i.id, 'before_due', i.due_on, 'sending', 1, 'x@example.cz' FROM invoices i
        WHERE i.id = $1 AND i.paid_on IS NULL
       ON CONFLICT (invoice_id, kind, due_on) DO NOTHING RETURNING id`,
      [id],
    )
    expect(claimed.rows).toHaveLength(0)
  })

  it('drží strop na jeden běh, zbytek dostane další', async () => {
    await addInvoice()
    await addInvoice()
    await addInvoice()
    expect(await run({ limit: 2 })).toMatchObject({ candidates: 3, sent: 2 })
    expect(await run({ limit: 2 })).toMatchObject({ candidates: 1, sent: 1 })
  })

  it('bez migrace 180 nic nedělá', async () => {
    const bare = new PGlite()
    await bare.exec(SCHEMA)
    setAdminDbForTests(pgliteAdminDriver(bare))
    resetRemindersReadyForTests()
    try {
      expect(await run()).toMatchObject({ ready: false, sent: 0 })
      expect((await loadRemindersOverview({ today: TODAY })).ready).toBe(false)
    } finally {
      setAdminDbForTests(pgliteAdminDriver(db))
      resetRemindersReadyForTests()
      await bare.close()
    }
  })
})

describe('záložka Finance › Připomínky', () => {
  it('ukáže nejbližší splatnosti se stavem a odeslané s doručením', async () => {
    const sentId = await addInvoice({ number: '2026020' })
    await addInvoice({ number: '2026021', dueOn: '2026-12-20' })
    await addInvoice({ number: '2026022', dueOn: '2026-12-21', sent: false })
    await addInvoice({ number: '2026023', dueOn: '2026-12-22', paidOn: '2026-12-01' })
    await run()
    await db.query(`INSERT INTO email_deliveries (provider_id, status, event_at) VALUES ('resend-1', 'delivered', now())`)

    const data = await loadRemindersOverview({ today: TODAY })
    if (!data.ready) throw new Error('čekal jsem připravenou záložku')
    expect(data.upcoming.map((r) => [r.number, r.state.label, r.canToggle])).toEqual([
      ['2026020', 'Doručeno', false],
      ['2026021', 'Odejde 19. 12. 2026 dopoledne', true],
      ['2026022', 'Faktura neodešla', true],
    ])
    expect(data.sent).toEqual([
      expect.objectContaining({ invoiceId: sentId, number: '2026020', toEmail: 'klient@example.cz', state: expect.objectContaining({ label: 'Doručeno' }) }),
    ])
  })

  it('Nepřipomínat u faktury a zpět', async () => {
    const id = await addInvoice({ number: '2026030' })
    expect(await setInvoiceRemindersOff(id, true)).toEqual({ ok: true, number: '2026030' })
    expect(await run()).toMatchObject({ candidates: 0 })
    expect(await setInvoiceRemindersOff(id, false)).toMatchObject({ ok: true })
    expect(await run()).toMatchObject({ sent: 1 })
    expect(await setInvoiceRemindersOff('00000000-0000-0000-0000-000000000000', true)).toMatchObject({ ok: false })
  })

  it('nastavení se uloží a přečte', async () => {
    expect(await loadReminderSettings()).toMatchObject({ enabled: true, custom: false })
    await saveReminderSettings({ enabled: false, template: { subject: 'Předmět {cislo}', body: 'Text' } })
    expect(await loadReminderSettings()).toMatchObject({ enabled: false, custom: true, template: { subject: 'Předmět {cislo}' } })
  })
})

describe('doručení a cron', () => {
  it('vrácená připomínka přijde do zvonku', async () => {
    await addInvoice({ number: '2026040' })
    send.mockImplementation(async () => ({ ok: true, id: 'resend-vraceno' }))
    await run()
    notifications.mockClear()
    const result = await handleAdminResendEvent(
      {
        type: 'email.bounced',
        created_at: new Date().toISOString(),
        data: {
          email_id: 'resend-vraceno',
          from: 'Kryštof Sobotka | VIZEON <krystof@vizeon.cz>',
          to: ['klient@example.cz'],
          subject: 'Připomínka',
          tags: { zakaziq: 'admin' },
          bounce: { type: 'Permanent' },
        },
      },
      { notify: notifications },
    )
    expect(result).toBe('recorded')
    expect(notifications).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'invoice_undelivered', title: 'Připomínka faktury 2026040 nedorazila' }),
    )
  })

  it('cron bez klíče odmítne, s klíčem běží', async () => {
    process.env.CRON_SECRET = 'tajny-klic-pro-test-123456'
    const bad = await cronGET(new NextRequest('https://www.zakaziq.cz/api/cron/invoice-reminders'))
    expect(bad.status).toBe(401)
    const ok = await cronGET(
      new NextRequest('https://www.zakaziq.cz/api/cron/invoice-reminders', {
        headers: { authorization: 'Bearer tajny-klic-pro-test-123456' },
      }),
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ success: true, ready: true })
  })
})
