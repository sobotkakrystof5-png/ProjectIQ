import 'server-only'
import { adminDb, batchTolerant, type AdminQuery, type AdminRow } from './db'

/**
 * Část obrazovky, která jde načíst ve společné dávce s ostatními (Z4, G2).
 *
 * Každý loader dřív dělal vlastní `adminDb.batch` v try/catch. Na jedné
 * obrazovce jich běželo sedm až deset vedle sebe a pak ještě další vlna, takže
 * detail zakázky stál přes deset požadavků do databáze. Část nese dotazy,
 * mapování výsledku a to, co vrátit, když selže (chybějící migrace) — a
 * `loadParts` z nich pošle jeden požadavek.
 */
export type BatchPart<T> = {
  readonly queries: readonly AdminQuery[]
  map(rows: AdminRow[][]): T
  /** Co vrátit, když část selže. Vyhodí-li, chyba jde dál (jako dřív `throw err`). */
  onError(err: unknown): T
  /** Při chybě zkusit dotazy jednotlivě a rozbitý nechat prázdný (jako `batchTolerant`). */
  readonly tolerant?: boolean
}

type Results<P extends readonly BatchPart<unknown>[]> = { -readonly [K in keyof P]: P[K] extends BatchPart<infer R> ? R : never }

/** Jedna část samostatně — pro místa, která potřebují jen ji. */
export async function runPart<T>(part: BatchPart<T>): Promise<T> {
  try {
    const rows = part.tolerant ? await batchTolerant([...part.queries]) : await adminDb.batch([...part.queries])
    return part.map(rows)
  } catch (err) {
    return part.onError(err)
  }
}

/**
 * Všechny části jedním požadavkem. Běžný případ je jedno kolo; když transakce
 * selže (na databázi chybí migrace některé části), každá část se načte zvlášť
 * a ta rozbitá vrátí svůj `onError` — stejně jako dřív samostatné loadery.
 */
export async function loadParts<const P extends readonly BatchPart<unknown>[]>(parts: P): Promise<Results<P>> {
  const all = parts.flatMap((p) => p.queries)
  let rows: AdminRow[][]
  try {
    rows = await adminDb.batch(all)
  } catch {
    return (await Promise.all(parts.map((p) => runPart(p)))) as Results<P>
  }
  let at = 0
  return parts.map((part) => {
    const slice = rows.slice(at, (at += part.queries.length))
    try {
      return part.map(slice)
    } catch (err) {
      return part.onError(err)
    }
  }) as Results<P>
}

/** Část bez dotazů s pevnou hodnotou — třeba když vlastní projekt prostor nemá. */
export function constPart<T>(value: T): BatchPart<T> {
  return { queries: [], map: () => value, onError: () => value }
}
