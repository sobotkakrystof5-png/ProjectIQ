import fs from 'fs'
import os from 'os'
import path from 'path'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { setWsDriverForTests, type WsDriver, type WsRow } from '../db'
import { setAdminDriverForTests } from '../admin/db'
import { deleteNewsDraft, listNews, publishNews, saveNews, sendNewsEmail, unpublishNews } from '../admin/news'
import { getNews } from '../email/inbox'
import { insertRepoNews, readRepoNews } from '../../novinky/sync'
import { createWsTestDb, ids, pgCode, pgliteDriver } from './helpers/ws-pglite'

vi.mock('server-only', () => ({}))

// Novinky z repozitáře (R-195, migrace 182 a 183): soubor novinky/*.md se po
// nasazení zapíše jednou a zveřejní; Workspace vidí jen své, klientský prostor
// jen své a jen přes funkci; skrytou synchronizace nevrátí, smazat ji nejde.

let db: PGlite
let dir: string
const A = ids('a')
const admin = { email: 'admin@example.cz' }
const ctxA = { accountId: A.account, userId: 'user_a', role: 'owner' as const }

function ownerDriver(pg: PGlite): WsDriver {
  return {
    transaction: (queries) =>
      pg.transaction(async (tx) => {
        const out: WsRow[][] = []
        for (const x of queries) out.push((await tx.query<WsRow>(x.text, [...x.params])).rows)
        return out
      }),
  }
}

const asPortal = <T>(fn: (q: (sql: string) => Promise<T[]>) => Promise<T[]>) =>
  db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE portal_app')
    return fn(async (sql) => (await tx.query<T>(sql)).rows)
  })

const file = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text)
const MIGRATION_183 = fs.readFileSync(path.resolve(__dirname, '../../../migrations/183_portal_novinky.sql'), 'utf8')

beforeAll(async () => {
  ;({ db } = await createWsTestDb())
  setWsDriverForTests(pgliteDriver(db))
  setAdminDriverForTests(ownerDriver(db))
  // Prostor bez ostatních migrací: role, schéma a funkce z 183 (dvakrát = idempotentní).
  await db.exec(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_app') THEN CREATE ROLE portal_app NOLOGIN; END IF; END $$`)
  await db.exec('CREATE SCHEMA IF NOT EXISTS portal; GRANT USAGE ON SCHEMA portal TO portal_app')
  await db.exec(MIGRATION_183)
  await db.exec(MIGRATION_183)

  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novinky-'))
  file('2026-12-12-zpet-po-zaplaceni.md', '---\npro: workspace\nstitek: vylepseni\nnadpis: Platbu po návštěvě jde vrátit\n---\nDo dvou minut to vrátíte tlačítkem Zpět.\n')
  file('2026-12-12-komentar-do-obrazku.md', '---\npro: klient\nstitek: nové\nnadpis: Komentář přímo do obrázku\n---\nKlikněte do návrhu a napište poznámku.\n')
  file('2026-12-12-vadna.md', '---\npro: všichni\nstitek: nove\nnadpis: X\n---\nY\n')
  file('NAVOD.md', '# Návod\n')
}, 60_000)

afterAll(async () => {
  setWsDriverForTests(null)
  setAdminDriverForTests(null)
  fs.rmSync(dir, { recursive: true, force: true })
  await db?.close()
})

describe('novinky z repozitáře', () => {
  it('přečte soubory novinek, vadný nahlásí a návod přeskočí', async () => {
    const { items, errors } = await readRepoNews(dir)
    expect(items.map((n) => [n.key, n.audience, n.tag])).toEqual([
      ['2026-12-12-komentar-do-obrazku', 'klient', 'new'],
      ['2026-12-12-zpet-po-zaplaceni', 'workspace', 'improvement'],
    ])
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('2026-12-12-vadna.md')
    expect(await readRepoNews(path.join(dir, 'neexistuje'))).toEqual({ items: [], errors: [] })
  })

  it('zapíše a zveřejní jednou; další nasazení nic nezdvojí', async () => {
    const { items } = await readRepoNews(dir)
    expect((await insertRepoNews(items)).sort()).toEqual(['2026-12-12-komentar-do-obrazku', '2026-12-12-zpet-po-zaplaceni'])
    expect(await insertRepoNews(items)).toEqual([])
    const rows = (await db.query<{ n: number; published: number }>(
      `SELECT count(*)::int AS n, count(published_at)::int AS published FROM ws.product_news WHERE source_key IS NOT NULL`,
    )).rows[0]
    expect(rows).toEqual({ n: 2, published: 2 })
    const list = await listNews()
    const ws = list.find((n) => n.title === 'Platbu po návštěvě jde vrátit')
    expect(ws).toMatchObject({ audience: 'workspace', fromRepo: true, tag: 'improvement' })
    expect(ws?.publishedAt).not.toBeNull()
  })

  it('zvonek Workspace ukáže jen novinku pro Workspace', async () => {
    const titles = (await getNews(ctxA)).items.map((n) => n.title)
    expect(titles).toContain('Platbu po návštěvě jde vrátit')
    expect(titles).not.toContain('Komentář přímo do obrázku')
  })

  it('klientský prostor čte jen svoje zveřejněné novinky a jen funkcí', async () => {
    const draft = await saveNews(admin, null, { title: 'Koncept pro prostor', body: 'Ještě ne.', link: '', tag: 'new', audience: 'klient', image: { action: 'keep' } })
    const rows = await asPortal<{ title: string; tag: string }>((q) => q('SELECT title, tag FROM portal.product_news(5)'))
    expect(rows).toEqual([{ title: 'Komentář přímo do obrázku', tag: 'new' }])
    expect(await pgCode(asPortal((q) => q('SELECT title FROM ws.product_news')))).toBe('42501')
    await publishNews(draft)
    expect((await asPortal<{ title: string }>((q) => q('SELECT title FROM portal.product_news(1)'))).length).toBe(1)
    expect((await asPortal<{ title: string }>((q) => q('SELECT title FROM portal.product_news(1000)'))).length).toBe(2)
  })

  it('skrytou novinku synchronizace znovu nezveřejní a smazat ji nejde', async () => {
    const id = (await listNews()).find((n) => n.title === 'Platbu po návštěvě jde vrátit')!.id
    expect(await unpublishNews(id)).toBe(true)
    expect(await insertRepoNews((await readRepoNews(dir)).items)).toEqual([])
    const after = (await listNews()).find((n) => n.id === id)
    expect(after?.publishedAt).toBeNull()
    expect(await deleteNewsDraft(id)).toBe(false)
    expect((await listNews()).some((n) => n.id === id)).toBe(true)
  })

  it('e-mailem všem jde jen novinka pro Workspace (i v databázi)', async () => {
    const id = (await listNews()).find((n) => n.title === 'Komentář přímo do obrázku')!.id
    expect(await sendNewsEmail(admin, id, 0)).toEqual({ status: 'not_workspace' })
    expect(await pgCode(db.query(`UPDATE ws.product_news SET emailed_at = now() WHERE id = $1`, [id]))).toBe('23514')
  })

  it('admin přepne publikum, dokud novinka neodešla e-mailem; vadný klíč DB odmítne', async () => {
    const id = await saveNews(admin, null, { title: 'Přepnout', body: 'Text.', link: '', tag: 'fix', image: { action: 'keep' } })
    expect((await listNews()).find((n) => n.id === id)?.audience).toBe('workspace')
    await saveNews(admin, id, { title: 'Přepnout', body: 'Text.', link: '', tag: 'fix', audience: 'klient', image: { action: 'keep' } })
    expect((await listNews()).find((n) => n.id === id)?.audience).toBe('klient')
    expect(await pgCode(db.query(`INSERT INTO ws.product_news (title, body, source_key) VALUES ('X', 'Y', 'Novinka bez data')`))).toBe('23514')
    expect(await pgCode(db.query(`INSERT INTO ws.product_news (title, body, audience) VALUES ('X', 'Y', 'vsichni')`))).toBe('23514')
  })
})
