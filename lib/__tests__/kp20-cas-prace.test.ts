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

let db: PGlite
const notify = vi.fn(async () => undefined)

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, getAdminSession: async () => ({ email: 'admin@example.cz' }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
// Snímek živé verze po schválení hlášení (KP23) se tu nezkouší — `after()` běží jen v požadavku.
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/admin/project-media', () => ({ autoSnapshotAfterReport: vi.fn(async () => 'skipped') }))
vi.mock('@/lib/notifications', () => ({ createNotification: (...args: unknown[]) => notify(...(args as [])) }))
vi.mock('@/lib/email', () => ({ sendActivityDigestEmail: async () => true }))

import { addTimeEntry, deleteTimeEntry, discardTimer, startProjectTimer, startTimer, stopTimer, undoDeleteTimeEntry } from '@/app/work-time-actions'
import { setWorkItemStatus } from '@/app/process-actions'
import { splitBoard } from '@/lib/process/board'
import { approveActivity } from '@/app/project-activity-actions'
import { loadProjectTime, loadTodayWork, loadWorkBoard, remindForgottenTimers } from '@/lib/admin/work-time'
import { loadClientWorkItems } from '@/lib/portal/process'
import { effectiveRate, formatHours, formatMinutes, parseDuration, sumMinutes } from '@/lib/process/time'

// KP20 (R-162, D-K23): záznam práce. Migrace 151 dvakrát po sobě nad PGlite,
// admin vlastníkem tabulek, klient jako portal_app (délky nesmí vidět).

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'

async function asClient<T = Record<string, unknown>>(clientId: string, sqlText: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE portal_app')
    await db.query("SELECT set_config('app.client_id', $1, true)", [clientId])
    const res = await db.query<T>(sqlText, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const portalDriver: PortalDriver = {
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
}

const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

/** Položka od klienta, kterou Kryštof přijal (accepted). */
async function acceptedItem(project: string, body: string): Promise<string> {
  const id = (await db.query<{ id: string }>('SELECT portal_admin_work_item_add($1, NULL, $2)::text AS id', [project, body])).rows[0].id
  // Kryštofův návrh potvrdí klient (pro test přímo v tabulce, jako by klepl „Ano, chci").
  await db.query("UPDATE portal.work_items SET status = 'accepted', confirmed_by = 'client', confirmed_at = now() WHERE id = $1", [id])
  return id
}

const running = async () =>
  (await db.query<{ id: string; minutes: number | null }>(
    "SELECT id::text, minutes FROM work_time_entries WHERE source = 'timer' AND ended_at IS NULL AND deleted_at IS NULL",
  )).rows

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      description text, focus text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )
  `)
  await db.exec('CREATE TABLE client_feedback (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, nps integer NOT NULL, content text, created_at timestamptz DEFAULT now())')
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await preparePortalMoneyTables(db)
  await prepareConsultationTables(db)
  for (const m of [
    '096_portal_requests_messages.sql', '113_portal_supabase_auth.sql', '121_sluzby_a_etapy.sql', '122_portal_penize_faktury.sql',
    '123_konzultace_z_volna.sql', '124_chat_s_klientem.sql', '125_prehled_klienta.sql', '126_poptavky_z_webu.sql',
    '146_portal_prihlaseni_emailem.sql',
  ]) {
    await db.exec(read('migrations', m))
  }
  await db.exec('CREATE ROLE portal_app NOLOGIN')
  await preparePortalStudio(db)
  // Migrace 151 podruhé: druhý běh nesmí nic rozbít.
  await db.exec(read('migrations', '151_cas_prace.sql'))
  // Sloupec z migrace 199 (Tým TM05), kterým výkaz odděluje čas lidí z týmu.
  // Celé schéma team tenhle test nepotřebuje, vazbu hlídá test tym-prace.
  await db.exec('ALTER TABLE public.work_time_entries ADD COLUMN IF NOT EXISTS team_member_id uuid')
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }
  await db.query(`INSERT INTO projects (id, client_name, price) VALUES ($1, 'Web A', 20000), ($2, 'Web B', NULL)`, [PA, PB])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')", [A, B])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [B, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES ($1, $2, 'sb-a', 'jana@example.cz', 'Jana', 'owner')`,
    [MA, A],
  )
  setAdminDbForTests(pgliteAdminDriver(db))
  setPortalDriverForTests(portalDriver)
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setPortalDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec('DELETE FROM work_time_entries; DELETE FROM project_activity; DELETE FROM portal.work_items;')
  notify.mockClear()
})

describe('KP20 — čisté výpočty', () => {
  it('délka z formuláře', () => {
    expect(parseDuration('1:30')).toBe(90)
    expect(parseDuration('90')).toBe(90)
    expect(parseDuration('45 min')).toBe(45)
    expect(parseDuration('1,5 h')).toBe(90)
    expect(parseDuration('2 hodiny')).toBe(120)
    expect(parseDuration('1 h 15 min')).toBe(75)
    expect(parseDuration('0')).toBeNull()
    expect(parseDuration('25:00')).toBeNull()
    expect(parseDuration('dlouho')).toBeNull()
  })
  it('formát a sazba', () => {
    expect(formatMinutes(85)).toBe('1 h 25 min')
    expect(formatMinutes(120)).toBe('2 h')
    expect(formatMinutes(5)).toBe('5 min')
    expect(formatHours(90)).toBe('1,5 h')
    expect(effectiveRate(20000, 600)).toBe(2000)
    expect(effectiveRate(null, 600)).toBeNull()
    expect(effectiveRate(20000, 10)).toBeNull()
    expect(sumMinutes([{ minutes: 30 }, { minutes: null }, { minutes: 15 }])).toBe(45)
  })
})

describe('KP20 — stopky', () => {
  it('Začít posune přijatou položku na „Pracuji na tom" a druhé stopky nepustí', async () => {
    const one = await acceptedItem(PA, 'Upravit menu')
    const two = await acceptedItem(PA, 'Přidat fotky')
    expect(await startTimer(one)).toEqual({ success: true })
    expect((await db.query<{ status: string }>('SELECT status FROM portal.work_items WHERE id = $1', [one])).rows[0].status).toBe('in_progress')
    const second = await startTimer(two)
    expect(second.success).toBe(false)
    expect(second.error).toContain('Už běží stopky u zakázky Web A')
    expect(await running()).toHaveLength(1)
    // Databáze sama: dvoje běžící stopky nejdou ani mimo akce.
    expect(
      await code(db.query("INSERT INTO work_time_entries (project_id, work_item_id, source, started_at, day) VALUES ($1, $2, 'timer', now(), current_date)", [PA, two])),
    ).toBe('23505')
  })

  it('na nepřijaté položce stopky nejdou', async () => {
    const id = (await db.query<{ id: string }>('SELECT portal_admin_work_item_add($1, NULL, $2)::text AS id', [PA, 'Nepotvrzené'])).rows[0].id
    const res = await startTimer(id)
    expect(res.success).toBe(false)
    expect(await running()).toHaveLength(0)
  })

  it('Hotovo chce větu, délku spočítá samo nebo vezme opravenou', async () => {
    const item = await acceptedItem(PA, 'Upravit menu')
    await startTimer(item)
    const [timer] = await running()
    await db.query("UPDATE work_time_entries SET started_at = now() - interval '50 minutes' WHERE id = $1", [timer.id])
    expect((await stopTimer(timer.id, { note: '', duration: '' })).success).toBe(false)
    expect((await stopTimer(timer.id, { note: 'Menu', duration: 'dlouho' })).success).toBe(false)
    expect(await stopTimer(timer.id, { note: 'Menu je přehlednější', duration: '' })).toEqual({ success: true })
    const row = (await db.query<{ minutes: number; note: string }>('SELECT minutes, note FROM work_time_entries WHERE id = $1', [timer.id])).rows[0]
    expect(row.minutes).toBe(50)
    expect(row.note).toBe('Menu je přehlednější')
    // Druhé zastavení už nic nedělá.
    expect((await stopTimer(timer.id, { note: 'Znovu', duration: '' })).success).toBe(false)

    await startTimer(item)
    const [again] = await running()
    expect(await stopTimer(again.id, { note: 'Doladění barev', duration: '1:30' })).toEqual({ success: true })
    expect((await db.query<{ minutes: number }>('SELECT minutes FROM work_time_entries WHERE id = $1', [again.id])).rows[0].minutes).toBe(90)
  })

  it('zahozené stopky jdou vrátit', async () => {
    const item = await acceptedItem(PA, 'Upravit menu')
    await startTimer(item)
    const [timer] = await running()
    expect(await discardTimer(timer.id)).toEqual({ success: true })
    expect(await running()).toHaveLength(0)
    expect(await undoDeleteTimeEntry(timer.id)).toEqual({ success: true })
    expect(await running()).toHaveLength(1)
  })

  it('zapomenuté stopky se po 4 h jednou ozvou', async () => {
    const item = await acceptedItem(PA, 'Upravit menu')
    await startTimer(item)
    expect(await remindForgottenTimers()).toBe(0)
    await db.query("UPDATE work_time_entries SET started_at = now() - interval '5 hours'")
    expect(await remindForgottenTimers()).toBe(1)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'work_timer', link: '/dashboard/proces' }))
    expect(await remindForgottenTimers()).toBe(0)
  })
})

describe('KP20 — ruční zápis a co vidí klient', () => {
  it('ruční zápis s položkou: klient vidí větu a den, délku ne', async () => {
    const item = await acceptedItem(PA, 'Upravit menu')
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date())
    expect(await addTimeEntry({ projectId: PA, workItemId: item, day: today, duration: '2 h', note: 'Nové menu na telefonu' })).toEqual({ success: true })

    const items = await loadClientWorkItems(A)
    expect(items[0].notes).toEqual([{ id: expect.any(String), day: today, note: 'Nové menu na telefonu' }])
    // Délka nesmí odejít v žádném poli (dřív se hledalo „120“ v celém JSON a padalo na náhodném UUID).
    const leaked = JSON.stringify(items, (key, value) => (typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value) ? '<id>' : value))
    expect(leaked).not.toMatch(/minutes|duration|\b120\b/)

    // portal_app: projekce bez délky, tabulku s délkami nesmí ani otevřít.
    const cols = (await asClient<{ column_name: string }>(A, "SELECT column_name FROM information_schema.columns WHERE table_schema = 'portal' AND table_name = 'work_notes'")).map((r) => r.column_name)
    expect(cols).not.toContain('minutes')
    expect(await code(asClient(A, 'SELECT minutes FROM public.work_time_entries'))).toBe('42501')
    expect(await code(asClient(A, 'SELECT * FROM public.work_time_entries'))).toBe('42501')
    // Jiný klient větu nevidí.
    expect(await asClient(B, 'SELECT * FROM portal.work_notes')).toHaveLength(0)
    expect(await asClient(A, 'SELECT * FROM portal.work_notes')).toHaveLength(1)
  })

  it('zápis bez položky jde jen do výkazu, ne klientovi', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date())
    expect(await addTimeEntry({ projectId: PA, workItemId: null, day: today, duration: '30', note: 'Schůzka nad zadáním' })).toEqual({ success: true })
    expect(await asClient(A, 'SELECT * FROM portal.work_notes')).toHaveLength(0)
    const time = await loadProjectTime(PA)
    expect(sumMinutes(time.entries)).toBe(30)
  })

  it('odmítne budoucnost, nesmyslnou délku a položku cizí zakázky', async () => {
    const foreign = await acceptedItem(PB, 'Cizí položka')
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date())
    expect((await addTimeEntry({ projectId: PA, workItemId: null, day: '2999-01-01', duration: '1:00', note: 'Budoucnost' })).success).toBe(false)
    expect((await addTimeEntry({ projectId: PA, workItemId: null, day: today, duration: '30:00', note: 'Moc dlouho' })).success).toBe(false)
    const mismatch = await addTimeEntry({ projectId: PA, workItemId: foreign, day: today, duration: '1:00', note: 'Cizí položka' })
    expect(mismatch).toEqual({ success: false, error: 'Položka nepatří k téhle zakázce.' })
    expect((await db.query('SELECT 1 FROM work_time_entries')).rows).toHaveLength(0)
  })

  it('smazání zmizí klientovi hned, Zpět ho vrátí', async () => {
    const item = await acceptedItem(PA, 'Upravit menu')
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date())
    await addTimeEntry({ projectId: PA, workItemId: item, day: today, duration: '1:00', note: 'Nové menu' })
    const id = (await db.query<{ id: string }>('SELECT id::text FROM work_time_entries')).rows[0].id
    expect(await deleteTimeEntry(id)).toEqual({ success: true })
    expect(await asClient(A, 'SELECT * FROM portal.work_notes')).toHaveLength(0)
    expect((await loadProjectTime(PA)).entries).toHaveLength(0)
    expect(await undoDeleteTimeEntry(id)).toEqual({ success: true })
    expect(await asClient(A, 'SELECT * FROM portal.work_notes')).toHaveLength(1)
  })
})

describe('KP20 — hlášení z Claude Code s položkou', () => {
  const draft = async (item: string | null, from: string | null, to: string | null, title = 'Menu je přehlednější') =>
    (await db.query<{ id: string }>(
      `INSERT INTO project_activity (project_id, status, source, kind, title, body, work_item_id, work_started_at, work_ended_at)
       VALUES ($1, 'draft', 'claude_code', 'done', $2, 'Upravili jsme menu.', $3, $4, $5) RETURNING id::text`,
      [PA, title, item, from, to],
    )).rows[0].id

  it('po schválení vznikne záznam s délkou ze sezení, jen jednou', async () => {
    const item = await acceptedItem(PA, 'Upravit menu')
    const act = await draft(item, '2026-11-28T09:00:00+01:00', '2026-11-28T10:30:00+01:00')
    expect((await db.query('SELECT 1 FROM work_time_entries')).rows).toHaveLength(0)
    expect(await approveActivity(act)).toEqual({ success: true })
    const rows = (await db.query<{ minutes: number; source: string; note: string; day: string }>(
      "SELECT minutes, source, note, to_char(day, 'YYYY-MM-DD') AS day FROM work_time_entries",
    )).rows
    expect(rows).toEqual([{ minutes: 90, source: 'claude_code', note: 'Menu je přehlednější', day: '2026-11-28' }])
    // Opakovaný zápis stavu nic nezdvojí.
    await db.query("UPDATE project_activity SET status = 'published' WHERE id = $1", [act])
    expect((await db.query('SELECT 1 FROM work_time_entries')).rows).toHaveLength(1)
    // Klient vidí nadpis u položky.
    expect((await loadClientWorkItems(A))[0].notes?.[0].note).toBe('Menu je přehlednější')
  })

  it('bez času od–do je záznam bez délky; krátký nadpis nevadí', async () => {
    const item = await acceptedItem(PA, 'Upravit menu')
    const act = await draft(item, null, null, 'OK')
    expect(await approveActivity(act)).toEqual({ success: true })
    const row = (await db.query<{ minutes: number | null }>('SELECT minutes FROM work_time_entries')).rows[0]
    expect(row.minutes).toBeNull()
  })

  it('hlášení bez položky záznam nezakládá', async () => {
    const act = await draft(null, null, null)
    expect(await approveActivity(act)).toEqual({ success: true })
    expect((await db.query('SELECT 1 FROM work_time_entries')).rows).toHaveLength(0)
  })
})

describe('KP20 — Práce › Proces a Dnes', () => {
  it('sloupce přes všechny klienty, výkaz po měsících a zakázkách', async () => {
    const a = await acceptedItem(PA, 'Upravit menu')
    await acceptedItem(PB, 'Fotky')
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date())
    await addTimeEntry({ projectId: PA, workItemId: a, day: today, duration: '10 h', note: 'Celé menu' })
    await startTimer(a)
    const board = await loadWorkBoard()
    expect(board.available).toBe(true)
    expect(board.items.map((i) => i.clientName).sort()).toEqual(['Klient A', 'Klient B'])
    expect(board.items.find((i) => i.id === a)?.minutes).toBe(600)
    expect(board.running?.workItemId).toBe(a)
    expect(board.months[0].minutes).toBe(600)
    const pa = board.projects.find((p) => p.projectId === PA)!
    expect(effectiveRate(pa.price, pa.minutes)).toBe(2000)

    const today2 = await loadTodayWork()
    expect(today2?.inProgressCount).toBe(1)
    expect(today2?.running?.projectName).toBe('Web A')
  })

  it('tabule: požadavek klienta čeká na vás, hotové za 14 dní, klient pro filtr', async () => {
    const asked = (await db.query<{ id: string }>(
      "INSERT INTO portal.work_items (client_id, project_id, body, proposed_by) VALUES ($1, $2, 'Přidat mapu', 'client') RETURNING id::text",
      [A, PA],
    )).rows[0].id
    const done = await acceptedItem(PA, 'Hotová věc')
    const old = await acceptedItem(PA, 'Stará hotová věc')
    await db.query("UPDATE portal.work_items SET status = 'done', updated_at = now() - interval '2 days' WHERE id = $1", [done])
    await db.query("UPDATE portal.work_items SET status = 'done', updated_at = now() - interval '20 days' WHERE id = $1", [old])
    await acceptedItem(PB, 'Fotky')

    const board = await loadWorkBoard()
    const { onMe, columns } = splitBoard(board.items)
    expect(onMe.map((i) => i.id)).toEqual([asked])
    expect(columns.done.map((i) => i.id)).toEqual([done])
    expect(board.items.some((i) => i.id === old)).toBe(false)
    expect(new Set(board.items.map((i) => i.clientId))).toEqual(new Set([A, B]))
    expect(board.items.find((i) => i.id === asked)?.confirmedAt).toBeNull()
    expect(board.openProjects.map((p) => p.id).sort()).toEqual([PA, PB].sort())

    // Přijmout přímo z tabule: položka se posune do Přijato.
    expect(await setWorkItemStatus(asked, { status: 'accepted', reason: '' })).toEqual({ success: true })
    expect(splitBoard((await loadWorkBoard()).items).columns.accepted.map((i) => i.id)).toContain(asked)
  })

  it('výkaz: týdny a sazba z celé zakázky, ne jen z posledních 12 měsíců', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date())
    await addTimeEntry({ projectId: PA, workItemId: null, day: today, duration: '5 h', note: 'Letos' })
    // Starší práce na téže zakázce (mimo 12 měsíců) se do sazby počítá, do měsíců ne.
    await db.query(
      "INSERT INTO work_time_entries (project_id, source, minutes, day, note) VALUES ($1, 'manual', 300, (now() - interval '400 days')::date, 'Loni')",
      [PA],
    )
    const board = await loadWorkBoard()
    expect(board.months.reduce((a, m) => a + m.minutes, 0)).toBe(300)
    expect(board.weeks.reduce((a, w) => a + w.minutes, 0)).toBe(300)
    const pa = board.projects.find((p) => p.projectId === PA)!
    expect(pa.minutes).toBe(600)
    expect(effectiveRate(pa.price, pa.minutes)).toBe(2000)
  })

  it('stopky jen u zakázky: bez položky, klient nic nevidí, druhé nepustí', async () => {
    const item = await acceptedItem(PA, 'Menu')
    expect(await startProjectTimer(PA)).toEqual({ success: true })
    const [timer] = await running()
    expect(timer).toBeTruthy()
    expect((await db.query('SELECT work_item_id FROM work_time_entries WHERE id = $1', [timer.id])).rows[0]).toEqual({ work_item_id: null })
    expect((await loadWorkBoard()).running?.projectName).toBe('Web A')

    const second = await startTimer(item)
    expect(second.success).toBe(false)
    expect(second.error).toContain('Web A')
    expect((await startProjectTimer(PB)).success).toBe(false)

    expect(await stopTimer(timer.id, { note: 'Konzultace po telefonu', duration: '0:45' })).toEqual({ success: true })
    expect((await db.query('SELECT count(*)::int AS n FROM portal.work_notes')).rows[0]).toEqual({ n: 0 })
    expect((await startProjectTimer('00000000-0000-4000-8000-000000000000')).success).toBe(false)
  })

  it('bez položek a stopek Dnes kartu neukáže', async () => {
    expect(await loadTodayWork()).toBeNull()
  })
})
