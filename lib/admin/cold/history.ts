import 'server-only'
import { adminDb, q, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { isReached } from '@/lib/admin/cold/metrics'
import { isColdOutcome, isColdStatus, type ColdOutcome, type ColdStatus } from '@/lib/admin/cold/model'
import { addDays, pragueToUtc } from '@/lib/ws/time'

/**
 * Cold calling › Historie: složky po dnech volání, v každém dni podsložky podle
 * nahraného seznamu (souboru) a v nich jednotlivé hovory. Seznam volaný ve víc
 * dnech je v každém z nich; seznam nahraný a ten den nevolaný je ve dni nahrání.
 * Firmy přidané ručně (bez seznamu) mají vlastní složku. Den = Europe/Prague.
 * Nic nového se neukládá: zdrojem je `cold_calls` (jeden řádek na pokus, D-C5).
 */

/** Klíč složky pro firmy bez seznamu (přidané ručně). */
export const COLD_MANUAL_FOLDER = 'rucne'
export const COLD_MANUAL_FOLDER_NAME = 'Přidané ručně'
/** Kolik dní ukázat na jedné stránce Historie. */
export const COLD_HISTORY_DAYS = 30
/** Strop hovorů v jednom dni (víc se za den neudělá). */
const DAY_CALLS_LIMIT = 2000

export type ColdHistoryTotals = { calls: number; reached: number; meetings: number; warm: number; talkS: number }

export type ColdHistoryFolder = ColdHistoryTotals & {
  key: string
  listId: string | null
  name: string
  fileName: string | null
  /** Seznam byl nahraný tento den. */
  uploaded: boolean
}

export type ColdHistoryDay = ColdHistoryTotals & { day: string; folders: ColdHistoryFolder[] }

export type ColdHistoryScreen =
  | { available: false }
  | { available: true; days: ColdHistoryDay[]; olderBefore: string | null }

export type ColdHistoryCall = {
  id: string
  calledAt: string
  outcome: ColdOutcome
  note: string | null
  durationS: number | null
  callerName: string | null
  leadId: string
  company: string
  city: string | null
  contactName: string | null
  status: ColdStatus
}

/** Složka dne: součty (`calls` = počet) a hovory v pořadí, jak šly (`items`). */
export type ColdDayFolder = ColdHistoryFolder & { items: ColdHistoryCall[] }

export type ColdDayScreen =
  | { available: false }
  | {
      available: true
      day: string
      totals: ColdHistoryTotals
      folders: ColdDayFolder[]
      /** Nejbližší starší a novější den, kdy se volalo nebo nahrávalo. */
      prevDay: string | null
      nextDay: string | null
    }

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v))
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))
const zero = (): ColdHistoryTotals => ({ calls: 0, reached: 0, meetings: 0, warm: 0, talkS: 0 })

function add(t: ColdHistoryTotals, outcome: ColdOutcome, n: number, talk: number) {
  t.calls += n
  t.talkS += talk
  if (isReached(outcome)) t.reached += n
  if (outcome === 'meeting') t.meetings += n
  if (outcome === 'warm') t.warm += n
}

export const folderKey = (listId: string | null): string => listId ?? COLD_MANUAL_FOLDER

type FolderAcc = ColdHistoryFolder & { firstAt: string | null }

function folderOf(map: Map<string, FolderAcc>, r: AdminRow): FolderAcc {
  const listId = str(r.list_id)
  const key = folderKey(listId)
  let f = map.get(key)
  if (!f) {
    f = { ...zero(), key, listId, name: str(r.list_name) ?? COLD_MANUAL_FOLDER_NAME, fileName: str(r.file_name), uploaded: false, firstAt: null }
    map.set(key, f)
  }
  return f
}

/** Pořadí složek: jak se ten den volalo (první hovor), nahrané a nevolané nakonec. */
function sortFolders<T extends FolderAcc>(folders: T[]): T[] {
  return folders.sort((a, b) => {
    if (a.firstAt && b.firstAt) return a.firstAt.localeCompare(b.firstAt)
    if (a.firstAt) return -1
    if (b.firstAt) return 1
    return a.name.localeCompare(b.name, 'cs')
  })
}

const strip = <T extends FolderAcc>({ firstAt: _firstAt, ...rest }: T): Omit<T, 'firstAt'> => rest

/**
 * Řádky z dotazu Historie → dny se složkami (čistá funkce, testuje se zvlášť).
 * `kind = 'call'`: součet hovorů dne, seznamu a výsledku; `kind = 'upload'`: nahraný seznam.
 */
export function buildHistoryDays(rows: AdminRow[]): ColdHistoryDay[] {
  const days = new Map<string, Map<string, FolderAcc>>()
  for (const r of rows) {
    const day = String(r.day)
    let folders = days.get(day)
    if (!folders) {
      folders = new Map()
      days.set(day, folders)
    }
    const f = folderOf(folders, r)
    if (r.kind === 'upload') {
      f.uploaded = true
      continue
    }
    if (!isColdOutcome(r.outcome)) continue
    add(f, r.outcome, Number(r.n ?? 0), Number(r.talk ?? 0))
    const first = r.first_at ? iso(r.first_at) : null
    if (first && (!f.firstAt || first < f.firstAt)) f.firstAt = first
  }
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, map]) => {
      const folders = sortFolders([...map.values()])
      const totals = zero()
      for (const f of folders) {
        totals.calls += f.calls
        totals.reached += f.reached
        totals.meetings += f.meetings
        totals.warm += f.warm
        totals.talkS += f.talkS
      }
      return { day, ...totals, folders: folders.map(strip) }
    })
}

/** Dny s hovorem nebo nahraným seznamem, od nejnovějšího; `before` = jen starší než tento den. */
export async function loadColdHistory(before: string | null = null): Promise<ColdHistoryScreen> {
  try {
    const [rows] = await adminDb.batch([
      q`WITH days AS (
          SELECT d FROM (
            SELECT (called_at AT TIME ZONE 'Europe/Prague')::date AS d FROM cold_calls
            UNION
            SELECT (created_at AT TIME ZONE 'Europe/Prague')::date FROM cold_lists
          ) x
          WHERE (${before}::date IS NULL OR d < ${before}::date)
          ORDER BY d DESC
          LIMIT ${COLD_HISTORY_DAYS + 1}
        ),
        calls AS (
          SELECT (c.called_at AT TIME ZONE 'Europe/Prague')::date AS d, l.list_id, c.outcome,
                 count(*)::int AS n, COALESCE(sum(c.duration_s), 0)::int AS talk, min(c.called_at) AS first_at
          FROM cold_calls c JOIN cold_leads l ON l.id = c.lead_id
          WHERE (c.called_at AT TIME ZONE 'Europe/Prague')::date IN (SELECT d FROM days)
          GROUP BY 1, 2, 3
        )
        SELECT 'call' AS kind, to_char(k.d, 'YYYY-MM-DD') AS day, k.list_id, lst.name AS list_name, lst.file_name,
               k.outcome, k.n, k.talk, k.first_at
        FROM calls k LEFT JOIN cold_lists lst ON lst.id = k.list_id
        UNION ALL
        SELECT 'upload', to_char((lst.created_at AT TIME ZONE 'Europe/Prague')::date, 'YYYY-MM-DD'), lst.id, lst.name, lst.file_name,
               NULL, 0, 0, NULL
        FROM cold_lists lst
        WHERE (lst.created_at AT TIME ZONE 'Europe/Prague')::date IN (SELECT d FROM days)`,
    ])
    const all = buildHistoryDays(rows)
    const days = all.slice(0, COLD_HISTORY_DAYS)
    return { available: true, days, olderBefore: all.length > COLD_HISTORY_DAYS ? days[days.length - 1].day : null }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}

/** Jeden den: složky se všemi hovory toho dne v pořadí, jak šly. */
export async function loadColdDay(day: string): Promise<ColdDayScreen> {
  const start = pragueToUtc(day, 0).toISOString()
  const end = pragueToUtc(addDays(day, 1), 0).toISOString()
  try {
    const [calls, uploads, prev, next] = await adminDb.batch([
      q`SELECT c.id, c.called_at, c.outcome, c.note, c.duration_s, cc.name AS caller_name,
               l.id AS lead_id, l.company, l.city, l.contact_name, l.status, l.list_id, lst.name AS list_name, lst.file_name
        FROM cold_calls c
        JOIN cold_leads l ON l.id = c.lead_id
        LEFT JOIN cold_lists lst ON lst.id = l.list_id
        LEFT JOIN cold_callers cc ON cc.id = c.caller_id
        WHERE c.called_at >= ${start}::timestamptz AND c.called_at < ${end}::timestamptz
        ORDER BY c.called_at, c.id
        LIMIT ${DAY_CALLS_LIMIT}`,
      q`SELECT id AS list_id, name AS list_name, file_name FROM cold_lists
        WHERE created_at >= ${start}::timestamptz AND created_at < ${end}::timestamptz
        ORDER BY created_at`,
      q`SELECT to_char(max(d), 'YYYY-MM-DD') AS day FROM (
          SELECT max(called_at AT TIME ZONE 'Europe/Prague')::date AS d FROM cold_calls WHERE called_at < ${start}::timestamptz
          UNION ALL
          SELECT max(created_at AT TIME ZONE 'Europe/Prague')::date FROM cold_lists WHERE created_at < ${start}::timestamptz
        ) x`,
      q`SELECT to_char(min(d), 'YYYY-MM-DD') AS day FROM (
          SELECT min(called_at AT TIME ZONE 'Europe/Prague')::date AS d FROM cold_calls WHERE called_at >= ${end}::timestamptz
          UNION ALL
          SELECT min(created_at AT TIME ZONE 'Europe/Prague')::date FROM cold_lists WHERE created_at >= ${end}::timestamptz
        ) x`,
    ])

    const map = new Map<string, FolderAcc>()
    const callsOf = new Map<string, ColdHistoryCall[]>()
    const totals = zero()
    for (const r of calls) {
      if (!isColdOutcome(r.outcome)) continue
      const f = folderOf(map, r)
      const durationS = r.duration_s === null || r.duration_s === undefined ? null : Number(r.duration_s)
      const calledAt = iso(r.called_at)
      add(f, r.outcome, 1, durationS ?? 0)
      add(totals, r.outcome, 1, durationS ?? 0)
      if (!f.firstAt) f.firstAt = calledAt
      const list = callsOf.get(f.key) ?? []
      list.push({
        id: String(r.id),
        calledAt,
        outcome: r.outcome,
        note: str(r.note),
        durationS,
        callerName: str(r.caller_name),
        leadId: String(r.lead_id),
        company: String(r.company),
        city: str(r.city),
        contactName: str(r.contact_name),
        status: isColdStatus(r.status) ? r.status : 'new',
      })
      callsOf.set(f.key, list)
    }
    for (const r of uploads) folderOf(map, r).uploaded = true

    const folders = sortFolders([...map.values()]).map((f) => ({ ...strip(f), items: callsOf.get(f.key) ?? [] }))
    return {
      available: true,
      day,
      totals,
      folders,
      prevDay: str(prev[0]?.day),
      nextDay: str(next[0]?.day),
    }
  } catch (err) {
    if (isMissingSchema(err)) return { available: false }
    throw err
  }
}
