import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import type { BatchPart } from '@/lib/admin/batch-parts'
import type { ColdResult } from '@/lib/admin/cold/calls'
import { isColdAdjustmentKind, type ColdAdjustment, type ColdAdjustmentKind } from '@/lib/admin/cold/adjustments-model'

/**
 * Ruční úpravy čísel v cold callingu (migrace 173). Zápis, smazání se Zpět
 * a čtení jako část dávky; bez tabulky čtení vrátí prázdno a zápis českou hlášku.
 */

export const MISSING_173 = 'Ruční úpravy čekají na nastavení databáze (migrace 173).'

/** Víc řádků Přehled neukáže; součty jdou ze všech. */
const MAX_ROWS = 5_000

export function adjustmentsQuery(): AdminQuery {
  return q`SELECT id::text AS id, to_char(day, 'YYYY-MM-DD') AS day, kind, delta, caller_id::text AS caller_id, note, created_at
    FROM cold_adjustments ORDER BY day DESC, created_at DESC LIMIT ${MAX_ROWS}`
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v))

export function mapAdjustments(rows: AdminRow[]): ColdAdjustment[] {
  return rows.flatMap((r) => {
    const delta = Number(r.delta)
    if (!isColdAdjustmentKind(r.kind) || !Number.isInteger(delta) || delta === 0) return []
    return [
      {
        id: String(r.id),
        day: String(r.day),
        kind: r.kind,
        delta,
        callerId: r.caller_id ? String(r.caller_id) : null,
        note: r.note ? String(r.note) : null,
        createdAt: iso(r.created_at),
      },
    ]
  })
}

/** Část dávky; bez migrace 173 prázdný seznam, jiná chyba jde dál. */
export const adjustmentsPart: BatchPart<ColdAdjustment[]> = {
  queries: [adjustmentsQuery()],
  map: ([rows]) => mapAdjustments(rows ?? []),
  onError: (err) => {
    if (isMissingSchema(err)) return []
    throw err
  },
}

export type ColdAdjustmentInput = {
  day: string
  kind: ColdAdjustmentKind
  delta: number
  callerId: string | null
  note: string | null
}

export async function addColdAdjustment(a: ColdAdjustmentInput): Promise<ColdResult<{ adjustment: ColdAdjustment }>> {
  try {
    const [rows] = await adminDb.batch([
      q`INSERT INTO cold_adjustments (day, kind, delta, caller_id, note)
        SELECT ${a.day}::date, ${a.kind}, ${a.delta}, c.id, ${a.note}
        FROM (SELECT NULL) x LEFT JOIN cold_callers c ON c.id = ${a.callerId}::uuid
        RETURNING id::text AS id, to_char(day, 'YYYY-MM-DD') AS day, kind, delta, caller_id::text AS caller_id, note, created_at`,
    ])
    const [adjustment] = mapAdjustments(rows)
    if (!adjustment) return { ok: false, error: 'Úpravu se nepodařilo uložit.' }
    return { ok: true, adjustment }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING_173 }
    throw err
  }
}

/** Smaže úpravu a vrátí ji celou, ať ji Zpět může vložit znovu. */
export async function deleteColdAdjustment(id: string): Promise<ColdResult<{ adjustment: ColdAdjustment }>> {
  try {
    const [rows] = await adminDb.batch([
      q`DELETE FROM cold_adjustments WHERE id = ${id}
        RETURNING id::text AS id, to_char(day, 'YYYY-MM-DD') AS day, kind, delta, caller_id::text AS caller_id, note, created_at`,
    ])
    const [adjustment] = mapAdjustments(rows)
    if (!adjustment) return { ok: false, error: 'Úprava už neexistuje.' }
    return { ok: true, adjustment }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING_173 }
    throw err
  }
}

/** Zpět u smazání: vloží úpravu se stejným id (volající, který mezitím zmizel, se vynechá). */
export async function restoreColdAdjustment(a: ColdAdjustment): Promise<ColdResult> {
  try {
    await adminDb.batch([
      q`INSERT INTO cold_adjustments (id, day, kind, delta, caller_id, note, created_at)
        SELECT ${a.id}::uuid, ${a.day}::date, ${a.kind}, ${a.delta}, c.id, ${a.note}, ${a.createdAt}::timestamptz
        FROM (SELECT NULL) x LEFT JOIN cold_callers c ON c.id = ${a.callerId}::uuid
        ON CONFLICT (id) DO NOTHING`,
    ])
    return { ok: true }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING_173 }
    throw err
  }
}
