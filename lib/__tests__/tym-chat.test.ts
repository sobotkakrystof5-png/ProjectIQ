import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { setPortalDriverForTests, type PortalDriver, type PortalRow } from '@/lib/portal/db'
import { setTeamDriverForTests, type TeamDriver } from '@/lib/team/db'

vi.mock('server-only', () => ({}))

let db: PGlite

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))

import { loadClientThread, listClientThreads } from '@/lib/portal/chat'
import { adminChatStamp, loadAdminThread, notifyNewMessage } from '@/lib/admin/chat'
import { listTeamThreads, loadTeamBadges, loadTeamNotifications, loadTeamThread, teamChatStamp } from '@/lib/team/chat'
import { warnUnansweredClients } from '@/lib/team/unanswered'

/**
 * Tým TM03 (R-214, migrace 197): chat s klientem jménem. Člověk z týmu píše
 * jen do přidělené zakázky (funkce i role team_app), po přeřazení vidí nový
 * člověk celou historii a starý nic, klient a Kryštof vidí u každé zprávy,
 * kdo ji psal. Migrace 197 dvakrát po sobě nad PGlite.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const CA = 'aaaaaaaa-0000-4000-8000-000000000c01' // člen klienta A
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PX = 'cccccccc-0000-4000-8000-0000000000c1' // přidělená, ale ne v klientském prostoru
const TA = 'aaaaaaaa-0000-4000-8000-00000000ea01' // Petr z týmu
const TB = 'bbbbbbbb-0000-4000-8000-00000000eb01' // Jana z týmu
const FILE_A = 'aaaaaaaa-0000-4000-8000-00000000f001'

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

async function asRole<T = Record<string, unknown>>(role: 'team_app' | 'portal_app', setting: [string, string] | null, text: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec(`SET LOCAL ROLE ${role}`)
    if (setting) await db.query('SELECT set_config($1, $2, true)', setting)
    const res = await db.query<T>(text, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const asTeam = <T = Record<string, unknown>>(member: string, text: string, params: unknown[] = []) =>
  asRole<T>('team_app', ['app.member_id', member], text, params)
const asClient = <T = Record<string, unknown>>(client: string, text: string, params: unknown[] = []) =>
  asRole<T>('portal_app', ['app.client_id', client], text, params)

const teamPost = (member: string, project: string, body: string, kind = 'text', files: unknown[] = []) =>
  asTeam<{ id: string }>(member, `SELECT team.post_message($1, $2, $3, NULL, $4::jsonb)::text AS id`, [
    project, kind, body, JSON.stringify(files),
  ])
const clientPost = (body: string) =>
  asClient<{ id: string }>(A, `SELECT portal.post_message($1, $2, 'text', $3, NULL, '[]'::jsonb)::text AS id`, [PA, CA, body])
const adminPost = (project: string, body: string) =>
  db.query(`SELECT portal_admin_post($1, 'text', $2, NULL, NULL, '[]'::jsonb, 'Kryštof Sobotka')`, [project, body])

function driverAs(role: 'team_app' | 'portal_app'): TeamDriver & PortalDriver {
  return {
    async transaction(queries) {
      await db.exec('BEGIN')
      try {
        await db.exec(`SET LOCAL ROLE ${role}`)
        const out: PortalRow[][] = []
        for (const q of queries) out.push((await db.query(q.text, [...q.params])).rows as PortalRow[])
        await db.exec('COMMIT')
        return out
      } catch (err) {
        await db.exec('ROLLBACK')
        throw err
      }
    },
  }
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app NOLOGIN;
    CREATE ROLE team_app NOLOGIN;
    CREATE ROLE portal_app NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text, client_phone text,
      company text, service_type text, closed_at timestamptz, paid boolean NOT NULL DEFAULT false, deposit_amount numeric,
      description text, focus text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE client_feedback (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, nps integer NOT NULL, content text, created_at timestamptz DEFAULT now());
  `)
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await preparePortalMoneyTables(db)
  await prepareConsultationTables(db)
  for (const m of ['096_portal_requests_messages', '113_portal_supabase_auth', '121_sluzby_a_etapy', '122_portal_penize_faktury',
    '123_konzultace_z_volna', '124_chat_s_klientem', '125_prehled_klienta', '126_poptavky_z_webu', '146_portal_prihlaseni_emailem']) {
    await db.exec(read('migrations', `${m}.sql`))
  }
  await preparePortalStudio(db)
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  await db.exec(read('migrations', '195_tym.sql'))
  await db.exec(read('migrations', '196_tym_zakazky.sql'))
  const m197 = read('migrations', '197_tym_chat.sql')
  await db.exec(m197)
  await db.exec(m197) // idempotence

  await db.query(`INSERT INTO projects (id, client_name, price, paid) VALUES ($1, 'Web A', 25000, true), ($2, 'Web B', 40000, false), ($3, 'Bez prostoru', 1, false)`, [PA, PB, PX])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')", [A, B])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [B, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES ($1, $2, 'sb-a', 'anna@example.cz', 'Anna', 'owner')`,
    [CA, A],
  )
  setAdminDbForTests(pgliteAdminDriver(db))
  setPortalDriverForTests(driverAs('portal_app'))
  setTeamDriverForTests(driverAs('team_app'))
}, 90_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setPortalDriverForTests(null)
  setTeamDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    DELETE FROM portal.messages; DELETE FROM portal.thread_state;
    UPDATE projects SET team_member_id = NULL;
    DELETE FROM team.notifications; DELETE FROM team.audit; DELETE FROM team.members;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, chat_name, status, activated_at, photo_path, photo_mime) VALUES
      ($1, 'u-a', 'petr@example.cz', 'Petr Novák', NULL, 'active', now(), $3, 'image/png'),
      ($2, 'u-b', 'jana@example.cz', 'Jana Malá', 'Jana', 'active', now(), NULL, NULL)`,
    [TA, TB, `tym/${TA}/foto-abcdef1234567890.png`],
  )
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id IN ($2, $3)', [TA, PA, PX])
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PB])
})

describe('migrace a práva', () => {
  it('team_app nesmí do tabulek zpráv ani upozornění, jen přes funkce', async () => {
    expect(await code(asTeam(TA, 'SELECT * FROM portal.messages'))).toBe('42501')
    expect(await code(asTeam(TA, 'SELECT * FROM team.notifications'))).toBe('42501')
    expect(await code(asTeam(TA, 'SELECT team.owns_project($1)', [PA]))).toBe('42501')
    expect(await code(asTeam(TA, 'SELECT * FROM team.chat_threads()'))).toBe('ok')
  })

  it('role API Supabase (anon, authenticated) žádnou novou funkci nespustí', async () => {
    for (const role of ['anon', 'authenticated']) {
      const { rows } = await db.query<{ ok: boolean }>(`
        SELECT bool_or(has_function_privilege($1, p.oid, 'EXECUTE')) AS ok
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'team' OR p.oid IN ('portal.team_photo(uuid)'::regprocedure, 'public.portal_thread_claim_notify(uuid, text)'::regprocedure)
      `, [role])
      expect(rows[0].ok).toBe(false)
    }
  })

  it('žádná funkce team.* nevrací sloupec s penězi (D-T2)', async () => {
    const { rows } = await db.query<{ fn: string; cols: string | null }>(`
      SELECT p.proname AS fn, array_to_string(p.proargnames, ',') AS cols
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'team'
    `)
    const money = /price|paid|invoice|deposit|payment|amount|faktur|cena|platb/i
    expect(rows.filter((r) => money.test(r.cols ?? '')).map((r) => r.fn)).toEqual([])
  })
})

describe('psaní jen do přidělené zakázky', () => {
  it('člověk napíše svým jménem; do cizí zakázky ani bez prostoru ne', async () => {
    await teamPost(TA, PA, 'Dobrý den, posílám návrh')
    expect(await code(teamPost(TA, PB, 'Cizí zakázka'))).toBe('P0002')
    expect(await code(teamPost(TB, PA, 'Cizí zakázka'))).toBe('P0002')
    expect(await code(teamPost(TA, PX, 'Bez prostoru'))).toBe('P0002')
    expect(await code(teamPost(TA, PA, 'Ke schválení', 'approval'))).toBe('P0001')
    const { rows } = await db.query('SELECT author, author_name, team_member_id::text AS tm FROM portal.messages')
    expect(rows).toEqual([{ author: 'team', author_name: 'Petr Novák', tm: TA }])
    const audit = await db.query(`SELECT action FROM team.audit WHERE member_id = $1`, [TA])
    expect(audit.rows).toEqual([{ action: 'message.post' }])
  })

  it('vypnutý člověk nepíše ani nečte', async () => {
    await clientPost('Ahoj')
    await db.query(`UPDATE team.members SET status = 'disabled' WHERE id = $1`, [TA])
    expect(await code(teamPost(TA, PA, 'Pořád tu?'))).toBe('42501')
    expect(await loadTeamThread(TA, PA)).toBeNull()
    expect(await listTeamThreads(TA)).toEqual([])
  })

  it('cizí vlákno a cizí přílohu člověk nevidí', async () => {
    await adminPost(PB, 'Zpráva klientovi B')
    expect(await loadTeamThread(TA, PB)).toBeNull()
    expect((await listTeamThreads(TA)).map((t) => t.projectId)).toEqual([PA])
    const own = { id: FILE_A, path: `${A}/${PA}/${FILE_A}`, mime: 'image/png', size: 10, filename: 'navrh.png' }
    await teamPost(TA, PA, '', 'text', [own])
    expect(await asTeam(TB, 'SELECT * FROM team.attachment_file($1)', [FILE_A])).toEqual([])
    const file = await asTeam<{ storage_path: string }>(TA, 'SELECT * FROM team.attachment_file($1)', [FILE_A])
    expect(file[0].storage_path).toBe(own.path)
    // Příloha jen do složky klienta a zakázky.
    const foreign = { ...own, id: 'aaaaaaaa-0000-4000-8000-00000000f002', path: `${B}/${PB}/aaaaaaaa-0000-4000-8000-00000000f002` }
    expect(await code(teamPost(TA, PA, 'cizí složka', 'text', [foreign]))).toBe('P0001')
  })
})

describe('přeřazení zakázky', () => {
  it('nový člověk vidí celou historii, starý nic', async () => {
    await clientPost('Kdy bude hotovo?')
    await teamPost(TA, PA, 'Do pátku.')
    await adminPost(PA, 'Doplním fotky.')
    await db.query(`UPDATE portal.messages SET created_at = now() - CASE author
      WHEN 'client' THEN interval '3 minutes' WHEN 'team' THEN interval '2 minutes' ELSE interval '1 minute' END`)
    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PA])

    expect(await loadTeamThread(TA, PA)).toBeNull()
    expect(await code(teamPost(TA, PA, 'Ještě já'))).toBe('P0002')
    const thread = await loadTeamThread(TB, PA)
    expect(thread?.messages.map((m) => [m.author, m.authorName, m.body])).toEqual([
      ['client', 'Anna', 'Kdy bude hotovo?'],
      ['team', 'Petr Novák', 'Do pátku.'],
      ['admin', 'Kryštof Sobotka', 'Doplním fotky.'],
    ])
    // Pro nového člověka je všechno nepřečtené (i zprávy předchůdce), dokud vlákno neotevře.
    expect((await listTeamThreads(TB)).find((t) => t.projectId === PA)?.unread).toBe(3)
    await asTeam(TB, 'SELECT team.touch_thread($1, true)', [PA])
    expect((await listTeamThreads(TB)).find((t) => t.projectId === PA)?.unread).toBe(0)
    await teamPost(TB, PA, 'Převzala jsem to.')
    const after = await loadTeamThread(TB, PA)
    expect(after?.messages.at(-1)).toMatchObject({ author: 'team', authorName: 'Jana', teamMemberId: TB })
  })

  it('přečteno předchůdce novému člověku nepatří', async () => {
    await clientPost('Ahoj')
    await asTeam(TA, 'SELECT team.touch_thread($1, true)', [PA])
    expect((await listTeamThreads(TA))[0].unread).toBe(0)
    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PA])
    expect((await listTeamThreads(TB)).find((t) => t.projectId === PA)?.unread).toBe(1)
    await asTeam(TB, 'SELECT team.touch_thread($1, false)', [PA])
    expect((await listTeamThreads(TB)).find((t) => t.projectId === PA)?.unread).toBe(1)
  })
})

describe('kdo co napsal', () => {
  it('klient vidí jméno Kryštofa i člověka z týmu, jméno platí z doby odeslání', async () => {
    await adminPost(PA, 'Vítejte')
    await teamPost(TA, PA, 'Jsem Petr, budu dělat web')
    await db.query(`UPDATE team.members SET chat_name = 'Petr N.' WHERE id = $1`, [TA])
    await teamPost(TA, PA, 'Hotovo')
    // Tři zápisy v jedné milisekundě: pořadí v čase nastavit ručně.
    await db.query(`UPDATE portal.messages SET created_at = now() - CASE body
      WHEN 'Vítejte' THEN interval '3 minutes' WHEN 'Jsem Petr, budu dělat web' THEN interval '2 minutes' ELSE interval '1 minute' END`)
    const thread = await loadClientThread(A, PA)
    expect(thread.messages.map((m) => [m.author, m.authorName, m.teamMemberId])).toEqual([
      ['admin', 'Kryštof Sobotka', null],
      ['team', 'Petr Novák', TA],
      ['team', 'Petr N.', TA],
    ])
    expect((await listClientThreads(A))[0].unread).toBe(3)
    const admin = await loadAdminThread(PA)
    expect(admin?.messages.map((m) => m.authorName)).toEqual(['Kryštof Sobotka', 'Petr Novák', 'Petr N.'])
    expect(admin?.info.teamMemberName).toBe('Petr N.')
  })

  it('dvě fajfky u klienta, když zprávu přečte člověk z týmu', async () => {
    await clientPost('Prosím o úpravu')
    expect((await loadClientThread(A, PA)).reads.otherReadAt).toBeNull()
    await asTeam(TA, 'SELECT team.touch_thread($1, true)', [PA])
    expect((await loadClientThread(A, PA)).reads.otherReadAt).not.toBeNull()
    // Kdy byl člověk z týmu v chatu, klient nevidí.
    expect(await code(asClient(A, `SELECT last_seen_at FROM portal.thread_state WHERE side = 'team'`))).toBe('42501')
    expect(await code(asClient(A, `SELECT team_member_id FROM portal.thread_state`))).toBe('42501')
  })

  it('fotku člověka dostane jen klient, kterému psal', async () => {
    expect(await asClient(A, 'SELECT * FROM portal.team_photo($1)', [TA])).toEqual([])
    await teamPost(TA, PA, 'Ahoj')
    expect((await asClient<{ storage_path: string }>(A, 'SELECT * FROM portal.team_photo($1)', [TA]))[0].storage_path)
      .toBe(`tym/${TA}/foto-abcdef1234567890.png`)
    expect(await asClient(B, 'SELECT * FROM portal.team_photo($1)', [TA])).toEqual([])
  })
})

describe('upozornění', () => {
  it('zpráva klienta: zvonek a e-mail člověku z týmu, e-mail jen jednou za hodinu', async () => {
    const id = (await clientPost('Pošlete prosím fakturu'))[0].id
    expect(id).toBeTruthy()
    const sendAdmin = vi.fn(async () => true)
    const notify = vi.fn(async () => undefined)
    await notifyNewMessage(PA, 'client', { body: 'Pošlete prosím fakturu', attachments: 0 }, { sendAdmin, notify })
    await notifyNewMessage(PA, 'client', { body: 'A ještě něco', attachments: 0 }, { sendAdmin, notify })
    const toTeam = sendAdmin.mock.calls.filter((c) => (c as unknown as [{ to: string }])[0].to === 'petr@example.cz')
    expect(toTeam).toHaveLength(1)
    const list = await loadTeamNotifications(TA)
    expect(list.map((n) => [n.title, n.link, n.read])).toEqual([
      ['Nová zpráva — Klient A', `/tym/zpravy/${PA}`, false],
      ['Nová zpráva — Klient A', `/tym/zpravy/${PA}`, false],
    ])
    expect(await loadTeamNotifications(TB)).toEqual([])
    expect(await loadTeamBadges(TA)).toEqual({ unreadMessages: 1, unreadNotifications: 2, openTasks: 0 })
    await asTeam(TA, 'SELECT team.read_notifications()')
    expect((await loadTeamBadges(TA)).unreadNotifications).toBe(0)
  })

  it('zpráva člověka z týmu: klientovi e-mail podepsaný jeho jménem', async () => {
    const send = vi.fn(async () => ({ ok: true as const, id: null }))
    await notifyNewMessage(PA, 'team', { body: 'Hotovo', attachments: 0, authorName: 'Petr Novák' }, { send })
    expect(send).toHaveBeenCalledTimes(1)
    const mail = (send.mock.calls[0] as unknown as [{ to: string; text: string }])[0]
    expect(mail.to).toBe('anna@example.cz')
    expect(mail.text).toContain('Petr Novák\nVIZEON')
    expect(mail.text).not.toContain('Kryštof Sobotka')
  })

  it('Kryštofovi zvonek, když klientovi nikdo neodpověděl do 24 h, a jen jednou', async () => {
    await clientPost('Haló?')
    await db.query(`UPDATE portal.messages SET created_at = now() - interval '25 hours'`)
    const notify = vi.fn(async () => undefined)
    expect(await warnUnansweredClients({ notify })).toBe(1)
    expect(await warnUnansweredClients({ notify })).toBe(0)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'team_unanswered', link: `/dashboard/zpravy/${PA}` }))
    // Odpověď člověka z týmu hlídání ukončí; nová zpráva klienta po 24 h zvoní znovu.
    await teamPost(TA, PA, 'Omlouvám se, už to řeším')
    await clientPost('Díky, a ještě…')
    await db.query(`UPDATE portal.messages SET created_at = now() - interval '27 hours' WHERE body = 'Haló?'`)
    await db.query(`UPDATE portal.messages SET created_at = now() - interval '26 hours' WHERE author = 'team'`)
    await db.query(`UPDATE portal.messages SET created_at = now() - interval '25 hours' WHERE body = 'Díky, a ještě…'`)
    expect(await warnUnansweredClients({ notify })).toBe(1)
  })

  it('bez člověka z týmu se 24 h nehlídá a staré zprávy taky ne', async () => {
    await db.query('UPDATE projects SET team_member_id = NULL WHERE id = $1', [PA])
    await clientPost('Haló?')
    await db.query(`UPDATE portal.messages SET created_at = now() - interval '25 hours'`)
    const notify = vi.fn(async () => undefined)
    expect(await warnUnansweredClients({ notify })).toBe(0)
    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TA, PA])
    await db.query(`UPDATE portal.messages SET created_at = now() - interval '8 days'`)
    expect(await warnUnansweredClients({ notify })).toBe(0)
  })
})

describe('živé obnovení', () => {
  it('otisk týmu se mění se zprávou v jeho zakázce, ne v cizí; admin vidí přečtení klientem', async () => {
    const before = await teamChatStamp(TA)
    await adminPost(PB, 'Cizí')
    expect(await teamChatStamp(TA)).toBe(before)
    await clientPost('Moje')
    expect(await teamChatStamp(TA)).not.toBe(before)

    await teamPost(TA, PA, 'Odpověď týmu')
    const adminBefore = await adminChatStamp()
    await asClient(A, 'SELECT portal.touch_thread($1, $2, true)', [PA, CA])
    expect(await adminChatStamp()).not.toBe(adminBefore)
  })
})
