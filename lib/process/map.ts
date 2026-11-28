import type { WorkItem, WorkItemEvent, WorkItemEventKind, WorkItemNote, WorkItemSide, WorkItemStatus } from './model'

/**
 * Dotazy na Proces (migrace 150) — tentýž text pro klientský prostor
 * (portalDb, RLS + výslovný client_id) i admin. Parametry: $1 client_id,
 * $2 project_id nebo NULL (všechny zakázky klienta).
 */

const memberName = (alias: string) =>
  `COALESCE(NULLIF(btrim(${alias}.name), ''), split_part(${alias}.email, '@', 1))`

export const WORK_ITEMS_SQL = `
  SELECT w.id::text, w.project_id::text, pp.name AS project_name, w.source_message_id::text,
         w.body, w.status, w.reason, w.proposed_by, ${memberName('pm')} AS proposed_name, w.proposed_at,
         w.confirmed_by, ${memberName('cm')} AS confirmed_name, w.confirmed_at, w.updated_at
  FROM portal.work_items w
  JOIN portal.projects pp ON pp.client_id = w.client_id AND pp.id = w.project_id
  LEFT JOIN portal.members pm ON pm.client_id = w.client_id AND pm.id = w.proposed_member_id
  LEFT JOIN portal.members cm ON cm.client_id = w.client_id AND cm.id = w.confirmed_member_id
  WHERE w.client_id = $1 AND ($2::uuid IS NULL OR w.project_id = $2::uuid)
  ORDER BY w.updated_at DESC
  LIMIT 300
`

export const WORK_ITEM_EVENTS_SQL = `
  SELECT e.id::text, e.work_item_id::text, e.actor, ${memberName('m')} AS member_name, e.kind, e.status, e.note, e.created_at
  FROM portal.work_item_events e
  JOIN portal.work_items w ON w.client_id = e.client_id AND w.id = e.work_item_id
  LEFT JOIN portal.members m ON m.client_id = e.client_id AND m.id = e.member_id
  WHERE e.client_id = $1 AND ($2::uuid IS NULL OR w.project_id = $2::uuid)
  ORDER BY e.seq ASC
  LIMIT 2000
`

/** Věty ze záznamů práce (migrace 151) — jen věta a den, délka do portal nikdy nejde. */
export const WORK_NOTES_SQL = `
  SELECT n.id::text, n.work_item_id::text, to_char(n.day, 'YYYY-MM-DD') AS day, n.note
  FROM portal.work_notes n
  WHERE n.client_id = $1 AND ($2::uuid IS NULL OR n.project_id = $2::uuid)
  ORDER BY n.day ASC, n.created_at ASC
  LIMIT 2000
`

type Row = Record<string, unknown>

const iso = (v: unknown): string => new Date(v as string).toISOString()
const isoOrNull = (v: unknown): string | null => (v ? iso(v) : null)
const strOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))

export function toWorkItems(itemRows: Row[], eventRows: Row[], noteRows?: Row[]): WorkItem[] {
  const notes = new Map<string, WorkItemNote[]>()
  for (const r of noteRows ?? []) {
    const key = String(r.work_item_id)
    const list = notes.get(key) ?? []
    list.push({ id: String(r.id), day: String(r.day).slice(0, 10), note: String(r.note) })
    notes.set(key, list)
  }
  const events = new Map<string, WorkItemEvent[]>()
  for (const r of eventRows) {
    const key = String(r.work_item_id)
    const list = events.get(key) ?? []
    list.push({
      id: String(r.id),
      actor: r.actor as WorkItemSide,
      memberName: strOrNull(r.member_name),
      kind: r.kind as WorkItemEventKind,
      status: (r.status as WorkItemStatus | null) ?? null,
      note: strOrNull(r.note),
      createdAt: iso(r.created_at),
    })
    events.set(key, list)
  }
  return itemRows.map((r) => ({
    id: String(r.id),
    projectId: String(r.project_id),
    projectName: String(r.project_name),
    sourceMessageId: strOrNull(r.source_message_id),
    body: String(r.body),
    status: r.status as WorkItemStatus,
    reason: strOrNull(r.reason),
    proposedBy: r.proposed_by as WorkItemSide,
    proposedByName: strOrNull(r.proposed_name),
    proposedAt: iso(r.proposed_at),
    confirmedBy: (r.confirmed_by as WorkItemSide | null) ?? null,
    confirmedByName: strOrNull(r.confirmed_name),
    confirmedAt: isoOrNull(r.confirmed_at),
    updatedAt: iso(r.updated_at),
    events: events.get(String(r.id)) ?? [],
    ...(noteRows ? { notes: notes.get(String(r.id)) ?? [] } : {}),
  }))
}

/** Chybí tabulka (databáze bez migrace 150) — Proces se pak jen neukáže. */
export function isMissingProcess(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code
  return code === '42P01' || code === '42883'
}
