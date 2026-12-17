// Náhrada `neon()` z @neondatabase/serverless pro skripty (R-200).
//
// Skripty volají `neon(url)` a pak `sql.query(text, params)` a
// `sql.transaction([sql.query(…), …])`. Tenhle modul dává totéž rozhraní nad
// knihovnou `pg`, takže funguje proti Supabase (pooler) i proti Neonu během
// přechodu. TLS se ověřuje vždy: Supabase vlastní CA z `lib/pg/ca.ts`,
// ostatní hosty systémovými CA. Lokální databáze bez TLS.
//
//   import { neon } from './lib/pg-neon.mjs'            (ESM)
//   const { neon } = require('./lib/pg-neon.mjs')       (CJS, Node 22.12+)

import pg from 'pg'
import { SUPABASE_ROOT_CA } from '../../lib/pg/ca.ts'

const LOCAL = new Set(['localhost', '127.0.0.1', '::1'])

export function clientConfig(url) {
  const parsed = new URL(url)
  parsed.searchParams.delete('sslmode')
  parsed.searchParams.delete('channel_binding')
  const supabase = /\.supabase\.(com|co)$/.test(parsed.hostname)
  const ca = process.env.DATABASE_CA_CERT || (supabase ? SUPABASE_ROOT_CA : undefined)
  return {
    connectionString: parsed.toString(),
    max: 1,
    allowExitOnIdle: true,
    connectionTimeoutMillis: 15_000,
    ssl: LOCAL.has(parsed.hostname) ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
  }
}

/**
 * Připojení role aplikace odvozené z připojení vlastníka. U poolera Supabase
 * musí jméno nést ref projektu (`ws_app.<ref>`) a aplikace jde přes
 * transakční režim na portu 6543 (serverless, krátká spojení). Jinde jen
 * vymění jméno a heslo.
 */
export function appRoleUrl(ownerUrl, role, password) {
  const url = new URL(ownerUrl)
  const pooler = /\.pooler\.supabase\.com$/.test(url.hostname)
  const ref = pooler ? decodeURIComponent(url.username).split('.')[1] : undefined
  url.username = ref ? `${role}.${ref}` : role
  url.password = password
  if (pooler) url.port = '6543'
  return url.toString()
}

/** Líný dotaz: provede se při `await`, nebo jako součást `transaction`. */
function lazy(pool, text, params) {
  let promise
  return {
    text,
    params,
    then(resolve, reject) {
      promise ??= pool.query(text, params).then((r) => r.rows)
      return promise.then(resolve, reject)
    },
  }
}

export function neon(url) {
  if (!url) throw new Error('pg-neon: chybí adresa databáze')
  const pool = new pg.Pool(clientConfig(url))
  pool.on('error', (err) => console.error('[db] spojení selhalo:', err.message))

  const sql = (strings, ...values) => {
    let text = strings[0]
    for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`
    return lazy(pool, text, values)
  }
  sql.query = (text, params = []) => lazy(pool, text, params)
  sql.transaction = async (queries) => {
    const list = typeof queries === 'function' ? queries(sql) : queries
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const out = []
      for (const q of list) out.push((await client.query(q.text, q.params ?? [])).rows)
      await client.query('COMMIT')
      return out
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  }
  sql.end = () => pool.end()
  return sql
}
