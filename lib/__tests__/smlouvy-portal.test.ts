import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const sent = vi.hoisted(() => [] as { to: string; subject: string; text: string }[])
const mailOk = vi.hoisted(() => ({ value: true }))
vi.mock('@/lib/email', () => ({
  sendPlainEmail: async (m: { to: string; subject: string; text: string }) => {
    sent.push(m)
    return mailOk.value
  },
}))
const notified = vi.hoisted(() => [] as { type: string; title: string }[])
vi.mock('@/lib/notifications', () => ({
  createNotification: async (n: { type: string; title: string }) => void notified.push({ type: n.type, title: n.title }),
}))
const removedFiles = vi.hoisted(() => [] as string[])
vi.mock('@/lib/chat/storage', () => ({
  chatStorageConfigured: () => true,
  putObject: async () => {},
  deleteStoredFiles: async (paths: string[]) => void removedFiles.push(...paths),
  downloadFile: async (p: string) => (p.startsWith('smlouvy/') ? new TextEncoder().encode('%PDF-podepsana') : null),
  attachmentHeaders: (mime: string, filename: string, size: number) =>
    new Headers({ 'Content-Type': mime, 'Content-Length': String(size), 'Content-Disposition': `attachment; filename*=UTF-8''${filename}` }),
}))
const portalCtx = vi.hoisted(() => ({ value: null as null | { clientId: string; memberId: string } }))
vi.mock('@/lib/portal/context', () => ({ getPortalContext: async () => portalCtx.value }))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: async () => false, recordApiRequest: async () => {} }))
vi.mock('@/lib/admin/phases', () => ({ loadProjectPhases: async () => [] }))

import { NextRequest } from 'next/server'
import { setAdminDbForTests } from '@/lib/admin/db'
import { setPortalDriverForTests, type PortalDriver, type PortalRow } from '@/lib/portal/db'
import { loadClientContracts } from '@/lib/portal/contracts'
import { resetContractsReadyForTests } from '@/lib/admin/contracts/store'
import { remindObligations, setClientReminders } from '@/lib/admin/contracts/obligations'
import { eraseContactContracts, purgeContractDrafts } from '@/lib/admin/contracts/gdpr'
import { clientReminderEmail } from '@/lib/admin/contracts/obligations-model'
import { GET } from '@/app/api/klient/smlouvy/[id]/route'
import { pgliteAdminDriver } from './helpers/admin-pglite'

/**
 * Smlouvy v klientském prostoru a GDPR (SM07, D-SM13): klient vidí jen podepsané
 * smlouvy svých zakázek, jen své povinnosti, PDF jen přes funkci. Oddělení dvou
 * klientů, výmaz kontaktu, retence konceptů a připomínka klientovi e-mailem.
 */

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const KA = 'aaaaaaaa-0000-4000-8000-00000000c0a1'

let db: PGlite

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

async function asClient(clientId: string, text: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE portal_app')
    await db.query("SELECT set_config('app.client_id', $1, true)", [clientId])
    const res = await db.query(text, params)
    await db.exec('COMMIT')
    return res.rows as Record<string, unknown>[]
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

/** Smlouva přímo v DB; podepsaná dostane verzi s otiskem a PDF. */
async function contract(opts: {
  project: string | null
  contact?: string | null
  signed: boolean
  visible?: boolean
  email?: string
  status?: string
  updatedAt?: string
}): Promise<string> {
  const c = await db.query<{ id: string }>(
    `INSERT INTO contracts (kind, title, status, project_id, contact_id, counterparty, signed_at, client_visible, number, sent_to, updated_at)
     VALUES ('dilo', 'Smlouva o dílo', $1, $2, $3, $4, $5, $6, $7, $8, coalesce($9::timestamptz, now())) RETURNING id::text`,
    [
      opts.status ?? (opts.signed ? 'active' : 'draft'),
      opts.project,
      opts.contact ?? null,
      JSON.stringify({ name: 'Salon', email: opts.email ?? 'jana@example.cz' }),
      opts.signed ? '2026-12-01T10:00:00Z' : null,
      opts.visible ?? true,
      opts.signed ? `S2026${String(Math.floor(Math.random() * 900) + 100)}` : null,
      opts.signed ? (opts.email ?? 'jana@example.cz') : null,
      opts.updatedAt ?? null,
    ],
  )
  const id = c.rows[0].id
  const v = await db.query<{ id: string }>(
    `INSERT INTO contract_versions (contract_id, n, articles, fields, content_sha256, pdf_path)
     VALUES ($1, 1, '[{"key":"a","title":"Předmět","body":"Web."}]', '{"cena":"10000"}', $2, $3) RETURNING id::text`,
    [id, opts.signed ? 'a'.repeat(64) : null, opts.signed ? `smlouvy/${id}/podepsana.pdf` : null],
  )
  await db.query(`UPDATE contracts SET current_version_id = $2, signed_version_id = CASE WHEN signed_at IS NOT NULL THEN $2::uuid END WHERE id = $1`, [id, v.rows[0].id])
  if (opts.signed) {
    await db.query(
      `INSERT INTO contract_files (contract_id, kind, storage_path, mime, size_bytes, sha256) VALUES ($1, 'signed_pdf', $2, 'application/pdf', 14, $3)`,
      [id, `smlouvy/${id}/podepsana.pdf`, 'b'.repeat(64)],
    )
  } else {
    await db.query(
      `INSERT INTO contract_files (contract_id, kind, storage_path, mime, size_bytes, sha256) VALUES ($1, 'export', $2, 'application/pdf', 14, $3)`,
      [id, `smlouvy/${id}/koncept.pdf`, 'c'.repeat(64)],
    )
  }
  return id
}

async function obligation(contractId: string, party: 'us' | 'client', status: string, dueOn: string, title = 'Dodat texty') {
  const r = await db.query<{ id: string }>(
    `INSERT INTO contract_obligations (contract_id, party, title, due_on, status) VALUES ($1, $2, $3, $4, $5) RETURNING id::text`,
    [contractId, party, title, dueOn, status],
  )
  return r.rows[0].id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    CREATE ROLE admin_app;
    CREATE ROLE portal_app NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon;
    CREATE TABLE contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL DEFAULT '',
      company text, email text, phone text, ico text, dic text, address text, merged_into uuid);
    CREATE TABLE offer_proposals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company text, kind text, chosen_variant text,
      chosen_management boolean, management_monthly int, deposit_percent int, variants jsonb, sent_variants jsonb);
    CREATE TABLE projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL DEFAULT '', contact_id uuid,
      client_email text, client_phone text, description text, service_type text, notes text, price numeric, deadline date,
      project_url text, offer_proposal_id uuid, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE client_feedback (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
  `)
  await db.exec(read('migrations', '092_client_requests.sql'))
  await db.exec(read('migrations', '093_project_activity.sql'))
  await db.exec(read('migrations', '094_project_agent_keys.sql'))
  await db.exec(read('migrations', '095_portal_schema.sql'))
  await db.exec(read('migrations', '096_portal_requests_messages.sql'))
  // Dvakrát po sobě: migrace musí být idempotentní i s funkcemi pro prostor.
  await db.exec(read('migrations', '190_smlouvy.sql'))
  await db.exec(read('migrations', '190_smlouvy.sql'))
  await db.exec('GRANT USAGE ON SCHEMA portal TO portal_app')
  await db.exec('GRANT EXECUTE ON FUNCTION portal.current_client() TO portal_app')

  await db.query(`INSERT INTO portal.clients (id, name) VALUES ($1, 'Salon A'), ($2, 'Firma B')`, [A, B])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email) VALUES ($1, $2, 'u-a', 'a@example.cz'), ($3, $4, 'u-b', 'b@example.cz')`,
    [MA, A, MB, B],
  )
  await db.query(`INSERT INTO contacts (id, display_name, email) VALUES ($1, 'Jana', 'jana@example.cz')`, [KA])
  await db.query(`INSERT INTO projects (id, client_name, contact_id) VALUES ($1, 'Salon A', $3), ($2, 'Firma B', NULL)`, [PA, PB, KA])
  await db.query(
    `INSERT INTO portal.projects (id, client_id, name, status) VALUES ($1, $2, 'Web A', 'in_progress'), ($3, $4, 'Web B', 'in_progress')
     ON CONFLICT (id) DO UPDATE SET client_id = EXCLUDED.client_id`,
    [PA, A, PB, B],
  )

  setAdminDbForTests(pgliteAdminDriver(db, { transactional: true }))
  setPortalDriverForTests(portalDriver)
}, 60_000)

afterAll(async () => {
  setAdminDbForTests(null)
  setPortalDriverForTests(null)
  await db.close()
})

beforeEach(() => {
  resetContractsReadyForTests()
  sent.length = 0
  notified.length = 0
  removedFiles.length = 0
  mailOk.value = true
})

describe('smlouvy v klientském prostoru (SM07)', () => {
  it('klient vidí jen podepsané a viditelné smlouvy svých zakázek a jen své povinnosti', async () => {
    const signedA = await contract({ project: PA, signed: true })
    const draftA = await contract({ project: PA, signed: false })
    const hiddenA = await contract({ project: PA, signed: true, visible: false })
    const signedB = await contract({ project: PB, signed: true })
    await obligation(signedA, 'client', 'active', '2027-01-10', 'Dodat texty')
    await obligation(signedA, 'us', 'active', '2027-01-20', 'Odevzdat web')
    await obligation(signedA, 'client', 'suggested', '2027-01-05', 'Návrh od AI')
    await obligation(signedB, 'client', 'active', '2027-01-12', 'Cizí povinnost')

    const a = await loadClientContracts(A, MA, PA)
    const ids = a.contracts.map((c) => c.id)
    expect(ids).toContain(signedA)
    expect(ids).not.toContain(draftA)
    expect(ids).not.toContain(hiddenA)
    expect(ids).not.toContain(signedB)
    expect(a.contracts.find((c) => c.id === signedA)?.hasPdf).toBe(true)
    expect(a.obligations.map((o) => o.title)).toEqual(['Dodat texty'])

    const b = await loadClientContracts(B, MB)
    expect(b.contracts.map((c) => c.id)).toEqual([signedB])
    expect(b.obligations.map((o) => o.title)).toEqual(['Cizí povinnost'])
  })

  it('člen jiného klienta nic nedostane a portal_app na tabulky smluv nesáhne', async () => {
    // Člen B v kontextu klienta A: funkce odmítne, loader vrátí prázdno.
    expect(await code(asClient(A, 'SELECT * FROM portal.contracts($1)', [MB]))).toBe('P0002')
    expect(await loadClientContracts(A, MB)).toEqual({ contracts: [], obligations: [] })
    expect(await code(asClient(A, 'SELECT * FROM public.contracts'))).toBe('42501')
    expect(await code(asClient(A, 'SELECT * FROM public.contract_files'))).toBe('42501')
    expect(await code(asClient(A, 'SELECT * FROM public.contract_obligations'))).toBe('42501')
  })

  it('PDF vydá jen vlastní podepsanou smlouvu, koncept ani cizí ne', async () => {
    const own = await contract({ project: PA, signed: true })
    const draft = await contract({ project: PA, signed: false })
    const foreign = await contract({ project: PB, signed: true })

    const rows = await asClient(A, 'SELECT * FROM portal.contract_pdf($1, $2)', [own, MA])
    expect(rows[0]?.storage_path).toBe(`smlouvy/${own}/podepsana.pdf`)
    expect(await code(asClient(A, 'SELECT * FROM portal.contract_pdf($1, $2)', [draft, MA]))).toBe('P0002')
    expect(await code(asClient(A, 'SELECT * FROM portal.contract_pdf($1, $2)', [foreign, MA]))).toBe('P0002')
    expect(await code(asClient(B, 'SELECT * FROM portal.contract_pdf($1, $2)', [own, MB]))).toBe('P0002')

    const get = (id: string) => GET(new NextRequest(`http://localhost/api/klient/smlouvy/${id}`), { params: Promise.resolve({ id }) })
    portalCtx.value = null
    expect((await get(own)).status).toBe(401)
    portalCtx.value = { clientId: A, memberId: MA }
    const ok = await get(own)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('Content-Type')).toBe('application/pdf')
    expect((await get(foreign)).status).toBe(404)
    expect((await get(draft)).status).toBe(404)
    expect((await get('nesmysl')).status).toBe(404)
  })
})

describe('připomínka klientovi e-mailem (SM07)', () => {
  it('jde jen se zapnutým přepínačem, jen klientovi a jednou za den', async () => {
    const id = await contract({ project: PA, signed: true, email: 'pripominka@example.cz' })
    await obligation(id, 'client', 'active', '2027-01-08', 'Poslat fotky')
    await obligation(id, 'us', 'active', '2027-01-08', 'Moje práce')
    const now = new Date('2027-01-01T08:00:00Z') // 7 dní předem

    await remindObligations(now)
    expect(sent.filter((m) => m.to === 'pripominka@example.cz')).toHaveLength(0)

    const on = await setClientReminders(id, true)
    expect(on).toEqual({ ok: true, previous: false })
    await remindObligations(now)
    const mine = sent.filter((m) => m.to === 'pripominka@example.cz')
    expect(mine).toHaveLength(1)
    expect(mine[0].subject).toContain('Poslat fotky')
    expect(mine[0].text).toContain('8. 1. 2027')

    await remindObligations(now)
    expect(sent.filter((m) => m.to === 'pripominka@example.cz')).toHaveLength(1)
    await setClientReminders(id, false)
  })

  it('když e-mail neodejde, zkusí to znovu a dá vědět do zvonku', async () => {
    const id = await contract({ project: PA, signed: true, email: 'chyba@example.cz' })
    await obligation(id, 'client', 'active', '2027-02-08', 'Podepsat předávací protokol')
    await setClientReminders(id, true)
    mailOk.value = false
    await remindObligations(new Date('2027-02-01T08:00:00Z'))
    expect(notified.some((n) => n.title.startsWith('Připomínka klientovi neodešla'))).toBe(true)
    const r = await db.query<{ client_reminded_for: string | null }>(
      `SELECT client_reminded_for FROM contract_obligations WHERE contract_id = $1`,
      [id],
    )
    expect(r.rows[0].client_reminded_for).toBeNull()
    await setClientReminders(id, false)
  })

  it('text připomínky mluví s klientem a nevymýšlí', () => {
    const m = clientReminderEmail({
      title: 'Dodat texty',
      detail: null,
      dueOn: '2027-01-10',
      today: '2027-01-09',
      contractName: 'S2026001',
      senderName: 'Kryštof Sobotka',
      clientSpace: true,
    })
    expect(m.subject).toBe('Připomínka ze smlouvy: Dodat texty')
    expect(m.text).toContain('do 10. 1. 2027 (zítra)')
    expect(m.text).toContain('klientském prostoru')
    expect(m.text).not.toContain('[DOPLNIT]')
  })
})

describe('GDPR smluv (SM07)', () => {
  it('výmaz a úklid smí spustit jen admin_app, ne veřejné role', async () => {
    const can = async (role: string, fn: string) =>
      (await db.query<{ ok: boolean }>(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [role, fn])).rows[0].ok
    for (const fn of ['admin_erase_contracts_for_contact(uuid)', 'purge_contract_drafts()']) {
      expect(await can('admin_app', fn)).toBe(true)
      expect(await can('portal_app', fn)).toBe(false)
      expect(await can('anon', fn)).toBe(false)
    }
  })

  it('výmaz kontaktu smaže koncepty a chat, podepsané smlouvy nechá', async () => {
    const K = 'aaaaaaaa-0000-4000-8000-00000000c0b2'
    await db.query(`INSERT INTO contacts (id, display_name, email) VALUES ($1, 'Petr', 'petr@example.cz')`, [K])
    const draft = await contract({ project: null, contact: K, signed: false, email: 'petr@example.cz' })
    const signed = await contract({ project: null, contact: K, signed: true, email: 'petr@example.cz' })
    const byEmail = await contract({ project: null, contact: null, signed: false, email: 'PETR@example.cz' })
    await db.query(`INSERT INTO contract_chat (contract_id, role, text) VALUES ($1, 'user', 'Přidej pokutu')`, [signed])

    const res = await eraseContactContracts(K)
    expect(res).toEqual({ drafts: 2, kept: 1 })
    const left = await db.query<{ id: string }>(`SELECT id::text FROM contracts WHERE id = ANY($1::uuid[])`, [[draft, signed, byEmail]])
    expect(left.rows.map((r) => r.id)).toEqual([signed])
    expect((await db.query(`SELECT 1 FROM contract_chat WHERE contract_id = $1`, [signed])).rows).toHaveLength(0)
    expect(removedFiles).toEqual(expect.arrayContaining([`smlouvy/${draft}/koncept.pdf`, `smlouvy/${byEmail}/koncept.pdf`]))
    expect(removedFiles.some((p) => p.includes(signed))).toBe(false)
  })

  it('retence smaže koncept starší 3 let, nový koncept a podepsanou smlouvu nechá', async () => {
    const old = await contract({ project: null, signed: false, updatedAt: '2022-01-01T00:00:00Z' })
    const fresh = await contract({ project: null, signed: false })
    const oldSigned = await contract({ project: null, signed: true, status: 'ended', updatedAt: '2020-01-01T00:00:00Z' })
    const n = await purgeContractDrafts()
    expect(n).toBeGreaterThanOrEqual(1)
    const left = await db.query<{ id: string }>(`SELECT id::text FROM contracts WHERE id = ANY($1::uuid[]) ORDER BY id`, [[old, fresh, oldSigned]])
    expect(left.rows.map((r) => r.id).sort()).toEqual([fresh, oldSigned].sort())
    expect(removedFiles).toContain(`smlouvy/${old}/koncept.pdf`)
  })
})
