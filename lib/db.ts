import { pgTransaction, type PgQuery } from './pg/client'

/**
 * Dotazy adminu do schématu `public` (`DATABASE_URL`, role `admin_app`).
 *
 * Rozhraní zůstalo stejné jako u dřívějšího Neon HTTP ovladače, aby se ~60 souborů
 * nemuselo měnit: `sql\`… ${x}\`` vrátí řádky, `sql.query(text, params)` totéž
 * s hotovým textem, `sql.transaction([...])` víc dotazů v jedné transakci.
 * Dotaz se provede hned; `transaction` bere dotazy jako `{ text, params }`
 * (z `sqlQuery` nebo `q` v `lib/admin/db.ts`), ne rozběhnuté sliby.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- řádky nemají schéma, volající si je typují sami
type Rows = Record<string, any>[]

function url(): string {
  const value = process.env.DATABASE_URL
  if (!value) throw new Error('Chybí DATABASE_URL — admin konzole bez databáze neběží.')
  return value
}

/** Parametrizovaný dotaz: sqlQuery`… WHERE id = ${id}` → `… WHERE id = $1`. */
export function sqlQuery(strings: TemplateStringsArray, ...values: unknown[]): PgQuery {
  let text = strings[0]
  for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`
  return { text, params: values }
}

export type Sql = {
  (strings: TemplateStringsArray, ...values: unknown[]): Promise<Rows>
  query(text: string, params?: readonly unknown[]): Promise<Rows>
  transaction(queries: readonly PgQuery[]): Promise<Rows[]>
}

const run = async (query: PgQuery): Promise<Rows> => (await pgTransaction(url(), [query]))[0] as Rows

export const sql: Sql = Object.assign(
  (strings: TemplateStringsArray, ...values: unknown[]) => run(sqlQuery(strings, ...values)),
  {
    query: (text: string, params: readonly unknown[] = []) => run({ text, params }),
    transaction: async (queries: readonly PgQuery[]) => (await pgTransaction(url(), queries)) as Rows[],
  },
)
