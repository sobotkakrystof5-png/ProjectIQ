import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { setTeamDriverForTests, type TeamDriver } from '@/lib/team/db'
import { loadTeamProfile, loadTeamProject, loadTeamProjects, teamStatusLabel } from '@/lib/team/projects'

/**
 * Tým TM02 (R-214, migrace 196): detail přidělené zakázky (etapy, Proces,
 * obrázky, dokumenty) a profil. Dva lidé, každý vidí jen svou zakázku, nikdy
 * peníze: „Zaplaceno" je hotovo a smlouvy se nevydávají. Migrace projde i bez
 * tabulek jiných migrací a dvakrát po sobě.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PH_A = 'aaaaaaaa-0000-4000-8000-00000000f0a1'
const PH_B = 'bbbbbbbb-0000-4000-8000-00000000f0b1'
const MEDIA_A = 'aaaaaaaa-0000-4000-8000-0000000e0a01'
const MEDIA_A_HIDDEN = 'aaaaaaaa-0000-4000-8000-0000000e0a02'
const MEDIA_B = 'bbbbbbbb-0000-4000-8000-0000000e0b01'
const DOC_A = 'aaaaaaaa-0000-4000-8000-0000000d0a01'
const DOC_A_CONTRACT = 'aaaaaaaa-0000-4000-8000-0000000d0a02'
const DOC_A_HIDDEN = 'aaaaaaaa-0000-4000-8000-0000000d0a03'
const DOC_A_UPLOAD = 'aaaaaaaa-0000-4000-8000-0000000d0a04'
const DOC_B = 'bbbbbbbb-0000-4000-8000-0000000d0b01'

let db: PGlite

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

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')
const ids = (rows: Record<string, unknown>[]) => rows.map((r) => String(r.id)).sort()

/** Ovladač pro lib/team/db.ts nad PGlite s rolí team_app (jako produkce). */
const pgliteTeamDriver = (): TeamDriver => ({
  async transaction(queries) {
    await db.exec('BEGIN')
    try {
      await db.exec('SET LOCAL ROLE team_app')
      const out: Record<string, unknown>[][] = []
      for (const q of queries) out.push((await db.query(q.text, [...q.params])).rows as Record<string, unknown>[])
      await db.exec('COMMIT')
      return out
    } catch (err) {
      await db.exec('ROLLBACK')
      throw err
    }
  },
})

const BASE = `
  CREATE ROLE admin_app NOLOGIN;
  CREATE ROLE team_app NOLOGIN;
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
  CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL DEFAULT '', company text,
    description text, service_type text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
    deadline date, project_url text, closed_at timestamptz, client_email text, client_phone text,
    price numeric, paid boolean NOT NULL DEFAULT false, deposit_amount numeric, notes text, public_token text
  );
  GRANT SELECT, INSERT, UPDATE, DELETE ON projects TO admin_app;
`

// Jen sloupce, které 196 čte (migrace 121, 150, 154, 155).
const OTHER_TABLES = `
  CREATE TABLE public.project_phases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    position integer NOT NULL, name text NOT NULL, client_description text, due_date date,
    status text NOT NULL DEFAULT 'waiting', done_at timestamptz
  );
  CREATE TABLE public.project_phase_tasks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, phase_id uuid NOT NULL,
    position integer NOT NULL, body text NOT NULL, client_done_at timestamptz
  );
  CREATE SCHEMA IF NOT EXISTS portal;
  CREATE TABLE portal.work_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, body text NOT NULL,
    status text NOT NULL DEFAULT 'pending', reason text, proposed_by text NOT NULL,
    proposed_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE public.project_media (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind text NOT NULL, storage_path text NOT NULL, mime text NOT NULL, size_bytes integer NOT NULL DEFAULT 1,
    width integer, height integer, caption text, sort_order integer NOT NULL DEFAULT 0, visible boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE public.project_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind text NOT NULL, title text NOT NULL, storage_path text NOT NULL, mime text NOT NULL, size_bytes integer NOT NULL,
    note text, visible boolean NOT NULL DEFAULT true, uploaded_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
  );
`

beforeAll(async () => {
  db = new PGlite()
  await db.exec(BASE)
  await db.exec(read('migrations', '158_fronta_odkladu.sql'))
  await db.exec(read('migrations', '195_tym.sql'))
  const m196 = read('migrations', '196_tym_zakazky.sql')
  // Nejdřív bez tabulek jiných migrací: musí projít.
  await db.exec(m196)
  await db.exec(OTHER_TABLES)
  // Idempotence: druhý běh nad hotovou databází.
  await db.exec(m196)
  setTeamDriverForTests(pgliteTeamDriver())
})

afterAll(async () => {
  setTeamDriverForTests(null)
  await db.close()
})

beforeEach(async () => {
  await db.exec(`
    DELETE FROM project_documents; DELETE FROM project_media; DELETE FROM portal.work_items;
    DELETE FROM project_phase_tasks; DELETE FROM project_phases;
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
    `INSERT INTO projects (id, client_name, company, description, status, price, paid, notes, client_email, team_member_id) VALUES
      ($1, 'Salon Anna', 'Salon Anna s.r.o.', 'Web pro salon', 'paid', 25000, true, 'interní', 'anna@example.cz', $3),
      ($2, 'Barber B', NULL, 'E-shop', 'in_progress', 60000, false, 'interní', 'b@example.cz', $4)`,
    [PA, PB, MA, MB],
  )
  await db.query(
    `INSERT INTO project_phases (id, project_id, position, name, client_description, due_date, status) VALUES
      ($1, $2, 1, 'Návrh', 'První návrh', '2027-01-10', 'running'),
      ($3, $4, 1, 'Eshop', NULL, NULL, 'waiting')`,
    [PH_A, PA, PH_B, PB],
  )
  await db.query(
    `INSERT INTO project_phase_tasks (project_id, phase_id, position, body, client_done_at) VALUES
      ($1, $2, 2, 'Poslat fotky', NULL), ($1, $2, 1, 'Poslat logo', now())`,
    [PA, PH_A],
  )
  await db.query(
    `INSERT INTO portal.work_items (project_id, body, status, proposed_by) VALUES
      ($1, 'Přidat ceník služeb', 'accepted', 'client'), ($2, 'Cizí položka', 'pending', 'admin')`,
    [PA, PB],
  )
  await db.query(
    `INSERT INTO project_media (id, project_id, kind, storage_path, mime, visible) VALUES
      ($1, $4, 'snimek_pc', 'projekty/a/1.png', 'image/png', true),
      ($2, $4, 'navrh', 'projekty/a/2.png', 'image/png', false),
      ($3, $5, 'navrh', 'projekty/b/1.png', 'image/png', true)`,
    [MEDIA_A, MEDIA_A_HIDDEN, MEDIA_B, PA, PB],
  )
  await db.query(
    `INSERT INTO project_documents (id, project_id, kind, title, storage_path, mime, size_bytes, visible, uploaded_by) VALUES
      ($1, $6, 'dokument', 'Zadání', 'projekty/a/zadani.pdf', 'application/pdf', 100, true, 'admin'),
      ($2, $6, 'smlouva', 'Smlouva o dílo', 'projekty/a/smlouva.pdf', 'application/pdf', 100, true, 'admin'),
      ($3, $6, 'dokument', 'Skrytý', 'projekty/a/skryty.pdf', 'application/pdf', 100, false, 'admin'),
      ($4, $6, 'podklad', 'Logo', 'projekty/a/logo.png', 'image/png', 100, true, 'client'),
      ($5, $7, 'dokument', 'Cizí', 'projekty/b/x.pdf', 'application/pdf', 100, true, 'admin')`,
    [DOC_A, DOC_A_CONTRACT, DOC_A_HIDDEN, DOC_A_UPLOAD, DOC_B, PA, PB],
  )
})

describe('migrace 196', () => {
  it('team_app smí nové funkce, vnitřní kontrolu ne, API Supabase nic', async () => {
    expect(await code(asMember(MA, 'SELECT team.owns_project($1)', [PA]))).toBe('42501')
    await db.exec('BEGIN')
    await db.exec('SET LOCAL ROLE anon')
    const anon = await db.query('SELECT * FROM team.project_documents($1)', [PA]).then(() => 'ok', (e: { code?: string }) => e.code)
    await db.exec('ROLLBACK')
    expect(anon).toBe('42501')
  })

  it('žádná funkce týmu nevrací peníze ani interní údaje (D-T2)', async () => {
    const fns = await db.query<{ proname: string; out: string[] | null }>(`
      SELECT p.proname, p.proargnames AS out FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'team'
    `)
    const forbidden = /price|paid|deposit|invoice|cost|payment|amount|offer|notes|token|estimated|reason/i
    for (const f of fns.rows) for (const name of f.out ?? []) expect(name, `${f.proname}.${name}`).not.toMatch(forbidden)
  })
})

describe('oddělení dvou lidí', () => {
  it('seznam a detail jen vlastní zakázky, „Zaplaceno" jako hotovo', async () => {
    const a = await loadTeamProjects(MA)
    expect(a.map((p) => p.id)).toEqual([PA])
    expect(a[0].status).toBe('done')
    expect(a[0].statusLabel).toBe(teamStatusLabel('done'))
    expect(a[0].currentPhase).toBe('Návrh')
    expect(a[0].phaseDue).toBe('2027-01-10')
    expect((await loadTeamProjects(MB)).map((p) => p.id)).toEqual([PB])
    expect(await loadTeamProject(MA, PB)).toBeNull()
    expect(await loadTeamProject(MB, PA)).toBeNull()
  })

  it('detail: etapy s úkoly, Proces, viditelné obrázky, dokumenty bez smluv', async () => {
    const bundle = await loadTeamProject(MA, PA)
    expect(bundle).not.toBeNull()
    if (!bundle) return
    expect(bundle.project.clientEmail).toBe('anna@example.cz')
    expect(bundle.phases).toHaveLength(1)
    expect(bundle.phases[0].tasks).toEqual([
      { body: 'Poslat logo', done: true },
      { body: 'Poslat fotky', done: false },
    ])
    expect(bundle.workItems.map((w) => w.body)).toEqual(['Přidat ceník služeb'])
    expect(bundle.media.map((m) => m.id)).toEqual([MEDIA_A])
    expect(bundle.documents.map((d) => d.id).sort()).toEqual([DOC_A, DOC_A_UPLOAD].sort())
  })

  it('části cizí zakázky jsou prázdné i se znalostí id', async () => {
    for (const fn of ['project_phases', 'project_work_items', 'project_media', 'project_documents']) {
      expect(await asMember(MA, `SELECT * FROM team.${fn}($1)`, [PB]), fn).toEqual([])
    }
  })

  it('soubory: vlastní ano, cizí, skrytý a smlouva ne; stažení se zapíše', async () => {
    expect(await asMember(MA, 'SELECT * FROM team.media_file($1)', [MEDIA_A])).toEqual([
      { storage_path: 'projekty/a/1.png', mime: 'image/png' },
    ])
    expect(await asMember(MA, 'SELECT * FROM team.media_file($1)', [MEDIA_A_HIDDEN])).toEqual([])
    expect(await asMember(MA, 'SELECT * FROM team.media_file($1)', [MEDIA_B])).toEqual([])

    expect(await asMember(MA, 'SELECT storage_path FROM team.document_file($1)', [DOC_A])).toEqual([{ storage_path: 'projekty/a/zadani.pdf' }])
    for (const doc of [DOC_A_CONTRACT, DOC_A_HIDDEN, DOC_B]) {
      expect(await asMember(MA, 'SELECT * FROM team.document_file($1)', [doc]), doc).toEqual([])
    }
    const audit = await db.query<{ action: string; project_id: string }>(`SELECT action, project_id FROM team.audit WHERE member_id = $1`, [MA])
    expect(audit.rows).toEqual([{ action: 'document.download', project_id: PA }])
  })

  it('vypnutý člověk nevidí nic ani se znalostí id', async () => {
    await db.query(`UPDATE team.members SET status = 'disabled' WHERE id = $1`, [MA])
    expect(await asMember(MA, 'SELECT * FROM team.my_projects()')).toEqual([])
    expect(await asMember(MA, 'SELECT * FROM team.project_documents($1)', [PA])).toEqual([])
    expect(await asMember(MA, 'SELECT * FROM team.media_file($1)', [MEDIA_A])).toEqual([])
    expect(await code(asMember(MA, 'SELECT team.update_profile($1, $2)', ['Petr', null]))).toBe('42501')
  })

  it('přeřazená zakázka zmizí hned', async () => {
    await db.query(`UPDATE projects SET team_member_id = $1 WHERE id = $2`, [MB, PA])
    expect(await loadTeamProject(MA, PA)).toBeNull()
    expect((await loadTeamProjects(MB)).map((p) => p.id).sort()).toEqual([PA, PB].sort())
  })
})

describe('profil', () => {
  it('jméno v chatu a telefon jen sobě, s kontrolou tvaru', async () => {
    await asMember(MA, 'SELECT team.update_profile($1, $2)', ['  Petr  ', '+420 777 123 456'])
    const me = await loadTeamProfile(MA)
    expect(me).toMatchObject({ chatName: 'Petr', phone: '+420 777 123 456', hasPhoto: false })
    expect((await loadTeamProfile(MB))?.chatName).toBeNull()
    expect(await code(asMember(MA, 'SELECT team.update_profile($1, $2)', ['x'.repeat(61), null]))).toBe('22001')
    expect(await code(asMember(MA, 'SELECT team.update_profile($1, $2)', [null, '<script>']))).toBe('22023')
    await asMember(MA, 'SELECT team.update_profile($1, $2)', ['', ''])
    expect(await loadTeamProfile(MA)).toMatchObject({ chatName: null, phone: null })
  })

  it('fotka jen do vlastní složky a ve správném tvaru, vrací starou cestu', async () => {
    const own = `tym/${MA}/foto-abcdef1234.png`
    expect(await asMember(MA, 'SELECT team.set_photo($1, $2) AS old', [own, 'image/png'])).toEqual([{ old: null }])
    expect((await loadTeamProfile(MA))?.hasPhoto).toBe(true)
    expect(await asMember(MA, 'SELECT * FROM team.my_photo()')).toEqual([{ storage_path: own, mime: 'image/png' }])
    expect(await asMember(MB, 'SELECT * FROM team.my_photo()')).toEqual([])
    expect(await code(asMember(MB, 'SELECT team.set_photo($1, $2)', [`tym/${MA}/foto-zzzzzzzz99.png`, 'image/png']))).toBe('42501')
    expect(await code(asMember(MA, 'SELECT team.set_photo($1, $2)', [`tym/${MA}/../x.png`, 'image/png']))).toBe('23514')
    expect(await code(asMember(MA, 'SELECT team.set_photo($1, $2)', [`tym/${MA}/foto-abcdef1234.svg`, 'image/svg+xml']))).toBe('23514')
    expect(await asMember(MA, 'SELECT team.set_photo(NULL, NULL) AS old')).toEqual([{ old: own }])
    expect((await loadTeamProfile(MA))?.hasPhoto).toBe(false)
  })
})
