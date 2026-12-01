import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Serverová akce „Poslat e-mail" (R-132): vstup se ověřuje na serveru,
 * adresát je vždy e-mail uloženého kontaktu (z Hovorů, z `contacts` nebo
 * firma od AI asistenta) a záznam o odeslání se zapíše jen tehdy, když
 * e-mail opravdu odešel.
 */

vi.mock('@/lib/db', () => ({ sql: async () => [] }))
vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn(async () => undefined) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/email', () => ({ sendPlainEmail: vi.fn(async () => true) }))
vi.mock('@/lib/admin/lead-meeting', () => ({ sendLeadMeetingEmail: vi.fn() }))
vi.mock('@/lib/admin/contacts', () => ({ ensureContact: vi.fn(async () => null) }))

import { setAdminDbForTests } from '@/lib/admin/db'
import { requireAuth } from '@/lib/auth'
import { sendPlainEmail } from '@/lib/email'
import { sendLeadMeetingEmail } from '@/lib/admin/lead-meeting'
import { sendLeadEmail } from '@/app/lead-mail-actions'
import { pgliteAdminDriver } from './helpers/admin-pglite'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL, company text, email text, phone text
    );
    CREATE TABLE client_leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
      lead_status text DEFAULT 'cold', next_action text, next_action_type text, notes text,
      contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL, portfolio_sent_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE lead_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL REFERENCES client_leads(id) ON DELETE CASCADE,
      content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE outreach_leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, contact_name text, phone text, email text,
      website text, call_summary text, callback_at timestamptz, callback_text text, demo_url text,
      client_lead_id uuid REFERENCES client_leads(id) ON DELETE SET NULL,
      handled_at timestamptz, handled_reason text, updated_at timestamptz
    );
  `)
  setAdminDbForTests(pgliteAdminDriver(db))
}, 60_000)

afterAll(() => setAdminDbForTests(null))

beforeEach(async () => {
  await db.exec('DELETE FROM outreach_leads; DELETE FROM lead_notes; DELETE FROM client_leads; DELETE FROM contacts;')
  vi.clearAllMocks()
  vi.mocked(sendPlainEmail).mockResolvedValue(true)
  vi.mocked(sendLeadMeetingEmail).mockResolvedValue({ ok: true, meetUrl: 'https://meet.google.com/a-b-c', when: 'čtvrtek 26. listopadu v 15:00' })
})

type Kind = 'lead' | 'contact' | 'outreach'
const ref = (kind: Kind, id: string) => ({ kind, id })

async function id(sql: string, params: unknown[] = []): Promise<string> {
  return (await db.query<{ id: string }>(sql, params)).rows[0].id
}

const lead = (email: string | null = 'jan@example.cz', status = 'cold') =>
  id(`INSERT INTO client_leads (company_name, email, lead_status) VALUES ('Firma Ukázková', $1, $2) RETURNING id::text AS id`, [email, status])

const contact = (email: string | null = 'jana@example.cz') =>
  id(
    `INSERT INTO contacts (display_name, company, email, phone) VALUES ('Jana Ukázková', 'Kavárna Ukázková', $1, '+420777123456') RETURNING id::text AS id`,
    [email],
  )

const outreach = (email: string | null = 'dilna@example.cz') =>
  id(`INSERT INTO outreach_leads (company_name, contact_name, email) VALUES ('Dílna Ukázková', 'Petr Ukázkový', $1) RETURNING id::text AS id`, [email])

const valid = (target: { kind: Kind; id: string }, over: Record<string, unknown> = {}) => ({
  template: 'nabidka',
  target,
  subject: 'Nabídka na tvorbu webu - Kryštof Sobotka',
  body: 'Dobrý den,\n\nposílám nabídku.',
  ...over,
})

const meeting = (target: { kind: Kind; id: string }) =>
  valid(target, { template: 'schuzka', date: '2026-11-26', time: '15:00', minutes: 30 })

const count = async (table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n

describe('sendLeadEmail', () => {
  it('pošle e-mail na adresu uloženého kontaktu a zapíše to do historie', async () => {
    const leadId = await lead()
    const result = await sendLeadEmail(valid(ref('lead', leadId)))

    expect(result).toEqual({ ok: true, message: 'E-mail odeslán.' })
    expect(requireAuth).toHaveBeenCalled()
    expect(sendPlainEmail).toHaveBeenCalledWith({
      to: 'jan@example.cz',
      subject: 'Nabídka na tvorbu webu - Kryštof Sobotka',
      text: 'Dobrý den,\n\nposílám nabídku.',
    })
    const row = await db.query<{ sent: boolean }>(`SELECT portfolio_sent_at IS NOT NULL AS sent FROM client_leads WHERE id = $1`, [leadId])
    expect(row.rows[0].sent).toBe(true)
    const note = await db.query<{ content: string }>(`SELECT content FROM lead_notes WHERE lead_id = $1`, [leadId])
    expect(note.rows[0].content).toContain('Nabídka na tvorbu webu')
  })

  it('adresát z prohlížeče se nebere: pole `to` se ignoruje', async () => {
    const leadId = await lead()
    await sendLeadEmail({ ...valid(ref('lead', leadId)), to: 'cizi@example.com' })
    expect(vi.mocked(sendPlainEmail).mock.calls[0]![0].to).toBe('jan@example.cz')
  })

  it('když e-mail neodejde, nic se do historie nezapíše', async () => {
    const leadId = await lead()
    vi.mocked(sendPlainEmail).mockResolvedValue(false)

    const result = await sendLeadEmail(valid(ref('lead', leadId)))
    expect(result.ok).toBe(false)
    expect(await count('lead_notes')).toBe(0)
    expect((await db.query<{ sent: boolean }>(`SELECT portfolio_sent_at IS NOT NULL AS sent FROM client_leads`)).rows[0].sent).toBe(false)
  })

  it('odmítne kontakt bez e-mailu, neexistující kontakt a nedopsané místo v závorkách', async () => {
    const bez = await lead(null)
    expect(await sendLeadEmail(valid(ref('lead', bez)))).toEqual({ ok: false, error: 'Kontakt nemá vyplněný e-mail.' })
    for (const kind of ['lead', 'contact', 'outreach'] as const) {
      expect(await sendLeadEmail(valid(ref(kind, '00000000-0000-0000-0000-000000000000')))).toEqual({
        ok: false,
        error: 'Kontakt nenalezen.',
      })
    }

    const leadId = await lead()
    const rozepsane = await sendLeadEmail(valid(ref('lead', leadId), { body: 'Dobrý den, [Sem dopište cenu.]' }))
    expect(rozepsane.ok).toBe(false)
    expect(sendPlainEmail).not.toHaveBeenCalled()
  })

  it('ověřuje vstup: předmět na jeden řádek, neznámá šablona a druh, špatné id', async () => {
    const leadId = await lead()
    const target = ref('lead', leadId)
    expect((await sendLeadEmail(valid(target, { subject: 'Ahoj\nBcc: x@y.cz' }))).ok).toBe(false)
    expect((await sendLeadEmail(valid(target, { template: 'neznama' }))).ok).toBe(false)
    expect((await sendLeadEmail(valid({ kind: 'invoice' as Kind, id: leadId }))).ok).toBe(false)
    expect((await sendLeadEmail(valid(ref('lead', 'neni-uuid')))).ok).toBe(false)
    expect((await sendLeadEmail(valid(target, { body: '   ' }))).ok).toBe(false)
    expect(sendPlainEmail).not.toHaveBeenCalled()
  })

  describe('kontakt z Kontaktů', () => {
    it('pošle na e-mail kontaktu a historii zapíše k jeho otevřenému řádku v Hovorech', async () => {
      const contactId = await contact()
      const leadId = await lead('jine@example.cz')
      await db.query(`UPDATE client_leads SET contact_id = $1 WHERE id = $2`, [contactId, leadId])

      expect((await sendLeadEmail(valid(ref('contact', contactId)))).ok).toBe(true)
      expect(vi.mocked(sendPlainEmail).mock.calls[0]![0].to).toBe('jana@example.cz')
      expect(await count('lead_notes')).toBe(1)
    })

    it('bez řádku v Hovorech e-mail odejde, ale nic se kvůli němu nezakládá', async () => {
      const contactId = await contact()
      expect((await sendLeadEmail(valid(ref('contact', contactId)))).ok).toBe(true)
      expect(await count('client_leads')).toBe(0)
      expect(await count('lead_notes')).toBe(0)
    })
  })

  describe('firma od AI asistenta', () => {
    it('obyčejný e-mail firmu nepřevezme', async () => {
      const outreachId = await outreach()
      expect((await sendLeadEmail(valid(ref('outreach', outreachId)))).ok).toBe(true)
      expect(vi.mocked(sendPlainEmail).mock.calls[0]![0].to).toBe('dilna@example.cz')
      const row = (await db.query<{ handled_at: string | null }>(`SELECT handled_at FROM outreach_leads`)).rows[0]
      expect(row.handled_at).toBeNull()
      expect(await count('client_leads')).toBe(0)
    })
  })

  // R-177 (SC02, D-S4): šablona Schůzka jde formulářem schůzky se „Zpět",
  // okno e-mailu samo nic neposílá ani nezakládá.
  it('šablona Schůzka nic neodešle hned: žádný e-mail, žádná schůzka, nic v Hovorech', async () => {
    for (const kind of ['lead', 'contact', 'outreach'] as const) {
      const targetId = kind === 'lead' ? await lead() : kind === 'contact' ? await contact() : await outreach()
      const before = await count('client_leads')
      const result = await sendLeadEmail(meeting(ref(kind, targetId)))
      expect(result.ok).toBe(false)
      expect(await count('client_leads')).toBe(before)
    }
    expect(sendPlainEmail).not.toHaveBeenCalled()
    expect(sendLeadMeetingEmail).not.toHaveBeenCalled()
    expect((await db.query<{ handled_at: string | null }>(`SELECT handled_at FROM outreach_leads`)).rows[0].handled_at).toBeNull()
  })
})
