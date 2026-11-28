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
let ctx: { userId: string; clientId: string; memberId: string; role: 'owner'; clientName: string } | null = null
const notify = vi.fn(async () => undefined)

vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, getAdminSession: async () => ({ email: 'admin@example.cz' }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => unknown) => fn() }))
vi.mock('@/lib/notifications', () => ({ createNotification: (...args: unknown[]) => notify(...(args as [])) }))
vi.mock('@/lib/portal/context', () => ({ getPortalContext: async () => ctx }))

import { confirmWorkItem, requestWorkItem, reviewWorkItem } from '@/app/klient/proces/actions'
import { addWorkItem, addWorkItemsFromMessages, setWorkItemStatus } from '@/app/process-actions'
import { loadClientWorkItems, loadMessageWorkItems } from '@/lib/portal/process'
import { loadAdminProjectProcess } from '@/lib/admin/process'
import { agreementsFilename, agreementsHtml } from '@/lib/invoice-pdf/agreements'
import { waitingItems } from '@/lib/portal/overview'
import { purgeClientRetention } from '@/lib/client-retention'
import {
  adminNextStatuses,
  clientOnTurn,
  countClientTurn,
  groupItems,
  isAgreement,
  statusLabel,
  timeline,
  workItemError,
  type WorkItem,
} from '@/lib/process/model'

// KP19 (R-162, D-K25): Proces. Migrace 150 dvakrát po sobě nad PGlite, klient
// zapisuje a čte jako role portal_app (portalDb), admin vlastníkem tabulek.

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'

async function asClient<T = Record<string, unknown>>(clientId: string | null, sqlText: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE portal_app')
    await db.query("SELECT set_config('app.client_id', $1, true)", [clientId ?? ''])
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

const post = async (clientId: string, member: string, project: string, body: string) =>
  (await asClient<{ id: string }>(clientId, `SELECT portal.post_message($1, $2, 'text', $3, NULL, '[]'::jsonb)::text AS id`, [project, member, body]))[0].id

const adminPost = async (project: string, body: string) =>
  (await db.query<{ id: string }>(`SELECT portal_admin_post($1, 'text', $2, NULL, NULL, '[]'::jsonb, 'Kryštof Sobotka')::text AS id`, [project, body])).rows[0].id

const asA = () => {
  ctx = { userId: 'sb-a', clientId: A, memberId: MA, role: 'owner', clientName: 'Klient A' }
}

const statusOf = async (id: string) => (await db.query<{ status: string }>('SELECT status FROM portal.work_items WHERE id = $1', [id])).rows[0].status
const itemByMessage = async (messageId: string) =>
  (await db.query<{ id: string }>('SELECT id::text FROM portal.work_items WHERE source_message_id = $1', [messageId])).rows[0]?.id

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
  // Migrace 150 podruhé: druhý běh nesmí nic rozbít.
  await db.exec(read('migrations', '150_portal_proces.sql'))
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }
  await db.query(`INSERT INTO projects (id, client_name) VALUES ($1, 'Web A'), ($2, 'Web B')`, [PA, PB])
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')", [A, B])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [B, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES
      ($1, $2, 'sb-a', 'jana@example.cz', 'Jana', 'owner'), ($3, $4, 'sb-b', 'petr@example.cz', NULL, 'owner')`,
    [MA, A, MB, B],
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
  await db.exec('DELETE FROM portal.work_items; DELETE FROM portal.messages;')
  notify.mockClear()
  asA()
})

describe('vznik položky', () => {
  it('klient u své zprávy „Chci tohle udělat": položka čeká na Kryštofa, opakované klepnutí nic nezdvojí', async () => {
    const m = await post(A, MA, PA, 'Logo prosím menší')
    expect(await requestWorkItem(m)).toEqual({ success: true })
    expect(await requestWorkItem(m)).toEqual({ success: true })
    const rows = (await db.query('SELECT body, status, proposed_by, proposed_member_id::text AS member FROM portal.work_items')).rows
    expect(rows).toEqual([{ body: 'Logo prosím menší', status: 'pending', proposed_by: 'client', member: MA }])
    expect(notify).toHaveBeenCalledTimes(2)
    expect(await loadMessageWorkItems(A, PA)).toEqual({ [m]: 'pending' })
  })

  it('ze zprávy od Kryštofa ani z cizí zakázky položka nevznikne', async () => {
    const fromAdmin = await adminPost(PA, 'Posílám návrh')
    expect((await requestWorkItem(fromAdmin)).success).toBe(false)
    const foreign = await post(B, MB, PB, 'Chceme banner')
    const res = await requestWorkItem(foreign)
    expect(res).toEqual({ success: false, error: 'Položku jsme nenašli.' })
    expect((await db.query('SELECT 1 FROM portal.work_items')).rows).toHaveLength(0)
  })

  it('text položky je neměnný snímek: smazaná zpráva text nevezme', async () => {
    const m = await post(A, MA, PA, 'Přidat kontaktní formulář')
    await requestWorkItem(m)
    await db.query('DELETE FROM portal.messages WHERE id = $1', [m])
    const rows = (await db.query('SELECT body, source_message_id FROM portal.work_items')).rows
    expect(rows).toEqual([{ body: 'Přidat kontaktní formulář', source_message_id: null }])
  })

  it('Kryštof ze zpráv i ručně; klient potvrdí „Ano, chci" a vznikne dohoda', async () => {
    const m1 = await post(A, MA, PA, 'Fotky dílny na úvod')
    const m2 = await post(A, MA, PA, 'Ceník do patičky')
    expect(await addWorkItemsFromMessages(PA, [m1, m2])).toEqual({ success: true })
    expect(await addWorkItem({ projectId: PA, body: 'Z hovoru: mapa na kontaktu' })).toEqual({ success: true })
    expect((await db.query('SELECT count(*)::int AS n FROM portal.work_items WHERE proposed_by = $1', ['admin'])).rows[0]).toEqual({ n: 3 })
    // Opakované přidání téže zprávy nic nezdvojí.
    await addWorkItemsFromMessages(PA, [m1])
    expect((await db.query('SELECT count(*)::int AS n FROM portal.work_items')).rows[0]).toEqual({ n: 3 })

    const id = await itemByMessage(m1)
    expect(await confirmWorkItem(id)).toEqual({ success: true })
    const [row] = (await db.query('SELECT status, confirmed_by, confirmed_member_id::text AS m FROM portal.work_items WHERE id = $1', [id])).rows
    expect(row).toEqual({ status: 'accepted', confirmed_by: 'client', m: MA })
    expect(await confirmWorkItem(id)).toEqual({ success: false, error: workItemError('P0409', '') })
  })

  it('ruční položka chce aspoň pár slov a cizí zprávu nepřijme', async () => {
    expect((await addWorkItem({ projectId: PA, body: 'ok' })).success).toBe(false)
    const foreign = await post(B, MB, PB, 'Cizí přání')
    expect((await addWorkItemsFromMessages(PA, [foreign])).success).toBe(false)
  })
})

describe('stavy', () => {
  it('Kryštof přijme položku klienta (potvrdí ji), pošle ke kontrole a klient řekne Sedí', async () => {
    const m = await post(A, MA, PA, 'Menší logo')
    await requestWorkItem(m)
    const id = await itemByMessage(m)
    expect(await setWorkItemStatus(id, { status: 'in_progress', reason: '' })).toEqual({ success: true })
    expect((await db.query('SELECT confirmed_by FROM portal.work_items WHERE id = $1', [id])).rows[0]).toEqual({ confirmed_by: 'admin' })
    expect(await setWorkItemStatus(id, { status: 'review', reason: '' })).toEqual({ success: true })
    expect(await reviewWorkItem(id, { decision: 'ok', note: '' })).toEqual({ success: true })
    expect(await statusOf(id)).toBe('done')
    const events = (await db.query<{ kind: string; status: string }>('SELECT kind, status FROM portal.work_item_events WHERE work_item_id = $1 ORDER BY seq', [id])).rows
    expect(events.map((e) => e.kind)).toEqual(['created', 'confirmed', 'status', 'review_ok'])
    // Hotovou položku už nikdo nehne.
    expect((await setWorkItemStatus(id, { status: 'in_progress', reason: '' })).success).toBe(false)
  })

  it('„Ještě upravit" chce text, vrátí do práce a dá Kryštofovi zvonek', async () => {
    const m = await post(A, MA, PA, 'Jiná barva tlačítek')
    await requestWorkItem(m)
    const id = await itemByMessage(m)
    await setWorkItemStatus(id, { status: 'review', reason: '' })
    expect(await reviewWorkItem(id, { decision: 'changes', note: '' })).toEqual({ success: false, error: 'Napište prosím, co ještě upravit.' })
    notify.mockClear()
    expect(await reviewWorkItem(id, { decision: 'changes', note: 'Tmavší modrá' })).toEqual({ success: true })
    expect(await statusOf(id)).toBe('in_progress')
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'work_item', title: expect.stringContaining('ještě upravit'), body: 'Tmavší modrá' }))
    // Ke kontrole už není, Sedí podruhé nejde.
    expect((await reviewWorkItem(id, { decision: 'ok', note: '' })).success).toBe(false)
  })

  it('Kryštof nemůže potvrdit vlastní návrh ani dát Hotovo; Odložit a Nebude chtějí důvod', async () => {
    await addWorkItem({ projectId: PA, body: 'Napojit Google Analytics' })
    const [{ id }] = (await db.query<{ id: string }>('SELECT id::text FROM portal.work_items')).rows
    expect(await setWorkItemStatus(id, { status: 'accepted', reason: '' })).toEqual({ success: false, error: 'Tuhle položku musí nejdřív potvrdit klient.' })
    expect(await code(db.query("SELECT portal_admin_work_item_set($1, 'done', NULL)", [id]))).toBe('P0001')
    expect((await setWorkItemStatus(id, { status: 'declined', reason: '' })).success).toBe(false)
    expect(await setWorkItemStatus(id, { status: 'declined', reason: 'Klient to nechce' })).toEqual({ success: true })
    expect((await db.query('SELECT status, reason FROM portal.work_items WHERE id = $1', [id])).rows[0]).toEqual({ status: 'declined', reason: 'Klient to nechce' })
  })
})

describe('oddělení klientů a práva', () => {
  it('klient B položky klienta A nevidí a nic nezapíše mimo funkce', async () => {
    const m = await post(A, MA, PA, 'Tajné přání A')
    await requestWorkItem(m)
    const id = await itemByMessage(m)
    expect(await asClient(B, 'SELECT id FROM portal.work_items')).toHaveLength(0)
    expect(await asClient(B, 'SELECT id FROM portal.work_item_events')).toHaveLength(0)
    expect(await asClient(A, 'SELECT id FROM portal.work_items')).toHaveLength(1)
    expect(await code(asClient(A, "UPDATE portal.work_items SET status = 'done'"))).toBe('42501')
    expect(await code(asClient(A, "INSERT INTO portal.work_items (client_id, project_id, body, proposed_by) VALUES ($1, $2, 'xxx', 'admin')", [A, PA]))).toBe('42501')
    expect(await code(asClient(A, "SELECT portal_admin_work_item_set($1, 'accepted', NULL)", [id]))).toBe('42501')
    expect(await code(asClient(A, "SELECT portal_admin_work_item_add($1, NULL, 'Podvržené')", [PA]))).toBe('42501')
    expect(await code(asClient(A, "SELECT portal.work_item_log($1, $2, 'admin', NULL, 'status', 'done', NULL)", [A, id]))).toBe('42501')
    // Klient B nemůže potvrdit ani zkontrolovat položku klienta A.
    expect(await code(asClient(B, 'SELECT portal.review_work_item($1, $2, $3, NULL)', [id, MB, 'ok']))).toBe('P0002')
    expect(await code(asClient(B, 'SELECT portal.confirm_work_item($1, $2)', [id, MB]))).toBe('P0002')
  })

  it('člen klienta A nemůže jednat za člena klienta B', async () => {
    const m = await post(A, MA, PA, 'Něco')
    expect(await code(asClient(A, 'SELECT portal.request_work_item($1, $2)', [m, MB]))).toBe('P0002')
  })
})

describe('načtení, Přehled a PDF', () => {
  it('klient i admin vidí tytéž položky s časovou osou a jménem člena', async () => {
    const m = await post(A, MA, PA, 'Menší logo')
    await requestWorkItem(m)
    const id = await itemByMessage(m)
    await setWorkItemStatus(id, { status: 'review', reason: '' })
    const client = await loadClientWorkItems(A)
    expect(client).toHaveLength(1)
    expect(client[0]).toMatchObject({ body: 'Menší logo', status: 'review', proposedBy: 'client', proposedByName: 'Jana', confirmedBy: 'admin', projectName: 'Web A' })
    expect(client[0].events.map((e) => e.kind)).toEqual(['created', 'confirmed'])
    const admin = await loadAdminProjectProcess(PA)
    expect(admin.linked).toBe(true)
    expect(admin.items.map((i) => i.id)).toEqual([id])
    expect(await loadAdminProjectProcess('cccccccc-0000-4000-8000-000000000001')).toEqual({ linked: false, items: [] })
  })

  it('„Na tahu jste vy" ukáže práci ke kontrole dřív než návrh k potvrzení', () => {
    const projects = [{ project: { id: PA, name: 'Web A' }, phases: [], unread: 0, invoices: [], survey: null }] as never
    const items = waitingItems(projects, [], [
      { id: '1', projectId: PA, body: 'Potvrdit mapu', status: 'pending', proposedBy: 'admin' },
      { id: '2', projectId: PA, body: 'Zkontrolovat logo', status: 'review', proposedBy: 'client' },
      { id: '3', projectId: PA, body: 'Čeká na Kryštofa', status: 'pending', proposedBy: 'client' },
    ])
    expect(items.map((i) => (i.kind === 'work_item' ? [i.itemId, i.turn] : i.kind))).toEqual([['2', 'review'], ['1', 'confirm']])
  })

  it('PDF dohod má jen potvrzené položky a text klienta jako text, ne HTML', async () => {
    const m = await post(A, MA, PA, '<img src=x onerror=alert(1)> logo menší')
    await requestWorkItem(m)
    const id = await itemByMessage(m)
    await setWorkItemStatus(id, { status: 'accepted', reason: '' })
    await addWorkItem({ projectId: PA, body: 'Nepotvrzený návrh' })
    const items = await loadClientWorkItems(A)
    const html = await agreementsHtml({ projectName: 'Web A', clientName: 'Klient A', studioName: 'Kryštof Sobotka', generatedOn: '2026-11-28', items })
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; logo menší')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('Nepotvrzený návrh')
    expect(html).toContain('Jana (Klient A)')
    expect(html).toContain('28. 11. 2026')
    expect(agreementsFilename('Kovárna Šťastný · Web')).toBe('dohody-kovarna-stastny-web.pdf')
  })
})

describe('GDPR a retence', () => {
  it('export člena obsahuje jeho položky a poznámky ke kontrole', async () => {
    const m = await post(A, MA, PA, 'Chci FAQ')
    await requestWorkItem(m)
    const id = await itemByMessage(m)
    await setWorkItemStatus(id, { status: 'review', reason: '' })
    await reviewWorkItem(id, { decision: 'changes', note: 'Ještě jednu otázku' })
    const [{ e }] = (await db.query<{ e: { polozky_procesu: { text: string; navrhl: string }[]; poznamky_ke_kontrole: { text: string }[] } }>(
      'SELECT public.portal_export_member_work_items($1) AS e', [MA],
    )).rows
    expect(e.polozky_procesu).toEqual([expect.objectContaining({ text: 'Chci FAQ', navrhl: 'vy' })])
    expect(e.poznamky_ke_kontrole.map((x) => x.text)).toContain('Ještě jednu otázku')
  })

  it('odebraný člen zmizí z položky, položka firmě zůstane', async () => {
    const MX = 'aaaaaaaa-0000-4000-8000-000000000a09'
    await db.query("INSERT INTO portal.members (id, client_id, clerk_user_id, email, role) VALUES ($1, $2, 'sb-x', 'x@example.cz', 'member')", [MX, A])
    const m = await post(A, MX, PA, 'Přání odcházejícího')
    await asClient(A, 'SELECT portal.request_work_item($1, $2)', [m, MX])
    await db.query('DELETE FROM portal.messages WHERE id = $1', [m])
    await db.query('DELETE FROM portal.members WHERE id = $1', [MX])
    expect((await db.query('SELECT body, proposed_member_id FROM portal.work_items')).rows).toEqual([{ body: 'Přání odcházejícího', proposed_member_id: null }])
  })

  it('retence smaže Proces dokončené zakázky bez pohybu, rozpracovanou nechá', async () => {
    const m = await post(A, MA, PA, 'Staré přání')
    await requestWorkItem(m)
    await db.query("UPDATE portal.work_items SET updated_at = now() - interval '4 years'")
    await db.query("UPDATE portal.messages SET created_at = now() - interval '4 years'")
    expect((await db.query('SELECT public.purge_work_items_retention(3) AS n')).rows[0]).toEqual({ n: 0 })
    await db.query("UPDATE projects SET status = 'done', updated_at = now() - interval '4 years' WHERE id = $1", [PA])
    expect((await db.query('SELECT public.purge_work_items_retention(3) AS n')).rows[0]).toEqual({ n: 1 })
    expect(await code(db.query('SELECT public.purge_work_items_retention(0)'))).not.toBe('ok')
    await db.query("UPDATE projects SET status = 'new', updated_at = now() WHERE id = $1", [PA])
  })

  it('cron retence volá i úklid Procesu', async () => {
    // purge_client_retention z migrace 098 tahle sada nemá — podstrčíme nejmenší.
    await db.exec("CREATE OR REPLACE FUNCTION public.purge_client_retention(p_years integer) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{\"projects\":0}'::jsonb $$")
    expect(await purgeClientRetention()).toMatchObject({ projects: 0, work_items: 0 })
  })
})

describe('model', () => {
  const item = (over: Partial<WorkItem>): WorkItem => ({
    id: '1', projectId: PA, projectName: 'Web A', sourceMessageId: null, body: 'x', status: 'pending', reason: null,
    proposedBy: 'client', proposedByName: null, proposedAt: '2026-11-28T10:00:00.000Z', confirmedBy: null, confirmedByName: null,
    confirmedAt: null, updatedAt: '2026-11-28T10:00:00.000Z', events: [], ...over,
  })

  it('popisek stavu říká, kdo je na tahu', () => {
    expect(statusLabel(item({ proposedBy: 'admin' }), 'client')).toBe('Potvrďte, prosím')
    expect(statusLabel(item({ proposedBy: 'client' }), 'client')).toBe('Čeká, až to Kryštof přijme')
    expect(statusLabel(item({ proposedBy: 'client' }), 'admin')).toBe('Čeká na vaše přijetí')
    expect(statusLabel(item({ status: 'review' }), 'client')).toBe('Ke kontrole')
  })

  it('kam smí admin položku posunout', () => {
    expect(adminNextStatuses(item({ proposedBy: 'admin' }))).toEqual(['declined'])
    expect(adminNextStatuses(item({ proposedBy: 'client' }))).toEqual(['accepted', 'postponed', 'declined'])
    expect(adminNextStatuses(item({ status: 'accepted', confirmedAt: 'x' }))).toEqual(['in_progress', 'postponed', 'declined'])
    expect(adminNextStatuses(item({ status: 'review', confirmedAt: 'x' }))).toEqual(['in_progress', 'postponed', 'declined'])
    expect(adminNextStatuses(item({ status: 'done', confirmedAt: 'x' }))).toEqual([])
  })

  it('dohoda, tah klienta, skupiny a osa', () => {
    expect(isAgreement(item({ confirmedAt: '2026-11-29T10:00:00.000Z' }))).toBe(true)
    expect(clientOnTurn(item({ status: 'review' }))).toBe('review')
    expect(countClientTurn([item({ proposedBy: 'admin' }), item({ status: 'review' }), item({})])).toBe(2)
    expect(groupItems([item({ status: 'done' }), item({ status: 'review' })]).map((g) => g.key)).toEqual(['kontrola', 'hotovo'])
    const line = timeline(
      item({
        events: [
          { id: 'a', actor: 'client', memberName: 'Jana', kind: 'created', status: 'pending', note: null, createdAt: '2026-11-28T10:00:00.000Z' },
          { id: 'b', actor: 'admin', memberName: null, kind: 'confirmed', status: 'accepted', note: null, createdAt: '2026-11-29T10:00:00.000Z' },
          { id: 'c', actor: 'admin', memberName: null, kind: 'status', status: 'review', note: null, createdAt: '2026-12-02T10:00:00.000Z' },
        ],
      }),
      new Date('2026-12-05T10:00:00.000Z'),
    )
    expect(line).toBe('28. 11. navrženo · 29. 11. přijato · 2. 12. ke kontrole')
  })
})
