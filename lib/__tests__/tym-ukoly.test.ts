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
const cancelled = vi.hoisted(() => [] as string[])
vi.mock('@/lib/admin/deferred', () => ({
  cancelDeferred: async (kind: string, refId: string) => {
    cancelled.push(`${kind}:${refId}`)
    return 1
  },
}))

import {
  approveTask,
  cancelTask,
  createTask,
  deliverTaskNotice,
  listAdminTasks,
  loadAdminTask,
  adminDeliveryFile,
  returnTask,
  runDailyTaskReminders,
  teamTaskCounts,
  undoCreateTask,
  undoTaskChange,
} from '@/lib/admin/team/tasks'
import { loadTeamTask, loadTeamTasks } from '@/lib/team/tasks'
import {
  dueLabel,
  groupTeamTasks,
  memberActions,
  parseLinks,
  submitTaskSchema,
  taskGroup,
  type TeamTaskItem,
} from '@/lib/team/tasks-model'
import { addDays, pragueToday } from '@/lib/ws/time'

/**
 * Tým TM04 (R-214, migrace 198): úkoly. Kryštof zadá, člověk přijme,
 * naplánuje, začne a odevzdá s podklady, Kryštof vrátí nebo schválí; historie
 * sedí. Člověk vidí jen své úkoly, soubor z odevzdání stáhne jen on a Kryštof,
 * vypnutý nevidí nic. Termíny podle Europe/Prague. Migrace 198 dvakrát po sobě.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const TA = 'aaaaaaaa-0000-4000-8000-00000000ea01' // Petr z týmu
const TB = 'bbbbbbbb-0000-4000-8000-00000000eb01' // Jana z týmu
const FILE = 'aaaaaaaa-0000-4000-8000-00000000f0f1'

let db: PGlite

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

const submit = (member: string, task: string, what = 'Hotovo', links: unknown[] = [], files: unknown[] = []) =>
  asTeam(member, 'SELECT team.submit_task($1, $2, NULL, $3::jsonb, $4::jsonb)::text AS id', [
    task, what, JSON.stringify(links), JSON.stringify(files),
  ])

const mails: { to: string; subject: string }[] = []
const deps = {
  sendEmail: async (m: { to: string; subject: string }) => {
    mails.push({ to: m.to, subject: m.subject })
    return true
  },
  notify: async (n: { type: string; title: string; link?: string }) => void notified.push(n),
}

async function newTask(over: Partial<{ memberId: string; projectId: string | null; title: string; dueOn: string | null }> = {}) {
  const res = await createTask(
    { memberId: TA, projectId: PA, title: 'Přidat sekci Reference', brief: 'Tři recenze', dueOn: null, ...over },
    'krystof@vizeon.cz',
  )
  if (!res.ok) throw new Error(res.error)
  return res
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
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  await db.exec(read('migrations', '195_tym.sql'))
  await db.exec(read('migrations', '196_tym_zakazky.sql'))
  await db.exec(read('migrations', '197_tym_chat.sql'))
  const m198 = read('migrations', '198_tym_ukoly.sql')
  await db.exec(m198)
  await db.exec(m198) // idempotence

  await db.query(`INSERT INTO projects (id, client_name, company, price) VALUES ($1, 'Anna', 'Salon Anna', 25000), ($2, 'Bára', NULL, 40000)`, [PA, PB])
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
    DELETE FROM team.tasks; DELETE FROM admin_deferred;
    UPDATE projects SET team_member_id = NULL;
    DELETE FROM team.notifications; DELETE FROM team.audit; DELETE FROM team.members;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, status, activated_at) VALUES
      ($1, 'u-a', 'petr@example.cz', 'Petr Novák', 'active', now()),
      ($2, 'u-b', 'jana@example.cz', 'Jana Malá', 'active', now())`,
    [TA, TB],
  )
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TA, PA])
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PB])
  notified.length = 0
  cancelled.length = 0
  mails.length = 0
})

describe('migrace 198 a práva', () => {
  it('team_app nečte tabulky úkolů napřímo ani vnitřní pomůcky, funkce ano', async () => {
    for (const t of ['tasks', 'task_events', 'deliveries', 'delivery_files']) {
      expect(await code(asTeam(TA, `SELECT * FROM team.${t}`)), t).toBe('42501')
    }
    expect(await code(asTeam(TA, `SELECT team.lock_my_task($1)`, [PA]))).toBe('42501')
    expect(await code(asTeam(TA, 'SELECT * FROM team.my_tasks()'))).toBe('ok')
  })

  it('role API Supabase nespustí žádnou funkci týmu', async () => {
    for (const role of ['anon', 'authenticated']) {
      const { rows } = await db.query<{ ok: boolean }>(
        `SELECT bool_or(has_function_privilege($1, p.oid, 'EXECUTE')) AS ok
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'team'`,
        [role],
      )
      expect(rows[0].ok).toBe(false)
    }
  })

  it('žádná funkce týmu nevrací peníze ani interní údaje (D-T2)', async () => {
    const { rows } = await db.query<{ proname: string; out: string[] | null }>(
      `SELECT p.proname, p.proargnames AS out FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'team'`,
    )
    const forbidden = /price|paid|deposit|invoice|cost|payment|amount|offer|notes|token|estimated|reason/i
    for (const f of rows) for (const name of f.out ?? []) expect(name, `${f.proname}.${name}`).not.toMatch(forbidden)
  })

  it('druhý běh nezdvojil politiky a fronta zná team_task_notice', async () => {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'team' AND tablename = 'tasks'`,
    )
    expect(rows[0].n).toBe(1)
    const ref = '11111111-0000-4000-8000-000000000001'
    await db.query(`INSERT INTO admin_deferred (kind, ref_id, dedupe_key, send_after) VALUES ('team_task_notice', $1, $2, now())`, [ref, `x:${ref}`])
  })
})

describe('celý tok úkolu', () => {
  it('zadáno → přijato → naplánováno → rozpracováno → odevzdáno → vráceno → odevzdáno → schváleno', async () => {
    const today = pragueToday()
    const t = await newTask({ dueOn: addDays(today, 3) })

    const mine = await loadTeamTasks(TA)
    expect(mine.map((x) => [x.title, x.status, x.projectName])).toEqual([['Přidat sekci Reference', 'assigned', 'Salon Anna']])
    expect(await loadTeamTasks(TB)).toEqual([])

    await asTeam(TA, 'SELECT team.accept_task($1)', [t.taskId])
    await asTeam(TA, 'SELECT team.plan_task($1, $2::date)', [t.taskId, today])
    await asTeam(TA, 'SELECT team.start_task($1)', [t.taskId])
    await submit(TA, t.taskId, 'Sekce je na webu', ['https://salon-anna.cz/#reference'], [
      { id: FILE, path: `tym-ukoly/${t.taskId}/${FILE}`, mime: 'image/png', size: 1200, filename: 'snimek.png' },
    ])
    expect((await teamTaskCounts()).review).toBe(1)

    const back = await returnTask({ taskId: t.taskId, feedback: 'Chybí fotky u recenzí' })
    expect(back.ok).toBe(true)
    const returned = await loadTeamTask(TA, t.taskId)
    expect(returned?.task.status).toBe('returned')
    expect(returned?.task.feedback).toBe('Chybí fotky u recenzí')
    expect(memberActions('returned')[0]).toBe('start')

    await submit(TA, t.taskId, 'Fotky doplněné')
    const ok = await approveTask(t.taskId)
    expect(ok.ok).toBe(true)

    const bundle = await loadTeamTask(TA, t.taskId)
    expect(bundle?.task.status).toBe('approved')
    expect(bundle?.events.map((e) => `${e.actor}:${e.kind}`)).toEqual([
      'admin:assigned', 'member:accepted', 'member:planned', 'member:started', 'member:submitted',
      'admin:returned', 'member:submitted', 'admin:approved',
    ])
    expect(bundle?.deliveries.map((d) => d.what)).toEqual(['Fotky doplněné', 'Sekce je na webu'])
    expect(bundle?.deliveries[1].links).toEqual(['https://salon-anna.cz/#reference'])
    expect(bundle?.deliveries[1].files.map((f) => f.filename)).toEqual(['snimek.png'])

    const admin = await loadAdminTask(t.taskId)
    expect(admin?.events).toHaveLength(8)
    const audit = await db.query<{ action: string }>(`SELECT action FROM team.audit WHERE member_id = $1 ORDER BY created_at`, [TA])
    expect(audit.rows.map((r) => r.action)).toEqual(['task.accept', 'task.plan', 'task.start', 'task.submit', 'task.submit'])
  })

  it('naplánovat nový úkol ho zároveň přijme; do minulosti ne', async () => {
    const t = await newTask()
    await asTeam(TA, 'SELECT team.plan_task($1, $2::date)', [t.taskId, addDays(pragueToday(), 1)])
    const row = (await loadTeamTasks(TA))[0]
    expect(row.status).toBe('accepted')
    expect(row.plannedOn).toBe(addDays(pragueToday(), 1))
    expect(await code(asTeam(TA, 'SELECT team.plan_task($1, $2::date)', [t.taskId, addDays(pragueToday(), -1)]))).toBe('P0001')
  })

  it('odevzdaný úkol nejde odevzdat znovu ani přijmout', async () => {
    const t = await newTask()
    await submit(TA, t.taskId)
    expect(await code(submit(TA, t.taskId))).toBe('P0409')
    expect(await code(asTeam(TA, 'SELECT team.accept_task($1)', [t.taskId]))).toBe('P0409')
  })

  it('odkaz jen https a soubor jen ve složce úkolu', async () => {
    const t = await newTask()
    expect(await code(submit(TA, t.taskId, 'x', ['javascript:alert(1)']))).toBe('P0001')
    expect(await code(submit(TA, t.taskId, 'x', [], [
      { id: FILE, path: `tym-ukoly/${PB}/${FILE}`, mime: 'image/png', size: 10, filename: 'a.png' },
    ]))).toBe('P0001')
    expect(await code(submit(TA, t.taskId, '   '))).toBe('P0001')
    expect((await loadTeamTasks(TA))[0].status).toBe('assigned')
  })
})

describe('oddělení dvou lidí', () => {
  it('cizí úkol nejde přečíst ani změnit, cizí soubor stáhnout', async () => {
    const t = await newTask()
    await submit(TA, t.taskId, 'Hotovo', [], [
      { id: FILE, path: `tym-ukoly/${t.taskId}/${FILE}`, mime: 'application/pdf', size: 100, filename: 'zprava.pdf' },
    ])
    expect(await loadTeamTask(TB, t.taskId)).toBeNull()
    for (const fn of ['accept_task', 'start_task']) {
      expect(await code(asTeam(TB, `SELECT team.${fn}($1)`, [t.taskId])), fn).toBe('P0002')
    }
    expect(await asTeam(TB, 'SELECT * FROM team.task_history($1)', [t.taskId])).toEqual([])
    expect(await asTeam(TB, 'SELECT * FROM team.task_deliveries($1)', [t.taskId])).toEqual([])
    expect(await asTeam(TB, 'SELECT * FROM team.delivery_file($1)', [FILE])).toEqual([])
    expect(await asTeam(TA, 'SELECT storage_path FROM team.delivery_file($1)', [FILE])).toEqual([
      { storage_path: `tym-ukoly/${t.taskId}/${FILE}` },
    ])
    expect((await adminDeliveryFile(FILE))?.filename).toBe('zprava.pdf')
  })

  it('vypnutý člověk nevidí nic; po přeřazení zakázky zmizí u úkolu její název', async () => {
    const t = await newTask()
    await db.query(`UPDATE projects SET team_member_id = $1 WHERE id = $2`, [TB, PA])
    const after = (await loadTeamTasks(TA))[0]
    expect(after.projectId).toBeNull()
    expect(after.projectName).toBeNull()
    await db.query(`UPDATE team.members SET status = 'disabled' WHERE id = $1`, [TA])
    expect(await loadTeamTasks(TA)).toEqual([])
    expect(await code(asTeam(TA, 'SELECT team.accept_task($1)', [t.taskId]))).toBe('42501')
  })

  it('zadat úkol k cizí zakázce, vypnutému nebo do minulosti nejde', async () => {
    const other = await createTask({ memberId: TA, projectId: PB, title: 'X', brief: '', dueOn: null }, null)
    expect(other.ok).toBe(false)
    const past = await createTask({ memberId: TA, projectId: null, title: 'X', brief: '', dueOn: addDays(pragueToday(), -1) }, null)
    expect(past.ok).toBe(false)
    await db.query(`UPDATE team.members SET status = 'disabled' WHERE id = $1`, [TB])
    const off = await createTask({ memberId: TB, projectId: null, title: 'X', brief: '', dueOn: null }, null)
    expect(off.ok).toBe(false)
    const free = await createTask({ memberId: TA, projectId: null, title: 'Šablona Reference', brief: '', dueOn: null }, null)
    expect(free.ok).toBe(true)
  })
})

describe('Zpět a upozornění', () => {
  it('Zpět u zadání úkol smaže, dokud s ním člověk nic neudělal', async () => {
    const t = await newTask()
    expect((await undoCreateTask(t.taskId, t.eventId)).ok).toBe(true)
    expect(cancelled).toEqual([`team_task_notice:${t.eventId}`])
    expect(await loadTeamTasks(TA)).toEqual([])

    const t2 = await newTask()
    await asTeam(TA, 'SELECT team.accept_task($1)', [t2.taskId])
    expect((await undoCreateTask(t2.taskId, t2.eventId)).ok).toBe(false)
  })

  it('Zpět u vrácení obnoví odevzdaný stav a upozornění pak neodejde', async () => {
    const t = await newTask()
    await submit(TA, t.taskId)
    const back = await returnTask({ taskId: t.taskId, feedback: 'Oprav nadpis' })
    if (!back.ok) throw new Error(back.error)
    expect(back.previous).toEqual({ status: 'submitted', feedback: null })
    expect((await undoTaskChange(t.taskId, back.eventId, back.previous)).ok).toBe(true)
    const row = await loadAdminTask(t.taskId)
    expect(row?.task.status).toBe('submitted')
    expect(row?.task.feedback).toBeNull()
    expect(await deliverTaskNotice(back.eventId, deps)).toBe('cancelled')
    expect(mails).toEqual([])
  })

  it('upozornění na nový a vrácený úkol: zvonek v /tym a e-mail', async () => {
    const t = await newTask({ dueOn: addDays(pragueToday(), 1) })
    expect(await deliverTaskNotice(t.eventId, deps)).toBe('sent')
    await submit(TA, t.taskId)
    const back = await returnTask({ taskId: t.taskId, feedback: 'Doplň fotky' })
    if (!back.ok) throw new Error(back.error)
    expect(await deliverTaskNotice(back.eventId, deps)).toBe('sent')
    const n = await db.query<{ type: string; link: string; member_id: string }>(
      `SELECT type, link, member_id::text FROM team.notifications ORDER BY created_at`,
    )
    expect(n.rows.map((r) => [r.type, r.link, r.member_id])).toEqual([
      ['task_assigned', `/tym/ukoly/${t.taskId}`, TA],
      ['task_returned', `/tym/ukoly/${t.taskId}`, TA],
    ])
    expect(mails.map((m) => m.to)).toEqual(['petr@example.cz', 'petr@example.cz'])
    expect((await asTeam<{ open_tasks: number }>(TA, 'SELECT open_tasks FROM team.badges()'))[0].open_tasks).toBe(1)
  })

  it('zrušení: úkol zmizí z otevřených, člověk dostane zprávu', async () => {
    const t = await newTask()
    const res = await cancelTask(t.taskId)
    if (!res.ok) throw new Error(res.error)
    expect((await listAdminTasks()).open).toEqual([])
    expect(await deliverTaskNotice(res.eventId, deps)).toBe('sent')
    expect(await code(asTeam(TA, 'SELECT team.start_task($1)', [t.taskId]))).toBe('P0409')
  })
})

describe('termíny podle Europe/Prague', () => {
  it('den předem a po termínu, každé jen jednou; po termínu i zvonek Kryštofovi', async () => {
    // 31. 12. 23:30 UTC je v Praze už 1. 1. — „zítra" je tedy 2. 1.
    const now = new Date('2026-12-31T23:30:00Z')
    const due = await newTask({ projectId: null, title: 'Zítra', dueOn: null })
    const late = await newTask({ projectId: null, title: 'Pozdě', dueOn: null })
    await db.query(`UPDATE team.tasks SET due_on = '2027-01-02' WHERE id = $1`, [due.taskId])
    await db.query(`UPDATE team.tasks SET due_on = '2026-12-31' WHERE id = $1`, [late.taskId])

    expect(await runDailyTaskReminders(deps, now)).toEqual({ due: 1, overdue: 1 })
    expect(await runDailyTaskReminders(deps, now)).toEqual({ due: 0, overdue: 0 })
    const types = await db.query<{ type: string }>(`SELECT type FROM team.notifications ORDER BY type`)
    expect(types.rows.map((r) => r.type)).toEqual(['task_due', 'task_overdue'])
    expect(notified.map((n) => n.type)).toEqual(['team_task_overdue'])

    // Odevzdaný úkol po termínu už nikoho neupozorní.
    await db.query(`UPDATE team.tasks SET overdue_notified_for = NULL, status = 'submitted' WHERE id = $1`, [late.taskId])
    expect((await runDailyTaskReminders(deps, now)).overdue).toBe(0)
  })

  it('po termínu v seznamu podle pražského dne', async () => {
    const t = await newTask({ projectId: null })
    await db.query(`UPDATE team.tasks SET due_on = $2::date WHERE id = $1`, [t.taskId, addDays(pragueToday(), -1)])
    expect((await loadTeamTasks(TA))[0].overdue).toBe(true)
    expect((await teamTaskCounts()).overdue).toBe(1)
  })
})

describe('model úkolů', () => {
  const base: TeamTaskItem = {
    id: '1', projectId: null, projectName: null, title: 'x', brief: null, dueOn: null, plannedOn: null,
    status: 'accepted', feedback: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', overdue: false,
  }
  const today = '2026-12-24'

  it('skupiny: vrácené nahoře, na dnes podle plánu i termínu', () => {
    expect(taskGroup({ ...base, status: 'returned' }, today)).toBe('returned')
    expect(taskGroup({ ...base, status: 'assigned' }, today)).toBe('new')
    expect(taskGroup({ ...base, plannedOn: today }, today)).toBe('today')
    expect(taskGroup({ ...base, dueOn: '2026-12-20' }, today)).toBe('today')
    expect(taskGroup({ ...base, plannedOn: '2026-12-28' }, today)).toBe('planned')
    expect(taskGroup(base, today)).toBe('later')
    const groups = groupTeamTasks([{ ...base, id: 'a' }, { ...base, id: 'b', status: 'returned' }], today)
    expect(groups.map((g) => g.key)).toEqual(['returned', 'later'])
  })

  it('termín slovy a odkazy jeden na řádek, jen https', () => {
    expect(dueLabel(today, today)).toBe('Termín dnes')
    expect(dueLabel('2026-12-25', today)).toBe('Termín zítra')
    expect(dueLabel('2026-12-20', today)).toMatch(/^Po termínu/)
    expect(parseLinks(' https://a.cz \n\n https://b.cz/x ')).toEqual(['https://a.cz', 'https://b.cz/x'])
    const bad = submitTaskSchema.safeParse({ taskId: PA, what: 'x', how: '', links: ['http://a.cz'] })
    expect(bad.success).toBe(false)
  })
})
