import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { setTeamDriverForTests, type TeamDriver, type TeamRow } from '@/lib/team/db'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => undefined }))
const session = vi.hoisted(() => ({ admin: true }))
vi.mock('@/lib/auth', () => ({ getAdminSession: async () => (session.admin ? { user: { email: 'admin@example.cz' } } : null) }))

import {
  activityPageQueries,
  activityQuery,
  loadActivityPage,
  loadTeamActivity,
  parseActivityFilter,
  teamActivityStamp,
} from '@/lib/admin/team/activity'
import { loadMemberDetail, memberDetailQueries, memberIdFrom } from '@/lib/admin/team/member-detail'
import { notifyTeamOfClientReview } from '@/lib/admin/team/work'
import { GET as activityState } from '@/app/api/tym-aktivita/stav/route'
import { pragueToday } from '@/lib/ws/time'

/**
 * Tým TM06 (R-214, migrace 200): Kryštofův přehled. Co se děje načte jedním
 * kolem a filtr nepustí do SQL nic jiného než ověřené uuid a známý druh;
 * nový zápis změní otisk, takže otevřená stránka se obnoví sama (ETag, 304);
 * detail člověka jedním kolem; klientovo „Sedí / Ještě upravit" dostane člověk
 * jako upozornění. Oddělení: Petr dál nevidí Janinu zakázku. Migrace 200 dvakrát.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PC = 'cccccccc-0000-4000-8000-0000000000c1'
const TA = 'aaaaaaaa-0000-4000-8000-00000000ea01' // Petr z týmu
const TB = 'bbbbbbbb-0000-4000-8000-00000000eb01' // Jana z týmu
const ITEM = 'aaaaaaaa-0000-4000-8000-0000000017e1'
const ITEM_DONE = 'aaaaaaaa-0000-4000-8000-0000000017e2'
const TASK_A = 'aaaaaaaa-0000-4000-8000-00000000a5a1'
const TASK_B = 'bbbbbbbb-0000-4000-8000-00000000a5b1'
const uuid = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`

let db: PGlite
let seq = 1

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

async function asTeam<T = Record<string, unknown>>(member: string, text: string, params: unknown[] = []): Promise<T[]> {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE team_app')
    await db.query('SELECT set_config($1, $2, true)', ['app.member_id', member])
    const res = await db.query<T>(text, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const teamDriver: TeamDriver = {
  async transaction(queries) {
    await db.exec('BEGIN')
    try {
      await db.exec('SET LOCAL ROLE team_app')
      const out: TeamRow[][] = []
      for (const q of queries) out.push((await db.query(q.text, [...q.params])).rows as TeamRow[])
      await db.exec('COMMIT')
      return out
    } catch (err) {
      await db.exec('ROLLBACK')
      throw err
    }
  },
}

type Log = Partial<{
  project: string | null
  task: string | null
  item: string | null
  day: string
  what: string
  link: string | null
  minutes: number | null
  files: unknown[]
  review: boolean
  id: string
}>

function addLog(member: string, o: Log = {}) {
  const id = o.id ?? uuid(seq++)
  return asTeam<{ id: string }>(
    member,
    'SELECT team.add_work_log($1, $2, $3, $4, $5::date, $6, NULL, $7, $8, $9, $10::jsonb, $11)::text AS id',
    [
      id,
      o.project === undefined ? PA : o.project,
      o.task ?? null,
      o.item ?? null,
      o.day ?? pragueToday(),
      o.what ?? 'Přidal jsem sekci Reference',
      'Úvodní stránka',
      o.link ?? null,
      o.minutes ?? null,
      JSON.stringify(o.files ?? []),
      o.review ?? false,
    ],
  ).then((r) => r[0]?.id ?? id)
}

const item = async (id = ITEM) =>
  (await db.query<{ status: string; team_review_at: unknown; team_return_note: string | null; team_review_log: string | null }>(
    'SELECT status, team_review_at, team_return_note, team_review_log::text FROM portal.work_items WHERE id = $1',
    [id],
  )).rows[0]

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
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  for (const m of ['195_tym', '196_tym_zakazky', '197_tym_chat', '198_tym_ukoly']) await db.exec(read('migrations', `${m}.sql`))
  const m199 = read('migrations', '199_tym_prace.sql')
  await db.exec(m199)
  const m200 = read('migrations', '200_tym_prehled.sql')
  await db.exec(m200)
  await db.exec(m200) // idempotence
  await db.exec(read('migrations', '201_tym_hovory.sql')) // proud čte i hovory (TM07)

  await db.query(`INSERT INTO projects (id, client_name, company, price) VALUES ($1, 'Anna', 'Salon Anna', 25000), ($2, 'Bára', NULL, 40000), ($3, 'Cyril', NULL, 9000)`, [PA, PB, PC])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A')", [A])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  setAdminDbForTests(pgliteAdminDriver(db))
  setTeamDriverForTests(teamDriver)
}, 90_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setTeamDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    DELETE FROM portal.messages; DELETE FROM team.deliveries; DELETE FROM team.work_log; DELETE FROM public.work_time_entries; DELETE FROM portal.work_items; DELETE FROM team.tasks;
    UPDATE projects SET team_member_id = NULL;
    DELETE FROM team.notifications; DELETE FROM team.audit; DELETE FROM team.members;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, status, activated_at) VALUES
      ($1, 'u-a', 'petr@example.cz', 'Petr Novák', 'active', now()),
      ($2, 'u-b', 'jana@example.cz', 'Jana Malá', 'active', now())`,
    [TA, TB],
  )
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id IN ($2, $3)', [TA, PA, PC])
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PB])
  await db.query(
    `INSERT INTO portal.work_items (id, client_id, project_id, body, status, proposed_by, confirmed_by, confirmed_at) VALUES
      ($1, $3, $4, 'Sekce Reference na úvodní stránce', 'in_progress', 'client', 'admin', now()),
      ($2, $3, $4, 'Nové logo v patičce', 'done', 'client', 'admin', now())`,
    [ITEM, ITEM_DONE, A, PA],
  )
  await db.query(
    `INSERT INTO team.tasks (id, member_id, project_id, title, status) VALUES
      ($1, $3, $4, 'Reference', 'assigned'), ($2, $5, $6, 'Bára web', 'assigned')`,
    [TASK_A, TASK_B, TA, PA, TB, PB],
  )
})


async function rounds<T>(fn: () => Promise<T>): Promise<{ value: T; batches: number }> {
  const base = pgliteAdminDriver(db)
  let batches = 0
  setAdminDbForTests({
    async transaction(q) {
      batches++
      return base.transaction(q)
    },
  })
  try {
    return { value: await fn(), batches }
  } finally {
    setAdminDbForTests(base)
  }
}

const teamMessage = (member: string, project: string, body: string) =>
  db.query(
    `INSERT INTO portal.messages (client_id, project_id, author, author_name, team_member_id, body) VALUES ($1, $2, 'team', 'Petr', $3, $4)`,
    [A, project, member, body],
  )

describe('migrace 200', () => {
  it('přidá druhy upozornění pro rozhodnutí klienta a indexy proudu', async () => {
    const idx = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE indexname IN ('portal_messages_team_idx', 'team_audit_review_idx', 'team_deliveries_member_idx')`,
    )
    expect(idx.rows.map((r) => r.indexname).sort()).toEqual(['portal_messages_team_idx', 'team_audit_review_idx', 'team_deliveries_member_idx'])
    await db.query(`INSERT INTO team.notifications (member_id, type, title, link) VALUES ($1, 'work_client_ok', 'x', '/tym/upozorneni')`, [TA])
    await db.query(`INSERT INTO team.notifications (member_id, type, title, link) VALUES ($1, 'work_client_changes', 'x', '/tym/upozorneni')`, [TA])
  })
})

describe('filtr Co se děje', () => {
  it('nesmysl z adresy zahodí, do SQL jdou jen uuid a známý druh', () => {
    expect(parseActivityFilter({ clovek: "' OR 1=1 --", zakazka: ['x', 'y'], druh: 'drop' })).toEqual({ memberId: null, projectId: null, kind: null })
    expect(parseActivityFilter({ clovek: TA, zakazka: PA, druh: 'work' })).toEqual({ memberId: TA, projectId: PA, kind: 'work' })
    const a = activityQuery({ memberId: null, projectId: null, kind: null })
    const b = activityQuery(parseActivityFilter({ clovek: TA, druh: 'message' }), 9999)
    expect(b.text).toBe(a.text) // text dotazu se filtrem nemění
    expect(b.params).toEqual([TA, null, 'message', 200])
  })
})

describe('Co se děje', () => {
  it('zápis, odevzdání, zpráva a poslání ke schválení v jednom proudu, jedním kolem', async () => {
    await addLog(TA, { item: ITEM, minutes: 30, link: 'https://salon-anna.cz/' })
    await asTeam(TA, `SELECT team.submit_task($1, 'Reference hotové', NULL, '["https://salon-anna.cz/reference"]'::jsonb, '[]'::jsonb)`, [TASK_A])
    await teamMessage(TA, PA, 'Dobrý den, posílám náhled.')
    await asTeam(TA, 'SELECT team.request_review($1)', [ITEM])
    await addLog(TB, { project: PB, what: 'Jana: nový web' })

    const { value, batches } = await rounds(() => loadActivityPage({ memberId: null, projectId: null, kind: null }))
    expect(batches).toBe(1)
    expect(activityPageQueries({ memberId: null, projectId: null, kind: null })).toHaveLength(3)
    expect(value.items.map((i) => i.kind).sort()).toEqual(['delivery', 'message', 'review', 'work', 'work'])
    const work = value.items.find((i) => i.kind === 'work' && i.memberId === TA)
    expect(work).toMatchObject({ memberName: 'Petr Novák', projectName: 'Salon Anna', minutes: 30, link: 'https://salon-anna.cz/' })
    expect(value.items.find((i) => i.kind === 'delivery')).toMatchObject({ taskTitle: 'Reference', link: 'https://salon-anna.cz/reference' })
    expect(value.items.find((i) => i.kind === 'review')?.title).toBe('Sekce Reference na úvodní stránce')
    expect(value.members.map((m) => m.name)).toEqual(['Jana Malá', 'Petr Novák'])
    expect(value.projects.map((p) => p.id).sort()).toEqual([PA, PB, PC].sort())
    // Žádná peníze v proudu
    expect(JSON.stringify(value)).not.toMatch(/25000|40000|price/)
  })

  it('filtr podle člověka, zakázky a druhu', async () => {
    await addLog(TA, { item: ITEM })
    await addLog(TB, { project: PB })
    await teamMessage(TA, PA, 'Ahoj')
    expect((await loadTeamActivity({ memberId: TB, projectId: null, kind: null })).map((i) => i.memberId)).toEqual([TB])
    expect((await loadTeamActivity({ memberId: null, projectId: PA, kind: 'message' })).map((i) => i.kind)).toEqual(['message'])
    expect(await loadTeamActivity({ memberId: TA, projectId: PB, kind: null })).toEqual([])
  })

  it('nový zápis změní otisk; stránka bez změny dostane 304, se změnou 200 a nový ETag', async () => {
    const req = (etag?: string) =>
      new Request('http://localhost/api/tym-aktivita/stav', { headers: etag ? { 'if-none-match': etag } : {} }) as never
    const first = await activityState(req())
    expect(first.status).toBe(200)
    const etag = first.headers.get('etag') ?? ''
    expect(etag).toBe(await teamActivityStamp())
    expect((await activityState(req(etag))).status).toBe(304)
    await addLog(TB, { project: PB })
    const after = await activityState(req(etag))
    expect(after.status).toBe(200)
    expect(after.headers.get('etag')).not.toBe(etag)
    session.admin = false
    expect((await activityState(req())).status).toBe(401)
    session.admin = true
  })
})

describe('detail člověka', () => {
  it('jedním kolem: zakázky, týdny, chaty, proud; cizí id nic', async () => {
    await addLog(TA, { item: ITEM, minutes: 90 })
    await teamMessage(TA, PA, 'Posílám náhled')
    await db.query(`INSERT INTO portal.messages (client_id, project_id, author, body, created_at) VALUES ($1, $2, 'client', 'Díky, a ještě?', now() + interval '1 minute')`, [A, PA])
    await addLog(TB, { project: PB, minutes: 60 })

    expect(memberDetailQueries(TA)).toHaveLength(7)
    const { value: d, batches } = await rounds(() => loadMemberDetail(TA))
    expect(batches).toBe(1)
    expect(d).not.toBeNull()
    expect(d!.projects.map((p) => p.id).sort()).toEqual([PA, PC].sort())
    expect(d!.weeks).toHaveLength(12)
    expect(d!.weeks[11].minutes).toBe(90)
    expect(d!.totalMinutes).toBe(90)
    expect(d!.chats.find((c) => c.projectId === PA)).toMatchObject({ waiting: true, lastAuthor: 'client', mine: 1 })
    expect(d!.activity.every((i) => i.memberId === TA)).toBe(true)
    expect(JSON.stringify(d)).not.toMatch(/25000|9000|price/)

    expect(memberIdFrom('nesmysl')).toBeNull()
    expect(await loadMemberDetail('99999999-0000-4000-8000-000000000999')).toBeNull()
  })
})

describe('upozornění člověku po rozhodnutí klienta', () => {
  it('Sedí i Ještě upravit dojdou člověku, který zakázku má', async () => {
    expect(await notifyTeamOfClientReview(ITEM, 'changes', 'Větší písmo, prosím')).toBe(true)
    expect(await notifyTeamOfClientReview(ITEM, 'ok', '')).toBe(true)
    const rows = await db.query<{ member_id: string; type: string; title: string; body: string | null; link: string }>(
      'SELECT member_id::text, type, title, body, link FROM team.notifications ORDER BY created_at, type',
    )
    expect(rows.rows.map((r) => r.member_id)).toEqual([TA, TA])
    expect(rows.rows.map((r) => r.type).sort()).toEqual(['work_client_changes', 'work_client_ok'])
    expect(rows.rows.find((r) => r.type === 'work_client_changes')?.body).toBe('Větší písmo, prosím')
    expect(rows.rows.every((r) => r.link === `/tym/zakazky/${PA}`)).toBe(true)
    expect(await notifyTeamOfClientReview('nesmysl', 'ok', '')).toBe(false)
  })
})

describe('oddělení', () => {
  it('Petr nevidí Janin zápis ani její zakázku', async () => {
    await addLog(TB, { project: PB, what: 'Tajné Janino' })
    const mine = await asTeam<{ what: string }>(TA, 'SELECT what FROM team.work_log_list(NULL)')
    expect(mine.map((r) => r.what)).not.toContain('Tajné Janino')
    const other = await asTeam<{ what: string }>(TA, 'SELECT what FROM team.work_log_list($1)', [PB]).catch(() => [])
    expect(other).toEqual([])
  })
})
