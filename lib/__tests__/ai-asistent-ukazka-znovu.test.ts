import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * „Poslat ukázku znovu" u firmy od AI asistenta (migrace 178) proti
 * skutečnému Postgresu se SQL z migrací 114, 119, 135 a 178.
 *
 * Hlídá se: adresa a odkaz jen z databáze, text bez odkazu neodejde, dvojí
 * kliknutí nepošle dvakrát, odeslání se zapíše s id od Resendu, detail firmy
 * ukáže doručení, nedoručená ukázka přijde do zvonku, smazání firmy smaže
 * i odeslání.
 */

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined }))
const createNotification = vi.fn(async (_n: unknown) => {})
vi.mock('@/lib/notifications', () => ({ createNotification: (n: unknown) => createNotification(n) }))

const ROOT = path.resolve(__dirname, '../..')
const migration = (name: string) => fs.readFileSync(path.join(ROOT, 'migrations', name), 'utf8')

import { setAdminDbForTests } from '@/lib/admin/db'
import { ingestOutreachLeads } from '@/lib/admin/outreach'
import { loadContact } from '@/lib/admin/outreach-crm'
import { buildTimeline } from '@/lib/admin/outreach-crm-view'
import { resendOutreachDemo, type SendMail } from '@/lib/admin/outreach-demo-resend'
import { handleAdminResendEvent, recordDelivery } from '@/lib/admin/email-deliveries'
import { buildProposalMail } from '@/lib/admin/lead-mail-templates'
import { outreachPayloadSchema } from '@/types/outreach'
import { pgliteAdminDriver } from './helpers/admin-pglite'

const SCHEMA = `
CREATE TABLE client_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL);
CREATE TABLE calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '', starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL DEFAULT now(),
  meet_url text, invite_status text, invite_to text, invite_provider_id text, outreach_lead_id uuid
);
`

const DEMO = 'https://navrhy.vizeon.cz/podlahy-testove/'
let db: PGlite
let counter = 0

async function firm(lead: Record<string, unknown> = {}): Promise<string> {
  counter += 1
  const p = outreachPayloadSchema.parse({
    version: 2,
    leads: [
      {
        external_id: `vizeon-outreach:${counter}`,
        updated_at: '2026-12-01T10:00:00Z',
        company: 'Podlahy Testové',
        phone: '+420777000777',
        email: 'petr@example.cz',
        status: 'email_sent',
        attempts: 1,
        demo: { url: DEMO, status: 'ready' },
        ...lead,
      },
    ],
  })
  await ingestOutreachLeads(p.leads, p.version)
  const rows = await db.query<{ id: string }>(`SELECT id::text AS id FROM outreach_leads WHERE external_id = $1`, [`vizeon-outreach:${counter}`])
  return rows.rows[0].id
}

const mail = () => buildProposalMail({ company: 'Podlahy Testové', demoUrl: DEMO, offerUrl: null, price: null })

function sender(id: string | null = 'resend-1', ok = true) {
  const calls: { to: string; subject: string; text: string }[] = []
  const send: SendMail = async (opts) => {
    calls.push(opts)
    return { ok, id: ok ? id : null }
  }
  return { send, calls }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  for (const m of ['114_hovory_od_asistenta.sql', '116_ai_asistent_reporty.sql', '119_ai_asistent_crm.sql', '135_doruceni_emailu.sql']) {
    await db.exec(migration(m))
  }
  await db.exec(migration('178_ai_asistent_ukazka_znovu.sql'))
  // Idempotence: podruhé beze změny.
  await db.exec(migration('178_ai_asistent_ukazka_znovu.sql'))
  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  createNotification.mockClear()
  await db.exec('DELETE FROM outreach_demo_resends; DELETE FROM email_deliveries; DELETE FROM outreach_leads;')
})

describe('Poslat ukázku znovu', () => {
  it('pošle na e-mail firmy, zapíše odeslání a detail ukáže doručení', async () => {
    const id = await firm()
    const { send, calls } = sender('resend-abc')
    const res = await resendOutreachDemo({ outreachId: id, ...mail() }, send)
    expect(res).toEqual({ ok: true, to: 'petr@example.cz', recorded: true })
    expect(calls).toHaveLength(1)
    expect(calls[0].to).toBe('petr@example.cz')
    expect(calls[0].text).toContain(DEMO)
    // Do e-mailu klientovi jde odkaz bez značky „od=admin".
    expect(calls[0].text).not.toContain('od=admin')

    let screen = await loadContact(id)
    expect(screen?.resends).toHaveLength(1)
    expect(screen?.resends[0]).toMatchObject({ to: 'petr@example.cz', delivery: null, tracked: true })

    await recordDelivery({ providerId: 'resend-abc', status: 'delivered', eventAt: new Date(), bounceType: null })
    screen = await loadContact(id)
    expect(screen?.resends[0].delivery).toBe('delivered')
    const timeline = buildTimeline(screen!.lead, screen!.calls, screen!.emails, new Date(), screen!.resends)
    expect(timeline.some((t) => t.title === 'Poslal jste ukázku znovu' && t.detail === 'na petr@example.cz')).toBe(true)
  })

  it('text bez odkazu na ukázku neodejde', async () => {
    const id = await firm()
    const { send, calls } = sender()
    const res = await resendOutreachDemo({ outreachId: id, subject: 'Ukázka', body: 'Dobrý den, posílám ukázku.' }, send)
    expect(res).toEqual({ ok: false, error: 'no_link' })
    expect(calls).toHaveLength(0)
  })

  it('odkaz bez lomítka na konci stačí', async () => {
    const id = await firm()
    const { send } = sender()
    const res = await resendOutreachDemo({ outreachId: id, subject: 'Ukázka', body: `Ukázka: ${DEMO.replace(/\/$/, '')}` }, send)
    expect(res.ok).toBe(true)
  })

  it('firma bez e-mailu, bez ukázky nebo s ukázkou mimo navrhy.vizeon.cz nic nepošle', async () => {
    const { send, calls } = sender()
    const noEmail = await firm({ email: null })
    expect(await resendOutreachDemo({ outreachId: noEmail, ...mail() }, send)).toEqual({ ok: false, error: 'no_email' })
    const noDemo = await firm({ demo: undefined, status: 'called' })
    expect(await resendOutreachDemo({ outreachId: noDemo, ...mail() }, send)).toEqual({ ok: false, error: 'no_demo' })
    const foreign = await firm()
    await db.query(`UPDATE outreach_leads SET demo_url = 'https://jinde.example.cz/x/' WHERE id = $1`, [foreign])
    expect(await resendOutreachDemo({ outreachId: foreign, ...mail() }, send)).toEqual({ ok: false, error: 'no_demo' })
    expect(await resendOutreachDemo({ outreachId: '00000000-0000-4000-8000-000000000000', ...mail() }, send)).toEqual({
      ok: false,
      error: 'not_found',
    })
    expect(calls).toHaveLength(0)
  })

  it('druhé kliknutí do minuty nepošle podruhé', async () => {
    const id = await firm()
    const { send, calls } = sender()
    expect((await resendOutreachDemo({ outreachId: id, ...mail() }, send)).ok).toBe(true)
    expect(await resendOutreachDemo({ outreachId: id, ...mail() }, send)).toEqual({ ok: false, error: 'too_soon' })
    expect(calls).toHaveLength(1)
    // Po minutě už jde.
    await db.exec(`UPDATE outreach_demo_resends SET sent_at = now() - interval '2 minutes'`)
    expect((await resendOutreachDemo({ outreachId: id, ...mail() }, send)).ok).toBe(true)
  })

  it('když Resend e-mail nepřijme, nic se nezapíše', async () => {
    const id = await firm()
    const { send } = sender(null, false)
    expect(await resendOutreachDemo({ outreachId: id, ...mail() }, send)).toEqual({ ok: false, error: 'send_failed' })
    const rows = await db.query(`SELECT 1 FROM outreach_demo_resends`)
    expect(rows.rows).toHaveLength(0)
  })

  it('vrácená ukázka přijde do zvonku s odkazem na firmu, jednou', async () => {
    const id = await firm()
    const { send } = sender('resend-bounce')
    await resendOutreachDemo({ outreachId: id, ...mail() }, send)
    const evt = {
      type: 'email.bounced',
      created_at: new Date().toISOString(),
      data: { email_id: 'resend-bounce', bounce: { type: 'Permanent' }, tags: { zakaziq: 'admin' } },
    }
    expect(await handleAdminResendEvent(evt, { notify: createNotification })).toBe('recorded')
    expect(createNotification).toHaveBeenCalledTimes(1)
    expect(createNotification.mock.calls[0][0]).toMatchObject({
      type: 'demo_undelivered',
      title: 'Ukázka nedorazila: Podlahy Testové',
      link: `/dashboard/ai-asistent/kontakt/${id}#ukazka`,
    })
    await handleAdminResendEvent(evt, { notify: createNotification })
    expect(createNotification).toHaveBeenCalledTimes(1)
  })

  it('smazání firmy smaže i její odeslání', async () => {
    const id = await firm()
    await resendOutreachDemo({ outreachId: id, ...mail() }, sender().send)
    await db.query(`DELETE FROM outreach_leads WHERE id = $1`, [id])
    const rows = await db.query(`SELECT 1 FROM outreach_demo_resends`)
    expect(rows.rows).toHaveLength(0)
  })
})
