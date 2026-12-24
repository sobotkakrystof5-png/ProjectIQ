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
const notified = vi.hoisted(() => [] as { type: string; title: string; link?: string }[])
vi.mock('@/lib/notifications', () => ({
  createNotification: async (n: { type: string; title: string; link?: string }) => void notified.push(n),
}))

import {
  approveWorkReview,
  listWorkReviews,
  loadProjectTeamWork,
  notifyWorkReview,
  remindTeamTimers,
  returnWorkReview,
  undoApproveWorkReview,
  undoReturnWorkReview,
  workReviewCount,
} from '@/lib/admin/team/work'
import { loadProjectTime, loadRunningTimer } from '@/lib/admin/work-time'
import { loadTeamHours, loadTeamTimer, loadTeamWorkLog } from '@/lib/team/work'
import { canUndoLog, itemTeamState, workLogSchema, workDbErrorText } from '@/lib/team/work-model'
import { addDays, pragueToday } from '@/lib/ws/time'

/**
 * Tým TM05 (R-214, migrace 199): zápis práce, stopky a hotová práce přes
 * Kryštofa. Zápis jde jen k přidělené zakázce, vlastnímu úkolu a rozpracované
 * položce; čas člověka se klientovi nepromítne a Kryštofovi se nemíchá do
 * výkazu; klient nevidí nic, co Kryštof neschválil; schválení a vrácení mění
 * položku správně a Zpět je vrátí. Migrace 199 dvakrát po sobě.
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
  await db.exec(m199) // idempotence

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
    DELETE FROM team.work_log; DELETE FROM public.work_time_entries; DELETE FROM portal.work_items; DELETE FROM team.tasks;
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
  notified.length = 0
})

describe('migrace 199 a práva', () => {
  it('team_app nečte tabulky zápisu ani čas napřímo, vnitřní pomůcky nesmí, funkce ano', async () => {
    for (const t of ['team.work_log', 'team.work_log_files', 'public.work_time_entries', 'portal.work_items']) {
      expect(await code(asTeam(TA, `SELECT * FROM ${t}`)), t).toBe('42501')
    }
    expect(await code(asTeam(TA, 'SELECT team.lock_my_item($1, NULL)', [ITEM]))).toBe('42501')
    expect(await code(asTeam(TA, 'SELECT team.flag_review($1, NULL)', [ITEM]))).toBe('42501')
    expect(await code(asTeam(TA, 'SELECT * FROM team.work_log_list(NULL)'))).toBe('ok')
  })

  it('žádná nová funkce pro tým nevrací peníze (D-T2)', async () => {
    const rows = await db.query<{ proname: string; out: string }>(`
      SELECT p.proname, pg_get_function_result(p.oid) AS out
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'team' AND has_function_privilege('team_app', p.oid, 'EXECUTE')
    `)
    for (const r of rows.rows) expect(r.out, r.proname).not.toMatch(/price|deposit|paid|invoice|amount|faktur/i)
  })
})

describe('zápis práce', () => {
  it('zapíše práci s časem: zápis, ruční čas člověka, klient nic nevidí', async () => {
    await addLog(TA, { item: ITEM, minutes: 45, link: 'https://salon-anna.cz/#reference' })
    const logs = await loadTeamWorkLog(TA, PA)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ what: 'Přidal jsem sekci Reference', place: 'Úvodní stránka', minutes: 45, mine: true, author: 'Petr Novák' })
    const t = await db.query<{ source: string; minutes: number; team_member_id: string }>(
      'SELECT source, minutes, team_member_id::text FROM public.work_time_entries',
    )
    expect(t.rows).toEqual([{ source: 'manual', minutes: 45, team_member_id: TA }])
    // Projekce do klientského prostoru se u člověka z týmu nedělá (D-T3).
    expect((await db.query('SELECT * FROM portal.work_notes')).rows).toHaveLength(0)
  })

  it('Kryštofův záznam s položkou se klientovi promítá dál (KP20 beze změny)', async () => {
    await db.query(
      `INSERT INTO public.work_time_entries (project_id, work_item_id, source, minutes, day, note) VALUES ($1, $2, 'manual', 30, CURRENT_DATE, 'Upravil jsem patičku')`,
      [PA, ITEM],
    )
    expect((await db.query('SELECT * FROM portal.work_notes')).rows).toHaveLength(1)
  })

  it('jen k přidělené zakázce, vlastnímu úkolu a rozpracované položce', async () => {
    expect(await code(addLog(TA, { project: PB }))).toBe('P0002')
    expect(await code(addLog(TB, { project: PA }))).toBe('P0002')
    expect(await code(addLog(TA, { task: TASK_B, project: PA }))).toBe('P0002')
    expect(await code(addLog(TA, { item: ITEM, project: PC }))).toBe('P0002')
    expect(await code(addLog(TA, { item: ITEM_DONE }))).toBe('P0409')
    // Úkol bez zakázky jde zapsat i bez zakázky (D-T15).
    await db.query("UPDATE team.tasks SET project_id = NULL WHERE id = $1", [TASK_A])
    expect(await code(addLog(TA, { project: null, task: TASK_A, minutes: 20 }))).toBe('ok')
    // …ale bez zakázky nevznikne záznam ve výkazu (ten patří k zakázce).
    expect((await db.query('SELECT * FROM public.work_time_entries')).rows).toHaveLength(0)
    expect(await code(addLog(TA, { project: null, task: null }))).toBe('P0001')
  })

  it('den nejvýš 30 dní zpátky, ne v budoucnu; odkaz jen https; čas do 24 h', async () => {
    const today = pragueToday()
    expect(await code(addLog(TA, { day: addDays(today, 1) }))).toBe('P0001')
    expect(await code(addLog(TA, { day: addDays(today, -31) }))).toBe('P0001')
    expect(await code(addLog(TA, { day: addDays(today, -30) }))).toBe('ok')
    expect(await code(addLog(TA, { link: 'javascript:alert(1)' }))).toBe('P0001')
    expect(await code(addLog(TA, { link: 'http://salon.cz' }))).toBe('P0001')
    expect(await code(addLog(TA, { minutes: 1441 }))).toBe('P0001')
    expect(await code(addLog(TA, { what: 'ok' }))).toBe('P0001')
  })

  it('soubor jen ze složky zápisu; stáhne ho autor, ne druhý člověk', async () => {
    const id = uuid(900)
    const f = uuid(901)
    expect(
      await code(addLog(TA, { id, files: [{ id: f, path: `tym-prace/${uuid(999)}/${f}`, mime: 'image/png', size: 10, filename: 'a.png' }] })),
    ).toBe('P0001')
    await addLog(TA, { id, files: [{ id: f, path: `tym-prace/${id}/${f}`, mime: 'image/png', size: 10, filename: 'a.png' }] })
    expect(await asTeam(TA, 'SELECT * FROM team.work_log_file($1)', [f])).toHaveLength(1)
    expect(await asTeam(TB, 'SELECT * FROM team.work_log_file($1)', [f])).toHaveLength(0)
    const audit = await db.query("SELECT * FROM team.audit WHERE action = 'work.file_download'")
    expect(audit.rows).toHaveLength(1)
  })

  it('Zpět do 15 minut smaže zápis, jeho čas i „čeká na Kryštofa"; později už ne', async () => {
    const id = await addLog(TA, { item: ITEM, minutes: 30, review: true })
    expect((await item())?.team_review_at).not.toBeNull()
    expect(await code(asTeam(TB, 'SELECT * FROM team.undo_work_log($1)', [id]))).toBe('P0002')
    await asTeam(TA, 'SELECT * FROM team.undo_work_log($1)', [id])
    expect((await db.query('SELECT * FROM team.work_log')).rows).toHaveLength(0)
    expect((await db.query('SELECT * FROM public.work_time_entries WHERE deleted_at IS NULL')).rows).toHaveLength(0)
    expect((await item())?.team_review_at).toBeNull()

    const old = await addLog(TA)
    await db.query("UPDATE team.work_log SET created_at = now() - interval '16 minutes' WHERE id = $1", [old])
    expect(await code(asTeam(TA, 'SELECT * FROM team.undo_work_log($1)', [old]))).toBe('P0409')
  })

  it('po přeřazení vidí zápisy u zakázky nový člověk, předchozí ne; vypnutý nic', async () => {
    await addLog(TA, { minutes: 10 })
    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PA])
    expect(await loadTeamWorkLog(TA, PA)).toHaveLength(0)
    const mine = await loadTeamWorkLog(TA, null)
    expect(mine).toHaveLength(1)
    expect(mine[0]?.projectId).toBeNull() // zakázku už nemá, název se nevrací
    const theirs = await loadTeamWorkLog(TB, PA)
    expect(theirs).toHaveLength(1)
    expect(theirs[0]).toMatchObject({ mine: false, author: 'Petr Novák' })

    await db.query("UPDATE team.members SET status = 'disabled' WHERE id = $1", [TB])
    expect(await loadTeamWorkLog(TB, PA)).toHaveLength(0)
    expect(await code(addLog(TB, { project: PA }))).toBe('P0002')
  })
})

describe('stopky člověka', () => {
  it('jedny naráz na člověka, vedle Kryštofových; zastavení zapíše práci a začne úkol', async () => {
    await asTeam(TA, 'SELECT team.start_timer($1, $2, $3)', [PA, TASK_A, ITEM])
    expect(await code(asTeam(TA, 'SELECT team.start_timer($1, NULL, NULL)', [PC]))).toBe('P0409')
    // Kryštof i druhý člověk mají vlastní stopky.
    await db.query(`INSERT INTO public.work_time_entries (project_id, source, started_at, day) VALUES ($1, 'timer', now(), CURRENT_DATE)`, [PB])
    await asTeam(TB, 'SELECT team.start_timer($1, NULL, NULL)', [PB])

    const timer = await loadTeamTimer(TA)
    expect(timer).toMatchObject({ projectId: PA, projectName: 'Salon Anna', taskTitle: 'Reference', itemBody: 'Sekce Reference na úvodní stránce' })
    expect((await db.query<{ status: string }>('SELECT status FROM team.tasks WHERE id = $1', [TASK_A])).rows[0]?.status).toBe('in_progress')

    // Kryštofovy běžící stopky jsou pořád ty jeho, ne člověka z týmu.
    expect((await loadRunningTimer())?.projectId).toBe(PB)

    await db.query("UPDATE public.work_time_entries SET started_at = now() - interval '50 minutes' WHERE team_member_id = $1", [TA])
    const log = uuid(500)
    const m = await asTeam<{ m: number }>(TA, "SELECT team.stop_timer($1, 'Hotová sekce Reference', NULL, NULL, NULL, '[]'::jsonb, true) AS m", [log])
    expect(m[0]?.m).toBe(50)
    expect(await loadTeamTimer(TA)).toBeNull()
    const logs = await loadTeamWorkLog(TA, PA)
    expect(logs[0]).toMatchObject({ minutes: 50, taskTitle: 'Reference', workItemId: ITEM })
    expect((await item())?.team_review_log).toBe(log)
    expect((await loadTeamHours(TA)).week).toBe(50)
    expect(await code(asTeam(TA, "SELECT team.stop_timer($1, 'znovu', NULL, NULL, NULL, '[]'::jsonb, false)", [uuid(501)]))).toBe('P0002')
  })

  it('čas týmu není ve výkazu ani v sazbě Kryštofa, v detailu zakázky je zvlášť se jménem', async () => {
    await addLog(TA, { minutes: 90 })
    await db.query(`INSERT INTO public.work_time_entries (project_id, source, minutes, day, note) VALUES ($1, 'manual', 30, CURRENT_DATE, 'Kryštof')`, [PA])
    const mine = await loadProjectTime(PA)
    expect(mine.entries.map((e) => e.minutes)).toEqual([30])
    const team = await loadProjectTeamWork(PA)
    expect(team.minutes).toBe(90)
    expect(team.logs[0]).toMatchObject({ memberName: 'Petr Novák', minutes: 90 })
  })

  it('zahodit a Zpět; stopky u zakázky, kterou člověk ztratil, nová stopky nezablokují', async () => {
    await asTeam(TA, 'SELECT team.start_timer($1, NULL, NULL)', [PA])
    const [d] = await asTeam<{ id: string }>(TA, 'SELECT team.discard_timer()::text AS id')
    expect(await loadTeamTimer(TA)).toBeNull()
    await asTeam(TA, 'SELECT team.restore_timer($1)', [d?.id])
    expect(await loadTeamTimer(TA)).not.toBeNull()

    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PA])
    expect(await loadTeamTimer(TA)).toBeNull()
    expect(await code(asTeam(TA, 'SELECT team.start_timer($1, NULL, NULL)', [PC]))).toBe('ok')
  })

  it('zapomenuté stopky: po 4 h jednou zvonek člověku', async () => {
    await asTeam(TA, 'SELECT team.start_timer($1, NULL, NULL)', [PA])
    expect(await remindTeamTimers()).toBe(0)
    await db.query("UPDATE public.work_time_entries SET started_at = now() - interval '5 hours'")
    expect(await remindTeamTimers()).toBe(1)
    expect(await remindTeamTimers()).toBe(0)
    const n = await asTeam<{ type: string }>(TA, 'SELECT type FROM team.my_notifications()')
    expect(n.map((x) => x.type)).toEqual(['timer_running'])
  })
})

describe('hotová práce přes Kryštofa (D-T3)', () => {
  it('poslat ke schválení: klient nic nevidí, Kryštof dostane zvonek; podruhé nejde, vzít zpátky jde', async () => {
    await asTeam(TA, 'SELECT team.request_review($1)', [ITEM])
    expect((await item())?.status).toBe('in_progress')
    expect(await code(asTeam(TA, 'SELECT team.request_review($1)', [ITEM]))).toBe('P0409')
    expect(await code(asTeam(TB, 'SELECT team.request_review($1)', [ITEM]))).toBe('P0002')
    expect(await code(asTeam(TA, 'SELECT team.request_review($1)', [ITEM_DONE]))).toBe('P0409')

    expect(await workReviewCount()).toBe(1)
    await notifyWorkReview(ITEM, { sendEmail: async () => true })
    expect(notified.map((n) => n.type)).toEqual(['team_work_review'])

    await asTeam(TA, 'SELECT team.cancel_review($1)', [ITEM])
    expect(await workReviewCount()).toBe(0)
  })

  it('Schválit a poslat → Ke kontrole u klienta, člověku zvonek; Zpět vše vrátí', async () => {
    await addLog(TA, { item: ITEM, review: true, link: 'https://salon-anna.cz' })
    const [r] = await listWorkReviews()
    expect(r).toMatchObject({ itemId: ITEM, memberName: 'Petr Novák', projectName: 'Salon Anna' })
    expect(r?.log?.link).toBe('https://salon-anna.cz')

    const res = await approveWorkReview(ITEM)
    if (!res.ok) throw new Error(res.error)
    expect(await item()).toMatchObject({ status: 'review', team_review_at: null })
    const notes = await asTeam<{ type: string }>(TA, 'SELECT type FROM team.my_notifications()')
    expect(notes.map((n) => n.type)).toEqual(['work_approved'])

    const back = await undoApproveWorkReview(ITEM, res.snapshot)
    expect(back.ok).toBe(true)
    expect((await item())?.status).toBe('in_progress')
    expect((await item())?.team_review_at).not.toBeNull()
    expect(await asTeam(TA, 'SELECT * FROM team.my_notifications()')).toHaveLength(0)

    // Když klient mezitím odpověděl, Zpět už nejde.
    const again = await approveWorkReview(ITEM)
    if (!again.ok) throw new Error(again.error)
    await db.query("UPDATE portal.work_items SET status = 'done' WHERE id = $1", [ITEM])
    expect((await undoApproveWorkReview(ITEM, again.snapshot)).ok).toBe(false)
  })

  it('Vrátit s poznámkou → zůstává rozpracovaná, člověk vidí poznámku; Zpět ji vrátí na schválení', async () => {
    await asTeam(TA, 'SELECT team.request_review($1)', [ITEM])
    expect((await returnWorkReview({ itemId: ITEM, note: 'x' })).ok).toBe(false)
    const res = await returnWorkReview({ itemId: ITEM, note: 'Fotky jsou rozmazané, dej ostřejší.' })
    if (!res.ok) throw new Error(res.error)
    expect(await item()).toMatchObject({ status: 'in_progress', team_review_at: null, team_return_note: 'Fotky jsou rozmazané, dej ostřejší.' })
    const [w] = await asTeam<{ team_return_note: string }>(TA, 'SELECT * FROM team.project_work_items($1) WHERE id = $2', [PA, ITEM])
    expect(w?.team_return_note).toBe('Fotky jsou rozmazané, dej ostřejší.')

    expect((await undoReturnWorkReview(ITEM, res.snapshot)).ok).toBe(true)
    expect(await item()).toMatchObject({ team_return_note: null })
    expect((await item())?.team_review_at).not.toBeNull()
  })

  it('položka, která už na schválení nečeká, se schválit nedá', async () => {
    const res = await approveWorkReview(ITEM)
    expect(res.ok).toBe(false)
  })
})

describe('model', () => {
  it('formulář: zakázka nebo úkol, položka jen se zakázkou, ke schválení jen s položkou', () => {
    const base = { projectId: '', taskId: '', itemId: '', day: '2026-12-24', minutes: '', what: 'Hotovo všechno', how: '', place: '', link: '', review: false }
    expect(workLogSchema.safeParse(base).success).toBe(false)
    expect(workLogSchema.safeParse({ ...base, projectId: PA }).success).toBe(true)
    expect(workLogSchema.safeParse({ ...base, taskId: TASK_A, itemId: ITEM }).success).toBe(false)
    expect(workLogSchema.safeParse({ ...base, projectId: PA, review: true }).success).toBe(false)
    expect(workLogSchema.safeParse({ ...base, projectId: PA, itemId: ITEM, review: true }).success).toBe(true)
    const t = workLogSchema.safeParse({ ...base, projectId: PA, minutes: '1:30', link: 'https://a.cz/x' })
    expect(t.success && t.data.minutes).toBe(90)
    expect(workLogSchema.safeParse({ ...base, projectId: PA, minutes: 'hodně' }).success).toBe(false)
    expect(workLogSchema.safeParse({ ...base, projectId: PA, link: 'http://a.cz' }).success).toBe(false)
  })

  it('stav položky pro tým, Zpět do 15 minut a hlášky', () => {
    expect(itemTeamState({ status: 'in_progress', teamReviewAt: '2026-12-24T10:00:00Z', teamReturnedAt: null })).toBe('waiting')
    expect(itemTeamState({ status: 'in_progress', teamReviewAt: null, teamReturnedAt: '2026-12-24T10:00:00Z' })).toBe('returned')
    expect(itemTeamState({ status: 'review', teamReviewAt: null, teamReturnedAt: '2026-12-24T10:00:00Z' })).toBeNull()
    const now = new Date('2026-12-24T10:20:00Z')
    expect(canUndoLog('2026-12-24T10:10:00Z', now)).toBe(true)
    expect(canUndoLog('2026-12-24T10:04:00Z', now)).toBe(false)
    expect(workDbErrorText('P0409', 'timer_running')).toMatch(/stopky/)
    expect(workDbErrorText('P0002', 'no_timer')).toMatch(/neběží/)
  })
})
