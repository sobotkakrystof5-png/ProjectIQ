import 'server-only'
import { readdir, readFile } from 'fs/promises'
import path from 'path'
import { adminDb } from '@/lib/ws/admin/db'
import { isNewsFileName, NOVINKY_DIR, parseNovinka, type RepoNews } from './format'

// Novinky z repozitáře → ws.product_news (R-195). Soubory novinky/*.md jsou
// součástí nasazení (next.config.mjs → outputFileTracingIncludes), takže se
// zveřejní teprve s kódem, který popisují. Volá to minutový spouštěč
// (/api/cron/meeting-reminders) a stránka /dashboard/novinky.
//
// Každá novinka se zapíše jednou (unikátní source_key, migrace 182) a hned
// zveřejní. Co admin upravil nebo skryl, synchronizace nepřepíše ani znovu
// nezveřejní. E-mailem nejde nic samo (R-052).

export type RepoNewsRead = { items: RepoNews[]; errors: string[] }

/**
 * Přečte všechny soubory novinek. Vadný soubor jen nahlásí, ostatní projdou.
 * `turbopackIgnore`: bundler by u cesty skládané za běhu zabalil celý projekt;
 * do nasazení jdou jen novinky/*.md přes outputFileTracingIncludes.
 */
export async function readRepoNews(dir = path.join(/* turbopackIgnore: true */ process.cwd(), NOVINKY_DIR)): Promise<RepoNewsRead> {
  let names: string[]
  try {
    names = await readdir(/* turbopackIgnore: true */ dir)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { items: [], errors: [] }
    throw e
  }
  const items: RepoNews[] = []
  const errors: string[] = []
  for (const name of names.filter(isNewsFileName).sort()) {
    const parsed = parseNovinka(name, await readFile(/* turbopackIgnore: true */ path.join(dir, name), 'utf8'))
    if (parsed.ok) items.push(parsed.news)
    else errors.push(parsed.error)
  }
  return { items, errors }
}

/** Zapíše a zveřejní novinky, které v DB ještě nejsou. Vrací klíče nově zapsaných. */
export async function insertRepoNews(items: readonly RepoNews[]): Promise<string[]> {
  if (items.length === 0) return []
  const [rows] = await adminDb.batch([
    {
      text: `INSERT INTO ws.product_news (source_key, audience, tag, title, body, link_url, published_at)
             SELECT k, a, t, ti, b, l, now()
             FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS x(k, a, t, ti, b, l)
             ON CONFLICT (source_key) DO NOTHING
             RETURNING source_key`,
      params: [
        items.map((n) => n.key),
        items.map((n) => n.audience),
        items.map((n) => n.tag),
        items.map((n) => n.title),
        items.map((n) => n.body),
        items.map((n) => n.link),
      ],
    },
  ])
  return rows.map((r) => String(r.source_key))
}

export type RepoNewsSync = { files: number; inserted: string[]; errors: string[] }

async function run(): Promise<RepoNewsSync> {
  const { items, errors } = await readRepoNews()
  for (const error of errors) console.error('novinky.sync_soubor', { error })
  const inserted = await insertRepoNews(items)
  if (inserted.length > 0) console.info('novinky.sync', { inserted })
  return { files: items.length, inserted, errors }
}

// Soubory se v nasazení nemění: stačí jednou na běžící instanci. Při vývoji
// pokaždé (nová novinka se ukáže bez restartu serveru).
let pending: Promise<RepoNewsSync> | null = null

export function syncRepoNews(): Promise<RepoNewsSync> {
  if (process.env.NODE_ENV !== 'production') return run()
  pending ??= run().catch((e: unknown) => {
    pending = null
    throw e
  })
  return pending
}
