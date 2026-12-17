import { Pool, type PoolConfig } from 'pg'
import { SUPABASE_ROOT_CA } from './ca'

/**
 * Jediné místo, kde se aplikace připojuje k Postgresu (Supabase, R-200).
 *
 * Dřív každý modul volal Neon HTTP (`@neondatabase/serverless`); ten mluví jen
 * s Neonem. Teď všechny moduly (`lib/db.ts`, `lib/admin/db.ts`, `lib/ws/db.ts`,
 * `lib/ws/admin/db.ts`, `lib/portal/db.ts`) jdou přes `pgTransaction` a mají
 * stejné rozhraní jako předtím, takže 59 souborů s `sql` beze změny.
 *
 * - Pool na každou adresu (role `admin_app`, `ws_app`, `portal_app` mají každá
 *   svou), drží se v `globalThis`, aby ho dev server po HMR nezakládal znovu.
 * - Malý pool: na Vercelu běží víc instancí a Supavisor (transakční režim, port
 *   6543) spojení sdílí — z jedné instance stačí pár spojení.
 * - TLS vždy s ověřením certifikátu. Supabase podepisuje vlastní CA (`lib/pg/ca.ts`,
 *   přebije ji `DATABASE_CA_CERT`); jiné hosty (Neon během přechodu) systémovými CA.
 */

export type PgRow = Record<string, unknown>
export type PgQuery = { readonly text: string; readonly params: readonly unknown[] }

type PoolMap = Map<string, Pool>
const globalPools = globalThis as unknown as { __zakaziqPgPools?: PoolMap }
const pools: PoolMap = (globalPools.__zakaziqPgPools ??= new Map())

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

/** Konfigurace spojení z adresy. `sslmode` v adrese se ignoruje — TLS řídí kód. */
export function poolConfig(url: string, caOverride: string | undefined = process.env.DATABASE_CA_CERT): PoolConfig {
  const parsed = new URL(url)
  const supabase = /\.supabase\.(com|co)$/.test(parsed.hostname)
  const ca = caOverride || (supabase ? SUPABASE_ROOT_CA : undefined)
  parsed.searchParams.delete('sslmode')
  parsed.searchParams.delete('channel_binding')
  const local = LOCAL_HOSTS.has(parsed.hostname)
  return {
    connectionString: parsed.toString(),
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // Spojení, které Supavisor drží moc dlouho, se zavře samo; dotaz nečeká věčně.
    statement_timeout: 60_000,
    allowExitOnIdle: true,
    ssl: local ? false : { rejectUnauthorized: true, ...(ca ? { ca: ca.replace(/\\n/g, '\n') } : {}) },
  }
}

function pool(url: string): Pool {
  let p = pools.get(url)
  if (!p) {
    p = new Pool(poolConfig(url))
    // Chyba nečinného spojení (restart databáze) nesmí shodit proces.
    p.on('error', (err) => console.error('[db] spojení v poolu selhalo:', err.message))
    pools.set(url, p)
  }
  return p
}

/**
 * Jedno volání = jedna transakce, výsledky v pořadí dotazů. Selže-li jeden
 * dotaz, neprovede se nic. Jeden dotaz jde bez BEGIN/COMMIT (o dvě kola méně).
 */
export async function pgTransaction(url: string, queries: readonly PgQuery[]): Promise<PgRow[][]> {
  if (queries.length === 0) return []
  const client = await pool(url).connect()
  let broken: Error | undefined
  try {
    if (queries.length === 1) {
      const r = await client.query(queries[0].text, [...queries[0].params])
      return [r.rows as PgRow[]]
    }
    await client.query('BEGIN')
    try {
      const out: PgRow[][] = []
      for (const query of queries) out.push((await client.query(query.text, [...query.params])).rows as PgRow[])
      await client.query('COMMIT')
      return out
    } catch (err) {
      await client.query('ROLLBACK').catch((rollbackErr: Error) => {
        broken = rollbackErr
      })
      throw err
    }
  } catch (err) {
    // Chyba bez kódu Postgresu = spadlé spojení; do poolu se nevrací.
    if (!(err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code))) {
      broken ??= err instanceof Error ? err : new Error(String(err))
    }
    throw err
  } finally {
    client.release(broken)
  }
}

/** Ovladač s rozhraním, které čekají db moduly (`{ transaction }`). */
export function pgDriver(url: string): { transaction(queries: readonly PgQuery[]): Promise<PgRow[][]> } {
  return { transaction: (queries) => pgTransaction(url, queries) }
}

/** Jen pro testy a skripty: zavře všechny pooly. */
export async function closePgPools(): Promise<void> {
  const all = [...pools.values()]
  pools.clear()
  await Promise.all(all.map((p) => p.end()))
}
