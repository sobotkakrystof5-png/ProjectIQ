import 'server-only'
import { adminDb, q, type AdminQuery, type AdminRow } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { loadParts, type BatchPart } from '@/lib/admin/batch-parts'
import { nameStems, stemsPattern } from '@/lib/admin/diary/link-match'
import {
  DIARY_ITEMS_PER_DAY_MAX,
  DIARY_PRIORITY_MAX,
  emptyDiaryDay,
  isDiaryLinkKind,
  isDiarySource,
  isDiaryStatus,
  type DiaryDay,
  type DiaryItem,
  type DiaryLink,
  type DiarySource,
  type DiaryStatus,
} from '@/lib/admin/diary/model'

/**
 * Efektivita — deník a úkolníček (R-189, migrace 175). Čtení jako část dávky
 * (R-092), zápisy jedním požadavkem a ke každé změně cesta zpět (Zpět v toastu).
 * Bez migrace 175 čtení vrátí `available: false` a zápis českou hlášku.
 */

export const MISSING_175 = 'Deník čeká na nastavení databáze (migrace 175).'

export type DiaryResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const ITEM_COLS = `id::text AS id, to_char(day, 'YYYY-MM-DD') AS day, text, is_priority, position, status, done_at,
  moved_count, moved_from::text AS moved_from, source, scan_id::text AS scan_id, uncertain,
  link_kind, link_id::text AS link_id, link_label, link_state`

const DAY_COLS = `to_char(day, 'YYYY-MM-DD') AS day, notes, rating, rating_good, rating_bad, planned_at`

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v))
const textOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))

export function mapDiaryItems(rows: AdminRow[]): DiaryItem[] {
  return rows.flatMap((r) => {
    if (!isDiaryStatus(r.status) || !isDiarySource(r.source)) return []
    const link: DiaryLink | null =
      isDiaryLinkKind(r.link_kind) && r.link_id && (r.link_state === 'suggested' || r.link_state === 'confirmed')
        ? { kind: r.link_kind, id: String(r.link_id), label: String(r.link_label ?? ''), state: r.link_state }
        : null
    return [
      {
        id: String(r.id),
        day: String(r.day),
        text: String(r.text),
        isPriority: r.is_priority === true,
        position: Number(r.position ?? 0),
        status: r.status,
        doneAt: r.done_at ? iso(r.done_at) : null,
        movedCount: Number(r.moved_count ?? 0),
        movedFrom: textOrNull(r.moved_from),
        source: r.source,
        scanId: textOrNull(r.scan_id),
        uncertain: r.uncertain === true,
        link,
      },
    ]
  })
}

export function mapDiaryDay(r: AdminRow): DiaryDay {
  return {
    day: String(r.day),
    notes: textOrNull(r.notes),
    rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
    ratingGood: textOrNull(r.rating_good),
    ratingBad: textOrNull(r.rating_bad),
    plannedAt: r.planned_at ? iso(r.planned_at) : null,
  }
}

export function diaryItemsQuery(days: readonly string[]): AdminQuery {
  return {
    text: `SELECT ${ITEM_COLS} FROM diary_items WHERE day = ANY($1::date[]) ORDER BY day, is_priority DESC, position, created_at`,
    params: [[...days]],
  }
}

export function diaryDaysQuery(days: readonly string[]): AdminQuery {
  return { text: `SELECT ${DAY_COLS} FROM diary_days WHERE day = ANY($1::date[])`, params: [[...days]] }
}

export type DiaryDays = {
  available: boolean
  days: Record<string, DiaryDay>
  items: Record<string, DiaryItem[]>
}

/** Část dávky: dny a jejich úkoly. Bez migrace 175 `available: false`. */
export function diaryDaysPart(days: readonly string[]): BatchPart<DiaryDays> {
  const empty = (available: boolean): DiaryDays => ({
    available,
    days: Object.fromEntries(days.map((d) => [d, emptyDiaryDay(d)])),
    items: Object.fromEntries(days.map((d) => [d, []])),
  })
  return {
    queries: [diaryDaysQuery(days), diaryItemsQuery(days)],
    map: ([dayRows, itemRows]) => {
      const out = empty(true)
      for (const r of dayRows ?? []) out.days[String(r.day)] = mapDiaryDay(r)
      for (const item of mapDiaryItems(itemRows ?? [])) (out.items[item.day] ??= []).push(item)
      return out
    },
    onError: (err) => {
      if (isMissingSchema(err)) return empty(false)
      throw err
    },
  }
}

export async function loadDiaryDays(days: readonly string[]): Promise<DiaryDays> {
  const [data] = await loadParts([diaryDaysPart(days)] as const)
  return data
}

async function guard<R>(fn: () => Promise<R>): Promise<R | { ok: false; error: string }> {
  try {
    return await fn()
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING_175 }
    throw err
  }
}

// ── Odkazy na kontakt nebo zakázku (návrh) ───────────────────────────────────

/** Dva dotazy na jeden text úkolu: nejbližší kontakt a otevřená zakázka podle kmene jména. */
function linkQueries(pattern: string): AdminQuery[] {
  return [
    q`SELECT id::text AS id, display_name AS name, company FROM contacts
      WHERE merged_into IS NULL AND (display_name ~* ${pattern} OR coalesce(company, '') ~* ${pattern})
      ORDER BY last_seen_at DESC NULLS LAST, display_name LIMIT 1`,
    q`SELECT id::text AS id, client_name AS name FROM projects
      WHERE status NOT IN ('done', 'paid') AND coalesce(client_name, '') ~* ${pattern}
      ORDER BY created_at DESC LIMIT 1`,
  ]
}

function pickLink(contact: AdminRow | undefined, project: AdminRow | undefined): DiaryLink | null {
  if (contact) {
    const name = String(contact.name)
    const company = textOrNull(contact.company)
    const label = company && company !== name ? `${name} · ${company}` : name
    return { kind: 'contact', id: String(contact.id), label: label.slice(0, 200), state: 'suggested' }
  }
  if (project) return { kind: 'project', id: String(project.id), label: `Zakázka ${String(project.name)}`.slice(0, 200), state: 'suggested' }
  return null
}

/**
 * Návrhy odkazů pro víc textů jedním požadavkem. Text bez jména nebo bez
 * shody dostane `null`. Chyba (třeba chybějící tabulka kontaktů) = bez návrhu.
 */
export async function suggestDiaryLinks(texts: readonly string[]): Promise<(DiaryLink | null)[]> {
  const patterns = texts.map((t) => stemsPattern(nameStems(t)))
  const queries = patterns.flatMap((p) => (p ? linkQueries(p) : []))
  if (queries.length === 0) return texts.map(() => null)
  let rows: AdminRow[][]
  try {
    rows = await adminDb.batch(queries)
  } catch {
    return texts.map(() => null)
  }
  let at = 0
  return patterns.map((p) => {
    if (!p) return null
    const [contacts, projects] = [rows[at], rows[at + 1]]
    at += 2
    return pickLink(contacts?.[0], projects?.[0])
  })
}

// ── Úkoly ────────────────────────────────────────────────────────────────────

export type NewDiaryItem = {
  text: string
  isPriority?: boolean
  uncertain?: boolean
  link?: DiaryLink | null
  movedCount?: number
  movedFrom?: string | null
  /** Jiný zdroj než celé dávky (přesun zachová fotku i diktát). */
  source?: DiarySource
  scanId?: string | null
}

type PreparedInsert = { queries: AdminQuery[]; demoted: number }

/**
 * Připraví vložení úkolů na konec dne: zkontroluje strop, priority nad limit
 * převede na obyčejné úkoly a doplní návrhy odkazů. Dotazy se pošlou až
 * s ostatními změnami, ať je zápis jeden požadavek (přesun je atomický).
 */
async function prepareInsert(
  day: string,
  items: readonly NewDiaryItem[],
  source: DiarySource,
  options: { scanId?: string | null; suggestLinks?: boolean },
): Promise<DiaryResult<PreparedInsert>> {
  const [counts] = await adminDb.batch([
    q`SELECT count(*)::int AS n, count(*) FILTER (WHERE is_priority AND status <> 'dropped')::int AS p,
        coalesce(max(position), -1)::int AS last
      FROM diary_items WHERE day = ${day}::date AND status <> 'moved'`,
  ])
  const n = Number(counts[0]?.n ?? 0)
  if (n + items.length > DIARY_ITEMS_PER_DAY_MAX) {
    return { ok: false, error: `Na jeden den jde nejvýš ${DIARY_ITEMS_PER_DAY_MAX} úkolů.` }
  }
  let freePriorities = Math.max(0, DIARY_PRIORITY_MAX - Number(counts[0]?.p ?? 0))
  let demoted = 0
  const links =
    options.suggestLinks === false
      ? items.map((i) => i.link ?? null)
      : (await suggestDiaryLinks(items.map((i) => i.text))).map((l, k) => items[k].link ?? l)
  let position = Number(counts[0]?.last ?? -1)
  const queries = items.map((item, k): AdminQuery => {
    let priority = item.isPriority === true
    if (priority && freePriorities === 0) {
      priority = false
      demoted++
    } else if (priority) freePriorities--
    position++
    const link = links[k]
    return {
      text: `INSERT INTO diary_items (day, text, is_priority, position, source, scan_id, uncertain, moved_count, moved_from,
               link_kind, link_id, link_label, link_state)
             VALUES ($1::date, $2, $3, $4, $5, (SELECT id FROM diary_scans WHERE id = $6::uuid), $7, $8, $9::uuid,
               $10, $11::uuid, $12, $13)
             RETURNING ${ITEM_COLS}`,
      params: [
        day,
        item.text,
        priority,
        position,
        item.source ?? source,
        item.scanId !== undefined ? item.scanId : (options.scanId ?? null),
        item.uncertain === true,
        item.movedCount ?? 0,
        item.movedFrom ?? null,
        link?.kind ?? null,
        link?.id ?? null,
        link?.label ?? null,
        link?.state ?? null,
      ],
    }
  })
  return { ok: true, queries, demoted }
}

/**
 * Přidá úkoly na den na konec seznamu. Priorit nad limit se uloží jako
 * obyčejné úkoly (a řekne se to v `demoted`).
 */
export async function addDiaryItems(
  day: string,
  items: readonly NewDiaryItem[],
  source: DiarySource,
  options: { scanId?: string | null; suggestLinks?: boolean } = {},
): Promise<DiaryResult<{ items: DiaryItem[]; demoted: number }>> {
  return guard(async () => {
    if (items.length === 0) return { ok: true, items: [], demoted: 0 }
    const prepared = await prepareInsert(day, items, source, options)
    if (!prepared.ok) return prepared
    const rows = await adminDb.batch(prepared.queries)
    return { ok: true, items: mapDiaryItems(rows.flat()), demoted: prepared.demoted }
  })
}

/** Stav před změnou — pro Zpět. */
export type DiaryItemSnapshot = { id: string; status: DiaryStatus; doneAt: string | null }

/** Odškrtnout, vrátit do „čeká" nebo zahodit. Přesunutý úkol se tu nemění. */
export async function setDiaryItemStatus(
  id: string,
  status: 'open' | 'done' | 'dropped',
): Promise<DiaryResult<{ item: DiaryItem; before: DiaryItemSnapshot }>> {
  return guard(async () => {
    const [before, after] = await adminDb.batch([
      q`SELECT id::text AS id, status, done_at FROM diary_items WHERE id = ${id}::uuid AND status <> 'moved'`,
      {
        text: `UPDATE diary_items SET status = $2,
                 done_at = CASE WHEN $2 = 'done' THEN coalesce(done_at, now()) ELSE NULL END, updated_at = now()
               WHERE id = $1::uuid AND status <> 'moved' RETURNING ${ITEM_COLS}`,
        params: [id, status],
      },
    ])
    const [item] = mapDiaryItems(after)
    const prev = before[0]
    if (!item || !prev || !isDiaryStatus(prev.status)) return { ok: false, error: 'Úkol už neexistuje nebo je přesunutý.' }
    return { ok: true, item, before: { id, status: prev.status, doneAt: prev.done_at ? iso(prev.done_at) : null } }
  })
}

/** Zpět u změny stavu: vrátí stav i čas odškrtnutí. */
export async function restoreDiaryItemStatus(s: DiaryItemSnapshot): Promise<DiaryResult> {
  return guard(async () => {
    if (s.status === 'moved') return { ok: false, error: 'Přesunutý úkol se takhle nevrací.' }
    const [rows] = await adminDb.batch([
      q`UPDATE diary_items SET status = ${s.status}, done_at = ${s.status === 'done' ? s.doneAt : null}::timestamptz, updated_at = now()
        WHERE id = ${s.id}::uuid AND status <> 'moved' RETURNING id`,
    ])
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Úkol už neexistuje.' }
  })
}

export type DiaryItemPatch = { text?: string; isPriority?: boolean }

/** Úprava textu nebo priority. Před změnou vrátí původní hodnoty pro Zpět. */
export async function updateDiaryItem(
  id: string,
  patch: DiaryItemPatch,
): Promise<DiaryResult<{ item: DiaryItem; before: Required<DiaryItemPatch> }>> {
  return guard(async () => {
    const [current] = await adminDb.batch([{ text: `SELECT ${ITEM_COLS} FROM diary_items WHERE id = $1::uuid`, params: [id] }])
    const [item] = mapDiaryItems(current)
    if (!item) return { ok: false, error: 'Úkol už neexistuje.' }
    if (patch.isPriority === true && !item.isPriority) {
      const [countRows] = await adminDb.batch([
        q`SELECT count(*)::int AS p FROM diary_items
          WHERE day = ${item.day}::date AND is_priority AND status NOT IN ('dropped', 'moved')`,
      ])
      if (Number(countRows[0]?.p ?? 0) >= DIARY_PRIORITY_MAX) {
        return { ok: false, error: `Priority jsou nejvýš ${DIARY_PRIORITY_MAX} na den. Nejdřív jednu zrušte.` }
      }
    }
    const [rows] = await adminDb.batch([
      {
        text: `UPDATE diary_items SET text = coalesce($2, text), is_priority = coalesce($3, is_priority),
                 uncertain = CASE WHEN $2 IS NULL THEN uncertain ELSE false END, updated_at = now()
               WHERE id = $1::uuid RETURNING ${ITEM_COLS}`,
        params: [id, patch.text ?? null, patch.isPriority ?? null],
      },
    ])
    const [updated] = mapDiaryItems(rows)
    if (!updated) return { ok: false, error: 'Úkol už neexistuje.' }
    return { ok: true, item: updated, before: { text: item.text, isPriority: item.isPriority } }
  })
}

/** Smaže úkol (jen ten, co čeká nebo je zahozený) a vrátí ho celý pro Zpět. */
export async function deleteDiaryItem(id: string): Promise<DiaryResult<{ item: DiaryItem }>> {
  return guard(async () => {
    const [rows] = await adminDb.batch([
      { text: `DELETE FROM diary_items WHERE id = $1::uuid RETURNING ${ITEM_COLS}`, params: [id] },
    ])
    const [item] = mapDiaryItems(rows)
    return item ? { ok: true, item } : { ok: false, error: 'Úkol už neexistuje.' }
  })
}

/** Zpět u smazání: vloží úkol se stejným id. */
export async function restoreDiaryItem(i: DiaryItem): Promise<DiaryResult> {
  return guard(async () => {
    await adminDb.batch([
      {
        text: `INSERT INTO diary_items (id, day, text, is_priority, position, status, done_at, moved_count, moved_from,
                 source, scan_id, uncertain, link_kind, link_id, link_label, link_state)
               SELECT $1::uuid, $2::date, $3, $4, $5, $6, $7::timestamptz, $8,
                 (SELECT id FROM diary_items WHERE id = $9::uuid), $10,
                 (SELECT id FROM diary_scans WHERE id = $11::uuid), $12, $13, $14::uuid, $15, $16
               ON CONFLICT (id) DO NOTHING`,
        params: [
          i.id,
          i.day,
          i.text,
          i.isPriority,
          i.position,
          i.status,
          i.status === 'done' ? i.doneAt : null,
          i.movedCount,
          i.movedFrom,
          i.source,
          i.scanId,
          i.uncertain,
          i.link?.kind ?? null,
          i.link?.id ?? null,
          i.link?.label ?? null,
          i.link?.state ?? null,
        ],
      },
    ])
    return { ok: true }
  })
}

/** Nové pořadí úkolů dne (id v pořadí shora). Cizí id se ignorují. */
export async function reorderDiaryItems(day: string, ids: readonly string[]): Promise<DiaryResult> {
  return guard(async () => {
    await adminDb.batch([
      q`UPDATE diary_items d SET position = o.pos - 1, updated_at = now()
        FROM unnest(${[...ids]}::uuid[]) WITH ORDINALITY AS o(id, pos)
        WHERE d.id = o.id AND d.day = ${day}::date`,
    ])
    return { ok: true }
  })
}

// ── Přesun nesplněných na jiný den ───────────────────────────────────────────

export type DiaryMoveOk = { moved: DiaryItem[]; originals: string[] }

/**
 * Přesune čekající úkoly na `toDay`: původní řádek dostane stav `moved`
 * (archiv dne ukazuje pravdu), na cílový den vznikne nový s počítadlem
 * přesunů o jedna vyšším. Priorita se přenese, dokud je na cílovém dni místo.
 */
export async function moveDiaryItems(ids: readonly string[], toDay: string): Promise<DiaryResult<DiaryMoveOk>> {
  return guard(async () => {
    if (ids.length === 0) return { ok: true, moved: [], originals: [] }
    const [sourceRows] = await adminDb.batch([
      {
        text: `SELECT ${ITEM_COLS} FROM diary_items WHERE id = ANY($1::uuid[]) AND status = 'open' AND day <> $2::date
               ORDER BY is_priority DESC, position`,
        params: [[...ids], toDay],
      },
    ])
    const sources = mapDiaryItems(sourceRows)
    if (sources.length === 0) return { ok: false, error: 'Není co přesunout, úkoly už jsou hotové nebo přesunuté.' }
    const prepared = await prepareInsert(
      toDay,
      sources.map((s) => ({
        text: s.text,
        isPriority: s.isPriority,
        uncertain: s.uncertain,
        link: s.link,
        movedCount: s.movedCount + 1,
        movedFrom: s.id,
        source: s.source,
        scanId: s.scanId,
      })),
      'typed',
      { suggestLinks: false },
    )
    if (!prepared.ok) return prepared
    const rows = await adminDb.batch([
      ...prepared.queries,
      q`UPDATE diary_items SET status = 'moved', updated_at = now() WHERE id = ANY(${sources.map((s) => s.id)}::uuid[]) AND status = 'open'`,
    ])
    const moved = mapDiaryItems(rows.slice(0, prepared.queries.length).flat())
    return { ok: true, moved, originals: sources.map((s) => s.id) }
  })
}

/** Zpět u přesunu: smaže nové řádky a původní vrátí do „čeká". */
export async function undoMoveDiaryItems(movedIds: readonly string[], originalIds: readonly string[]): Promise<DiaryResult> {
  return guard(async () => {
    await adminDb.batch([
      q`DELETE FROM diary_items WHERE id = ANY(${[...movedIds]}::uuid[]) AND moved_from = ANY(${[...originalIds]}::uuid[])`,
      q`UPDATE diary_items SET status = 'open', updated_at = now() WHERE id = ANY(${[...originalIds]}::uuid[]) AND status = 'moved'`,
    ])
    return { ok: true }
  })
}

// ── Odkaz ────────────────────────────────────────────────────────────────────

/** Potvrdit navržený odkaz, nebo ho odebrat (`null`). Vrátí původní odkaz pro Zpět. */
export async function setDiaryItemLink(
  id: string,
  action: 'confirm' | 'remove',
): Promise<DiaryResult<{ before: DiaryLink | null }>> {
  return guard(async () => {
    const [current, rows] = await adminDb.batch([
      { text: `SELECT ${ITEM_COLS} FROM diary_items WHERE id = $1::uuid`, params: [id] },
      action === 'confirm'
        ? q`UPDATE diary_items SET link_state = 'confirmed', updated_at = now() WHERE id = ${id}::uuid AND link_id IS NOT NULL RETURNING id`
        : q`UPDATE diary_items SET link_kind = NULL, link_id = NULL, link_label = NULL, link_state = NULL, updated_at = now()
            WHERE id = ${id}::uuid RETURNING id`,
    ])
    const [item] = mapDiaryItems(current)
    if (!item || rows.length === 0) return { ok: false, error: 'Úkol už neexistuje.' }
    return { ok: true, before: item.link }
  })
}

export async function restoreDiaryItemLink(id: string, link: DiaryLink | null): Promise<DiaryResult> {
  return guard(async () => {
    await adminDb.batch([
      q`UPDATE diary_items SET link_kind = ${link?.kind ?? null}, link_id = ${link?.id ?? null}::uuid,
          link_label = ${link?.label ?? null}, link_state = ${link?.state ?? null}, updated_at = now()
        WHERE id = ${id}::uuid`,
    ])
    return { ok: true }
  })
}

// ── Den: poznámky, hodnocení, naplánováno ────────────────────────────────────

export type DiaryDayPatch = {
  notes?: string | null
  rating?: number | null
  ratingGood?: string | null
  ratingBad?: string | null
}

/** Uloží jen zadaná pole dne (ostatní nechá). Vrátí den před změnou pro Zpět. */
export async function saveDiaryDay(day: string, patch: DiaryDayPatch): Promise<DiaryResult<{ day: DiaryDay; before: DiaryDay }>> {
  return guard(async () => {
    const has = (k: keyof DiaryDayPatch) => Object.prototype.hasOwnProperty.call(patch, k)
    const [beforeRows, afterRows] = await adminDb.batch([
      { text: `SELECT ${DAY_COLS} FROM diary_days WHERE day = $1::date`, params: [day] },
      {
        text: `INSERT INTO diary_days (day, notes, rating, rating_good, rating_bad)
               VALUES ($1::date, $3, $5::smallint, $7, $9)
               ON CONFLICT (day) DO UPDATE SET
                 notes = CASE WHEN $2 THEN EXCLUDED.notes ELSE diary_days.notes END,
                 rating = CASE WHEN $4 THEN EXCLUDED.rating ELSE diary_days.rating END,
                 rating_good = CASE WHEN $6 THEN EXCLUDED.rating_good ELSE diary_days.rating_good END,
                 rating_bad = CASE WHEN $8 THEN EXCLUDED.rating_bad ELSE diary_days.rating_bad END,
                 updated_at = now()
               RETURNING ${DAY_COLS}`,
        params: [
          day,
          has('notes'),
          patch.notes ?? null,
          has('rating'),
          patch.rating ?? null,
          has('ratingGood'),
          patch.ratingGood ?? null,
          has('ratingBad'),
          patch.ratingBad ?? null,
        ],
      },
    ])
    return {
      ok: true,
      day: mapDiaryDay(afterRows[0]),
      before: beforeRows[0] ? mapDiaryDay(beforeRows[0]) : emptyDiaryDay(day),
    }
  })
}

/** „Zítřek je naplánovaný" (nebo zpět na nenaplánovaný). */
export async function setDiaryDayPlanned(day: string, planned: boolean, at: Date = new Date()): Promise<DiaryResult<{ plannedAt: string | null }>> {
  return guard(async () => {
    const [rows] = await adminDb.batch([
      q`INSERT INTO diary_days (day, planned_at) VALUES (${day}::date, ${planned ? at.toISOString() : null}::timestamptz)
        ON CONFLICT (day) DO UPDATE SET planned_at = EXCLUDED.planned_at, updated_at = now()
        RETURNING planned_at`,
    ])
    return { ok: true, plannedAt: rows[0]?.planned_at ? iso(rows[0].planned_at) : null }
  })
}
