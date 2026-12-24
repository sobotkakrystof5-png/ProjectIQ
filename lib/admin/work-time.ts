import 'server-only'
import { adminDb, type AdminRow } from '@/lib/admin/db'
import { isMissingProcess } from '@/lib/process/map'
import type { WorkItemStatus } from '@/lib/process/model'
import { TIMER_REMIND_HOURS, type RunningTimer, type WorkTimeEntry, type WorkTimeSource } from '@/lib/process/time'
import { DONE_DAYS, type BoardEntry, type WeekTotal } from '@/lib/process/board'
import { createNotification } from '@/lib/notifications'

/**
 * Záznam práce a výkaz času v adminu (KP20, migrace 151). Délky žijí jen
 * v public.work_time_entries; klient z nich vidí jen větu a den
 * (portal.work_notes, trigger). Zapisuje app/work-time-actions.ts.
 * Bez migrace 151 vrací prázdno a nic se neukáže.
 */

const iso = (v: unknown): string => new Date(v as string).toISOString()
const isoOrNull = (v: unknown): string | null => (v ? iso(v) : null)
const dayOf = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10))

const ENTRY_COLS = `t.id::text, t.project_id::text, t.work_item_id::text, t.source, t.started_at, t.ended_at, t.minutes,
  to_char(t.day, 'YYYY-MM-DD') AS day, t.note, t.created_at`

function toEntry(r: AdminRow): WorkTimeEntry {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    workItemId: r.work_item_id ? String(r.work_item_id) : null,
    source: r.source as WorkTimeSource,
    startedAt: isoOrNull(r.started_at),
    endedAt: isoOrNull(r.ended_at),
    minutes: r.minutes === null || r.minutes === undefined ? null : Number(r.minutes),
    day: dayOf(r.day),
    note: r.note ? String(r.note) : null,
    createdAt: iso(r.created_at),
  }
}

const RUNNING_SQL = `
  SELECT t.id::text, t.project_id::text, p.client_name AS project_name, t.work_item_id::text, w.body AS item_body, t.started_at
  FROM public.work_time_entries t
  JOIN public.projects p ON p.id = t.project_id
  LEFT JOIN portal.work_items w ON w.id = t.work_item_id
  WHERE t.source = 'timer' AND t.ended_at IS NULL AND t.deleted_at IS NULL AND t.team_member_id IS NULL
  LIMIT 1
`

function toRunning(rows: AdminRow[]): RunningTimer | null {
  const r = rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    projectName: String(r.project_name),
    workItemId: r.work_item_id ? String(r.work_item_id) : null,
    itemBody: r.item_body ? String(r.item_body) : null,
    startedAt: iso(r.started_at),
  }
}

async function tolerant<T>(fn: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (isMissingProcess(err)) return empty
    throw err
  }
}

/** Běžící stopky, nebo null. */
export function loadRunningTimer(): Promise<RunningTimer | null> {
  return tolerant(async () => toRunning(await adminDb.batch([{ text: RUNNING_SQL, params: [] }]).then((r) => r[0])), null)
}

export interface ProjectTime {
  available: boolean
  entries: WorkTimeEntry[]
  running: RunningTimer | null
  price: number | null
}

/** Záznamy jedné zakázky (záložka Proces) a běžící stopky. */
export function loadProjectTime(projectId: string): Promise<ProjectTime> {
  return tolerant<ProjectTime>(
    async () => {
      const [entries, running, project] = await adminDb.batch([
        {
          text: `SELECT ${ENTRY_COLS} FROM public.work_time_entries t
                 WHERE t.project_id = $1 AND t.deleted_at IS NULL AND t.team_member_id IS NULL
                 ORDER BY t.day DESC, t.created_at DESC LIMIT 500`,
          params: [projectId],
        },
        { text: RUNNING_SQL, params: [] },
        { text: 'SELECT price FROM public.projects WHERE id = $1', params: [projectId] },
      ])
      const price = project[0]?.price === null || project[0]?.price === undefined ? null : Number(project[0].price)
      return { available: true, entries: entries.map(toEntry), running: toRunning(running), price }
    },
    { available: false, entries: [], running: null, price: null },
  )
}

/** Položka na tabuli Práce › Proces (tvar v lib/process/board.ts). */
export type BoardItem = BoardEntry

export interface MonthTotal {
  month: string
  minutes: number
  entries: number
}

export interface ProjectTotal {
  projectId: string
  projectName: string
  /** Všechna práce na zakázce (sazba se počítá z celé zakázky, ne jen z 12 měsíců). */
  minutes: number
  /** Záznamy bez délky (hlášení bez času od–do). */
  withoutLength: number
  price: number | null
}

export interface WorkBoard {
  available: boolean
  running: RunningTimer | null
  items: BoardItem[]
  months: MonthTotal[]
  /** Hodiny po týdnech (pondělí), jen týdny se záznamem; doplní `fillWeeks`. */
  weeks: WeekTotal[]
  projects: ProjectTotal[]
  /** Zakázky, ke kterým jde zapsat práci (otevřené nebo s rozpracovanou položkou). */
  openProjects: { id: string; name: string }[]
}

// Rozpracované položky přes všechny klienty a hotové za posledních DONE_DAYS dní.
const BOARD_SQL = `
  SELECT w.id::text, w.project_id::text, pp.name AS project_name, w.client_id::text, c.name AS client_name, w.body, w.status,
         w.proposed_by, w.confirmed_at, w.updated_at,
         COALESCE((SELECT sum(t.minutes) FROM public.work_time_entries t
                   WHERE t.work_item_id = w.id AND t.deleted_at IS NULL), 0)::int AS minutes
  FROM portal.work_items w
  JOIN portal.projects pp ON pp.client_id = w.client_id AND pp.id = w.project_id
  JOIN portal.clients c ON c.id = w.client_id
  WHERE w.status IN ('pending', 'accepted', 'in_progress', 'review')
     OR (w.status = 'done' AND w.updated_at >= now() - make_interval(days => ${DONE_DAYS}))
  ORDER BY w.updated_at DESC
  LIMIT 300
`

// Výkaz je Kryštofův: čas lidí z týmu (team_member_id, TM05) je v detailu zakázky se jménem.
const FINISHED = `t.deleted_at IS NULL AND NOT (t.source = 'timer' AND t.ended_at IS NULL) AND t.team_member_id IS NULL`

// Výkaz za posledních 12 měsíců (pražské dny), po měsících.
const MONTHS_SQL = `
  SELECT to_char(date_trunc('month', t.day), 'YYYY-MM') AS month,
         COALESCE(sum(t.minutes), 0)::int AS minutes, count(*)::int AS entries
  FROM public.work_time_entries t
  WHERE ${FINISHED}
    AND t.day >= (date_trunc('month', (now() AT TIME ZONE 'Europe/Prague')) - interval '11 months')::date
  GROUP BY 1 ORDER BY 1 DESC
`

// Posledních 12 týdnů (týden začíná pondělím).
const WEEKS_SQL = `
  SELECT to_char(date_trunc('week', t.day), 'YYYY-MM-DD') AS week, COALESCE(sum(t.minutes), 0)::int AS minutes
  FROM public.work_time_entries t
  WHERE ${FINISHED}
    AND t.day >= (date_trunc('week', (now() AT TIME ZONE 'Europe/Prague')) - interval '11 weeks')::date
  GROUP BY 1 ORDER BY 1
`

// Zakázky s prací za posledních 12 měsíců; hodiny a sazba z celé zakázky.
const PROJECTS_SQL = `
  SELECT t.project_id::text, p.client_name AS project_name, p.price,
         COALESCE(sum(t.minutes), 0)::int AS minutes,
         count(*) FILTER (WHERE t.minutes IS NULL)::int AS without_length
  FROM public.work_time_entries t
  JOIN public.projects p ON p.id = t.project_id
  WHERE ${FINISHED}
  GROUP BY t.project_id, p.client_name, p.price
  HAVING max(t.day) >= (date_trunc('month', (now() AT TIME ZONE 'Europe/Prague')) - interval '11 months')::date
  ORDER BY minutes DESC
  LIMIT 50
`

const OPEN_PROJECTS_SQL = `
  SELECT p.id::text, p.client_name AS name
  FROM public.projects p
  WHERE p.status IN ('new', 'in_progress', 'review')
     OR EXISTS (SELECT 1 FROM portal.work_items w WHERE w.project_id = p.id AND w.status IN ('accepted', 'in_progress', 'review'))
  ORDER BY p.updated_at DESC
  LIMIT 100
`

/** Práce › Proces: položky přes všechny klienty, běžící stopky a výkaz. Jedno kolo do databáze. */
export function loadWorkBoard(): Promise<WorkBoard> {
  return tolerant<WorkBoard>(
    async () => {
      const [items, running, months, weeks, projects, open] = await adminDb.batch([
        { text: BOARD_SQL, params: [] },
        { text: RUNNING_SQL, params: [] },
        { text: MONTHS_SQL, params: [] },
        { text: WEEKS_SQL, params: [] },
        { text: PROJECTS_SQL, params: [] },
        { text: OPEN_PROJECTS_SQL, params: [] },
      ])
      return {
        available: true,
        running: toRunning(running),
        items: items.map((r) => ({
          id: String(r.id),
          projectId: String(r.project_id),
          projectName: String(r.project_name),
          clientId: String(r.client_id),
          clientName: String(r.client_name),
          body: String(r.body),
          status: r.status as WorkItemStatus,
          proposedBy: r.proposed_by as 'client' | 'admin',
          confirmedAt: isoOrNull(r.confirmed_at),
          updatedAt: iso(r.updated_at),
          minutes: Number(r.minutes ?? 0),
        })),
        months: months.map((r) => ({ month: String(r.month), minutes: Number(r.minutes), entries: Number(r.entries) })),
        weeks: weeks.map((r) => ({ week: String(r.week), minutes: Number(r.minutes) })),
        projects: projects.map((r) => ({
          projectId: String(r.project_id),
          projectName: String(r.project_name),
          minutes: Number(r.minutes),
          withoutLength: Number(r.without_length),
          price: r.price === null || r.price === undefined ? null : Number(r.price),
        })),
        openProjects: open.map((r) => ({ id: String(r.id), name: String(r.name) })),
      }
    },
    { available: false, running: null, items: [], months: [], weeks: [], projects: [], openProjects: [] },
  )
}

export interface TodayWork {
  running: RunningTimer | null
  inProgress: { id: string; projectId: string; projectName: string; body: string }[]
  inProgressCount: number
  waitingCount: number
}

/** Karta „Rozpracované položky" na Dnes. Bez položek i stopek null. */
export function loadTodayWork(): Promise<TodayWork | null> {
  return tolerant(async () => {
    const [items, counts, running] = await adminDb.batch([
      {
        text: `SELECT w.id::text, w.project_id::text, pp.name AS project_name, w.body
               FROM portal.work_items w JOIN portal.projects pp ON pp.client_id = w.client_id AND pp.id = w.project_id
               WHERE w.status = 'in_progress' ORDER BY w.updated_at DESC LIMIT 5`,
        params: [],
      },
      {
        text: `SELECT count(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
                      count(*) FILTER (WHERE status = 'pending' AND proposed_by = 'client')::int AS waiting
               FROM portal.work_items`,
        params: [],
      },
      { text: RUNNING_SQL, params: [] },
    ])
    const inProgressCount = Number(counts[0]?.in_progress ?? 0)
    const waitingCount = Number(counts[0]?.waiting ?? 0)
    const run = toRunning(running)
    if (!run && inProgressCount === 0 && waitingCount === 0) return null
    return {
      running: run,
      inProgress: items.map((r) => ({ id: String(r.id), projectId: String(r.project_id), projectName: String(r.project_name), body: String(r.body) })),
      inProgressCount,
      waitingCount,
    }
  }, null)
}

/**
 * Zapomenuté stopky: po 4 h se zvonek jednou zeptá, jestli ještě běží.
 * Volá spouštěč každou minutu (cron meeting-reminders). Vrací počet.
 */
export async function remindForgottenTimers(): Promise<number> {
  const rows = await tolerant(
    () => adminDb`
      UPDATE public.work_time_entries t SET reminded_at = now()
      FROM public.projects p
      WHERE p.id = t.project_id AND t.source = 'timer' AND t.ended_at IS NULL AND t.deleted_at IS NULL
        AND t.team_member_id IS NULL AND t.reminded_at IS NULL AND t.started_at < now() - make_interval(hours => ${TIMER_REMIND_HOURS})
      RETURNING t.id::text, t.project_id::text, p.client_name
    `,
    [] as AdminRow[],
  )
  for (const r of rows) {
    await createNotification({
      type: 'work_timer',
      title: `Stopky běží už ${TIMER_REMIND_HOURS} hodiny: ${String(r.client_name)}`,
      body: 'Pořád na tom pracujete? Když ne, zastavte je a délku opravte.',
      link: '/dashboard/proces',
    })
  }
  return rows.length
}
