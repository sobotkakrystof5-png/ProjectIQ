import fs from 'fs'
import http from 'node:http'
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
let portalCtx: { clientId: string; memberId: string } | null = null

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({
  sql: async (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.reduce((acc, part, i) => acc + part + (i < params.length ? `$${i + 1}` : ''), '')
    return (await db.query(text, params as unknown[])).rows
  },
}))
vi.mock('@/lib/auth', () => ({ requireAuth: async () => undefined, getAdminSession: async () => adminSession }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/api-rate-limit', () => ({ isApiRateLimited: async () => false, recordApiRequest: async () => undefined }))
vi.mock('@/lib/portal/context', () => ({ getPortalContext: async () => portalCtx }))
vi.mock('@/lib/chat/storage', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/chat/storage')>()
  return {
    ...real,
    chatStorageConfigured: () => true,
    putObject: vi.fn(async () => undefined),
    deleteStoredFiles: vi.fn(async () => undefined),
    downloadFile: vi.fn(async (p: string) => (p.includes('chybi') ? null : new Uint8Array([1, 2, 3, 4]))),
  }
})

import { GET as clientMediaGet } from '@/app/api/klient/media/[id]/route'
import { GET as adminMediaGet } from '@/app/api/projects/[id]/media/[mediaId]/route'
import { POST as uploadPost } from '@/app/api/projects/[id]/media/route'
import { deleteMediaAction, moveMediaAction, updateMediaAction } from '@/app/project-media-actions'
import {
  addGalleryImage,
  adminMediaFile,
  autoSnapshotAfterReport,
  captureLiveVersion,
  loadAdminMedia,
} from '@/lib/admin/project-media'
import { loadClientMedia } from '@/lib/portal/media'
import { imageSize } from '@/lib/project-media/image-size'
import { latestSnapshots, splitGallery, type MediaItem } from '@/lib/project-media/model'
import { SnapshotError, strictGuard, takeSnapshots, type SnapshotGuard, type SnapshotShot } from '@/lib/project-media/snapshot'
import {
  assertPublicHost,
  assertPublicHttpsUrl,
  isPublicIpv4,
  isPublicIpv6,
  UrlGuardError,
} from '@/lib/project-media/url-guard'

// KP23 (R-162, D-K24, D-K27): obrázky projektu. Čisté funkce, ochrana SSRF
// (DECISIONS #070), migrace 154 třikrát po sobě nad PGlite, klient čte jako
// role portal_app, snímek a galerie v adminu a skutečné route handlery.

const ROOT = path.resolve(__dirname, '../..')
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000001'
const MA = 'aaaaaaaa-0000-4000-8000-000000000a01'
const MB = 'bbbbbbbb-0000-4000-8000-000000000b01'
const PA = 'aaaaaaaa-0000-4000-8000-0000000000a1'
const PB = 'bbbbbbbb-0000-4000-8000-0000000000b1'
const PX = 'cccccccc-0000-4000-8000-0000000000c1' // zakázka bez klientského prostoru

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

async function asClient<T = Record<string, unknown>>(clientId: string | null, sqlText: string, params: unknown[] = []) {
  await db.exec('BEGIN')
  try {
    await db.exec('SET LOCAL ROLE portal_app')
    if (clientId) await db.query("SELECT set_config('app.client_id', $1, true)", [clientId])
    const res = await db.query<T>(sqlText, params)
    await db.exec('COMMIT')
    return res.rows
  } catch (err) {
    await db.exec('ROLLBACK')
    throw err
  }
}

const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'bez kódu')

/** Platná hlavička PNG s rozměry. */
function png(w = 640, h = 480): Uint8Array {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12)
  b.writeUInt32BE(w, 16)
  b.writeUInt32BE(h, 20)
  return new Uint8Array(b)
}

let mediaSeq = 0
async function addMedia(over: Partial<{ project: string; kind: string; visible: boolean; caption: string | null; sort: number }> = {}): Promise<string> {
  mediaSeq += 1
  const id = crypto.randomUUID()
  await db.query(
    `INSERT INTO project_media (id, project_id, kind, storage_path, mime, size_bytes, width, height, caption, sort_order, visible, source_url)
     VALUES ($1, $2, $3, $4, 'image/webp', 1000, 1440, 900, $5, $6, $7, 'https://tajny-zdroj.example/')`,
    [id, over.project ?? PA, over.kind ?? 'navrh', `projekty/${over.project ?? PA}/${id}.webp`, over.caption === undefined ? `Popisek ${mediaSeq}` : over.caption, over.sort ?? mediaSeq, over.visible ?? true],
  )
  return id
}

const shot = (kind: 'snimek_pc' | 'snimek_tel'): SnapshotShot => ({
  kind,
  bytes: Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]),
  mime: 'image/webp',
  width: kind === 'snimek_pc' ? 1440 : 780,
  height: kind === 'snimek_pc' ? 900 : 1688,
})
const okTake = async () => [shot('snimek_pc'), shot('snimek_tel')]
const resetRate = () => db.exec('UPDATE projects SET snapshot_requested_at = NULL')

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
      lead_pending boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE project_surveys (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
      nps smallint, completed_at timestamptz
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
  await preparePortalStudio(db) // 149, 150, 151, 153 a 154 poprvé
  // Migrace 154 podruhé a potřetí: opakovaný běh nic nerozbije.
  await db.exec(read('migrations', '154_obrazky_projektu.sql'))
  await db.exec(read('migrations', '154_obrazky_projektu.sql'))
  for (const stmt of read('scripts', 'portal-grants.sql')
    .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt)
  }
  await db.query(
    `INSERT INTO projects (id, client_name, description, status, project_url) VALUES
      ($1, 'Web A', 'Web pro kavárnu', 'in_progress', 'https://kavarna.example/'), ($2, 'Web B', 'Web B', 'in_progress', 'https://b.example/'),
      ($3, 'Web bez prostoru', 'X', 'in_progress', 'https://x.example/')`,
    [PA, PB, PX],
  )
  await db.query("INSERT INTO portal.clients (id, name) VALUES ($1, 'Klient A'), ($2, 'Klient B')", [A, B])
  await db.query('SELECT portal.link_project($1, $2)', [A, PA])
  await db.query('SELECT portal.link_project($1, $2)', [B, PB])
  await db.query(
    `INSERT INTO portal.members (id, client_id, clerk_user_id, email, name, role) VALUES
      ($1, $2, 'sb-a', 'jana@example.cz', 'Jana', 'owner'), ($3, $4, 'sb-b', 'eva@example.cz', 'Eva', 'owner')`,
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
  adminSession = { email: 'admin@example.cz' }
  portalCtx = null
  await db.exec(`
    DELETE FROM project_media; DELETE FROM storage_deletions;
    UPDATE projects SET snapshot_auto = true, snapshot_requested_at = NULL;
    UPDATE portal.members SET removed_at = NULL;
  `)
})

/* ─── Čisté funkce ────────────────────────────────────────────────────────── */

describe('KP23 — galerie a snímky (čisté funkce)', () => {
  const item = (over: Partial<MediaItem>): MediaItem => ({
    id: crypto.randomUUID(), projectId: PA, kind: 'navrh', width: null, height: null, caption: null, sortOrder: 0,
    takenAt: '2026-11-30T10:00:00.000Z', ...over,
  })

  it('Před a Hotové se spárují podle pořadí, zbytek jde mezi obyčejné obrázky', () => {
    const p1 = item({ kind: 'pred', sortOrder: 0 })
    const p2 = item({ kind: 'pred', sortOrder: 1 })
    const h1 = item({ kind: 'hotove', sortOrder: 0 })
    const n1 = item({ kind: 'navrh', sortOrder: 0 })
    const s = item({ kind: 'snimek_pc' })
    const { pairs, rest } = splitGallery([p2, h1, n1, p1, s])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].before.id).toBe(p1.id)
    expect(pairs[0].after.id).toBe(h1.id)
    expect(rest.map((r) => r.id).sort()).toEqual([p2.id, n1.id].sort())
    expect(rest.some((r) => r.kind === 'snimek_pc')).toBe(false)
  })

  it('bez „Před" nevzniká žádný posuvník', () => {
    expect(splitGallery([item({ kind: 'hotove' }), item({ kind: 'navrh' })]).pairs).toHaveLength(0)
  })

  it('poslední snímek pro každé zařízení', () => {
    const old = item({ kind: 'snimek_pc', takenAt: '2026-11-01T10:00:00.000Z' })
    const fresh = item({ kind: 'snimek_pc', takenAt: '2026-11-29T10:00:00.000Z' })
    const tel = item({ kind: 'snimek_tel' })
    const s = latestSnapshots([old, fresh, tel, item({ kind: 'navrh' })])
    expect(s.pc?.id).toBe(fresh.id)
    expect(s.tel?.id).toBe(tel.id)
    expect(latestSnapshots([])).toEqual({ pc: null, tel: null })
  })

  it('rozměry z hlavičky PNG, JPEG a WebP', () => {
    expect(imageSize(png(800, 600), 'image/png')).toEqual({ width: 800, height: 600 })
    const jpeg = new Uint8Array(24)
    jpeg.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x58, 0x03, 0x20])
    expect(imageSize(jpeg, 'image/jpeg')).toEqual({ width: 800, height: 600 })
    const webp = new Uint8Array(30)
    webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58])
    webp.set([0x1f, 0x03, 0x00, 0x57, 0x02, 0x00], 24)
    expect(imageSize(webp, 'image/webp')).toEqual({ width: 800, height: 600 })
    expect(imageSize(new Uint8Array(10), 'image/png')).toBeNull()
    expect(imageSize(new Uint8Array(40), 'image/gif')).toBeNull()
  })
})

/* ─── Ochrana SSRF ────────────────────────────────────────────────────────── */

describe('KP23 — ochrana SSRF u adresy webu', () => {
  const publicDns = async () => ['93.184.216.34']

  it('IPv4: soukromé, místní, sdílené a vyhrazené rozsahy se odmítnou', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '192.0.2.5', '198.18.0.1']) {
      expect(isPublicIpv4(ip), ip).toBe(false)
    }
    for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '172.15.0.1', '1.1.1.1']) expect(isPublicIpv4(ip), ip).toBe(true)
  })

  it('IPv6: loopback, soukromé, link-local a zabalená soukromá IPv4 se odmítnou', () => {
    for (const ip of ['::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.5', '64:ff9b::a00:1', '2001:db8::1', '2002:c0a8:0101::1', '2001:0:4136::1']) {
      expect(isPublicIpv6(ip), ip).toBe(false)
    }
    for (const ip of ['2606:4700:4700::1111', '2a00:1450:4014:80c::200e', '::ffff:8.8.8.8']) expect(isPublicIpv6(ip), ip).toBe(true)
  })

  it('veřejná https adresa projde', async () => {
    const t = await assertPublicHttpsUrl('https://kavarna.example/uvod', publicDns)
    expect(t.hostname).toBe('kavarna.example')
    expect(t.addresses).toEqual(['93.184.216.34'])
  })

  it.each([
    ['http://kavarna.example/', 'scheme'],
    ['ftp://kavarna.example/', 'scheme'],
    ['file:///etc/passwd', 'scheme'],
    ['https://user:heslo@kavarna.example/', 'credentials'],
    ['https://kavarna.example:8443/', 'port'],
    ['https://localhost/', 'private'],
    ['https://neco.localhost/', 'private'],
    ['https://tiskarna.local/', 'private'],
    ['https://interni/', 'private'],
    ['https://127.0.0.1/', 'private'],
    ['https://169.254.169.254/latest/meta-data/', 'private'],
    ['https://10.0.0.5/', 'private'],
    ['https://[::1]/', 'private'],
    ['https://[::ffff:127.0.0.1]/', 'private'],
    ['https://2130706433/', 'private'], // desítkový zápis 127.0.0.1
    ['https://0x7f.0.0.1/', 'private'],
    ['neplatna adresa', 'invalid'],
  ])('odmítne %s', async (url, expected) => {
    const err = await assertPublicHttpsUrl(url, publicDns).catch((e) => e)
    expect(err).toBeInstanceOf(UrlGuardError)
    expect((err as UrlGuardError).code).toBe(expected)
  })

  it('název, který míří i na soukromou adresu, se odmítne celý (DNS rebinding)', async () => {
    const err = await assertPublicHost('rebind.example', async () => ['93.184.216.34', '10.0.0.7']).catch((e) => e)
    expect((err as UrlGuardError).code).toBe('private')
  })

  it('název, který DNS nezná, je nedostupný web, ne chyba', async () => {
    const err = await assertPublicHost('neexistuje.example', async () => []).catch((e) => e)
    expect((err as UrlGuardError).code).toBe('unresolved')
  })

  it('strictGuard: požadavky stránky bez https, s údaji nebo na soukromou adresu se zahodí', async () => {
    for (const u of ['http://kavarna.example/a.js', 'https://127.0.0.1/', 'https://169.254.169.254/', 'https://[::1]/', 'https://u:p@kavarna.example/', 'https://kavarna.example:8080/', 'https://localhost/x', 'ftp://x/']) {
      expect(await strictGuard.allowRequest(new URL(u)), u).toBe(false)
    }
    for (const u of ['data:image/png;base64,AAAA', 'blob:https://x/1', 'about:blank']) expect(await strictGuard.allowRequest(new URL(u)), u).toBe(true)
    expect(strictGuard.allowRemoteIp('10.0.0.1')).toBe(false)
    expect(strictGuard.allowRemoteIp('93.184.216.34')).toBe(true)
  })

  it('takeSnapshots odmítne soukromou adresu ještě před spuštěním Chromia', async () => {
    for (const url of ['http://kavarna.example/', 'https://localhost:3000/', 'https://169.254.169.254/latest', 'https://intranet.local/', 'https://192.168.0.10/']) {
      const err = await takeSnapshots(url).catch((e) => e)
      expect(err, url).toBeInstanceOf(SnapshotError)
      expect((err as SnapshotError).code).toBe('guard')
    }
  })
})

/* ─── Chromium naostro (jen na vyžádání) ──────────────────────────────────── */

describe.skipIf(!process.env.SNAPSHOT_SMOKE)('KP23 — Chromium naostro (SNAPSHOT_SMOKE=1)', () => {
  const html = '<!doctype html><title>Ukázka</title><body style="font:40px sans-serif;background:#eef"><h1>Ahoj z ukázkového webu</h1>'
  let server: http.Server
  let base = ''
  const permissive: SnapshotGuard = {
    async target(raw) {
      const url = new URL(raw)
      return { url, hostname: url.hostname, addresses: [url.hostname] }
    },
    async allowRequest(url) {
      return url.hostname === '127.0.0.1' || url.protocol === 'data:'
    },
    allowRemoteIp: (ip) => ip === '127.0.0.1',
  }

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/presmeruj') {
        res.writeHead(302, { Location: 'http://blocked.invalid:1/tajne' })
        return res.end()
      }
      if (req.url === '/chyba') {
        res.writeHead(500)
        return res.end('nope')
      }
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end(html)
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })
  afterAll(() => new Promise<void>((r) => server.close(() => r())))

  it('vyfotí počítač i telefon do WebP', async () => {
    const shots = await takeSnapshots(`${base}/`, { guard: permissive })
    expect(shots.map((s) => s.kind).sort()).toEqual(['snimek_pc', 'snimek_tel'])
    for (const s of shots) {
      expect(s.bytes.subarray(0, 4).toString()).toBe('RIFF')
      expect(s.bytes.subarray(8, 12).toString()).toBe('WEBP')
      expect(s.bytes.length).toBeGreaterThan(500)
    }
    expect(shots.find((s) => s.kind === 'snimek_pc')).toMatchObject({ width: 1440, height: 900 })
    expect(shots.find((s) => s.kind === 'snimek_tel')).toMatchObject({ width: 780, height: 1688 })
  }, 60_000)

  it('přesměrování na zakázanou adresu snímek zruší', async () => {
    const err = await takeSnapshots(`${base}/presmeruj`, { guard: permissive }).catch((e) => e)
    expect(err).toBeInstanceOf(SnapshotError)
    expect((err as SnapshotError).code).toBe('blocked')
  }, 60_000)

  it('web s chybou 500 se neuloží jako snímek', async () => {
    const err = await takeSnapshots(`${base}/chyba`, { guard: permissive }).catch((e) => e)
    expect((err as SnapshotError).code).toBe('http')
  }, 60_000)
})

/* ─── Migrace 154 ─────────────────────────────────────────────────────────── */

describe('migrace 154 — obrázky pro klienta', () => {
  it('do projekce jde jen viditelný obrázek zakázky v prostoru, bez cesty a bez adresy webu', async () => {
    const id = await addMedia({ kind: 'navrh', caption: 'Úvodní stránka' })
    await addMedia({ kind: 'navrh', visible: false })
    await addMedia({ project: PX })
    const rows = (await db.query<Record<string, unknown>>('SELECT * FROM portal.media')).rows
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id, client_id: A, project_id: PA, kind: 'navrh', caption: 'Úvodní stránka', width: 1440 })
    expect(Object.keys(rows[0])).not.toContain('storage_path')
    expect(Object.keys(rows[0])).not.toContain('source_url')
    expect(JSON.stringify(rows)).not.toContain('tajny-zdroj')
  })

  it('skrytí, odkrytí a smazání se promítne; smazání zařadí soubor do fronty na úklid', async () => {
    const id = await addMedia()
    await db.query('UPDATE project_media SET visible = false WHERE id = $1', [id])
    expect((await db.query('SELECT 1 FROM portal.media WHERE id = $1', [id])).rows).toHaveLength(0)
    await db.query('UPDATE project_media SET visible = true, caption = $2 WHERE id = $1', [id, 'Nový popisek'])
    expect((await db.query<{ caption: string }>('SELECT caption FROM portal.media WHERE id = $1', [id])).rows[0].caption).toBe('Nový popisek')
    const path = (await db.query<{ storage_path: string }>('SELECT storage_path FROM project_media WHERE id = $1', [id])).rows[0].storage_path
    await db.query('DELETE FROM project_media WHERE id = $1', [id])
    expect((await db.query('SELECT 1 FROM portal.media WHERE id = $1', [id])).rows).toHaveLength(0)
    expect((await db.query<{ path: string; bucket: string }>('SELECT path, bucket FROM storage_deletions')).rows).toEqual([{ path, bucket: 'chat-prilohy' }])
  })

  it('smazání zakázky zařadí všechny její soubory do fronty', async () => {
    const pid = crypto.randomUUID()
    await db.query("INSERT INTO projects (id, client_name, status) VALUES ($1, 'Dočasná', 'new')", [pid])
    await addMedia({ project: pid })
    await addMedia({ project: pid })
    await db.query('DELETE FROM projects WHERE id = $1', [pid])
    expect((await db.query('SELECT 1 FROM storage_deletions')).rows).toHaveLength(2)
  })

  it('zakázka propojená s prostorem později dostane své viditelné obrázky', async () => {
    const id = await addMedia({ project: PX })
    expect((await db.query('SELECT 1 FROM portal.media WHERE id = $1', [id])).rows).toHaveLength(0)
    await db.query('SELECT portal.link_project($1, $2)', [A, PX])
    expect((await db.query('SELECT 1 FROM portal.media WHERE id = $1', [id])).rows).toHaveLength(1)
    await db.query('DELETE FROM portal.projects WHERE id = $1', [PX])
  })

  it('druh, cesta, typ a popisek hlídá databáze', async () => {
    const insert = (kind: string, p: string, mime: string, caption = 'x') =>
      db.query(
        `INSERT INTO project_media (project_id, kind, storage_path, mime, size_bytes, caption) VALUES ($1, $2, $3, $4, 100, $5)`,
        [PA, kind, p, mime, caption],
      )
    expect(await code(insert('video', 'projekty/a/b.webp', 'image/webp'))).toBe('23514')
    expect(await code(insert('navrh', 'chat/a/b.webp', 'image/webp'))).toBe('23514')
    expect(await code(insert('navrh', 'projekty/a/c.pdf', 'application/pdf'))).toBe('23514')
    expect(await code(insert('navrh', 'projekty/a/d.webp', 'image/webp', 'x'.repeat(201)))).toBe('23514')
    expect(await code(insert('navrh', 'projekty/a/e.webp', 'image/webp'))).toBe('ok')
  })

  it('klient vidí jen obrázky své zakázky, bez kontextu nic, cizí tabulku public nevidí', async () => {
    const a = await addMedia({ project: PA })
    const b = await addMedia({ project: PB })
    expect((await asClient<{ id: string }>(A, 'SELECT id FROM portal.media')).map((r) => r.id)).toEqual([a])
    expect((await asClient<{ id: string }>(B, 'SELECT id FROM portal.media')).map((r) => r.id)).toEqual([b])
    expect(await asClient(null, 'SELECT id FROM portal.media')).toHaveLength(0)
    expect(await code(asClient(A, 'SELECT storage_path FROM public.project_media'))).toBe('42501')
    expect(await code(asClient(A, 'SELECT storage_path FROM portal.media'))).toBe('42703')
    expect(await code(asClient(A, 'INSERT INTO portal.media (id, client_id, project_id, kind, taken_at) VALUES (gen_random_uuid(), $1, $2, $3, now())', [A, PA, 'navrh']))).toBe('42501')
  })

  it('portal.media_file vydá cestu jen vlastnímu platnému členovi', async () => {
    const id = await addMedia({ project: PA })
    const own = await asClient<{ storage_path: string; mime: string }>(A, 'SELECT * FROM portal.media_file($1, $2)', [id, MA])
    expect(own[0].storage_path).toBe(`projekty/${PA}/${id}.webp`)
    expect(own[0].mime).toBe('image/webp')
    // Cizí klient se znalostí id, cizí člen, neexistující id: pořád jen „nenalezeno".
    expect(await code(asClient(B, 'SELECT * FROM portal.media_file($1, $2)', [id, MB]))).toBe('P0002')
    expect(await code(asClient(A, 'SELECT * FROM portal.media_file($1, $2)', [id, MB]))).not.toBe('ok')
    expect(await code(asClient(A, 'SELECT * FROM portal.media_file($1, $2)', [crypto.randomUUID(), MA]))).toBe('P0002')
    // Skrytý obrázek klient nestáhne ani se znalostí id.
    await db.query('UPDATE project_media SET visible = false WHERE id = $1', [id])
    expect(await code(asClient(A, 'SELECT * FROM portal.media_file($1, $2)', [id, MA]))).toBe('P0002')
    // Odebraný člen už nic nedostane.
    await db.query('UPDATE project_media SET visible = true WHERE id = $1', [id])
    await db.query('UPDATE portal.members SET removed_at = now() WHERE id = $1', [MA])
    expect(await code(asClient(A, 'SELECT * FROM portal.media_file($1, $2)', [id, MA]))).not.toBe('ok')
  })

  it('loadClientMedia vrací jen obrázky klienta a nikdy cestu', async () => {
    await addMedia({ project: PA, kind: 'snimek_pc' })
    await addMedia({ project: PB, kind: 'navrh' })
    const items = await loadClientMedia(A)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ projectId: PA, kind: 'snimek_pc' })
    expect(JSON.stringify(items)).not.toContain('projekty/')
    expect(await loadClientMedia(A, PB)).toHaveLength(0)
  })
})

/* ─── Snímek živé verze v adminu ──────────────────────────────────────────── */

describe('KP23 — vyfotit živou verzi', () => {
  it('uloží oba snímky pod prefix zakázky a promítne je klientovi', async () => {
    const uploads: string[] = []
    const res = await captureLiveVersion(PA, { take: okTake, upload: async (p) => void uploads.push(p), storageReady: true })
    expect(res.ok).toBe(true)
    expect(uploads).toHaveLength(2)
    expect(uploads.every((p) => p.startsWith(`projekty/${PA}/`) && p.endsWith('.webp'))).toBe(true)
    const rows = (await db.query<{ kind: string; width: number; source_url: string }>('SELECT kind, width, source_url FROM project_media ORDER BY kind')).rows
    expect(rows.map((r) => r.kind)).toEqual(['snimek_pc', 'snimek_tel'])
    expect(rows[0]).toMatchObject({ width: 1440, source_url: 'https://kavarna.example/' })
    expect(rows[1]).toMatchObject({ width: 780 })
    expect((await db.query('SELECT 1 FROM portal.media')).rows).toHaveLength(2)
  })

  it('nejvýš jednou za minutu na zakázku, souběžná kliknutí vyfotí jen jednou', async () => {
    const take = vi.fn(okTake)
    const run = () => captureLiveVersion(PA, { take, upload: async () => undefined, storageReady: true })
    const [x, y] = await Promise.all([run(), run()])
    expect([x.ok, y.ok].filter(Boolean)).toHaveLength(1)
    const failed = [x, y].find((r) => !r.ok)
    expect(failed && !failed.ok && failed.code).toBe('rate')
    expect(take).toHaveBeenCalledTimes(1)
    // Jiná zakázka na to není vázaná.
    expect((await captureLiveVersion(PB, { take: okTake, upload: async () => undefined, storageReady: true })).ok).toBe(true)
  })

  it('nový snímek nahradí starý a starý soubor jde do fronty na úklid; skrytí zůstane', async () => {
    await captureLiveVersion(PA, { take: okTake, upload: async () => undefined, storageReady: true })
    const old = (await db.query<{ id: string; storage_path: string }>("SELECT id::text, storage_path FROM project_media WHERE kind = 'snimek_pc'")).rows[0]
    await db.query('UPDATE project_media SET visible = false WHERE id = $1', [old.id])
    await resetRate()
    const res = await captureLiveVersion(PA, { take: okTake, upload: async () => undefined, storageReady: true })
    expect(res.ok).toBe(true)
    const rows = (await db.query<{ kind: string; visible: boolean; id: string }>('SELECT kind, visible, id::text FROM project_media ORDER BY kind')).rows
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.kind === 'snimek_pc')).toMatchObject({ visible: false })
    expect(rows.find((r) => r.kind === 'snimek_tel')).toMatchObject({ visible: true })
    expect(rows.some((r) => r.id === old.id)).toBe(false)
    expect((await db.query<{ path: string }>('SELECT path FROM storage_deletions')).rows.map((r) => r.path)).toContain(old.storage_path)
  })

  it.each([
    ['guard', 'guard', 'Tuhle adresu nejde vyfotit.'],
    ['timeout', 'timeout', 'Web se nenačetl do 15 sekund'],
    ['blocked', 'blocked', 'přesměroval'],
    ['http', 'http', 'chybou'],
  ] as const)('chyba Chromia (%s) neuloží nic a řekne to česky', async (_n, errCode, fragment) => {
    const res = await captureLiveVersion(PA, {
      take: async () => {
        throw new SnapshotError(errCode, errCode === 'guard' ? 'Tuhle adresu nejde vyfotit.' : 'x')
      },
      upload: async () => undefined,
      storageReady: true,
    })
    expect(res.ok).toBe(false)
    expect(!res.ok && res.error).toContain(fragment)
    expect((await db.query('SELECT 1 FROM project_media')).rows).toHaveLength(0)
  })

  it('selhání nahrání do úložiště uklidí, co už se nahrálo, a nezapíše řádky', async () => {
    const removed: string[][] = []
    let n = 0
    const res = await captureLiveVersion(PA, {
      take: okTake,
      upload: async () => {
        n += 1
        if (n === 2) throw new Error('Úložiště 500')
      },
      remove: async (p) => void removed.push(p),
      storageReady: true,
    })
    expect(res).toMatchObject({ ok: false, code: 'store' })
    expect(removed.flat()).toHaveLength(1)
    expect((await db.query('SELECT 1 FROM project_media')).rows).toHaveLength(0)
  })

  it('bez odkazu na web, bez zakázky a bez úložiště', async () => {
    await db.query('UPDATE projects SET project_url = NULL WHERE id = $1', [PA])
    expect(await captureLiveVersion(PA, { take: okTake, upload: async () => undefined, storageReady: true })).toMatchObject({ ok: false, code: 'no_url' })
    await db.query("UPDATE projects SET project_url = 'https://kavarna.example/' WHERE id = $1", [PA])
    await resetRate()
    expect(await captureLiveVersion(crypto.randomUUID(), { take: okTake, storageReady: true })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await captureLiveVersion(PA, { take: okTake, storageReady: false })).toMatchObject({ ok: false, code: 'storage' })
    // Bez úložiště se limit nespotřeboval.
    expect((await db.query<{ snapshot_requested_at: string | null }>('SELECT snapshot_requested_at FROM projects WHERE id = $1', [PA])).rows[0].snapshot_requested_at).toBeNull()
  })

  it('po schváleném hlášení se snímek obnoví sám, když je to zapnuté a zakázka je v prostoru', async () => {
    const take = vi.fn(okTake)
    const deps = { take, upload: async () => undefined, storageReady: true }
    expect(await autoSnapshotAfterReport(PA, deps)).toBe('taken')
    expect(take).toHaveBeenCalledTimes(1)
    // Do minuty znovu: přeskočí se, nic nevyhodí.
    expect(await autoSnapshotAfterReport(PA, deps)).toBe('skipped')
    await resetRate()
    await db.query('UPDATE projects SET snapshot_auto = false WHERE id = $1', [PA])
    expect(await autoSnapshotAfterReport(PA, deps)).toBe('skipped')
    // Zakázka bez klientského prostoru se nefotí vůbec.
    expect(await autoSnapshotAfterReport(PX, deps)).toBe('skipped')
    expect(take).toHaveBeenCalledTimes(1)
  })

  it('chyba automatického snímku schválení hlášení nerozbije', async () => {
    const res = await autoSnapshotAfterReport(PA, {
      take: async () => { throw new Error('Chromium spadl') },
      upload: async () => undefined,
      storageReady: true,
    })
    expect(res).toBe('failed')
  })

  it('loadAdminMedia ukáže odkaz, přepínač a stav prostoru', async () => {
    await captureLiveVersion(PA, { take: okTake, upload: async () => undefined, storageReady: true })
    const s = await loadAdminMedia(PA)
    expect(s).toMatchObject({ snapshotAuto: true, projectUrl: 'https://kavarna.example/', inPortal: true })
    expect(s?.items).toHaveLength(2)
    expect((await loadAdminMedia(PX))?.inPortal).toBe(false)
    expect(await loadAdminMedia(crypto.randomUUID())).toBeNull()
  })
})

/* ─── Galerie v adminu ────────────────────────────────────────────────────── */

describe('KP23 — galerie', () => {
  const up = { upload: async () => undefined, remove: async () => undefined, storageReady: true }

  it('nahraje PNG, pozná rozměry a řadí za poslední obrázek druhu', async () => {
    const a = await addGalleryImage({ projectId: PA, kind: 'navrh', caption: '  Úvod  ', bytes: png(800, 600) }, up)
    const b = await addGalleryImage({ projectId: PA, kind: 'navrh', caption: '', bytes: png() }, up)
    expect(a.ok && b.ok).toBe(true)
    const rows = (await db.query<{ caption: string | null; width: number; sort_order: number; storage_path: string }>('SELECT caption, width, sort_order, storage_path FROM project_media ORDER BY sort_order')).rows
    expect(rows[0]).toMatchObject({ caption: 'Úvod', width: 800, sort_order: 0 })
    expect(rows[1]).toMatchObject({ caption: null, sort_order: 1 })
    expect(rows[0].storage_path).toMatch(new RegExp(`^projekty/${PA}/[0-9a-f-]{36}\\.png$`))
  })

  it('typ se pozná podle obsahu: SVG, HTML, PDF, GIF ani přejmenovaný soubor neprojdou', async () => {
    const enc = (s: string) => new TextEncoder().encode(s)
    for (const bytes of [
      enc('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      enc('<html><script>alert(1)</script></html>'),
      enc('%PDF-1.7 ...'),
      enc('GIF89a....'),
      new Uint8Array(0),
    ]) {
      const res = await addGalleryImage({ projectId: PA, kind: 'navrh', caption: '', bytes }, up)
      expect(res.ok).toBe(false)
    }
    expect((await db.query('SELECT 1 FROM project_media')).rows).toHaveLength(0)
  })

  it('obrázek nad 4 MB a druh mimo galerii se odmítne, snímek se ručně nahrát nedá', async () => {
    const big = new Uint8Array(4 * 1024 * 1024 + 1)
    big.set(png())
    expect((await addGalleryImage({ projectId: PA, kind: 'navrh', caption: '', bytes: big }, up)).ok).toBe(false)
    expect((await addGalleryImage({ projectId: PA, kind: 'snimek_pc' as 'navrh', caption: '', bytes: png() }, up)).ok).toBe(false)
  })

  it('selhání uložení řádku smaže nahraný soubor', async () => {
    const removed: string[][] = []
    const res = await addGalleryImage({ projectId: crypto.randomUUID(), kind: 'navrh', caption: '', bytes: png() }, { ...up, remove: async (p) => void removed.push(p) })
    expect(res.ok).toBe(false)
    expect(removed.flat()).toHaveLength(1)
  })

  it('popisek, druh a viditelnost; druh snímku živé verze se změnit nedá', async () => {
    const id = await addMedia({ kind: 'navrh' })
    const snap = await addMedia({ kind: 'snimek_pc' })
    expect(await updateMediaAction(id, { caption: ' Nový text ', kind: 'pred', visible: false })).toEqual({ success: true })
    expect((await db.query('SELECT caption, kind, visible FROM project_media WHERE id = $1', [id])).rows[0]).toEqual({ caption: 'Nový text', kind: 'pred', visible: false })
    expect((await db.query('SELECT 1 FROM portal.media WHERE id = $1', [id])).rows).toHaveLength(0)
    await updateMediaAction(snap, { kind: 'hotove' })
    expect((await db.query<{ kind: string }>('SELECT kind FROM project_media WHERE id = $1', [snap])).rows[0].kind).toBe('snimek_pc')
    expect(await updateMediaAction(id, { caption: 'x'.repeat(201) })).toMatchObject({ success: false })
    expect(await updateMediaAction('nesmysl', { visible: true })).toMatchObject({ success: false })
  })

  it('pořadí: posun nahoru a dolů v rámci druhu, na kraji nic', async () => {
    const [x, y, z] = [await addMedia({ sort: 0 }), await addMedia({ sort: 1 }), await addMedia({ sort: 2 })]
    const order = async () => (await db.query<{ id: string }>("SELECT id::text FROM project_media WHERE kind = 'navrh' ORDER BY sort_order")).rows.map((r) => r.id)
    expect(await order()).toEqual([x, y, z])
    await moveMediaAction(z, -1)
    expect(await order()).toEqual([x, z, y])
    await moveMediaAction(x, -1) // už je první
    expect(await order()).toEqual([x, z, y])
    await moveMediaAction(x, 1)
    expect(await order()).toEqual([z, x, y])
  })

  it('smazání odstraní řádek a zařadí soubor do fronty; cizí zakázka se k souboru nedostane', async () => {
    const id = await addMedia()
    expect(await adminMediaFile(PB, id)).toBeNull()
    expect(await adminMediaFile(PA, id)).toMatchObject({ mime: 'image/webp' })
    expect(await deleteMediaAction(id)).toEqual({ success: true })
    expect((await db.query('SELECT 1 FROM storage_deletions')).rows).toHaveLength(1)
    expect(await deleteMediaAction(id)).toMatchObject({ success: false })
  })
})

/* ─── Route handlery ──────────────────────────────────────────────────────── */

describe('KP23 — soubory pro klienta a admina', () => {
  const clientGet = (id: string) => clientMediaGet(new NextRequest(`http://localhost/api/klient/media/${id}`), { params: Promise.resolve({ id }) })

  it('klient dostane svůj obrázek s ochrannými hlavičkami', async () => {
    const id = await addMedia({ project: PA })
    portalCtx = { clientId: A, memberId: MA }
    const res = await clientGet(id)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(res.headers.get('cache-control')).toContain('private')
  })

  it('cizí, skrytý a neexistující obrázek je 404, bez přihlášení 401', async () => {
    const own = await addMedia({ project: PA })
    const foreign = await addMedia({ project: PB })
    const hidden = await addMedia({ project: PA, visible: false })
    portalCtx = { clientId: A, memberId: MA }
    expect((await clientGet(foreign)).status).toBe(404)
    expect((await clientGet(hidden)).status).toBe(404)
    expect((await clientGet(crypto.randomUUID())).status).toBe(404)
    expect((await clientGet('nesmysl')).status).toBe(404)
    portalCtx = null
    expect((await clientGet(own)).status).toBe(401)
  })

  const adminGet = (pid: string, id: string) =>
    adminMediaGet(new NextRequest(`http://localhost/api/projects/${pid}/media/${id}`), { params: Promise.resolve({ id: pid, mediaId: id }) })

  it('admin: soubor jen přihlášený a jen ze správné zakázky', async () => {
    const id = await addMedia({ project: PA })
    expect((await adminGet(PA, id)).status).toBe(200)
    expect((await adminGet(PB, id)).status).toBe(404)
    adminSession = null
    expect((await adminGet(PA, id)).status).toBe(401)
  })

  const upload = (pid: string, init: { origin?: string | null; file?: Uint8Array; kind?: string; name?: string }) => {
    const body = new FormData()
    body.set('file', new Blob([new Uint8Array(init.file ?? png())], { type: 'image/png' }), init.name ?? 'navrh.png')
    body.set('kind', init.kind ?? 'navrh')
    body.set('caption', 'Z formuláře')
    const headers: Record<string, string> = {}
    if (init.origin !== null) headers.origin = init.origin ?? 'http://localhost'
    return uploadPost(new NextRequest(`http://localhost/api/projects/${pid}/media`, { method: 'POST', body, headers }), { params: Promise.resolve({ id: pid }) })
  }

  it('nahrání: bez přihlášení 401, cizí Origin 403, platný obrázek projde', async () => {
    adminSession = null
    expect((await upload(PA, {})).status).toBe(401)
    adminSession = { email: 'admin@example.cz' }
    expect((await upload(PA, { origin: null })).status).toBe(403)
    expect((await upload(PA, { origin: 'https://evil.example' })).status).toBe(403)
    const ok = await upload(PA, {})
    expect(ok.status).toBe(200)
    expect((await db.query('SELECT caption FROM project_media')).rows).toEqual([{ caption: 'Z formuláře' }])
  })

  it('nahrání: obrázek převlečený za text, špatný druh a nesmyslná zakázka', async () => {
    expect((await upload(PA, { file: new TextEncoder().encode('<script>alert(1)</script>'), name: 'x.png' })).status).toBe(400)
    expect((await upload(PA, { kind: 'snimek_pc' })).status).toBe(400)
    expect((await upload('nesmysl', {})).status).toBe(404)
    expect((await db.query('SELECT 1 FROM project_media')).rows).toHaveLength(0)
  })
})

/* ─── Hlídání zdrojáků ────────────────────────────────────────────────────── */

describe('KP23 — hlídání zdrojáků', () => {
  const src = (...p: string[]) => read(...p)

  it('klient nikdy nedostane cestu v úložišti ani adresu snímaného webu', () => {
    for (const f of ['lib/portal/media.ts', 'components/portal/live-preview.tsx', 'components/portal/gallery.tsx', 'lib/project-media/model.ts']) {
      expect(src(f), f).not.toMatch(/storage_path|storagePath|source_url|sourceUrl/)
    }
    const projection = src('migrations/154_obrazky_projektu.sql').split('CREATE TABLE IF NOT EXISTS portal.media')[1].split(');')[0]
    expect(projection).not.toContain('storage_path')
    expect(projection).not.toContain('source_url')
  })

  it('Chromium: blokuje nové okna, kontroluje požadavky a spojení, jede v čistém kontextu', () => {
    const s = src('lib/project-media/snapshot.ts')
    expect(s).toContain('--block-new-web-contents')
    expect(s).toContain('--host-resolver-rules')
    expect(s).toContain('createBrowserContext')
    expect(s).toContain('setRequestInterception(true)')
    expect(s).toContain('allowRemoteIp')
    expect(s).toContain("'media'")
    expect(s).toMatch(/timeout:\s*NAV_TIMEOUT_MS/)
    expect(s).toMatch(/NAV_TIMEOUT_MS\s*=\s*15_000/)
  })

  it('snímek běží přes sdílený semafor Chromia a admin ho spouští jen po přihlášení', () => {
    expect(src('lib/admin/project-media.ts')).toContain('runInChromiumSlot')
    expect(src('lib/invoice-pdf/render.ts')).toContain('export function runInChromiumSlot')
    const actions = src('app/project-media-actions.ts')
    expect((actions.match(/await requireAuth\(\)/g) ?? []).length).toBe(5)
  })

  it('schválené hlášení obnoví snímek, detail zakázky má dost času na Chromium', () => {
    const a = src('app/project-activity-actions.ts')
    expect((a.match(/autoSnapshotAfterReport\(project\.id\)/g) ?? []).length).toBe(2)
    expect(src('app/dashboard/[id]/page.tsx')).toMatch(/export const maxDuration = 60/)
  })

  it('migrace 154 je ve fázovém dokumentu a v právech role portálu', () => {
    expect(src('scripts/portal-grants.sql')).toContain('GRANT SELECT ON portal.media TO portal_app')
    expect(src('scripts/portal-grants.sql')).toContain('portal.media_file(uuid, uuid)')
  })
})
