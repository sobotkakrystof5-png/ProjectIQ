import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth', () => ({ adminActorEmail: async () => 'krystof@vizeon.cz' }))
const notified = vi.hoisted(() => [] as { type: string; title: string }[])
vi.mock('@/lib/notifications', () => ({
  createNotification: async (n: { type: string; title: string }) => void notified.push({ type: n.type, title: n.title }),
}))
const cancelled = vi.hoisted(() => [] as string[])
vi.mock('@/lib/admin/deferred', () => ({
  cancelDeferred: async (kind: string, refId: string) => {
    cancelled.push(`${kind}:${refId}`)
    return 1
  },
}))
vi.mock('@/lib/portal/client-space-invite', () => ({ portalAppUrl: () => 'https://www.zakaziq.cz' }))

import { setAdminDbForTests } from '@/lib/admin/db'
import {
  assignProject,
  deliverTeamInvite,
  inviteTeamMember,
  listTeamMembers,
  projectTeam,
  restoreMemberStatus,
  setMemberEnabled,
  undoTeamInvite,
} from '@/lib/admin/team/service'
import { memberLine } from '@/lib/admin/team/model'
import { renderTeamInviteEmail } from '@/lib/admin/team/invite-email'
import { hashTeamInviteCode } from '@/lib/team/invite'
import { decideSignup, TEAM_INVITE_METADATA_KEY } from '@/lib/supabase/signup-hook'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Tým (R-214, TM01): člověk z týmu vidí jen přidělené zakázky, nikdy peníze,
 * vypnutý a přeřazený nevidí nic, role team_app nemá přístup do public ani do
 * tabulek team. Pozvánka je jednorázová a vázaná na e-mail.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PC = 'cccccccc-0000-4000-8000-0000000000c1'

let db: PGlite

/** Dotaz rolí team_app s nastaveným člověkem (jako lib/team/db.ts). */
async function asMember(memberId: string | null, text: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE team_app')
    if (memberId !== null) await db.query("SELECT set_config('app.member_id', $1, true)", [memberId])
    const res = await db.query(text, params)
    await db.exec('COMMIT')
    return res.rows as Record<string, unknown>[]
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

async function asRole(role: string, text: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec(`SET LOCAL ROLE ${role}`)
    const res = await db.query(text, params)
    await db.exec('COMMIT')
    return res.rows as Record<string, unknown>[]
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')
const ids = (rows: Record<string, unknown>[]) => rows.map((r) => String(r.id)).sort()

beforeAll(async () => {
  process.env.TEAM_INVITE_PEPPER = 'x'.repeat(40)
  process.env.ADMIN_EMAIL = 'krystof@vizeon.cz'
  delete process.env.VIZEON_RESEND_API_KEY
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app NOLOGIN;
    CREATE ROLE team_app NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    -- Supabase dává rolím API právo na nové funkce; migrace je musí odebrat.
    ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL DEFAULT '', company text,
      description text, service_type text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, closed_at timestamptz, client_email text, client_phone text,
      price numeric, paid boolean NOT NULL DEFAULT false, deposit_amount numeric, notes text, public_token text
    );
    GRANT SELECT, INSERT, UPDATE, DELETE ON projects TO admin_app;
  `)
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  const migration = read('migrations', '195_tym.sql')
  await db.exec(migration)
  // Idempotence: druhý běh nesmí spadnout ani nic zdvojit.
  await db.exec(migration)

  setAdminDbForTests(pgliteAdminDriver(db))
})

afterAll(async () => {
  setAdminDbForTests(null)
  await db.close()
})

beforeEach(async () => {
  notified.length = 0
  cancelled.length = 0
  await db.exec(`
    UPDATE projects SET team_member_id = NULL;
    DELETE FROM team.audit; DELETE FROM team.assignments; DELETE FROM team.invites; DELETE FROM team.members;
    DELETE FROM projects;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, status, activated_at) VALUES
      ($1, 'user-a', 'petr@example.cz', 'Petr Novák', 'active', now()),
      ($2, 'user-b', 'jana@example.cz', 'Jana Malá', 'active', now())`,
    [MA, MB],
  )
  await db.query(
    `INSERT INTO projects (id, client_name, company, description, price, paid, deposit_amount, notes, public_token,
                           client_email, client_phone, team_member_id) VALUES
      ($1, 'Salon Anna', 'Salon Anna s.r.o.', 'Web', 25000, true, 12500, 'interní: sleva', 'tok-a', 'anna@example.cz', '+420777000111', $3),
      ($2, 'Barber B', NULL, 'E-shop', 60000, false, 30000, 'interní', 'tok-b', 'b@example.cz', NULL, $4),
      ($5, 'Bez týmu', NULL, 'Web', 10000, false, NULL, NULL, 'tok-c', NULL, NULL, NULL)`,
    [PA, PB, MA, MB, PC],
  )
})

describe('migrace a role', () => {
  it('team_app nečte public ani tabulky team napřímo', async () => {
    expect(await code(asMember(MA, 'SELECT * FROM projects'))).toBe('42501')
    expect(await code(asMember(MA, 'SELECT * FROM team.members'))).toBe('42501')
    expect(await code(asMember(MA, 'SELECT * FROM team.invites'))).toBe('42501')
    expect(await code(asMember(MA, 'SELECT * FROM team.audit'))).toBe('42501')
  })

  it('role API Supabase ani PUBLIC funkce týmu nespustí', async () => {
    expect(await code(asRole('anon', 'SELECT * FROM team.my_projects()'))).toBe('42501')
    expect(await code(asRole('authenticated', 'SELECT * FROM team.member_lookup($1, $2)', ['user-a', 'petr@example.cz']))).toBe('42501')
  })

  it('admin_app spravuje lidi, záznam akcí jen čte', async () => {
    const rows = await asRole('admin_app', 'SELECT count(*)::int AS n FROM team.members')
    expect(rows[0].n).toBe(2)
    expect(await code(asRole('admin_app', `INSERT INTO team.audit (action) VALUES ('podvrh')`))).toBe('42501')
  })

  it('druhý běh migrace nezdvojil politiky ani druh odkladu', async () => {
    const pol = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'team'`)
    expect(pol.rows[0].n).toBe(4)
    await db.query(`INSERT INTO admin_deferred (kind, ref_id, dedupe_key, payload, send_after) VALUES ('team_invite', $1, $2, '{}', now())`, [
      PA,
      `team_invite:${PA}`,
    ])
  })
})

describe('oddělení lidí', () => {
  it('každý vidí jen svou zakázku', async () => {
    expect(ids(await asMember(MA, 'SELECT * FROM team.my_projects()'))).toEqual([PA])
    expect(ids(await asMember(MB, 'SELECT * FROM team.my_projects()'))).toEqual([PB])
    expect(await asMember(MA, 'SELECT * FROM team.project($1)', [PB])).toEqual([])
    expect(await asMember(MA, 'SELECT * FROM team.project($1)', [PC])).toEqual([])
    const own = await asMember(MA, 'SELECT * FROM team.project($1)', [PA])
    expect(own[0].client_email).toBe('anna@example.cz')
    expect(own[0].client_phone).toBe('+420777000111')
  })

  it('bez člověka nebo s nesmyslem nevidí nic', async () => {
    expect(await asMember(null, 'SELECT * FROM team.my_projects()')).toEqual([])
    expect(await asMember('nesmysl', 'SELECT * FROM team.my_projects()')).toEqual([])
    expect(await asMember('99999999-0000-4000-8000-000000000999', 'SELECT * FROM team.my_projects()')).toEqual([])
  })

  it('vypnutý člověk nevidí nic hned, zapnutý zase vidí', async () => {
    const off = await setMemberEnabled(MA, false)
    expect(off).toEqual({ ok: true, previous: 'active' })
    expect(await asMember(MA, 'SELECT * FROM team.my_projects()')).toEqual([])
    expect(await asMember(MA, 'SELECT * FROM team.me()')).toEqual([])
    expect(await asMember(null, 'SELECT * FROM team.member_lookup($1, $2)', ['user-a', 'petr@example.cz'])).toEqual([])
    expect(await restoreMemberStatus(MA, 'active')).toEqual({ ok: true })
    expect(ids(await asMember(MA, 'SELECT * FROM team.my_projects()'))).toEqual([PA])
  })

  it('po přeřazení starý člověk nevidí nic a historie to drží', async () => {
    const res = await assignProject({ projectId: PA, memberId: MB })
    expect(res).toEqual({ ok: true, previous: MA, changed: true })
    expect(await asMember(MA, 'SELECT * FROM team.my_projects()')).toEqual([])
    expect(ids(await asMember(MB, 'SELECT * FROM team.my_projects()'))).toEqual([PA, PB])
    const hist = await db.query<{ from_member: string; to_member: string; changed_by: string }>(
      `SELECT from_member::text, to_member::text, changed_by FROM team.assignments WHERE project_id = $1`,
      [PA],
    )
    expect(hist.rows).toEqual([{ from_member: MA, to_member: MB, changed_by: 'krystof@vizeon.cz' }])
    // Stejný člověk znovu = žádná změna, žádný řádek historie.
    expect(await assignProject({ projectId: PA, memberId: MB })).toEqual({ ok: true, previous: MB, changed: false })
    expect(await assignProject({ projectId: PA, memberId: null })).toEqual({ ok: true, previous: MB, changed: true })
  })

  it('vypnutému člověku zakázku přidělit nejde', async () => {
    await setMemberEnabled(MB, false)
    const res = await assignProject({ projectId: PC, memberId: MB })
    expect(res.ok).toBe(false)
  })

  it('žádná funkce týmu nevrací peníze ani interní údaje (D-T2)', async () => {
    const fns = await db.query<{ proname: string; out: string[] | null }>(`
      SELECT p.proname, p.proargnames AS out FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'team'
    `)
    expect(fns.rows.length).toBeGreaterThanOrEqual(7)
    const forbidden = /price|paid|deposit|invoice|cost|payment|amount|offer|notes|token|estimated/i
    for (const f of fns.rows) {
      for (const name of f.out ?? []) expect(name, `${f.proname}.${name}`).not.toMatch(forbidden)
    }
    const row = (await asMember(MA, 'SELECT * FROM team.project($1)', [PA]))[0]
    for (const key of Object.keys(row)) expect(key).not.toMatch(forbidden)
  })
})

describe('záznam akcí', () => {
  it('team.log zapíše jen přihlášený aktivní člověk', async () => {
    expect(await code(asMember(null, `SELECT team.log('projekt.otevren', NULL, '{}')`))).toBe('42501')
    await asMember(MA, `SELECT team.log('projekt.otevren', $1, '{"x":1}')`, [PA])
    const rows = await db.query<{ member_id: string; action: string }>(`SELECT member_id::text, action FROM team.audit`)
    expect(rows.rows).toEqual([{ member_id: MA, action: 'projekt.otevren' }])
  })
})

describe('pozvánka', () => {
  it('pozvat, uplatnit jen se stejným e-mailem a jen jednou', async () => {
    const res = await inviteTeamMember({ name: 'Ondra Svoboda', email: ' Ondra@Example.cz ' })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.created).toBe(true)
    expect(res.emailScheduled).toBe(false)
    expect(res.url).toMatch(/^https:\/\/www\.zakaziq\.cz\/tym\/pozvanka\/zt_[A-Za-z0-9]{32}$/)
    const codeValue = res.url.split('/').pop() as string
    const hash = hashTeamInviteCode(codeValue)
    const stored = await db.query<{ code_hash: string; email: string }>(`SELECT code_hash, email FROM team.invites WHERE id = $1`, [res.inviteId])
    expect(stored.rows[0]).toEqual({ code_hash: hash, email: 'ondra@example.cz' })

    // Hook registrace pustí jen tentýž e-mail.
    const lookup = async (h: string) => (h === hash ? 'ondra@example.cz' : null)
    const payload = (email: string) => ({ user: { email, user_metadata: { [TEAM_INVITE_METADATA_KEY]: hash } } })
    expect(await decideSignup(payload('ondra@example.cz'), { [TEAM_INVITE_METADATA_KEY]: lookup })).toEqual({ allow: true })
    expect((await decideSignup(payload('cizi@example.cz'), { [TEAM_INVITE_METADATA_KEY]: lookup })).allow).toBe(false)

    const redeem = (email: string, user = 'user-o') =>
      asMember(null, 'SELECT team.redeem_invite($1, $2, $3) AS id', [hash, user, email]).then((r) => r[0].id)
    expect(await redeem('cizi@example.cz')).toBeNull()
    expect(await redeem('ondra@example.cz')).toBe(res.memberId)
    expect(await redeem('ondra@example.cz')).toBeNull()
    const lookedUp = await asMember(null, 'SELECT * FROM team.member_lookup($1, $2)', ['user-o', 'ONDRA@example.cz'])
    expect(lookedUp.map((r) => r.member_id)).toEqual([res.memberId])
    // Nový člověk nemá nic přiděleného.
    expect(await asMember(res.memberId, 'SELECT * FROM team.my_projects()')).toEqual([])
  })

  it('propadlá pozvánka a pozvánka vypnutého člověka neplatí', async () => {
    const res = await inviteTeamMember({ name: 'Eva', email: 'eva@example.cz' })
    if (!res.ok) throw new Error(res.error)
    const hash = hashTeamInviteCode(res.url.split('/').pop() as string)
    await db.query(`UPDATE team.invites SET expires_at = now() - interval '1 minute' WHERE id = $1`, [res.inviteId])
    expect((await asMember(null, 'SELECT team.redeem_invite($1, $2, $3) AS id', [hash, 'u-e', 'eva@example.cz']))[0].id).toBeNull()

    const again = await inviteTeamMember({ name: 'Eva', email: 'eva@example.cz' })
    if (!again.ok) throw new Error(again.error)
    expect(again.created).toBe(false)
    await setMemberEnabled(again.memberId, false)
    const hash2 = hashTeamInviteCode(again.url.split('/').pop() as string)
    expect((await asMember(null, 'SELECT team.redeem_invite($1, $2, $3) AS id', [hash2, 'u-e', 'eva@example.cz']))[0].id).toBeNull()
  })

  it('aktivního, vypnutého ani admina znovu pozvat nejde', async () => {
    expect((await inviteTeamMember({ name: 'Petr', email: 'petr@example.cz' })).ok).toBe(false)
    await setMemberEnabled(MB, false)
    expect((await inviteTeamMember({ name: 'Jana', email: 'jana@example.cz' })).ok).toBe(false)
    expect((await inviteTeamMember({ name: 'Já', email: 'krystof@vizeon.cz' })).ok).toBe(false)
    expect((await inviteTeamMember({ name: '', email: 'x@example.cz' })).ok).toBe(false)
  })

  it('Zpět zruší e-mail i pozvánku a smaže nově založeného člověka', async () => {
    const res = await inviteTeamMember({ name: 'Karel', email: 'karel@example.cz' })
    if (!res.ok) throw new Error(res.error)
    expect(await undoTeamInvite(res.inviteId, true)).toEqual({ ok: true })
    expect(cancelled).toEqual([`team_invite:${res.inviteId}`])
    const left = await db.query(`SELECT 1 FROM team.members WHERE email = 'karel@example.cz'`)
    expect(left.rows).toHaveLength(0)
  })

  it('odeslání: zrušená pozvánka neodejde, platná odejde jednou s klíčem', async () => {
    const res = await inviteTeamMember({ name: 'Lucie Dvořáková', email: 'lucie@example.cz' })
    if (!res.ok) throw new Error(res.error)
    const sent: { to: string; subject: string; idempotencyKey?: string; text: string }[] = []
    const send = async (m: { to: string; subject: string; idempotencyKey?: string; text: string }) => {
      sent.push(m)
      return { ok: true as const, id: 'r1' }
    }
    expect(await deliverTeamInvite(res.delivery, send)).toBe('sent')
    expect(sent[0].to).toBe('lucie@example.cz')
    expect(sent[0].idempotencyKey).toBe(`team-invite-${res.inviteId}`)
    expect(sent[0].text).toContain('Dobrý den, Lucie,')
    expect(sent[0].text).toContain(res.url)

    await db.query(`UPDATE team.invites SET revoked_at = now() WHERE id = $1`, [res.inviteId])
    expect(await deliverTeamInvite(res.delivery, send)).toBe('cancelled')
    expect(sent).toHaveLength(1)

    const failing = await inviteTeamMember({ name: 'Lucie Dvořáková', email: 'lucie@example.cz' })
    if (!failing.ok) throw new Error(failing.error)
    expect(await deliverTeamInvite(failing.delivery, async () => ({ ok: false as const, error: 'Resend neodpovídá' }))).toBe('failed')
    expect(notified.map((n) => n.type)).toEqual(['team_invite_failed'])
  })
})

describe('admin › Tým', () => {
  it('seznam lidí s počtem rozpracovaných zakázek a stavem pozvánky', async () => {
    await db.query(`UPDATE projects SET closed_at = now() WHERE id = $1`, [PB])
    const invited = await inviteTeamMember({ name: 'Adam', email: 'adam@example.cz' })
    if (!invited.ok) throw new Error(invited.error)
    const list = await listTeamMembers()
    const byEmail = Object.fromEntries(list.map((m) => [m.email, m]))
    expect(byEmail['petr@example.cz'].openProjects).toBe(1)
    expect(byEmail['jana@example.cz'].openProjects).toBe(0)
    expect(byEmail['adam@example.cz'].status).toBe('invited')
    expect(memberLine(byEmail['adam@example.cz'])).toBe('Pozvánka čeká na přijetí.')
    expect(memberLine(byEmail['petr@example.cz'])).toBe('Má na starost 1 zakázku.')
  })

  it('karta zakázky: kdo ji dělá a koho jde vybrat', async () => {
    await setMemberEnabled(MB, false)
    const t = await projectTeam(PA)
    expect(t?.current).toEqual({ id: MA, name: 'Petr Novák', status: 'active' })
    expect(t?.options.map((o) => o.id)).toEqual([MA])
  })

  it('e-mail s pozvánkou odmítne odkaz bez https', () => {
    expect(() => renderTeamInviteEmail({ name: 'X', email: 'x@example.cz', url: 'http://evil.cz/x', expiresAt: new Date() })).toThrow()
    const ok = renderTeamInviteEmail({ name: '<b>Petr</b>', email: 'p@example.cz', url: 'https://www.zakaziq.cz/tym/pozvanka/zt_a', expiresAt: new Date() })
    expect(ok.html).not.toContain('<b>Petr</b>')
  })
})
