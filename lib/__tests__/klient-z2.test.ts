import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Z2: limit pokusů o přihlášení do klientského prostoru a člověk ve víc firmách.
 *
 * (1) Supabase vidí jen IP Vercelu, takže pokusy počítáme sami: na IP člověka
 *     a na e-mail, jako Workspace (R-154). Výpadek počítadla přihlášení neblokuje.
 * (2) Kdo je členem dvou prostorů, vybere si firmu. Výběr je v cookie, ale platí
 *     jen pro vlastní prostor; zakázka z jiné firmy se najde pod RLS té firmy.
 * (3) Admin smí při pozvání výslovně založit nový prostor pro stejný e-mail.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (dir: string, file: string) => fs.readFileSync(path.join(ROOT, dir, file), 'utf8')

let db: PGlite
let claims: { sub: string; email?: string } | null = null
let cookieValue: string | undefined
const setCookie = vi.fn()
const signIn = vi.fn()
const limited = vi.fn()
const recorded = vi.fn()
let ip = '203.0.113.7'

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (cookieValue === undefined ? undefined : { value: cookieValue }),
    set: (...a: unknown[]) => setCookie(...a),
    delete: vi.fn(),
  }),
  headers: async () => new Headers({ 'x-vercel-forwarded-for': ip }),
}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { to })
  },
  notFound: () => {
    throw Object.assign(new Error('NEXT_NOT_FOUND'), { notFound: true })
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/auth', () => ({
  getAdminSession: async () => ({ email: 'admin@example.cz' }),
  adminActorEmail: async () => 'admin@example.cz',
  requireAuth: async () => ({ user: { email: 'admin@example.cz' } }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getClaims: async () => ({ data: claims ? { claims } : null, error: null }),
      signInWithPassword: (...a: unknown[]) => signIn(...a),
    },
  }),
}))
vi.mock('@/lib/api-rate-limit', () => ({
  isApiRateLimited: (...a: unknown[]) => limited(...a),
  recordApiRequest: (...a: unknown[]) => recorded(...a),
}))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))

import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { setPortalDriverForTests, type PortalRow } from '@/lib/portal/db'
import {
  getPortalContext,
  isOwnSpace,
  listPortalSpaces,
  otherSpaceOfProject,
  pickMembership,
  PORTAL_SPACE_COOKIE,
} from '@/lib/portal/context'
import { AUTH_LIMITS, emailLimitKey, tooManyAuthAttempts } from '@/lib/portal/auth-limits'
import { signInClient, switchClientSpace } from '@/app/klient/actions'
import { inviteToClientSpace } from '@/app/portal-admin-actions'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'
const PA = '00000000-0000-4000-8000-0000000000a1'
const PB = '00000000-0000-4000-8000-0000000000b1'
const PC = '00000000-0000-4000-8000-0000000000c1'
const PNEW = '00000000-0000-4000-8000-0000000000d1'

const ENV = {
  PORTAL_INVITE_PEPPER: 'p'.repeat(40),
  NEXT_PUBLIC_APP_URL: 'https://www.zakaziq.cz',
  ADMIN_EMAIL: 'admin@example.cz',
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
      description text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      updated_at timestamptz NOT NULL DEFAULT now()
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
  await db.exec('CREATE ROLE portal_app NOLOGIN')
  await db.exec('GRANT USAGE ON SCHEMA portal TO portal_app')
  await db.exec('GRANT SELECT ON portal.projects TO portal_app')
  await db.exec('GRANT EXECUTE ON FUNCTION portal.member_lookup(text, text) TO portal_app')

  await db.query(
    `INSERT INTO projects (id, client_name, client_email, description) VALUES
      ($1, 'Kavárna Novák', 'jan@example.cz', 'Web'),
      ($2, 'Pekárna Nová', 'jan@example.cz', 'E-shop'),
      ($3, 'Cizí firma', 'eva@example.cz', 'Web'),
      ($4, 'Truhlárna Jan', 'jan@example.cz', 'Web')`,
    [PA, PB, PC, PNEW],
  )
  await db.query("INSERT INTO portal.clients (id, name, created_at) VALUES ($1, 'Kavárna', now() - interval '2 days'), ($2, 'Pekárna', now() - interval '1 day'), ($3, 'Cizí', now())", [A, B, C])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [B, PB])
  await db.query('SELECT portal.link_project($1, $2)', [C, PC])
  // Jan je ve Kavárně (dřív) i v Pekárně; Eva jen v cizí firmě.
  await db.query(
    `INSERT INTO portal.members (client_id, clerk_user_id, email, role, created_at) VALUES
      ($1, 'user-jan', 'jan@example.cz', 'owner', now() - interval '2 days'),
      ($2, 'user-jan', 'jan@example.cz', 'member', now() - interval '1 day'),
      ($3, 'user-eva', 'eva@example.cz', 'owner', now())`,
    [A, B, C],
  )

  setAdminDbForTests(pgliteAdminDriver(db))
  setPortalDriverForTests({
    async transaction(queries) {
      await db.exec('BEGIN')
      try {
        await db.exec('SET LOCAL ROLE portal_app')
        const out: PortalRow[][] = []
        for (const q of queries) out.push((await db.query(q.text, [...q.params])).rows as PortalRow[])
        await db.exec('COMMIT')
        return out
      } catch (err) {
        await db.exec('ROLLBACK')
        throw err
      }
    },
  })
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setPortalDriverForTests(null)
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  await db.close()
})

beforeEach(() => {
  claims = null
  cookieValue = undefined
  ip = '203.0.113.7'
  setCookie.mockReset()
  signIn.mockReset().mockResolvedValue({ error: null })
  limited.mockReset().mockResolvedValue(false)
  recorded.mockReset().mockResolvedValue(undefined)
})

describe('limit pokusů o přihlášení (Z2)', () => {
  it('klíč e-mailu je HMAC: bez velikosti písmen, bez čitelného e-mailu', () => {
    const k = emailLimitKey(' Jan@Example.cz ')
    expect(k).toBe(emailLimitKey('jan@example.cz'))
    expect(k).toMatch(/^e:[0-9a-f]{40}$/)
    expect(k).not.toContain('jan')
    expect(k).not.toBe(emailLimitKey('eva@example.cz'))
  })

  it('počítá IP i e-mail a každý pokus zapíše', async () => {
    expect(await tooManyAuthAttempts(AUTH_LIMITS.passwordPerIp, 'jan@example.cz')).toBe(false)
    expect(limited).toHaveBeenNthCalledWith(1, 'klient-auth-pass-ip', '203.0.113.7', 10, 20)
    expect(limited).toHaveBeenNthCalledWith(2, 'klient-auth-email', emailLimitKey('jan@example.cz'), 10, 10)
    expect(recorded).toHaveBeenCalledTimes(2)
  })

  it('přes limit na IP se Supabase vůbec nevolá', async () => {
    limited.mockImplementation(async (endpoint: string) => endpoint === 'klient-auth-pass-ip')
    expect(await signInClient('jan@example.cz', 'heslo-123456')).toEqual({ ok: false, error: expect.stringContaining('Moc pokusů') })
    expect(signIn).not.toHaveBeenCalled()
  })

  it('přes limit na e-mail taky (zkoušení hesla jednoho účtu z mnoha IP)', async () => {
    limited.mockImplementation(async (endpoint: string) => endpoint === 'klient-auth-email')
    ip = '198.51.100.99'
    expect((await signInClient('jan@example.cz', 'heslo-123456')).ok).toBe(false)
    expect(signIn).not.toHaveBeenCalled()
  })

  it('výpadek počítadla přihlášení nezablokuje', async () => {
    limited.mockRejectedValue(new Error('neon down'))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await signInClient('jan@example.cz', 'heslo-123456')).toEqual({ ok: true })
    expect(signIn).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('nesmyslný e-mail se nepočítá ani nevolá Supabase', async () => {
    expect((await signInClient('ne-email', 'x')).ok).toBe(false)
    expect(limited).not.toHaveBeenCalled()
    expect(signIn).not.toHaveBeenCalled()
  })
})

describe('výběr prostoru (Z2)', () => {
  it('pickMembership: vybraný prostor, jinak nejstarší', () => {
    const rows = [{ client_id: A }, { client_id: B }]
    expect(pickMembership(rows, null)?.client_id).toBe(A)
    expect(pickMembership(rows, B)?.client_id).toBe(B)
    expect(pickMembership(rows, C)?.client_id).toBe(A)
    expect(pickMembership([], A)).toBeUndefined()
  })

  it('bez výběru otevře nejstarší prostor a ví, že jsou dva', async () => {
    claims = { sub: 'user-jan', email: 'jan@example.cz' }
    expect(await getPortalContext()).toMatchObject({ clientId: A, clientName: 'Kavárna', role: 'owner', spaceCount: 2 })
    const spaces = await listPortalSpaces()
    expect(spaces.map((s) => [s.clientName, s.current])).toEqual([['Kavárna', true], ['Pekárna', false]])
  })

  it('cookie s vlastním prostorem přepne, s cizím id nic neotevře', async () => {
    claims = { sub: 'user-jan', email: 'jan@example.cz' }
    cookieValue = B
    expect(await getPortalContext()).toMatchObject({ clientId: B, clientName: 'Pekárna', role: 'member' })
    cookieValue = C // prostor jiné firmy
    expect(await getPortalContext()).toMatchObject({ clientId: A })
    cookieValue = 'nesmysl'
    expect(await getPortalContext()).toMatchObject({ clientId: A })
    // Eva s cookie Janova prostoru je pořád jen ve své firmě.
    claims = { sub: 'user-eva', email: 'eva@example.cz' }
    cookieValue = A
    expect(await getPortalContext()).toMatchObject({ clientId: C, spaceCount: 1 })
  })

  it('přepnutí z formuláře uloží jen vlastní prostor', async () => {
    claims = { sub: 'user-jan', email: 'jan@example.cz' }
    const form = (id: string) => {
      const f = new FormData()
      f.set('clientId', id)
      return f
    }
    await expect(switchClientSpace(form(B))).rejects.toMatchObject({ to: '/klient' })
    expect(setCookie).toHaveBeenCalledWith(PORTAL_SPACE_COOKIE, B, expect.objectContaining({ httpOnly: true, sameSite: 'lax' }))
    setCookie.mockReset()
    await expect(switchClientSpace(form(C))).rejects.toMatchObject({ to: '/klient' })
    expect(setCookie).not.toHaveBeenCalled()
    expect(await isOwnSpace(C)).toBe(false)
  })

  it('zakázku z jiné vlastní firmy najde pod RLS té firmy, cizí ne', async () => {
    claims = { sub: 'user-jan', email: 'jan@example.cz' }
    expect(await otherSpaceOfProject(PB)).toBe(B)
    expect(await otherSpaceOfProject(PA)).toBeNull() // ta je v právě otevřené firmě
    expect(await otherSpaceOfProject(PC)).toBeNull() // cizí firma
    expect(await otherSpaceOfProject('nesmysl')).toBeNull()
  })
})

describe('pozvání do nového prostoru pro známý e-mail (Z2)', () => {
  it('bez volby se ptá, s volbou „nový prostor" založí samostatnou firmu', async () => {
    const ask = await inviteToClientSpace(PNEW, { company: 'Truhlárna Jan', email: 'jan@example.cz' })
    expect(ask).toMatchObject({ success: false, confirmClient: { id: B, name: 'Pekárna' } })

    const res = await inviteToClientSpace(PNEW, { company: 'Truhlárna Jan', email: 'jan@example.cz', newSpace: true })
    expect(res.success).toBe(true)
    if (!res.success) return
    expect(res.mode).toBe('invite')
    const linked = (await db.query<{ client_id: string; name: string }>('SELECT p.client_id, c.name FROM portal.projects p JOIN portal.clients c ON c.id = p.client_id WHERE p.id = $1', [PNEW])).rows
    expect(linked).toHaveLength(1)
    expect(linked[0].name).toBe('Truhlárna Jan')
    expect([A, B, C]).not.toContain(linked[0].client_id)
    const invite = (await db.query('SELECT client_id, lower(email) AS email FROM portal.invites WHERE used_at IS NULL')).rows
    expect(invite).toEqual([{ client_id: linked[0].client_id, email: 'jan@example.cz' }])
    // Zakázky Kavárny a Pekárny zůstaly, kde byly.
    expect((await db.query('SELECT count(*)::int AS n FROM portal.projects WHERE client_id IN ($1, $2)', [A, B])).rows[0]).toEqual({ n: 2 })
  })
})
