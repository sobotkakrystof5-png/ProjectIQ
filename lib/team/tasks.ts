import 'server-only'
import { teamDb, tq, type TeamRow } from './db'
import { TASK_EVENT_KINDS, TASK_STATUSES, type TaskEventKind, type TaskStatus, type TeamTaskItem } from './tasks-model'

// Úkoly v prostoru Tým (R-214, TM04, migrace 198). Vše přes funkce team.*:
// jen vlastní úkoly aktivního člověka; cizí úkol = žádný řádek (stránka 404).
// Bez migrace 198 (42883/42P01) je seznam prázdný, ne rozbitá stránka.

const TOLERATED = new Set(['42P01', '42883', '42703', '3F000'])
export const isMissingTasks = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && TOLERATED.has(String((err as { code: unknown }).code))

const iso = (v: unknown): string => (v ? new Date(v as string).toISOString() : new Date(0).toISOString())
const day = (v: unknown): string | null => {
  if (!v) return null
  if (v instanceof Date) {
    // `date` z ovladače pg je půlnoc v místním čase procesu; den bereme z místních složek.
    const y = v.getFullYear()
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  return String(v).slice(0, 10)
}
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const status = (v: unknown): TaskStatus => ((TASK_STATUSES as readonly string[]).includes(String(v)) ? (v as TaskStatus) : 'assigned')

export function toTeamTask(r: TeamRow): TeamTaskItem {
  return {
    id: String(r.id),
    projectId: r.project_id ? String(r.project_id) : null,
    projectName: text(r.project_name),
    title: String(r.title ?? ''),
    brief: text(r.brief),
    dueOn: day(r.due_on),
    plannedOn: day(r.planned_on),
    status: status(r.status),
    feedback: text(r.feedback),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    overdue: r.overdue === true,
  }
}

export async function loadTeamTasks(memberId: string): Promise<TeamTaskItem[]> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.my_tasks()`
    return rows.map(toTeamTask)
  } catch (err) {
    if (isMissingTasks(err)) return []
    throw err
  }
}

export type TaskEvent = { id: string; kind: TaskEventKind; actor: 'admin' | 'member' | 'system'; body: string | null; createdAt: string }
export type TaskFile = { id: string; mime: string; filename: string; size: number }
export type TaskDelivery = { id: string; what: string; how: string | null; links: string[]; files: TaskFile[]; createdAt: string }

export function toTaskEvent(r: TeamRow): TaskEvent {
  const kind = (TASK_EVENT_KINDS as readonly string[]).includes(String(r.kind)) ? (r.kind as TaskEventKind) : 'edited'
  const actor = r.actor === 'admin' || r.actor === 'system' ? r.actor : 'member'
  return { id: String(r.id), kind, actor, body: text(r.body), createdAt: iso(r.created_at) }
}

const asArray = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v
  if (typeof v === 'string') {
    try {
      const parsed: unknown = JSON.parse(v)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

export function toTaskDelivery(r: TeamRow): TaskDelivery {
  return {
    id: String(r.id),
    what: String(r.what ?? ''),
    how: text(r.how),
    // Jen https (kontroluje i databáze); nic jiného se jako odkaz nevykreslí.
    links: asArray(r.links).filter((l): l is string => typeof l === 'string' && l.startsWith('https://')),
    files: asArray(r.files).flatMap((f) => {
      if (typeof f !== 'object' || f === null) return []
      const o = f as Record<string, unknown>
      return [{ id: String(o.id), mime: String(o.mime ?? ''), filename: String(o.filename ?? 'priloha'), size: Number(o.size ?? 0) }]
    }),
    createdAt: iso(r.created_at),
  }
}

export type TeamTaskBundle = { task: TeamTaskItem; events: TaskEvent[]; deliveries: TaskDelivery[] }

/** Úkol s historií a odevzdáními, nebo `null`, když člověku nepatří. */
export async function loadTeamTask(memberId: string, taskId: string): Promise<TeamTaskBundle | null> {
  try {
    const [t, e, d] = await teamDb({ memberId }).batch([
      tq`SELECT * FROM team.task(${taskId})`,
      tq`SELECT * FROM team.task_history(${taskId})`,
      tq`SELECT * FROM team.task_deliveries(${taskId})`,
    ])
    if (!t[0]) return null
    return { task: toTeamTask(t[0]), events: e.map(toTaskEvent), deliveries: d.map(toTaskDelivery) }
  } catch (err) {
    if (isMissingTasks(err)) return null
    throw err
  }
}

/** Kód chyby z funkcí úkolů → česká hláška. */
export function taskDbError(err: unknown): string {
  switch ((err as { code?: string })?.code) {
    case 'P0002':
      return 'Tenhle úkol nebyl nalezen.'
    case 'P0409':
      return 'Úkol se mezitím změnil. Obnovte stránku.'
    case 'P0429':
      return 'Odevzdáváte hodně za sebou. Zkuste to prosím za chvíli.'
    case 'P0001':
      return 'Zkontrolujte prosím, co jste vyplnili.'
    case '42501':
      return 'Přihlaste se prosím znovu.'
    default:
      console.error('[tym/ukoly] zápis selhal:', err instanceof Error ? err.name : 'unknown')
      return 'Něco se nepovedlo. Zkuste to prosím znovu.'
  }
}
