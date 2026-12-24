import 'server-only'

import { adminDb, q } from '@/lib/admin/db'
import { cancelDeferred } from '@/lib/admin/deferred'
import { sendBrandedEmail } from '@/lib/email'
import { adminEmail } from '@/lib/lead-origins'
import { createNotification } from '@/lib/notifications'
import { addDays, pragueToday } from '@/lib/ws/time'
import {
  createTaskSchema,
  dueLabel,
  returnTaskSchema,
  TASK_STATUSES,
  type TaskStatus,
} from '@/lib/team/tasks-model'
import { toTaskDelivery, toTaskEvent, type TaskDelivery, type TaskEvent } from '@/lib/team/tasks'
import { teamIdSchema, type TeamResult } from './model'

// Úkoly týmu na straně adminu (R-214, TM04, migrace 198). Běží rolí admin_app
// (`lib/admin/db`); přihlášení admina ověřuje volající (`app/team-actions.ts`).
// Upozornění člověku (zvonek v /tym a e-mail) jde přes frontu odkladu
// `team_task_notice` s id záznamu historie: Zpět záznam smaže, takže obsluha
// fronty pak nic nepošle.

/** Za jak dlouho po kliknutí odejde upozornění člověku (toast se Zpět drží 10 s). */
export const TEAM_TASK_NOTICE_DELAY_MS = 13_000

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v))
const day = (v: unknown): string | null => {
  if (!v) return null
  if (v instanceof Date) {
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return `${v.getFullYear()}-${m}-${d}`
  }
  return String(v).slice(0, 10)
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const status = (v: unknown): TaskStatus => ((TASK_STATUSES as readonly string[]).includes(String(v)) ? (v as TaskStatus) : 'assigned')

function missing(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703' || code === '3F000' || code === '42883'
}

function failed(err: unknown, what: string): { ok: false; error: string } {
  console.error(`[tým/úkoly] ${what} selhalo:`, err instanceof Error ? err.message : 'unknown')
  return { ok: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
}

let tasksReady: boolean | null = null

/** Je v databázi tabulka úkolů (migrace 198)? Pamatuje si jen kladný výsledek. */
export async function isTasksReady(): Promise<boolean> {
  if (tasksReady) return true
  const rows = await adminDb`SELECT to_regclass('team.tasks') IS NOT NULL AS ok`
  tasksReady = (rows[0] as { ok: boolean } | undefined)?.ok === true
  return tasksReady
}

/** Jen pro testy. */
export function resetTasksReadyForTests(): void {
  tasksReady = null
}

// ------------------------------------------------------------------ Formulář

export type TaskTargets = {
  members: { id: string; name: string; invited: boolean }[]
  /** Otevřené zakázky přidělené někomu z týmu (úkol k zakázce jen pro jejího člověka). */
  projects: { id: string; name: string; memberId: string }[]
}

export async function taskTargets(): Promise<TaskTargets> {
  const [m, p] = await adminDb.batch([
    q`SELECT id::text AS id, name, status FROM team.members WHERE status <> 'disabled' ORDER BY name`,
    q`
      SELECT p.id::text AS id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name) AS name, p.team_member_id::text AS member_id
      FROM public.projects p
      WHERE p.team_member_id IS NOT NULL AND p.closed_at IS NULL
      ORDER BY 2
    `,
  ])
  return {
    members: m.map((r) => ({ id: String(r.id), name: String(r.name), invited: r.status === 'invited' })),
    projects: p.map((r) => ({ id: String(r.id), name: String(r.name ?? ''), memberId: String(r.member_id) })),
  }
}

// ------------------------------------------------------------------ Zadání

export type CreatedTask = { taskId: string; eventId: string; memberName: string }

/** Zadá úkol. Upozornění člověku odešle volající přes frontu (Zpět). */
export async function createTask(raw: unknown, actor: string | null): Promise<TeamResult<CreatedTask>> {
  const parsed = createTaskSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte úkol.' }
  const { memberId, projectId, title, brief, dueOn } = parsed.data
  if (dueOn && dueOn < pragueToday()) return { ok: false, error: 'Termín nemůže být v minulosti.' }
  try {
    const [mem, proj] = await adminDb.batch([
      q`SELECT name, status FROM team.members WHERE id = ${memberId}`,
      projectId
        ? q`SELECT team_member_id::text AS member_id, closed_at FROM public.projects WHERE id = ${projectId}`
        : q`SELECT NULL::text AS member_id, NULL::timestamptz AS closed_at WHERE false`,
    ])
    const m = mem[0] as { name: string; status: string } | undefined
    if (!m) return { ok: false, error: 'Člověk nebyl nalezen.' }
    if (m.status === 'disabled') return { ok: false, error: 'Vypnutému člověku úkol zadat nejde.' }
    if (projectId) {
      const p = proj[0] as { member_id: string | null } | undefined
      if (!p) return { ok: false, error: 'Zakázka nebyla nalezena.' }
      if (p.member_id !== memberId) {
        return { ok: false, error: 'Tuhle zakázku má na starost někdo jiný. Nejdřív ji tomuto člověku přidělte, nebo úkol zadejte bez zakázky.' }
      }
    }
    const rows = await adminDb`
      WITH t AS (
        INSERT INTO team.tasks (member_id, project_id, title, brief, due_on, created_by)
        VALUES (${memberId}, ${projectId}::uuid, ${title}, ${brief || null}, ${dueOn}::date, ${actor})
        RETURNING id
      )
      INSERT INTO team.task_events (task_id, actor, kind)
      SELECT t.id, 'admin', 'assigned' FROM t
      RETURNING task_id::text AS task_id, id::text AS event_id
    `
    const r = rows[0] as { task_id: string; event_id: string }
    return { ok: true, taskId: r.task_id, eventId: r.event_id, memberName: m.name }
  } catch (err) {
    return failed(err, 'zadání úkolu')
  }
}

/** Zpět u zadání: úkol zmizí, jen dokud s ním člověk nic neudělal. */
export async function undoCreateTask(taskId: string, eventId: string): Promise<TeamResult> {
  const t = teamIdSchema.safeParse(taskId)
  const e = teamIdSchema.safeParse(eventId)
  if (!t.success || !e.success) return { ok: false, error: 'Neplatný úkol.' }
  try {
    await cancelDeferred('team_task_notice', e.data)
    const rows = await adminDb`
      DELETE FROM team.tasks tk
      WHERE tk.id = ${t.data} AND tk.status = 'assigned'
        AND NOT EXISTS (SELECT 1 FROM team.task_events ev WHERE ev.task_id = tk.id AND ev.actor <> 'admin')
      RETURNING tk.id
    `
    return rows.length ? { ok: true } : { ok: false, error: 'S úkolem už člověk začal pracovat, vrátit ho nejde. Můžete ho zrušit.' }
  } catch (err) {
    return failed(err, 'vrácení zadání')
  }
}

// ------------------------------------------------------------------ Kontrola

export type ReviewOutcome = { eventId: string; previous: { status: TaskStatus; feedback: string | null } }

async function changeStatus(
  taskId: string,
  from: readonly TaskStatus[],
  to: 'approved' | 'returned' | 'cancelled',
  feedback: string | null,
): Promise<TeamResult<ReviewOutcome>> {
  const id = teamIdSchema.safeParse(taskId)
  if (!id.success) return { ok: false, error: 'Neplatný úkol.' }
  try {
    const before = await adminDb`SELECT status, feedback FROM team.tasks WHERE id = ${id.data}`
    const b = before[0] as { status: string; feedback: string | null } | undefined
    if (!b) return { ok: false, error: 'Úkol nebyl nalezen.' }
    const previous = { status: status(b.status), feedback: b.feedback }
    if (!from.includes(previous.status)) return { ok: false, error: 'Úkol se mezitím změnil. Obnovte stránku.' }
    const fromList = [...from]
    const rows = await adminDb`
      WITH u AS (
        UPDATE team.tasks
        SET status = ${to},
            feedback = CASE WHEN ${to} = 'returned' THEN ${feedback} ELSE feedback END,
            approved_at = CASE WHEN ${to} = 'approved' THEN now() ELSE approved_at END,
            updated_at = now()
        WHERE id = ${id.data} AND status = ANY(${fromList}::text[])
        RETURNING id
      )
      INSERT INTO team.task_events (task_id, actor, kind, body)
      SELECT u.id, 'admin', ${to}, ${feedback} FROM u
      RETURNING id::text AS id
    `
    const eventId = (rows[0] as { id: string } | undefined)?.id
    if (!eventId) return { ok: false, error: 'Úkol se mezitím změnil. Obnovte stránku.' }
    return { ok: true, eventId, previous }
  } catch (err) {
    return failed(err, 'změna úkolu')
  }
}

export function approveTask(taskId: string): Promise<TeamResult<ReviewOutcome>> {
  return changeStatus(taskId, ['submitted'], 'approved', null)
}

export async function returnTask(raw: unknown): Promise<TeamResult<ReviewOutcome>> {
  const parsed = returnTaskSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Napište důvod.' }
  return changeStatus(parsed.data.taskId, ['submitted'], 'returned', parsed.data.feedback)
}

export function cancelTask(taskId: string): Promise<TeamResult<ReviewOutcome>> {
  return changeStatus(taskId, ['assigned', 'accepted', 'in_progress', 'submitted', 'returned'], 'cancelled', null)
}

/**
 * Zpět u schválení, vrácení a zrušení: smaže záznam historie (upozornění pak
 * neodejde) a vrátí předchozí stav. Jen když od té doby nic dalšího nebylo.
 */
export async function undoTaskChange(
  taskId: string,
  eventId: string,
  previous: { status: TaskStatus; feedback: string | null },
): Promise<TeamResult> {
  const t = teamIdSchema.safeParse(taskId)
  const e = teamIdSchema.safeParse(eventId)
  if (!t.success || !e.success || !(TASK_STATUSES as readonly string[]).includes(previous.status)) {
    return { ok: false, error: 'Neplatný úkol.' }
  }
  try {
    await cancelDeferred('team_task_notice', e.data)
    const rows = await adminDb`
      WITH last AS (
        SELECT ev.id FROM team.task_events ev WHERE ev.task_id = ${t.data}
        ORDER BY ev.created_at DESC, ev.id DESC LIMIT 1
      ), del AS (
        DELETE FROM team.task_events ev
        WHERE ev.id = ${e.data} AND ev.task_id = ${t.data} AND ev.actor = 'admin'
          AND ev.id = (SELECT id FROM last)
        RETURNING ev.task_id
      )
      UPDATE team.tasks tk
      SET status = ${previous.status}, feedback = ${previous.feedback},
          approved_at = CASE WHEN ${previous.status} = 'approved' THEN approved_at END,
          updated_at = now()
      FROM del WHERE tk.id = del.task_id
      RETURNING tk.id
    `
    return rows.length ? { ok: true } : { ok: false, error: 'Úkol se mezitím změnil, vrátit to nejde.' }
  } catch (err) {
    return failed(err, 'vrácení změny úkolu')
  }
}

// ------------------------------------------------------------------ Výpisy

export type AdminTaskRow = {
  id: string
  memberId: string
  memberName: string
  projectId: string | null
  projectName: string | null
  title: string
  dueOn: string | null
  plannedOn: string | null
  status: TaskStatus
  updatedAt: string
  submittedAt: string | null
  overdue: boolean
  /** Poslední odevzdání (jen u odevzdaných). */
  delivery: TaskDelivery | null
}

const TASK_LIST_SELECT = `
  SELECT t.id::text AS id, t.member_id::text AS member_id, m.name AS member_name,
         t.project_id::text AS project_id, COALESCE(NULLIF(btrim(p.company), ''), p.client_name) AS project_name,
         t.title, t.due_on, t.planned_on, t.status, t.updated_at, t.submitted_at,
         (t.due_on IS NOT NULL AND t.due_on < (now() AT TIME ZONE 'Europe/Prague')::date
           AND t.status IN ('assigned', 'accepted', 'in_progress', 'returned')) AS overdue,
         d.delivery
  FROM team.tasks t
  JOIN team.members m ON m.id = t.member_id
  LEFT JOIN public.projects p ON p.id = t.project_id
  LEFT JOIN LATERAL (
    SELECT json_build_object(
             'id', dd.id, 'what', dd.what, 'how', dd.how, 'links', dd.links, 'created_at', dd.created_at,
             'files', COALESCE((SELECT json_agg(json_build_object('id', f.id, 'mime', f.mime, 'filename', f.filename, 'size', f.size_bytes)
                                         ORDER BY f.created_at, f.id)
                                FROM team.delivery_files f WHERE f.delivery_id = dd.id), '[]'::json)
           ) AS delivery
    FROM team.deliveries dd WHERE dd.task_id = t.id AND t.status = 'submitted'
    ORDER BY dd.created_at DESC LIMIT 1
  ) d ON true
`

function toAdminTask(r: Record<string, unknown>): AdminTaskRow {
  const d = r.delivery as Record<string, unknown> | null
  return {
    id: String(r.id),
    memberId: String(r.member_id),
    memberName: String(r.member_name ?? ''),
    projectId: str(r.project_id),
    projectName: str(r.project_name),
    title: String(r.title ?? ''),
    dueOn: day(r.due_on),
    plannedOn: day(r.planned_on),
    status: status(r.status),
    updatedAt: iso(r.updated_at) ?? '',
    submittedAt: iso(r.submitted_at),
    overdue: r.overdue === true,
    delivery: d ? toTaskDelivery(d) : null,
  }
}

export type AdminTaskOverview = { review: AdminTaskRow[]; open: AdminTaskRow[]; recent: AdminTaskRow[] }

/** Ke kontrole, otevřené (po termínu první) a hotové či zrušené za 14 dní. */
export async function listAdminTasks(filter: { memberId?: string; projectId?: string } = {}): Promise<AdminTaskOverview> {
  const member = filter.memberId && teamIdSchema.safeParse(filter.memberId).success ? filter.memberId : null
  const project = filter.projectId && teamIdSchema.safeParse(filter.projectId).success ? filter.projectId : null
  try {
    const [rows] = await adminDb.batch([
      {
        text: `${TASK_LIST_SELECT}
          WHERE ($1::uuid IS NULL OR t.member_id = $1::uuid) AND ($2::uuid IS NULL OR t.project_id = $2::uuid)
            AND (t.status NOT IN ('approved', 'cancelled') OR t.updated_at > now() - interval '14 days')
          ORDER BY t.due_on NULLS LAST, t.created_at
          LIMIT 300`,
        params: [member, project],
      },
    ])
    const all = rows.map(toAdminTask)
    return {
      review: all.filter((t) => t.status === 'submitted').sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? '')),
      open: all
        .filter((t) => ['assigned', 'accepted', 'in_progress', 'returned'].includes(t.status))
        .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999')),
      recent: all.filter((t) => t.status === 'approved' || t.status === 'cancelled').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    }
  } catch (err) {
    if (missing(err)) return { review: [], open: [], recent: [] }
    throw err
  }
}

/** Kolik úkolů čeká na kontrolu a kolik je po termínu (Dnes, menu). */
export async function teamTaskCounts(): Promise<{ review: number; overdue: number }> {
  try {
    const rows = await adminDb`
      SELECT count(*) FILTER (WHERE status = 'submitted')::int AS review,
             count(*) FILTER (WHERE due_on < (now() AT TIME ZONE 'Europe/Prague')::date
                                AND status IN ('assigned', 'accepted', 'in_progress', 'returned'))::int AS overdue
      FROM team.tasks
    `
    const r = rows[0] as { review: number; overdue: number } | undefined
    return { review: Number(r?.review ?? 0), overdue: Number(r?.overdue ?? 0) }
  } catch (err) {
    if (missing(err)) return { review: 0, overdue: 0 }
    throw err
  }
}

export type AdminTaskDetail = {
  task: AdminTaskRow & { brief: string | null; feedback: string | null; createdBy: string | null; createdAt: string }
  events: TaskEvent[]
  deliveries: TaskDelivery[]
}

export async function loadAdminTask(taskId: string): Promise<AdminTaskDetail | null> {
  const id = teamIdSchema.safeParse(taskId)
  if (!id.success) return null
  try {
    const [t, e, d] = await adminDb.batch([
      { text: `${TASK_LIST_SELECT.replace('t.title,', 't.title, t.brief, t.feedback, t.created_by, t.created_at,')} WHERE t.id = $1`, params: [id.data] },
      q`SELECT id, kind, actor, body, created_at FROM team.task_events WHERE task_id = ${id.data} ORDER BY created_at, id`,
      q`
        SELECT dd.id, dd.what, dd.how, dd.links, dd.created_at,
               COALESCE((SELECT json_agg(json_build_object('id', f.id, 'mime', f.mime, 'filename', f.filename, 'size', f.size_bytes)
                                         ORDER BY f.created_at, f.id)
                         FROM team.delivery_files f WHERE f.delivery_id = dd.id), '[]'::json) AS files
        FROM team.deliveries dd WHERE dd.task_id = ${id.data} ORDER BY dd.created_at DESC
      `,
    ])
    const row = t[0]
    if (!row) return null
    return {
      task: {
        ...toAdminTask(row),
        brief: str(row.brief),
        feedback: str(row.feedback),
        createdBy: str(row.created_by),
        createdAt: iso(row.created_at) ?? '',
      },
      events: e.map(toTaskEvent),
      deliveries: d.map(toTaskDelivery),
    }
  } catch (err) {
    if (missing(err)) return null
    throw err
  }
}

/** Soubor z odevzdání pro Kryštofa (stažení v adminu). */
export async function adminDeliveryFile(fileId: string): Promise<{ storage_path: string; mime: string; filename: string } | null> {
  const id = teamIdSchema.safeParse(fileId)
  if (!id.success) return null
  const rows = await adminDb`SELECT storage_path, mime, filename FROM team.delivery_files WHERE id = ${id.data}`
  return (rows[0] as { storage_path: string; mime: string; filename: string } | undefined) ?? null
}

// ------------------------------------------------------------------ Upozornění

type NoticeKind = 'task_assigned' | 'task_returned' | 'task_approved' | 'task_cancelled' | 'task_due' | 'task_overdue'

type NoticeTarget = { memberId: string; email: string; taskId: string; title: string; dueOn: string | null; feedback: string | null }

const NOTICE_TEXT: Record<NoticeKind, (t: NoticeTarget) => { title: string; heading: string; intro: string; body: string | null }> = {
  task_assigned: (t) => ({
    title: `Nový úkol: ${t.title}`,
    heading: 'Máte nový úkol',
    intro: `Kryštof vám zadal úkol. ${dueLabel(t.dueOn) ?? 'Termín nemá.'}`,
    body: dueLabel(t.dueOn),
  }),
  task_returned: (t) => ({
    title: `Úkol vrácený k opravě: ${t.title}`,
    heading: 'Úkol je potřeba opravit',
    intro: 'Kryštof vrátil odevzdaný úkol. Co upravit, najdete níž i v úkolu.',
    body: t.feedback,
  }),
  task_approved: (t) => ({
    title: `Úkol schválený: ${t.title}`,
    heading: 'Úkol je schválený',
    intro: 'Kryštof odevzdaný úkol schválil. Díky.',
    body: null,
  }),
  task_cancelled: (t) => ({
    title: `Úkol zrušený: ${t.title}`,
    heading: 'Úkol je zrušený',
    intro: 'Kryštof úkol zrušil, nemusíte na něm dál pracovat.',
    body: null,
  }),
  task_due: (t) => ({
    title: `Zítra je termín: ${t.title}`,
    heading: 'Zítra je termín úkolu',
    intro: 'Připomínka: úkol má termín zítra a ještě není odevzdaný.',
    body: null,
  }),
  task_overdue: (t) => ({
    title: `Úkol je po termínu: ${t.title}`,
    heading: 'Úkol je po termínu',
    intro: 'Termín úkolu minul a úkol ještě není odevzdaný. Odevzdejte ho, nebo napište Kryštofovi.',
    body: null,
  }),
}

type Deps = { sendEmail?: typeof sendBrandedEmail; notify?: typeof createNotification }

/** Zvonek v /tym a e-mail člověku. Selhání e-mailu zvonek nevrací. */
async function noticeMember(kind: NoticeKind, t: NoticeTarget, deps: Deps): Promise<void> {
  const text = NOTICE_TEXT[kind](t)
  const link = `/tym/ukoly/${t.taskId}`
  await adminDb`
    INSERT INTO team.notifications (member_id, type, title, body, link)
    VALUES (${t.memberId}, ${kind}, ${text.title.slice(0, 200)}, ${text.body ? text.body.slice(0, 400) : null}, ${link})
  `
  const ok = await (deps.sendEmail ?? sendBrandedEmail)({
    to: t.email,
    subject: text.title.slice(0, 150),
    heading: text.heading,
    intro: text.intro,
    fields: [{ label: 'Úkol', value: t.title }, ...(kind === 'task_returned' && t.feedback ? [{ label: 'Co opravit', value: t.feedback }] : [])],
    ctas: [{ label: 'Otevřít úkol', href: `${appUrl()}${link}` }],
  }).catch((err: unknown) => {
    console.error('[tým/úkoly] e-mail člověku neodešel:', err instanceof Error ? err.name : 'unknown')
    return false
  })
  if (!ok) console.error('[tým/úkoly] e-mail člověku neodešel')
}

const EVENT_NOTICE: Partial<Record<string, NoticeKind>> = {
  assigned: 'task_assigned',
  returned: 'task_returned',
  approved: 'task_approved',
  cancelled: 'task_cancelled',
}

/**
 * Obsluha fronty `team_task_notice`: upozornění k záznamu historie. Když
 * záznam zmizel (Zpět) nebo se úkol mezitím změnil, nic neodejde.
 */
export async function deliverTaskNotice(eventId: string, deps: Deps = {}): Promise<'sent' | 'cancelled'> {
  const rows = await adminDb`
    SELECT ev.kind, t.id::text AS task_id, t.title, t.due_on, t.feedback, t.status,
           m.id::text AS member_id, m.email, m.status AS member_status,
           (SELECT e2.id FROM team.task_events e2 WHERE e2.task_id = t.id ORDER BY e2.created_at DESC, e2.id DESC LIMIT 1)::text AS last_event
    FROM team.task_events ev
    JOIN team.tasks t ON t.id = ev.task_id
    JOIN team.members m ON m.id = t.member_id
    WHERE ev.id = ${eventId}
  `
  const r = rows[0] as Record<string, unknown> | undefined
  if (!r || r.member_status === 'disabled') return 'cancelled'
  const kind = EVENT_NOTICE[String(r.kind)]
  if (!kind) return 'cancelled'
  // Nový úkol oznámit i když ho člověk mezitím přijal; ostatní jen dokud platí.
  if (kind !== 'task_assigned' && r.last_event !== eventId) return 'cancelled'
  if (kind === 'task_assigned' && r.status === 'cancelled') return 'cancelled'
  await noticeMember(
    kind,
    {
      memberId: String(r.member_id),
      email: String(r.email),
      taskId: String(r.task_id),
      title: String(r.title),
      dueOn: day(r.due_on),
      feedback: str(r.feedback),
    },
    deps,
  )
  return 'sent'
}

/** Odevzdaný úkol: zvonek a e-mail Kryštofovi. */
export async function notifyTaskSubmitted(taskId: string, deps: Deps = {}): Promise<void> {
  const rows = await adminDb`
    SELECT t.title, m.name, COALESCE(NULLIF(btrim(p.company), ''), p.client_name) AS project_name,
           (SELECT d.what FROM team.deliveries d WHERE d.task_id = t.id ORDER BY d.created_at DESC LIMIT 1) AS what
    FROM team.tasks t JOIN team.members m ON m.id = t.member_id
    LEFT JOIN public.projects p ON p.id = t.project_id
    WHERE t.id = ${taskId}
  `
  const r = rows[0] as { title: string; name: string; project_name: string | null; what: string | null } | undefined
  if (!r) return
  const link = `/dashboard/tym/ukoly/${taskId}`
  const title = `${r.name} odevzdal(a) úkol: ${r.title}`.slice(0, 200)
  const body = [r.project_name ? `Zakázka ${r.project_name}.` : null, r.what].filter(Boolean).join(' ').slice(0, 500) || null
  await (deps.notify ?? createNotification)({ type: 'team_task_submitted', title, body: body ?? undefined, link })
  const to = adminEmail()
  if (!to) return
  await (deps.sendEmail ?? sendBrandedEmail)({
    to,
    subject: title.slice(0, 150),
    heading: 'Úkol čeká na kontrolu',
    intro: `${r.name} odevzdal(a) úkol. Schvalte ho, nebo vraťte s důvodem.`,
    fields: [
      { label: 'Úkol', value: r.title },
      ...(r.project_name ? [{ label: 'Zakázka', value: r.project_name }] : []),
      ...(r.what ? [{ label: 'Co udělal(a)', value: r.what.slice(0, 1000) }] : []),
    ],
    ctas: [{ label: 'Zkontrolovat', href: `${appUrl()}${link}` }],
  }).catch((err: unknown) => console.error('[tým/úkoly] e-mail Kryštofovi neodešel:', err instanceof Error ? err.name : 'unknown'))
}

/**
 * Denní cron: připomínka den před termínem a upozornění po termínu, každé
 * k jednomu termínu jen jednou (zábor sloupcem). Po termínu i zvonek Kryštofovi.
 */
export async function runDailyTaskReminders(deps: Deps = {}, now: Date = new Date()): Promise<{ due: number; overdue: number }> {
  const today = pragueToday(now)
  const tomorrow = addDays(today, 1)
  let dueRows: Record<string, unknown>[]
  let overdueRows: Record<string, unknown>[]
  try {
    ;[dueRows, overdueRows] = await adminDb.batch([
      q`
        UPDATE team.tasks t SET due_reminded_for = t.due_on
        FROM team.members m
        WHERE m.id = t.member_id AND m.status = 'active'
          AND t.due_on = ${tomorrow}::date AND t.status IN ('assigned', 'accepted', 'in_progress', 'returned')
          AND t.due_reminded_for IS DISTINCT FROM t.due_on
        RETURNING t.id::text AS task_id, t.title, t.due_on, t.feedback, m.id::text AS member_id, m.email, m.name
      `,
      q`
        UPDATE team.tasks t SET overdue_notified_for = t.due_on
        FROM team.members m
        WHERE m.id = t.member_id AND m.status = 'active'
          AND t.due_on < ${today}::date AND t.due_on >= ${addDays(today, -14)}::date
          AND t.status IN ('assigned', 'accepted', 'in_progress', 'returned')
          AND t.overdue_notified_for IS DISTINCT FROM t.due_on
        RETURNING t.id::text AS task_id, t.title, t.due_on, t.feedback, m.id::text AS member_id, m.email, m.name
      `,
    ])
  } catch (err) {
    if (missing(err)) return { due: 0, overdue: 0 }
    throw err
  }
  const target = (r: Record<string, unknown>): NoticeTarget => ({
    memberId: String(r.member_id),
    email: String(r.email),
    taskId: String(r.task_id),
    title: String(r.title),
    dueOn: day(r.due_on),
    feedback: str(r.feedback),
  })
  for (const r of dueRows) {
    await noticeMember('task_due', target(r), deps).catch((err: unknown) =>
      console.error('[tým/úkoly] připomínka termínu selhala:', err instanceof Error ? err.name : 'unknown'),
    )
  }
  for (const r of overdueRows) {
    await noticeMember('task_overdue', target(r), deps).catch((err: unknown) =>
      console.error('[tým/úkoly] upozornění po termínu selhalo:', err instanceof Error ? err.name : 'unknown'),
    )
  }
  if (overdueRows.length > 0) {
    const names = [...new Set(overdueRows.map((r) => String(r.name)))].join(', ')
    await (deps.notify ?? createNotification)({
      type: 'team_task_overdue',
      title: overdueRows.length === 1 ? `Úkol je po termínu: ${String(overdueRows[0].title)}` : `Úkoly po termínu: ${overdueRows.length}`,
      body: `Má je na starost: ${names}.`.slice(0, 500),
      link: overdueRows.length === 1 ? `/dashboard/tym/ukoly/${String(overdueRows[0].task_id)}` : '/dashboard/tym#ukoly',
    }).catch((err: unknown) => console.error('[tým/úkoly] zvonek po termínu selhal:', err instanceof Error ? err.name : 'unknown'))
  }
  return { due: dueRows.length, overdue: overdueRows.length }
}
