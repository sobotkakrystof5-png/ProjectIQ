import fs from 'fs'
import path from 'path'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { preparePortalStudio } from '@/lib/__tests__/helpers/portal-studio'
import { preparePortalMoneyTables } from '@/lib/__tests__/helpers/portal-money-tables'
import { prepareConsultationTables } from '@/lib/__tests__/helpers/consultation-tables'
import { setAdminDbForTests } from '@/lib/admin/db'
import { pgliteAdminDriver } from '@/lib/__tests__/helpers/admin-pglite'
import { setPortalDriverForTests, type PortalDriver, type PortalRow } from '@/lib/portal/db'

let db: PGlite
let adminSession: { email: string } | null = { email: 'admin@example.cz' }
let portalCtx: { clientId: string; memberId: string; clientName: string } | null = null
const notifications: { type: string; title: string; link?: string }[] = []

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => unknown) => fn() }))
vi.mock('@/lib/notifications', () => ({
  createNotification: async (n: { type: string; title: string; link?: string }) => void notifications.push(n),
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, getAdminSession: async () => adminSession }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: async () => false, recordApiRequest: async () => undefined }))
vi.mock('@/lib/portal/context', () => ({ getPortalContext: async () => portalCtx }))
vi.mock('@/lib/invoice-pdf/handover', () => ({ renderHandoverPdf: vi.fn(async () => Buffer.from('%PDF-1.4 predani')) }))
vi.mock('@/lib/chat/storage', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/chat/storage')>()
  return {
    ...real,
    chatStorageConfigured: () => true,
    putObject: vi.fn(async () => undefined),
    deleteStoredFiles: vi.fn(async () => undefined),
    downloadFile: vi.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])),
  }
})

import { putObject } from '@/lib/chat/storage'
import { POST as clientUploadPost } from '@/app/api/klient/podklady/route'
import { GET as clientDocGet } from '@/app/api/klient/dokumenty/[id]/route'
import { GET as clientHandoverGet } from '@/app/api/klient/predani/[projectId]/route'
import { POST as adminUploadPost } from '@/app/api/projects/[id]/documents/route'
import { GET as adminDocGet } from '@/app/api/projects/[id]/documents/[docId]/route'
import { deleteDocumentAction, setDocumentVisibleAction } from '@/app/project-documents-actions'
import { commentOnImage } from '@/app/klient/proces/actions'
import { GET as clientPhotoGet } from '@/app/api/klient/foto/route'
import { DELETE as adminPhotoDelete, POST as adminPhotoPost } from '@/app/api/profil/foto/route'
import { captureLiveVersion } from '@/lib/admin/project-media'
import { loadStudio } from '@/lib/portal/studio'
import { deleteUpload } from '@/app/klient/projekt/[id]/actions'
import { addAdminDocument, loadAdminDocuments, loadProjectPins } from '@/lib/admin/project-documents'
import { loadClientDocuments, loadClientPins, loadProjectExtras } from '@/lib/portal/documents'
import {
  cleanTitle,
  downloadName,
  formatSize,
  pinCrop,
  pinFromClick,
  pinPreviews,
  splitDocuments,
  type DocumentItem,
} from '@/lib/project-documents/model'

// KP24 (R-162, N2, N5, N8): dokumenty, podklady od klienta a komentáře do
// obrázku. Migrace 155 třikrát po sobě nad PGlite, klient čte jako role
// portal_app, skutečné route handlery a server akce.

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MA2 = 'aaaaaaaa-0000-4000-8000-000000000a02'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'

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

const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

const PDF = new Uint8Array(Buffer.from('%PDF-1.4\n%podklad\n'))
const TEXT = new Uint8Array(Buffer.from('jen obyčejný text\nna dva řádky'))
/** Nic, co bychom přijali: binární data (NUL, neplatné UTF-8). */
const BINARY = new Uint8Array([0x00, 0x01, 0x02, 0xff, 0xfe, 0x7f])
/** Kostra DOCX: ZIP hlavička a názvy částí, jak je ZIP ukládá nekomprimovaně. */
const zipWith = (...names: string[]): Uint8Array<ArrayBuffer> =>
  new Uint8Array(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), ...names.map((n) => Buffer.from(n, 'latin1'))]))
const DOCX = zipWith('[Content_Types].xml', '_rels/.rels', 'word/document.xml')
const DOCM = zipWith('[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin')
const ZIP = zipWith('foto.jpg', 'readme.txt')
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

async function addDoc(over: Partial<{ project: string; kind: string; visible: boolean; member: string | null; by: string; created: string }> = {}) {
  const id = crypto.randomUUID()
  const project = over.project ?? PA
  const kind = over.kind ?? 'smlouva'
  await db.query(
    `INSERT INTO project_documents (id, project_id, kind, title, storage_path, mime, size_bytes, visible, uploaded_by, member_id, created_at)
     VALUES ($1, $2, $3, $4, $5, 'application/pdf', 1000, $6, $7, $8, COALESCE($9::timestamptz, now()))`,
    [id, project, kind, `Soubor ${kind}`, `projekty/${project}/x/${id}.pdf`, over.visible ?? true,
     over.by ?? (kind === 'podklad' ? 'client' : 'admin'), over.member ?? null, over.created ?? null],
  )
  return id
}

async function addMedia(project: string, kind: string): Promise<string> {
  const id = crypto.randomUUID()
  await db.query(
    `INSERT INTO project_media (id, project_id, kind, storage_path, mime, size_bytes, width, height)
     VALUES ($1, $2, $3, $4, 'image/webp', 1000, 1600, 1000)`,
    [id, project, kind, `projekty/${project}/${id}.webp`],
  )
  return id
}

function uploadReq(form: FormData, origin = 'http://localhost') {
  return new NextRequest('http://localhost/api/klient/podklady', { method: 'POST', body: form, headers: { origin } })
}
const pdfFile = (name = 'Texty na web.pdf') => new File([PDF], name, { type: 'application/pdf' })

beforeAll(async () => {
  process.env.PORTAL_INVITE_PEPPER = 'p'.repeat(40)
  db = new PGlite()
  await db.exec(`
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL,
      merged_into uuid REFERENCES contacts(id) ON DELETE SET NULL
    );
    CREATE TABLE projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_name text NOT NULL, client_email text,
      description text, focus text, status text NOT NULL DEFAULT 'new', progress integer NOT NULL DEFAULT 0,
      deadline date, project_url text, price numeric, notes text, public_token uuid DEFAULT gen_random_uuid(),
      survey_token uuid DEFAULT gen_random_uuid(), project_type text NOT NULL DEFAULT 'client',
      lead_pending boolean NOT NULL DEFAULT false, handover jsonb, handover_issued_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE project_surveys (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
      nps smallint, completed_at timestamptz
    );
    CREATE TABLE offer_proposals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
      status text NOT NULL DEFAULT 'draft', public_token uuid NOT NULL DEFAULT gen_random_uuid(), sent_at timestamptz
    );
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
  await preparePortalStudio(db) // 149–155 poprvé
  // Migrace 155 podruhé a potřetí: opakovaný běh nic nerozbije.
  await db.exec(read('migrations', '155_dokumenty_a_podklady.sql'))
  await db.exec(read('migrations', '155_dokumenty_a_podklady.sql'))
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }
  await db.query(
    `INSERT INTO projects (id, client_name, description, status) VALUES
      ($1, 'Kavárna A', 'Web pro kavárnu', 'in_progress'), ($2, 'Firma B', 'Web B', 'in_progress')`,
    [PA, PB],
  )
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')", [A, B])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [B, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES
      ($1, $2, 'sb-a', 'jana@example.cz', 'Jana', 'owner'), ($3, $2, 'sb-a2', 'petr@example.cz', 'Petr', 'member'),
      ($4, $5, 'sb-b', 'eva@example.cz', 'Eva', 'owner')`,
    [MA, A, MA2, MB, B],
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
  adminSession = { email: 'admin@example.cz' }
  portalCtx = null
  notifications.length = 0
  vi.mocked(putObject).mockClear()
  await db.exec(`
    DELETE FROM project_documents; DELETE FROM storage_deletions; DELETE FROM project_media;
    DELETE FROM portal.work_items; DELETE FROM offer_proposals;
    UPDATE admin_settings SET client_contact = NULL, client_photo_path = NULL, client_photo_mime = NULL, client_photo_at = NULL;
    UPDATE projects SET handover = NULL, handover_issued_at = NULL, status = 'in_progress', updated_at = now();
  `)
})

/* ─── Čisté funkce ────────────────────────────────────────────────────────── */

describe('KP24 — čisté funkce', () => {
  it('výřez kolem špendlíku drží bod uvnitř i u okraje', () => {
    const mid = pinCrop(0.5, 0.5, 2)
    expect(mid.dotLeft).toBeCloseTo(50)
    expect(mid.dotTop).toBeCloseTo(50)
    expect(mid.position).toBe('50.00% 50.00%')
    const corner = pinCrop(0, 1, 2)
    expect(corner.position).toBe('0.00% 100.00%')
    expect(corner.dotLeft).toBeCloseTo(0)
    expect(corner.dotTop).toBeCloseTo(100)
    expect(pinCrop(0.9, 0.1, 1).position).toBe('0.00% 0.00%')
  })

  it('bod kliknutí je podíl šířky a výšky, sevřený do 0–1', () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 }
    expect(pinFromClick(300, 150, rect)).toEqual({ x: 0.5, y: 0.5 })
    expect(pinFromClick(50, 999, rect)).toEqual({ x: 0, y: 1 })
    expect(pinFromClick(1, 1, { ...rect, width: 0 })).toBeNull()
  })

  it('název souboru bez cesty, přípony a nebezpečných znaků', () => {
    expect(cleanTitle('C:\\fotky\\Logo "nové" <b>.png')).toBe('Logo nové b')
    expect(cleanTitle('.pdf')).toBe('soubor')
    expect(downloadName('Smlouva o dílo', 'application/pdf')).toBe('Smlouva o dílo.pdf')
    expect(formatSize(900)).toBe('900 B')
    expect(formatSize(20_000)).toBe('20 kB')
    expect(formatSize(1_500_000)).toMatch(/^1,4 MB$/)
  })

  it('smlouvy první, podklady zvlášť od nejnovějšího', () => {
    const d = (kind: DocumentItem['kind'], createdAt: string): DocumentItem => ({
      id: crypto.randomUUID(), projectId: PA, kind, title: kind, mime: 'application/pdf', sizeBytes: 1, note: null,
      uploadedBy: kind === 'podklad' ? 'client' : 'admin', memberName: null, memberId: null, createdAt,
    })
    const split = splitDocuments([d('dokument', '2026-11-30'), d('smlouva', '2026-11-01'), d('podklad', '2026-11-02'), d('podklad', '2026-11-05')])
    expect(split.documents.map((x) => x.kind)).toEqual(['smlouva', 'dokument'])
    expect(split.uploads.map((x) => x.createdAt)).toEqual(['2026-11-05', '2026-11-02'])
  })

  it('náhled špendlíku jen u obrázku, který klient vidí', () => {
    const out = pinPreviews(
      [{ workItemId: 'w1', mediaId: 'm1', x: 0.2, y: 0.3 }, { workItemId: 'w2', mediaId: 'skryty', x: 0, y: 0 }],
      [{ id: 'm1', width: 1600, height: 1000 }],
      (id) => `/obrazek/${id}`,
    )
    expect(Object.keys(out)).toEqual(['w1'])
    expect(out.w1).toMatchObject({ src: '/obrazek/m1', ratio: '1600 / 1000', x: 0.2 })
  })
})

/* ─── Dokumenty od Kryštofa ───────────────────────────────────────────────── */

describe('KP24 — dokumenty od Kryštofa', () => {
  it('nahraný dokument vidí jen klient zakázky, skrytý zmizí', async () => {
    const res = await addAdminDocument({ projectId: PA, kind: 'smlouva', title: '', filename: 'Smlouva o dílo.pdf', bytes: PDF }, { upload: async () => undefined, storageReady: true })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const [row] = (await db.query<{ storage_path: string; title: string }>('SELECT storage_path, title FROM project_documents WHERE id = $1', [res.id])).rows
    expect(row.storage_path).toBe(`projekty/${PA}/dokumenty/${res.id}.pdf`)
    expect(row.title).toBe('Smlouva o dílo')

    expect((await loadClientDocuments(A, PA)).map((d) => d.id)).toEqual([res.id])
    expect(await loadClientDocuments(B, PA)).toEqual([])
    // Projekce cestu k souboru nemá a portal_app nečte public.
    expect(await code(asClient(A, 'SELECT storage_path FROM portal.documents'))).toBe('42703')
    expect(await code(asClient(A, 'SELECT * FROM public.project_documents'))).toBe('42501')

    expect((await setDocumentVisibleAction(res.id, false)).success).toBe(true)
    expect(await loadClientDocuments(A, PA)).toEqual([])
    expect(await code(asClient(A, 'SELECT * FROM portal.document_file($1, $2)', [res.id, MA]))).toBe('P0002')
    expect((await loadAdminDocuments(PA))?.items[0]).toMatchObject({ id: res.id, visible: false })
  })

  it('Word a prostý text projdou, binární soubor, Word s makry a jiný ZIP ne', async () => {
    const add = (bytes: Uint8Array) => addAdminDocument({ projectId: PA, kind: 'dokument', title: 'x', filename: 'x.bin', bytes }, { storageReady: true })
    expect(await add(BINARY)).toMatchObject({ ok: false })
    expect(await add(DOCM)).toMatchObject({ ok: false })
    expect(await add(ZIP)).toMatchObject({ ok: false })
    expect(await add(DOCX)).toMatchObject({ ok: true })
    expect(await add(TEXT)).toMatchObject({ ok: true })
    const rows = (await db.query<{ mime: string; storage_path: string }>('SELECT mime, storage_path FROM project_documents ORDER BY storage_path')).rows
    expect(rows.map((r) => [r.mime, r.storage_path.split('.').pop()]).sort()).toEqual([[DOCX_MIME, 'docx'], ['text/plain', 'txt']])
    expect(downloadName('Texty na web', DOCX_MIME)).toBe('Texty na web.docx')
  })

  it('admin routy: přihlášení, Origin a správná zakázka', async () => {
    const form = new FormData()
    form.set('kind', 'smlouva')
    form.set('file', pdfFile('Smlouva.pdf'))
    const post = (origin: string) =>
      adminUploadPost(new NextRequest(`http://localhost/api/projects/${PA}/documents`, { method: 'POST', body: form, headers: { origin } }), { params: Promise.resolve({ id: PA }) })
    expect((await post('https://zly.example')).status).toBe(403)
    expect((await post('http://localhost')).status).toBe(200)
    const [{ id }] = (await db.query<{ id: string }>('SELECT id::text FROM project_documents')).rows
    const get = (pid: string) => adminDocGet(new NextRequest(`http://localhost/x`), { params: Promise.resolve({ id: pid, docId: id }) })
    expect((await get(PA)).status).toBe(200)
    expect((await get(PB)).status).toBe(404)
    adminSession = null
    expect((await get(PA)).status).toBe(401)
  })

  it('smazání zařadí soubor do úklidu', async () => {
    const id = await addDoc()
    expect((await deleteDocumentAction(id)).success).toBe(true)
    expect((await db.query('SELECT 1 FROM storage_deletions WHERE path LIKE $1', [`%${id}.pdf`])).rows).toHaveLength(1)
  })
})

/* ─── Podklady od klienta ─────────────────────────────────────────────────── */

describe('KP24 — podklady od klienta', () => {
  it('klient nahraje PDF z telefonu, Kryštof dostane zvonek', async () => {
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    const form = new FormData()
    form.set('projectId', PA)
    form.set('note', 'Logo do hlavičky')
    form.append('files', pdfFile())
    const res = await clientUploadPost(uploadReq(form))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, count: 1 })
    const [row] = (await db.query<{ id: string; storage_path: string; kind: string; member_id: string; note: string }>(
      'SELECT id::text, storage_path, kind, member_id::text, note FROM project_documents',
    )).rows
    expect(row).toMatchObject({ kind: 'podklad', member_id: MA, note: 'Logo do hlavičky' })
    expect(row.storage_path).toBe(`projekty/${PA}/podklady/${row.id}.pdf`)
    expect(vi.mocked(putObject)).toHaveBeenCalledWith(row.storage_path, 'application/pdf', expect.any(Uint8Array))
    expect(notifications[0]).toMatchObject({ type: 'client_upload' })
    expect(notifications[0].title).toContain('Klient A')
    // Podklad nejde skrýt před klientem (vidí ho vždy).
    await setDocumentVisibleAction(row.id, false)
    expect((await loadClientDocuments(A, PA))[0]).toMatchObject({ id: row.id, kind: 'podklad', memberName: 'Jana' })
  })

  it('cizí zakázka, cizí Origin a nepovolený typ se odmítnou dřív, než se cokoli nahraje', async () => {
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    const make = (project: string, file: File) => {
      const f = new FormData()
      f.set('projectId', project)
      f.append('files', file)
      return f
    }
    expect((await clientUploadPost(uploadReq(make(PB, pdfFile())))).status).toBe(404)
    expect((await clientUploadPost(uploadReq(make(PA, pdfFile()), 'https://zly.example'))).status).toBe(403)
    expect((await clientUploadPost(uploadReq(make(PA, new File([BINARY], 'texty.pdf', { type: 'application/pdf' }))))).status).toBe(400)
    expect((await clientUploadPost(uploadReq(make(PA, new File([DOCM], 'texty.docx', { type: DOCX_MIME }))))).status).toBe(400)
    expect(vi.mocked(putObject)).not.toHaveBeenCalled()
    portalCtx = null
    expect((await clientUploadPost(uploadReq(make(PA, pdfFile())))).status).toBe(401)
  })

  it('klient nahraje texty ve Wordu i jako prostý text', async () => {
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    const form = new FormData()
    form.set('projectId', PA)
    form.append('files', new File([DOCX], 'Texty na web.docx', { type: DOCX_MIME }))
    form.append('files', new File([TEXT], 'poznamky.txt', { type: 'text/plain' }))
    const res = await clientUploadPost(uploadReq(form))
    expect(res.status).toBe(200)
    const rows = (await db.query<{ id: string; mime: string; storage_path: string }>('SELECT id::text, mime, storage_path FROM project_documents ORDER BY mime')).rows
    expect(rows.map((r) => r.mime)).toEqual([DOCX_MIME, 'text/plain'])
    expect(rows[0].storage_path).toBe(`projekty/${PA}/podklady/${rows[0].id}.docx`)
    expect(rows[1].storage_path).toBe(`projekty/${PA}/podklady/${rows[1].id}.txt`)
    // Stažení Wordu je vždy jako příloha, ne zobrazení v prohlížeči.
    const get = await clientDocGet(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id: rows[0].id }) })
    expect(get.status).toBe(200)
    expect(get.headers.get('content-disposition')).toMatch(/^attachment/)
    expect(get.headers.get('content-type')).toBe(DOCX_MIME)
  })

  it('databáze složí cestu sama a pustí jen člena vlastní zakázky', async () => {
    const id = crypto.randomUUID()
    const add = (client: string, member: string, project: string, mime = 'application/pdf') =>
      asClient(client, 'SELECT portal.add_upload($1, $2, $3, $4, 100, $5, NULL) AS p', [project, member, id, mime, 'Fotky'])
    expect(await code(add(A, MB, PA))).toBe('P0002')
    expect(await code(add(B, MB, PA))).toBe('P0002')
    expect(await code(add(A, MA, PA, 'text/html'))).toBe('P0001')
    const [r] = await add(A, MA, PA, 'image/jpeg')
    expect(r.p).toBe(`projekty/${PA}/podklady/${id}.jpg`)
  })

  it('smazat jde jen vlastní podklad; výmaz člena vezme jeho podklady s sebou', async () => {
    const mine = await addDoc({ kind: 'podklad', member: MA })
    const petr = await addDoc({ kind: 'podklad', member: MA2 })
    const contract = await addDoc({ kind: 'smlouva' })
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    expect((await deleteUpload(petr)).success).toBe(false)
    expect((await deleteUpload(contract)).success).toBe(false)
    expect((await deleteUpload(mine)).success).toBe(true)
    expect((await db.query('SELECT 1 FROM storage_deletions')).rows).toHaveLength(1)

    await db.query('DELETE FROM portal.members WHERE id = $1', [MA2])
    expect((await db.query('SELECT id FROM project_documents WHERE id = $1', [petr])).rows).toHaveLength(0)
    expect((await db.query('SELECT id FROM project_documents WHERE id = $1', [contract])).rows).toHaveLength(1)
    await db.query(
      "INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES ($1, $2, 'sb-a2', 'petr@example.cz', 'Petr', 'member')",
      [MA2, A],
    )
  })

  it('klient stáhne svůj soubor, cizí ani při znalosti id ne', async () => {
    const own = await addDoc({ project: PA })
    const foreign = await addDoc({ project: PB })
    const get = (id: string) => clientDocGet(new NextRequest(`http://localhost/api/klient/dokumenty/${id}`), { params: Promise.resolve({ id }) })
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    const ok = await get(own)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff')
    expect(ok.headers.get('content-disposition')).toContain('attachment')
    expect((await get(foreign)).status).toBe(404)
    portalCtx = null
    expect((await get(own)).status).toBe(401)
  })

  it('retence maže jen podklady starých dokončených zakázek, smlouva zůstává', async () => {
    const old = '2020-01-01T00:00:00Z'
    const upload = await addDoc({ kind: 'podklad', member: MA, created: old })
    const contract = await addDoc({ kind: 'smlouva', created: old })
    const fresh = await addDoc({ project: PB, kind: 'podklad', member: MB, created: old })
    await db.query("UPDATE projects SET status = 'done', updated_at = $2 WHERE id = $1", [PA, old])
    const [r] = (await db.query<{ n: number }>('SELECT public.purge_documents_retention(3) AS n')).rows
    expect(r.n).toBe(1)
    const left = (await db.query<{ id: string }>('SELECT id::text FROM project_documents')).rows.map((x) => x.id)
    expect(left).toEqual(expect.arrayContaining([contract, fresh]))
    expect(left).not.toContain(upload)
  })

  it('export člena vypíše jeho podklady', async () => {
    await addDoc({ kind: 'podklad', member: MA })
    const [r] = (await db.query<{ e: { podklady: unknown[] } }>('SELECT public.portal_export_member_documents($1) AS e', [MA])).rows
    expect(r.e.podklady).toHaveLength(1)
    const [r2] = (await db.query<{ e: { podklady: unknown[] } }>('SELECT public.portal_export_member_documents($1) AS e', [MB])).rows
    expect(r2.e.podklady).toHaveLength(0)
  })
})

/* ─── Komentář do obrázku ─────────────────────────────────────────────────── */

describe('KP24 — komentář do obrázku', () => {
  it('klik do návrhu založí položku Procesu se špendlíkem, Kryštof ji vidí', async () => {
    const media = await addMedia(PA, 'navrh')
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    const res = await commentOnImage({ mediaId: media, x: 0.25, y: 0.75, body: 'Tohle logo menší' })
    expect(res).toEqual({ success: true })
    const [item] = (await db.query<{ id: string; status: string; proposed_by: string; body: string }>(
      'SELECT id::text, status, proposed_by, body FROM portal.work_items',
    )).rows
    expect(item).toMatchObject({ status: 'pending', proposed_by: 'client', body: 'Tohle logo menší' })
    expect(notifications[0]).toMatchObject({ type: 'work_item' })

    expect(await loadProjectPins(PA)).toEqual([
      { workItemId: item.id, mediaId: media, x: 0.25, y: 0.75, body: 'Tohle logo menší', status: 'pending' },
    ])
    expect(await loadClientPins(A, PA)).toEqual([{ workItemId: item.id, mediaId: media, x: 0.25, y: 0.75 }])
    expect(await loadClientPins(B)).toEqual([])
  })

  it('cizí obrázek, cizí člen a bod mimo obrázek se odmítnou; „Před" i snímek živé verze jde komentovat', async () => {
    const foreign = await addMedia(PB, 'navrh')
    const before = await addMedia(PA, 'pred')
    const own = await addMedia(PA, 'hotove')
    const pin = (client: string, member: string, media: string, x = 0.5) =>
      asClient(client, 'SELECT portal.request_pin_work_item($1, $2, $3::real, 0.5::real, $4)', [media, member, x, 'Jiná barva'])
    expect(await code(pin(A, MA, foreign))).toBe('P0002')
    expect(await code(pin(A, MA, before))).toBe('ok')
    expect(await code(pin(A, MA, await addMedia(PA, 'snimek_tel')))).toBe('ok')
    expect(await code(pin(A, MB, own))).toBe('P0002')
    expect(await code(pin(A, MA, own, 1.5))).toBe('P0001')
    expect(await code(pin(A, MA, own))).toBe('ok')
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    expect((await commentOnImage({ mediaId: own, x: 2, y: 0, body: 'x' })).success).toBe(false)
  })
})

describe('KP24 — okomentovaný snímek živé verze', () => {
  const shot = (kind: 'snimek_pc' | 'snimek_tel') => ({ kind, bytes: Buffer.from('RIFF0000WEBPVP8 '), mime: 'image/webp' as const, width: 10, height: 10 })
  const capture = () =>
    captureLiveVersion(PA, { storageReady: true, take: async () => [shot('snimek_pc'), shot('snimek_tel')], upload: async () => undefined, remove: async () => undefined })

  it('obnova snímku nesmaže snímek, do kterého klient napsal komentář', async () => {
    await db.query("UPDATE projects SET project_url = 'https://kavarna.example', snapshot_requested_at = NULL WHERE id = $1", [PA])
    expect(await capture()).toMatchObject({ ok: true })
    const first = (await db.query<{ id: string; kind: string }>("SELECT id::text, kind FROM project_media WHERE project_id = $1", [PA])).rows
    const pc = first.find((r) => r.kind === 'snimek_pc')!.id
    const tel = first.find((r) => r.kind === 'snimek_tel')!.id

    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    expect(await commentOnImage({ mediaId: pc, x: 0.1, y: 0.2, body: 'Menší nadpis' })).toEqual({ success: true })

    await db.query('UPDATE projects SET snapshot_requested_at = NULL WHERE id = $1', [PA])
    expect(await capture()).toMatchObject({ ok: true })
    const ids = (await db.query<{ id: string }>('SELECT id::text FROM project_media WHERE project_id = $1', [PA])).rows.map((r) => r.id)
    expect(ids).toContain(pc) // okomentovaný zůstal
    expect(ids).not.toContain(tel) // neokomentovaný se nahradil
    expect(ids).toHaveLength(3)
    // Špendlík pořád ukazuje na obrázek, který klient vidí.
    const [pinned] = await asClient<{ media_id: string }>(A, 'SELECT p.media_id::text FROM portal.work_item_pins p JOIN portal.media m ON m.id = p.media_id')
    expect(pinned.media_id).toBe(pc)
    await db.query('UPDATE projects SET project_url = NULL WHERE id = $1', [PA])
  })
})

/* ─── Fotka v kartě Kryštofa ──────────────────────────────────────────────── */

describe('KP24 — fotka v kartě Kryštofa', () => {
  const photoForm = (bytes: Uint8Array<ArrayBuffer>) => {
    const form = new FormData()
    form.set('file', new File([bytes], 'ja.png', { type: 'image/png' }))
    return form
  }
  const post = (form: FormData, origin = 'http://localhost') =>
    adminPhotoPost(new NextRequest('http://localhost/api/profil/foto', { method: 'POST', body: form, headers: { origin } }))

  it('admin nahraje fotku, klient ji dostane jen přihlášený, výměna uklidí starou', async () => {
    await db.query('INSERT INTO admin_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING')
    await db.query(`UPDATE admin_settings SET client_contact = '{"name":"Kryštof","phone":"+420777123456"}'::jsonb`)

    expect((await post(photoForm(PNG), 'https://zly.example')).status).toBe(403)
    expect((await post(photoForm(PDF))).status).toBe(400)
    adminSession = null
    expect((await post(photoForm(PNG))).status).toBe(401)
    adminSession = { email: 'admin@example.cz' }
    expect((await post(photoForm(PNG))).status).toBe(200)
    const [{ client_photo_path: first }] = (await db.query<{ client_photo_path: string }>('SELECT client_photo_path FROM admin_settings')).rows
    expect(first).toMatch(/^studio\/foto-[0-9a-f-]+\.png$/)

    // Klient: čas fotky v kartě, cesta jen přes funkci.
    expect((await loadStudio(A))?.photoAt).toBeTruthy()
    expect(await asClient(A, 'SELECT storage_path FROM portal.studio_photo()')).toEqual([{ storage_path: first }])
    await db.exec('BEGIN')
    await db.exec('SET LOCAL ROLE portal_app')
    expect((await db.query('SELECT * FROM portal.studio_photo()')).rows).toEqual([])
    await db.exec('ROLLBACK')
    portalCtx = null
    expect((await clientPhotoGet()).status).toBe(401)
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    const got = await clientPhotoGet()
    expect(got.status).toBe(200)
    expect(got.headers.get('x-content-type-options')).toBe('nosniff')

    // Výměna fotky zařadí starou do úklidu, odebrání taky.
    expect((await post(photoForm(PNG))).status).toBe(200)
    expect((await db.query('SELECT 1 FROM storage_deletions WHERE path = $1', [first])).rows).toHaveLength(1)
    const del = await adminPhotoDelete(new NextRequest('http://localhost/api/profil/foto', { method: 'DELETE', headers: { origin: 'http://localhost' } }))
    expect(del.status).toBe(200)
    expect((await db.query("SELECT count(*)::int AS n FROM storage_deletions WHERE path LIKE 'studio/%'")).rows[0]).toEqual({ n: 2 })
    expect((await loadStudio(A))?.photoAt).toBeUndefined()
    expect((await clientPhotoGet()).status).toBe(404)
  })
})

/* ─── Nabídka a předávací dokument ────────────────────────────────────────── */

describe('KP24 — nabídka a předávací dokument', () => {
  const handover = { summary: 'Web je venku.', items: [{ label: 'Web', note: '' }], access: [{ label: 'Hosting', where: 'vercel.com' }], maintenance: { included: [], excluded: [] }, note: '' }

  it('klient vidí jen odeslanou nabídku a jen vystavený předávací dokument', async () => {
    await db.query("INSERT INTO offer_proposals (project_id, status) VALUES ($1, 'draft')", [PA])
    expect(await loadProjectExtras(A, MA, PA)).toEqual({ offerToken: null, offerSentAt: null, handoverIssuedAt: null })
    const [{ public_token }] = (await db.query<{ public_token: string }>(
      "INSERT INTO offer_proposals (project_id, status, sent_at) VALUES ($1, 'sent', now()) RETURNING public_token::text",
      [PA],
    )).rows
    await db.query('UPDATE projects SET handover = $2 WHERE id = $1', [PA, JSON.stringify(handover)])
    const before = await loadProjectExtras(A, MA, PA)
    expect(before?.offerToken).toBe(public_token)
    expect(before?.handoverIssuedAt).toBeNull()
    expect(await loadProjectExtras(B, MB, PA)).toBeNull()

    const get = () => clientHandoverGet(new NextRequest(`http://localhost/api/klient/predani/${PA}`), { params: Promise.resolve({ projectId: PA }) })
    portalCtx = { clientId: A, memberId: MA, clientName: 'Klient A' }
    expect((await get()).status).toBe(404)
    await db.query('UPDATE projects SET handover_issued_at = now() WHERE id = $1', [PA])
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    portalCtx = { clientId: B, memberId: MB, clientName: 'Klient B' }
    expect((await get()).status).toBe(404)
  })
})
