import 'server-only'
import { teamDb, type TeamRow } from './db'
import { isMissingTasks } from './tasks'
import { toTeamWorkItem, type TeamWorkItem } from './projects'
import { workDbErrorText, type TeamTimer, type TeamWorkLog, type WorkLogFile } from './work-model'

// Zápis práce a stopky v prostoru Tým (R-214, TM05, migrace 199). Vše přes
// funkce team.*: jen přidělené zakázky aktivního člověka a jeho úkoly. Bez
// migrace 199 (42883/42P01) je seznam prázdný a stopky neběží, nic nespadne.

const iso = (v: unknown): string => (v ? new Date(v as string).toISOString() : new Date(0).toISOString())
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown): string => {
  if (v instanceof Date) {
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return `${v.getFullYear()}-${m}-${d}`
  }
  return String(v ?? '').slice(0, 10)
}

function files(v: unknown): WorkLogFile[] {
  const arr = typeof v === 'string' ? (JSON.parse(v) as unknown) : v
  if (!Array.isArray(arr)) return []
  return arr.flatMap((f) => {
    const o = f as Record<string, unknown>
    return typeof o?.id === 'string' && typeof o.filename === 'string' && typeof o.mime === 'string'
      ? [{ id: o.id, filename: o.filename, mime: o.mime }]
      : []
  })
}

export function toWorkLog(r: TeamRow): TeamWorkLog {
  return {
    id: String(r.id),
    projectId: r.project_id ? String(r.project_id) : null,
    projectName: text(r.project_name),
    taskId: r.task_id ? String(r.task_id) : null,
    taskTitle: text(r.task_title),
    workItemId: r.work_item_id ? String(r.work_item_id) : null,
    itemBody: text(r.item_body),
    day: day(r.day),
    what: String(r.what ?? ''),
    how: text(r.how),
    place: text(r.place),
    link: typeof r.link === 'string' && r.link.startsWith('https://') ? r.link : null,
    minutes: r.minutes === null || r.minutes === undefined ? null : Number(r.minutes),
    author: String(r.author ?? ''),
    mine: r.mine === true,
    createdAt: iso(r.created_at),
    files: files(r.files),
  }
}

export function toTimer(r: TeamRow | undefined): TeamTimer | null {
  if (!r) return null
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    projectName: String(r.project_name ?? ''),
    taskId: r.task_id ? String(r.task_id) : null,
    taskTitle: text(r.task_title),
    workItemId: r.work_item_id ? String(r.work_item_id) : null,
    itemBody: text(r.item_body),
    startedAt: iso(r.started_at),
  }
}

async function tolerant<T>(fn: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (isMissingTasks(err)) return empty
    throw err
  }
}

/** Moje běžící stopky, nebo null. */
export function loadTeamTimer(memberId: string): Promise<TeamTimer | null> {
  return tolerant(async () => toTimer((await teamDb({ memberId })`SELECT * FROM team.my_timer()`)[0]), null)
}

/** Zápisy práce u zakázky (všech lidí z týmu), nebo bez zakázky jen moje za 60 dní. */
export function loadTeamWorkLog(memberId: string, projectId: string | null): Promise<TeamWorkLog[]> {
  return tolerant(async () => (await teamDb({ memberId })`SELECT * FROM team.work_log_list(${projectId})`).map(toWorkLog), [])
}

/** Položky Procesu zakázky (jen přidělené mně), se stavem „čeká na Kryštofa". */
export function loadTeamWorkItems(memberId: string, projectId: string): Promise<TeamWorkItem[]> {
  return tolerant(
    async () => (await teamDb({ memberId })`SELECT * FROM team.project_work_items(${projectId})`).map(toTeamWorkItem),
    [],
  )
}

/** Moje hodiny tento týden a měsíc. */
export function loadTeamHours(memberId: string): Promise<{ week: number; month: number }> {
  return tolerant(async () => {
    const r = (await teamDb({ memberId })`SELECT * FROM team.my_hours()`)[0]
    return { week: Number(r?.week_minutes ?? 0), month: Number(r?.month_minutes ?? 0) }
  }, { week: 0, month: 0 })
}

/** Česká hláška k chybě z databáze (kód a zpráva výjimky). */
export function workDbError(err: unknown): string {
  const e = err as { code?: string; message?: string } | null
  return workDbErrorText(e?.code, e?.message)
}
