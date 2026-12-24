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

import { loadTeamNews, loadTeamStats } from '@/lib/team/stats'
import { loadMemberStats, loadTeamStatsAll } from '@/lib/admin/team/stats'
import { onTimeShare, toStats } from '@/lib/team/stats-model'
import { parseNovinka, touchedAudiences } from '@/lib/novinky/format'
import { addDays, pragueToday } from '@/lib/ws/time'

/**
 * Tým TM09 (R-214, migrace 203): čísla člověka z týmu, statistiky pro Kryštofa
 * a novinky pro tým. Čísla jen z vlastních zakázek a úkolů; přeřazená zakázka
 * se počítá novému člověku; vrácený a znovu odevzdaný úkol podle posledního
 * odevzdání. team_app smí jen vlastní čísla (member_stats ne), Kryštof čísla
 * všech. Novinka pro tým se neukáže ve Workspace ani klientům. Migrace 203 dvakrát.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PC = 'cccccccc-0000-4000-8000-0000000000c1'
const PD = 'dddddddd-0000-4000-8000-0000000000d1'
const TA = 'aaaaaaaa-0000-4000-8000-00000000ea01' // Petr z týmu
const TB = 'bbbbbbbb-0000-4000-8000-00000000eb01' // Jana z týmu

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


async function asAdmin<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE admin_app')
    const res = await db.query<T>(text, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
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
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  for (const m of ['195_tym', '196_tym_zakazky', '197_tym_chat', '198_tym_ukoly']) await db.exec(read('migrations', `${m}.sql`))
  const m199 = read('migrations', '199_tym_prace.sql')
  await db.exec(m199)
  const m200 = read('migrations', '200_tym_prehled.sql')
  await db.exec(m200)
  await db.exec(m200)
  const m201 = read('migrations', '201_tym_hovory.sql')
  await db.exec(m201)
  await db.exec(`
    ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS appointment_type text;
    ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS invite_to text;
    ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS estimated_value numeric;
    GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_events TO admin_app;
    GRANT USAGE ON SCHEMA team TO admin_app;
  `)
  await db.exec(read('migrations', '202_tym_schuzky.sql'))
  // Novinky: ws.product_news ve stavu po 182 (jen sloupce, které 203 a team.news potřebují).
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS ws;
    CREATE TABLE IF NOT EXISTS ws.product_news (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, body text NOT NULL, tag text NOT NULL DEFAULT 'new',
      link_url text, audience text NOT NULL DEFAULT 'workspace', published_at timestamptz, emailed_at timestamptz,
      CONSTRAINT product_news_audience_check CHECK (audience IN ('workspace', 'klient'))
    );
  `)
  const m203 = read('migrations', '203_tym_statistiky.sql')
  await db.exec(m203)
  await db.exec(m203) // idempotence

  await db.query(
    `INSERT INTO projects (id, client_name, company, price) VALUES ($1, 'Anna', 'Salon Anna', 25000), ($2, 'Bára', NULL, 40000), ($3, 'Cyril', NULL, 9000), ($4, 'Dana', NULL, 5000)`,
    [PA, PB, PC, PD],
  )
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

const today = () => pragueToday()

beforeEach(async () => {
  who.memberId = TA
  await db.exec(`
    DELETE FROM ws.product_news; DELETE FROM public.work_time_entries; DELETE FROM public.project_phases; DELETE FROM team.tasks;
    UPDATE projects SET team_member_id = NULL, closed_at = NULL;
    DELETE FROM team.notifications; DELETE FROM team.audit; DELETE FROM team.members;
  `)
  await db.query(
    `INSERT INTO team.members (id, auth_user_id, email, name, status, activated_at) VALUES
      ($1, 'u-a', 'petr@example.cz', 'Petr Novák', 'active', now()),
      ($2, 'u-b', 'jana@example.cz', 'Jana Malá', 'active', now())`,
    [TA, TB],
  )
  // Petr: PA hotová dnes, PD hotová před rokem, PC rozpracovaná. Jana: PB hotová dnes.
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id IN ($2, $3, $4)', [TA, PA, PC, PD])
  await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PB])
  await db.query("UPDATE projects SET closed_at = now() WHERE id IN ($1, $2)", [PA, PB])
  await db.query("UPDATE projects SET closed_at = now() - interval '400 days' WHERE id = $1", [PD])
  await db.query(
    `INSERT INTO public.project_phases (project_id, position, name, status) VALUES
      ($1, 1, 'Rozbor', 'done'), ($1, 2, 'Design', 'running'), ($1, 3, 'Spuštění', 'waiting')`,
    [PC],
  )
  const d = today()
  await db.query(
    `INSERT INTO team.tasks (member_id, project_id, title, status, due_on, submitted_at, approved_at) VALUES
      ($1, $2, 'Včas', 'approved', $3::date, now() - interval '2 days', now()),
      ($1, $2, 'Pozdě', 'approved', $4::date, now(), now()),
      ($1, $2, 'Vrácený a znovu včas', 'approved', $5::date, now() - interval '1 day', now()),
      ($1, $2, 'Po termínu', 'in_progress', $4::date, NULL, NULL),
      ($1, $2, 'Bez termínu', 'approved', NULL, now(), now()),
      ($1, NULL, 'Čeká na Kryštofa', 'submitted', $5::date, now(), NULL),
      ($6, $7, 'Janin po termínu', 'assigned', $4::date, NULL, NULL)`,
    [TA, PC, addDays(d, 1), addDays(d, -3), addDays(d, 2), TB, PB],
  )
  await db.query(
    `INSERT INTO public.work_time_entries (project_id, source, minutes, day, team_member_id, note) VALUES
      ($1, 'manual', 90, $2::date, $3, 'Úvodní stránka'), ($1, 'manual', 30, $2::date, $3, 'Patička'), ($4, 'manual', 600, $2::date, $5, 'Celý web')`,
    [PC, d, TA, PB, TB],
  )
  await db.query(`INSERT INTO public.work_time_entries (project_id, source, started_at, day, team_member_id) VALUES ($1, 'timer', now(), $2::date, $3)`, [PC, d, TA])
})

describe('čísla člověka', () => {
  it('Petr vidí jen svoje zakázky, úkoly a hodiny', async () => {
    const s = await loadTeamStats(TA)
    expect(s).toMatchObject({ doneTotal: 2, doneMonth: 1, openProjects: 1, tasksOnTime: 2, tasksLate: 1, tasksOverdue: 1, tasksOpen: 2 })
    expect(s.phases).toEqual([{ name: 'Design', count: 1 }])
    expect(s.weekMinutes).toBe(120) // běžící stopky se nepočítají
    expect(s.monthMinutes).toBe(120)
    expect(onTimeShare(s)).toBe(67)
    const j = await loadTeamStats(TB)
    expect(j).toMatchObject({ doneTotal: 1, doneMonth: 1, openProjects: 0, tasksOverdue: 1, weekMinutes: 600 })
  })

  it('přeřazená zakázka se počítá tomu, kdo ji má', async () => {
    await db.query('UPDATE projects SET team_member_id = $1 WHERE id = $2', [TB, PA])
    expect((await loadTeamStats(TA)).doneTotal).toBe(1)
    expect((await loadTeamStats(TB)).doneTotal).toBe(2)
  })

  it('rozpracovaná zakázka bez etap je „Bez etap“', async () => {
    await db.query('UPDATE projects SET team_member_id = $1, closed_at = NULL WHERE id = $2', [TA, PB])
    const s = await loadTeamStats(TA)
    expect(s.openProjects).toBe(2)
    expect(s.phases).toEqual(expect.arrayContaining([{ name: 'Design', count: 1 }, { name: 'Bez etap', count: 1 }]))
  })

  it('team_app: jen vlastní čísla, member_stats ne; vypnutý nic; žádné peníze', async () => {
    expect(await code(asTeam(TA, 'SELECT * FROM team.member_stats($1)', [TB]))).toBe('42501')
    expect((await asTeam(TA, 'SELECT * FROM team.my_stats()')).length).toBe(1)
    await db.query("UPDATE team.members SET status = 'disabled' WHERE id = $1", [TA])
    expect((await asTeam(TA, 'SELECT * FROM team.my_stats()')).length).toBe(0)
    const out = await db.query<{ out: string }>("SELECT pg_get_function_result('team.member_stats(uuid)'::regprocedure) AS out")
    expect(out.rows[0].out).not.toMatch(/price|deposit|paid|invoice|amount/i)
  })
})

describe('Kryštof', () => {
  it('čísla všech lidí a detail člověka sedí s jejich Přehledem', async () => {
    const all = await loadTeamStatsAll()
    expect(all.map((r) => r.name)).toEqual(['Jana Malá', 'Petr Novák'])
    const petr = all.find((r) => r.id === TA)!
    expect(petr.stats).toEqual(await loadTeamStats(TA))
    expect(await loadMemberStats(TA)).toEqual(petr.stats)
    expect(await code(asAdmin('SELECT * FROM team.member_stats($1)', [TA]))).toBe('ok')
  })
})

describe('novinky pro tým', () => {
  it('tým vidí jen zveřejněné novinky pro tým', async () => {
    await db.query(
      `INSERT INTO ws.product_news (title, body, tag, audience, published_at, link_url) VALUES
        ('Pro tým', 'Nově Kalendář', 'new', 'tym', now() - interval '1 day', 'https://www.zakaziq.cz/tym'),
        ('Koncept pro tým', 'Ještě ne', 'new', 'tym', NULL, NULL),
        ('Pro Workspace', 'Salon', 'new', 'workspace', now(), NULL),
        ('Pro klienty', 'Prostor', 'fix', 'klient', now(), NULL)`,
    )
    const news = await loadTeamNews(TA)
    expect(news.map((n) => n.title)).toEqual(['Pro tým'])
    expect(news[0].link).toBe('https://www.zakaziq.cz/tym')
    await db.query("UPDATE team.members SET status = 'disabled' WHERE id = $1", [TA])
    expect(await loadTeamNews(TA)).toEqual([])
    expect(await code(asTeam(TB, 'SELECT * FROM ws.product_news'))).toBe('42501')
  })

  it('soubor s pro: tym projde, hook novinku pro /tym nevynucuje, Workspace a prostor ji nečtou', () => {
    const r = parseNovinka('2026-12-24-kalendar-tymu.md', '---\npro: tym\nstitek: nove\nnadpis: Kalendář\n---\nNově vidíte schůzky.\n')
    expect(r).toMatchObject({ ok: true, news: { audience: 'tym' } })
    expect(touchedAudiences(['app/tym/page.tsx', 'components/team/x.tsx']).tym).toEqual([])
    expect(read('lib', 'ws', 'email', 'inbox.ts')).toMatch(/audience = 'workspace'/)
    expect(read('migrations', '183_portal_novinky.sql')).toMatch(/audience = 'klient'/)
  })

  it('převod čísel snese prázdný řádek', () => {
    expect(toStats(null).doneTotal).toBe(0)
    expect(toStats({ phases: '[{"name":"Design","count":2}]' }).phases).toEqual([{ name: 'Design', count: 2 }])
  })
})
