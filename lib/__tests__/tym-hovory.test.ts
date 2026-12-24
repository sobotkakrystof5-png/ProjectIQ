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
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
const who = vi.hoisted(() => ({ memberId: 'aaaaaaaa-0000-4000-8000-00000000ea01' as string | null }))
vi.mock('@/lib/team/context', () => ({ getTeamContext: async () => (who.memberId ? { memberId: who.memberId } : null) }))

import { addTeamCall, setTeamCallStep, undoTeamCall } from '@/app/tym/hovory/actions'
import { loadTeamCalendar, loadTeamCalls } from '@/lib/team/calls'
import { buildSchedule, callDayProblem, callInstant, callSchema, monthGrid, type CalendarItem } from '@/lib/team/calls-model'
import { loadProjectTeamCalls } from '@/lib/admin/team/calls'
import { loadMemberDetail } from '@/lib/admin/team/member-detail'
import { loadTeamActivity, teamActivityStamp } from '@/lib/admin/team/activity'
import { addDays, pragueToday } from '@/lib/ws/time'

/**
 * Tým TM07 (R-214, migrace 201): hovory s klienty, kalendář a harmonogram.
 * Hovor jen k přidělené zakázce, dny a časy podle Europe/Prague, další krok
 * se ukáže v kalendáři, po přeřazení předchozí člověk hovory nevidí, team_app
 * do tabulky nesahá, žádná funkce nevrací peníze. Kryštof hovory vidí
 * u zakázky, v detailu člověka i v Co se děje. Migrace 201 dvakrát.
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
  await db.exec(m200)
  const m201 = read('migrations', '201_tym_hovory.sql')
  await db.exec(m201)
  await db.exec(m201) // idempotence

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
    DELETE FROM team.calls; DELETE FROM calendar_events; DELETE FROM public.project_phases; DELETE FROM portal.messages; DELETE FROM team.deliveries; DELETE FROM team.work_log; DELETE FROM public.work_time_entries; DELETE FROM portal.work_items; DELETE FROM team.tasks;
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



const today = () => pragueToday()

async function call(member: string, o: Partial<{ project: string; at: string; next: string | null; on: string | null; id: string }> = {}) {
  const id = o.id ?? uuid(seq++)
  await asTeam(member, 'SELECT team.add_call($1, $2, $3::timestamptz, $4, $5, $6, $7, $8::date)', [
    id,
    o.project ?? PA,
    o.at ?? new Date(Date.now() - 3600_000).toISOString(),
    'out',
    12,
    'Klient chce víc fotek na úvod',
    o.next === undefined ? 'Zavolat kvůli textům' : o.next,
    o.on === undefined ? addDays(today(), 2) : o.on,
  ])
  return id
}

describe('migrace 201 a práva', () => {
  it('team_app tabulku hovorů nečte, funkce ano; žádné peníze (D-T2)', async () => {
    expect(await code(asTeam(TA, 'SELECT * FROM team.calls'))).toBe('42501')
    expect(await code(asTeam(TA, 'SELECT * FROM team.call_list(NULL)'))).toBe('ok')
    expect(await code(asTeam(TA, `SELECT * FROM team.my_calendar(current_date, current_date + 30)`))).toBe('ok')
    const rows = await db.query<{ proname: string; out: string }>(`
      SELECT p.proname, pg_get_function_result(p.oid) AS out
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'team' AND has_function_privilege('team_app', p.oid, 'EXECUTE')
    `)
    expect(rows.rows.map((r) => r.proname)).toEqual(expect.arrayContaining(['add_call', 'undo_call', 'set_call_step', 'call_list', 'my_calendar']))
    for (const r of rows.rows) expect(r.out, r.proname).not.toMatch(/price|deposit|paid|invoice|amount|faktur/i)
  })
})

describe('hovory', () => {
  it('jen k přidělené zakázce; Petr nevidí Janiny hovory', async () => {
    await call(TA)
    expect(await code(call(TA, { project: PB }))).toBe('P0002')
    await call(TB, { project: PB })
    const mine = await loadTeamCalls(TA, null)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ projectId: PA, projectName: 'Salon Anna', direction: 'out', minutes: 12, mine: true, nextStep: 'Zavolat kvůli textům' })
    expect(await loadTeamCalls(TA, PB)).toEqual([])
  })

  it('po přeřazení vidí hovory nový člověk u zakázky, předchozí už ne; vypnutý nic', async () => {
    await call(TA)
    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PA])
    expect(await loadTeamCalls(TA, null)).toEqual([])
    const jana = await loadTeamCalls(TB, PA)
    expect(jana).toHaveLength(1)
    expect(jana[0].mine).toBe(false)
    await db.query("UPDATE team.members SET status = 'disabled' WHERE id = $1", [TB])
    expect(await code(asTeam(TB, 'SELECT * FROM team.call_list(NULL)'))).toBe('ok')
    expect(await asTeam(TB, 'SELECT * FROM team.call_list(NULL)')).toEqual([])
  })

  it('databáze odmítne budoucnost, víc než 90 dní zpátky, krok bez termínu a termín v minulosti', async () => {
    expect(await code(call(TA, { at: new Date(Date.now() + 3600_000).toISOString() }))).toBe('P0001')
    expect(await code(call(TA, { at: new Date(Date.now() - 91 * 86_400_000).toISOString() }))).toBe('P0001')
    expect(await code(call(TA, { next: 'Něco', on: null }))).toBe('P0001')
    expect(await code(call(TA, { next: null, on: addDays(today(), 1) }))).toBe('P0001')
    expect(await code(call(TA, { on: addDays(today(), -1) }))).toBe('P0001')
    expect(await code(call(TA, { next: null, on: null }))).toBe('ok')
  })

  it('Zpět do 15 minut, pak už ne; další krok hotový a zpátky', async () => {
    const id = await call(TA)
    await asTeam(TA, 'SELECT team.set_call_step($1, true)', [id])
    expect((await loadTeamCalls(TA, PA))[0].nextDoneAt).not.toBeNull()
    await asTeam(TA, 'SELECT team.set_call_step($1, false)', [id])
    expect((await loadTeamCalls(TA, PA))[0].nextDoneAt).toBeNull()
    expect(await code(asTeam(TB, 'SELECT team.set_call_step($1, true)', [id]))).toBe('P0002')
    expect(await code(asTeam(TB, 'SELECT team.undo_call($1)', [id]))).toBe('P0002')
    await db.query("UPDATE team.calls SET created_at = now() - interval '16 minutes' WHERE id = $1", [id])
    expect(await code(asTeam(TA, 'SELECT team.undo_call($1)', [id]))).toBe('P0409')
    const fresh = await call(TA)
    await asTeam(TA, 'SELECT team.undo_call($1)', [fresh])
    expect((await loadTeamCalls(TA, PA)).map((c) => c.id)).toEqual([id])
  })

  it('akce: člověk ze session, Zod, pražský čas; cizí zakázka hláškou', async () => {
    who.memberId = TA
    const id = uuid(9001)
    const res = await addTeamCall({
      id, projectId: PA, day: today(), time: '00:00', direction: 'in', minutes: '5',
      summary: 'Klient volal kvůli fakturační adrese', nextStep: 'Poslat odkaz na náhled', nextOn: addDays(today(), 1),
    })
    expect(res).toEqual({ ok: true, id })
    const row = (await db.query<{ called_at: Date; direction: string }>('SELECT called_at, direction FROM team.calls WHERE id = $1', [id])).rows[0]
    expect(row.direction).toBe('in')
    expect(new Date(row.called_at).toISOString()).toBe(callInstant(today(), '00:00').toISOString())
    const bad = await addTeamCall({ id: uuid(9002), projectId: PB, day: today(), time: '00:00', direction: 'out', minutes: '', summary: 'Cizí zakázka', nextStep: '', nextOn: '' })
    expect(bad).toMatchObject({ ok: false, error: expect.stringContaining('nemáte na starost') })
    expect(await setTeamCallStep(id, true)).toEqual({ ok: true })
    expect(await undoTeamCall(id)).toEqual({ ok: true })
    who.memberId = null
    expect(await addTeamCall({})).toMatchObject({ ok: false, error: 'Přihlaste se prosím znovu.' })
    who.memberId = TA
  })
})

describe('čas Europe/Prague', () => {
  it('den a čas formuláře jsou pražské, i přes letní čas', () => {
    expect(callInstant('2026-01-15', '10:00').toISOString()).toBe('2026-01-15T09:00:00.000Z')
    expect(callInstant('2026-07-01', '10:00').toISOString()).toBe('2026-07-01T08:00:00.000Z')
    expect(callInstant('2026-03-29', '03:30').toISOString()).toBe('2026-03-29T01:30:00.000Z')
  })

  it('schůzka v noci UTC padne na správný pražský den', async () => {
    await db.query(`INSERT INTO calendar_events (title, starts_at, ends_at, project_id) VALUES ('Interní: nabídka 50 tisíc', '2026-06-30T22:30:00Z', '2026-06-30T23:00:00Z', $1)`, [PA])
    await db.query(`INSERT INTO calendar_events (title, starts_at, ends_at, project_id) VALUES ('Janina', '2026-07-01T08:00:00Z', '2026-07-01T09:00:00Z', $1)`, [PB])
    const items = await loadTeamCalendar(TA, '2026-06-29', '2026-07-05')
    const meeting = items.filter((i) => i.kind === 'meeting')
    expect(meeting).toHaveLength(1)
    expect(meeting[0]).toMatchObject({ startsOn: '2026-07-01', title: 'Schůzka s klientem', projectId: PA })
    expect(JSON.stringify(items)).not.toContain('50 tisíc')
  })
})

describe('kalendář a harmonogram', () => {
  it('další krok, úkoly, etapy a termín zakázky v kalendáři; rozsah víc než 400 dní odmítnut', async () => {
    const d = today()
    await call(TA, { on: addDays(d, 3) })
    await db.query('UPDATE team.tasks SET due_on = $1, planned_on = $2 WHERE id = $3', [addDays(d, 5), addDays(d, 4), TASK_A])
    await db.query('UPDATE projects SET deadline = $1 WHERE id = $2', [addDays(d, 20), PA])
    await db.query(
      `INSERT INTO public.project_phases (project_id, position, name, due_date, status) VALUES
        ($1, 1, 'Návrh', $2, 'done'), ($1, 2, 'Výroba', $3, 'running'), ($4, 1, 'Janina etapa', $3, 'running')`,
      [PA, addDays(d, 2), addDays(d, 10), PB],
    )
    const items = await loadTeamCalendar(TA, d, addDays(d, 30))
    const kinds = (k: string) => items.filter((i) => i.kind === k)
    expect(kinds('call_step')[0]).toMatchObject({ endsOn: addDays(d, 3), title: 'Zavolat kvůli textům', projectId: PA })
    expect(kinds('task_due')[0]).toMatchObject({ endsOn: addDays(d, 5), refId: TASK_A })
    expect(kinds('task_planned')[0]).toMatchObject({ endsOn: addDays(d, 4) })
    expect(kinds('project').map((i) => i.projectId)).toEqual(expect.arrayContaining([PA]))
    expect(kinds('project').some((i) => i.projectId === PB)).toBe(false)
    const vyroba = kinds('phase').find((p) => p.title === 'Výroba')
    expect(vyroba).toMatchObject({ startsOn: addDays(d, 3), endsOn: addDays(d, 10), status: 'running' })
    expect(kinds('phase').some((p) => p.title === 'Janina etapa')).toBe(false)
    // Hotový krok z kalendáře zmizí.
    const [c] = await loadTeamCalls(TA, PA)
    await asTeam(TA, 'SELECT team.set_call_step($1, true)', [c.id])
    expect((await loadTeamCalendar(TA, d, addDays(d, 30))).some((i) => i.kind === 'call_step')).toBe(false)
    expect(await code(asTeam(TA, 'SELECT * FROM team.my_calendar($1::date, $2::date)', [d, addDays(d, 401)]))).toBe('P0001')
  })

  it('mřížka měsíce od pondělí do neděle; harmonogram najde, co se kryje', () => {
    const g = monthGrid('2026-12')
    expect(g.from).toBe('2026-11-30')
    expect(g.to).toBe('2027-01-03')
    expect(g.days).toHaveLength(35)
    const it = (o: Partial<CalendarItem>): CalendarItem => ({
      kind: 'phase', refId: Math.random().toString(), title: 'Etapa', projectId: 'p1', projectName: 'Salon Anna',
      startsOn: null, endsOn: null, startsAt: null, endsAt: null, status: 'running', ...o,
    })
    const plan = buildSchedule(
      [
        it({ endsOn: '2027-01-06', startsOn: '2027-01-01' }),
        it({ kind: 'project', projectId: 'p2', projectName: 'Bára', endsOn: '2027-01-07' }),
        it({ kind: 'task_due', projectId: null, projectName: null, endsOn: '2027-01-05', title: 'Úkol bez zakázky' }),
        it({ projectId: 'p3', projectName: 'Cyril', endsOn: '2027-03-30' }),
      ],
      '2027-01-04',
    )
    expect(plan.overlaps).toEqual([{ weekStart: '2027-01-04', projects: ['Bára', 'Salon Anna'] }])
    expect(plan.rows.map((r) => r.projectName)).toEqual(['Salon Anna', 'Bára', 'Bez zakázky'])
    expect(plan.rows[0].phases[0]).toMatchObject({ from: '2027-01-04', to: '2027-01-06' })
  })

  it('formulář: krok bez termínu a budoucnost odmítne ještě před databází', () => {
    const base = { id: uuid(1), projectId: PA, day: '2026-12-20', time: '10:00', direction: 'out', minutes: '', summary: 'Probrali jsme texty' }
    expect(callSchema.safeParse({ ...base, nextStep: 'Zavolat', nextOn: '' }).success).toBe(false)
    expect(callSchema.safeParse({ ...base, nextStep: '', nextOn: '' }).success).toBe(true)
    expect(callSchema.safeParse({ ...base, time: '25:00', nextStep: '', nextOn: '' }).success).toBe(false)
    expect(callDayProblem({ day: '2026-12-24', time: '23:59', nextOn: null }, '2026-12-24', new Date('2026-12-24T10:00:00Z'))).toMatch(/budoucnu/)
    expect(callDayProblem({ day: '2026-09-01', time: '10:00', nextOn: null }, '2026-12-24')).toMatch(/90 dní/)
    expect(callDayProblem({ day: '2026-12-24', time: '08:00', nextOn: '2026-12-23' }, '2026-12-24', new Date('2026-12-24T10:00:00Z'))).toMatch(/minulosti/)
  })
})

describe('Kryštof', () => {
  it('vidí hovory u zakázky, v detailu člověka a v Co se děje; otisk se změní', async () => {
    const before = await teamActivityStamp()
    await call(TA)
    expect(await teamActivityStamp()).not.toBe(before)
    const proj = await loadProjectTeamCalls(PA)
    expect(proj).toHaveLength(1)
    expect(proj[0]).toMatchObject({ memberName: 'Petr Novák', summary: 'Klient chce víc fotek na úvod', nextStep: 'Zavolat kvůli textům' })
    const detail = await loadMemberDetail(TA)
    expect(detail?.calls.map((c) => c.projectId)).toEqual([PA])
    const feed = await loadTeamActivity({ memberId: null, projectId: null, kind: 'call' })
    expect(feed).toHaveLength(1)
    expect(feed[0]).toMatchObject({ kind: 'call', title: 'Klient chce víc fotek na úvod', place: 'Volal(a) klientovi', minutes: 12 })
    expect(feed[0].body).toMatch(/^Další krok do /)
    expect(await loadProjectTeamCalls('nesmysl')).toEqual([])
  })
})
