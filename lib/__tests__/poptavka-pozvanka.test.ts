import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Potvrzení poptávky pozve klienta do prostoru (R-161).
 *
 * Kliknutí na Potvrdit založí klientovi prostor, propojí zakázku a pošle
 * pozvánku vázanou na e-mail z poptávky. Přístup si klient vytvoří jen s tímhle
 * e-mailem (hook Supabase, `portal.redeem_invite`) a do prostoru se pak
 * přihlásí jen s ním (`portal.member_lookup` z migrace 146).
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (dir: string, file: string) => fs.readFileSync(path.join(ROOT, dir, file), 'utf8')

let db: PGlite
const afterQueue: (() => Promise<void>)[] = []
const brandedMock = vi.fn()
const vizeonMock = vi.fn()
let claims: { sub: string; email?: string } | null = null
let without146 = false

const toText = (strings: TemplateStringsArray, params: unknown[]) =>
  strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')

vi.mock('@/lib/auth', () => ({
  getAdminSession: async () => ({ email: 'admin@example.cz' }),
  adminActorEmail: async () => 'admin@example.cz',
  requireAuth: async () => ({ user: { email: 'admin@example.cz' } }),
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
// Výběr prostoru (Z2) čte cookie; tady žádná není.
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/server', () => ({ after: (fn: () => Promise<void>) => afterQueue.push(fn) }))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => (await db.query(toText(strings, params), params)).rows,
}))
vi.mock('@/lib/email', () => ({ sendBrandedEmail: (...a: unknown[]) => brandedMock(...a) }))
vi.mock('@/lib/admin/vizeon-mail', () => ({
  vizeonMailConfigured: () => Boolean(process.env.VIZEON_RESEND_API_KEY),
  sendVizeonMail: (...a: unknown[]) => vizeonMock(...a),
}))
vi.mock('@/lib/invoices', () => ({ parseInvoiceForm: vi.fn(), insertInvoice: vi.fn() }))
vi.mock('@/lib/admin/surveys', () => ({ SURVEY_SEND_DELAY_MS: 0, sendSurveyRequest: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getClaims: async () => ({ data: claims ? { claims } : null, error: null }) },
  }),
}))
vi.mock('@/lib/portal/db', () => ({
  portalSystem: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = toText(strings, params)
    if (without146 && /member_lookup\(\$1, \$2\)/.test(text)) {
      throw Object.assign(new Error('function portal.member_lookup(text, text) does not exist'), { code: '42883' })
    }
    return (await db.query(text, params)).rows
  },
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { confirmWebLead } from '@/app/actions'
import { hashInviteCode } from '@/lib/portal/invite'
import { decideSignup, inviteEmailByHash, INVITE_METADATA_KEY } from '@/lib/supabase/signup-hook'
import { getPortalContext } from '@/lib/portal/context'
import { renderPortalInviteEmail } from '@/lib/portal/invite-email'
import type { VizeonMail } from '@/lib/admin/vizeon-mail'

const LEAD = '00000000-0000-4000-8000-0000000000a1'
const OTHER = '00000000-0000-4000-8000-0000000000b1'

const ENV = {
  PORTAL_INVITE_PEPPER: 'p'.repeat(40),
  NEXT_PUBLIC_APP_URL: 'https://www.zakaziq.cz',
  VIZEON_RESEND_API_KEY: 'test-klic',
  ADMIN_EMAIL: 'admin@example.cz',
  VIZEON_ADMIN_EMAIL: 'admin@example.cz',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
}
const saved: Record<string, string | undefined> = {}

beforeAll(async () => {
  for (const [k, v] of Object.entries(ENV)) {
    saved[k] = process.env[k]
    process.env[k] = v
  }
  db = new PGlite()
  await db.exec(`
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      description text, service_type text, lead_origin text, status text NOT NULL DEFAULT 'new',
      progress integer NOT NULL DEFAULT 0, deadline date, project_url text, price numeric, notes text,
      public_token uuid DEFAULT gen_random_uuid(), updated_at timestamptz NOT NULL DEFAULT now(),
      lead_confirmed boolean NOT NULL DEFAULT false,
      -- Na produkci počítaný sloupec (migrace 102): potvrzená poptávka už nečeká.
      lead_pending boolean GENERATED ALWAYS AS (lead_origin IS NOT NULL AND NOT lead_confirmed) STORED
    )
  `)
  await db.exec('CREATE TABLE client_feedback (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, nps integer NOT NULL, content text, created_at timestamptz DEFAULT now())')
  await db.exec(read('migrations', '018_notifications.sql'))
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await db.exec(read('migrations', '096_portal_requests_messages.sql'))
  await db.exec(read('migrations', '113_portal_supabase_auth.sql'))
  await db.exec(read('migrations', '146_portal_prihlaseni_emailem.sql'))
  // Idempotence: druhý běh nesmí spadnout.
  await db.exec(read('migrations', '146_portal_prihlaseni_emailem.sql'))
  setAdminDbForTests(pgliteAdminDriver(db))
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  await db.close()
})

beforeEach(async () => {
  afterQueue.length = 0
  brandedMock.mockReset().mockResolvedValue(true)
  vizeonMock.mockReset().mockResolvedValue({ ok: true, id: 'resend-1' })
  claims = null
  without146 = false
  await db.exec(`
    DELETE FROM notifications;
    DELETE FROM portal.invites; DELETE FROM portal.members; DELETE FROM portal.projects; DELETE FROM portal.clients;
    DELETE FROM projects;
  `)
  await db.query(
    `INSERT INTO projects (id, client_name, client_email, description, service_type, lead_origin) VALUES
      ($1, 'Kavárna Novák', ' Jan@Example.cz ', 'Chci nový web', 'Webové stránky', 'vizeon'),
      ($2, 'Jiná firma', 'eva@example.cz', NULL, NULL, 'vizeon')`,
    [LEAD, OTHER],
  )
})

async function runAfter() {
  for (const fn of afterQueue.splice(0)) await fn()
}

/** Kód pozvánky z odkazu v odeslaném e-mailu (v databázi je jen jeho otisk). */
function codeFromMail(mail: VizeonMail): string {
  const m = /\/klient\/pozvanka\/(zi_[A-Za-z0-9]+)/.exec(String(mail.text))
  if (!m) throw new Error('V e-mailu chybí odkaz s pozvánkou')
  return m[1]
}

const count = async (table: string, where = 'true') =>
  Number(((await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`)).rows[0] as { n: number }).n)

describe('potvrzení poptávky pošle pozvánku do prostoru (R-161)', () => {
  it('založí prostor, propojí zakázku a pozvánku pošle na e-mail z poptávky', async () => {
    expect(await confirmWebLead(LEAD)).toEqual({ portal: 'invited' })

    expect(((await db.query(`SELECT name FROM portal.clients`)).rows)).toEqual([{ name: 'Kavárna Novák' }])
    expect(await count('portal.projects', `id = '${LEAD}'`)).toBe(1)
    const invites = (await db.query(`SELECT email, role FROM portal.invites`)).rows
    expect(invites).toEqual([{ email: 'jan@example.cz', role: 'owner' }])

    await runAfter()
    // Klient dostane jediný e-mail: potvrzení s pozvánkou z krystof@vizeon.cz.
    expect(vizeonMock).toHaveBeenCalledTimes(1)
    const mail = vizeonMock.mock.calls[0][0] as VizeonMail
    expect(mail.to).toBe('jan@example.cz')
    expect(mail.subject).toBe('Vaše poptávka je potvrzená')
    expect(mail.text).toContain('„Webové stránky“')
    expect(mail.text).toContain('Vytvořit přístup: https://www.zakaziq.cz/klient/pozvanka/zi_')
    expect(mail.text).toContain('jen s adresou jan@example.cz a stejnou adresou se pak budete přihlašovat')
    // Starý e-mail s odkazem na /p/<token> už klientovi nejde, jen admin dostane oznámení.
    expect(brandedMock).toHaveBeenCalledTimes(1)
    expect(brandedMock.mock.calls[0][0]).toMatchObject({ to: 'admin@example.cz' })
  })

  it('přístup jde vytvořit jen s e-mailem z pozvánky', async () => {
    await confirmWebLead(LEAD)
    await runAfter()
    const hash = hashInviteCode(codeFromMail(vizeonMock.mock.calls[0][0] as VizeonMail))
    const meta = { [INVITE_METADATA_KEY]: hash }

    expect(await decideSignup({ user: { email: 'cizi@example.cz', user_metadata: meta } }, inviteEmailByHash)).toEqual({
      allow: false,
      message: 'Registrace je jen na pozvánku.',
    })
    expect(await decideSignup({ user: { email: 'JAN@example.cz', user_metadata: meta } }, inviteEmailByHash)).toEqual({
      allow: true,
    })

    // Pozvánku neuplatní ani přihlášený člověk s jiným e-mailem.
    const other = await db.query(`SELECT portal.redeem_invite($1, 'user-cizi', 'cizi@example.cz', NULL) AS c`, [hash])
    expect((other.rows[0] as { c: string | null }).c).toBeNull()
    const ok = await db.query(`SELECT portal.redeem_invite($1, 'user-jan', 'jan@example.cz', 'Jan') AS c`, [hash])
    expect((ok.rows[0] as { c: string | null }).c).not.toBeNull()
  })

  it('do prostoru pustí jen e-mail, na který přišla pozvánka', async () => {
    await confirmWebLead(LEAD)
    await runAfter()
    const hash = hashInviteCode(codeFromMail(vizeonMock.mock.calls[0][0] as VizeonMail))
    await db.query(`SELECT portal.redeem_invite($1, 'user-jan', 'jan@example.cz', 'Jan')`, [hash])

    claims = { sub: 'user-jan', email: 'Jan@Example.cz' }
    expect(await getPortalContext()).toMatchObject({ userId: 'user-jan', role: 'owner', clientName: 'Kavárna Novák' })

    // Stejný účet, ale e-mail změněný mimo aplikaci (API Supabase): bez přístupu.
    claims = { sub: 'user-jan', email: 'jinak@example.cz' }
    expect(await getPortalContext()).toBeNull()
    claims = { sub: 'user-jan' }
    expect(await getPortalContext()).toBeNull()
  })

  it('bez migrace 146 platí dosavadní hledání podle účtu', async () => {
    await confirmWebLead(LEAD)
    await runAfter()
    const hash = hashInviteCode(codeFromMail(vizeonMock.mock.calls[0][0] as VizeonMail))
    await db.query(`SELECT portal.redeem_invite($1, 'user-jan', 'jan@example.cz', 'Jan')`, [hash])

    without146 = true
    claims = { sub: 'user-jan', email: 'jan@example.cz' }
    expect(await getPortalContext()).toMatchObject({ userId: 'user-jan', clientName: 'Kavárna Novák' })
  })

  it('e-mail, který už má jiný prostor, potichu nepřipojí a pošle potvrzení jako dřív', async () => {
    await db.query(`INSERT INTO portal.clients (id, name) VALUES ('00000000-0000-4000-8000-00000000c001', 'Novák s.r.o.')`)
    await db.query(
      `INSERT INTO portal.members (client_id, clerk_user_id, email, role) VALUES ('00000000-0000-4000-8000-00000000c001', 'user-jan', 'jan@example.cz', 'owner')`,
    )

    expect(await confirmWebLead(LEAD)).toEqual({ portal: 'known', clientName: 'Novák s.r.o.' })
    expect(await count('portal.projects')).toBe(0)
    expect(await count('portal.invites')).toBe(0)

    await runAfter()
    expect(vizeonMock).not.toHaveBeenCalled()
    expect(brandedMock).toHaveBeenCalledTimes(2)
    const client = brandedMock.mock.calls[0][0] as { to: string; ctas: { href: string }[] }
    expect(client.to).toBe(' Jan@Example.cz ')
    expect(client.ctas[0].href).toMatch(/\/p\//)
  })

  it('poptávku bez e-mailu potvrdí bez prostoru', async () => {
    await db.query(`UPDATE projects SET client_email = NULL WHERE id = $1`, [OTHER])
    expect(await confirmWebLead(OTHER)).toEqual({ portal: 'no_email' })
    expect(await count('portal.clients')).toBe(0)
  })

  it('e-mail administrace do prostoru nepozve', async () => {
    await db.query(`UPDATE projects SET client_email = 'ADMIN@example.cz' WHERE id = $1`, [OTHER])
    expect(await confirmWebLead(OTHER)).toEqual({ portal: 'no_email' })
    expect(await count('portal.invites')).toBe(0)
  })

  it('potvrzenou poptávku podruhé nepotvrdí a druhou pozvánku nepošle', async () => {
    await confirmWebLead(LEAD)
    await expect(confirmWebLead(LEAD)).rejects.toThrow('už je potvrzená')
    expect(await count('portal.invites')).toBe(1)
  })

  it('text e-mailu: adresa i odkaz jsou escapované', () => {
    const mail = renderPortalInviteEmail({
      kind: 'confirmed',
      projectTitle: 'Web <b>',
      url: 'https://www.zakaziq.cz/klient/pozvanka/zi_abc',
      email: 'jan"<x>@example.cz',
      expiresAt: new Date('2026-12-12T10:00:00Z'),
    })
    expect(mail.html).not.toContain('<b>')
    expect(mail.html).not.toContain('<x>')
    expect(mail.text).toContain('Odkaz platí do 12. 12. 2026')
  })
})
