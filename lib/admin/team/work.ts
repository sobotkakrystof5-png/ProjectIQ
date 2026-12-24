import 'server-only'

import { z } from 'zod'
import { adminDb, q } from '@/lib/admin/db'
import { sendBrandedEmail } from '@/lib/email'
import { adminEmail } from '@/lib/lead-origins'
import { createNotification } from '@/lib/notifications'
import { TIMER_REMIND_HOURS } from '@/lib/process/time'
import type { WorkLogFile } from '@/lib/team/work-model'
import { teamIdSchema, type TeamResult } from './model'

// Zápis práce a hotová práce lidí z týmu na straně adminu (R-214, TM05,
// migrace 199). Běží rolí admin_app; přihlášení admina ověřuje volající
// (`app/team-actions.ts`). Kryštof zápisy jen čte (evidence práce, D-T4).
// „Schválit a poslat" přepne položku Procesu na Ke kontrole (klient ji uvidí
// se Sedí / Ještě upravit), „Vrátit" ji nechá rozpracovanou s poznámkou.
// Člověku jde zvonek v /tym; Zpět ho smaže spolu se změnou.

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v))
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown): string => {
  if (v instanceof Date) {
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return `${v.getFullYear()}-${m}-${d}`
  }
  return String(v ?? '').slice(0, 10)
}

function missing(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703' || code === '3F000' || code === '42883'
}

function failed(err: unknown, what: string): { ok: false; error: string } {
  console.error(`[tým/práce] ${what} selhalo:`, err instanceof Error ? err.message : 'unknown')
  return { ok: false, error: 'Něco se nepovedlo. Zkuste to prosím znovu.' }
}

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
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

// ------------------------------------------------------------------ zápisy práce

export type AdminWorkLog = {
  id: string
  memberId: string
  memberName: string
  projectId: string | null
  projectName: string | null
  taskId: string | null
  taskTitle: string | null
  itemBody: string | null
  day: string
  what: string
  how: string | null
  place: string | null
  link: string | null
  minutes: number | null
  createdAt: string
  files: WorkLogFile[]
}

const LOG_SELECT = `
  SELECT l.id::text, l.member_id::text, m.name AS member_name, l.project_id::text,
         COALESCE(NULLIF(btrim(p.company), ''), p.client_name) AS project_name,
         l.task_id::text, tk.title AS task_title, w.body AS item_body,
         l.day, l.what, l.how, l.place, l.link, l.minutes, l.created_at,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.filename, 'mime', f.mime) ORDER BY f.created_at)
                   FROM team.work_log_files f WHERE f.log_id = l.id), '[]'::jsonb) AS files
  FROM team.work_log l
  JOIN team.members m ON m.id = l.member_id
  LEFT JOIN public.projects p ON p.id = l.project_id
  LEFT JOIN team.tasks tk ON tk.id = l.task_id
  LEFT JOIN portal.work_items w ON w.id = l.work_item_id
`

export function toAdminWorkLog(r: Record<string, unknown>): AdminWorkLog {
  return {
    id: String(r.id),
    memberId: String(r.member_id),
    memberName: String(r.member_name ?? ''),
    projectId: str(r.project_id),
    projectName: str(r.project_name),
    taskId: str(r.task_id),
    taskTitle: str(r.task_title),
    itemBody: str(r.item_body),
    day: day(r.day),
    what: String(r.what ?? ''),
    how: str(r.how),
    place: str(r.place),
    link: typeof r.link === 'string' && r.link.startsWith('https://') ? r.link : null,
    minutes: r.minutes == null ? null : Number(r.minutes),
    createdAt: iso(r.created_at) ?? new Date(0).toISOString(),
    files: files(r.files),
  }
}

export type ProjectTeamWork = { logs: AdminWorkLog[]; minutes: number; running: { memberName: string; startedAt: string } | null }

/** Zápisy práce a čas lidí z týmu u jedné zakázky (detail zakázky, záložka Proces). */
export async function loadProjectTeamWork(projectId: string): Promise<ProjectTeamWork> {
  const empty: ProjectTeamWork = { logs: [], minutes: 0, running: null }
  const id = teamIdSchema.safeParse(projectId)
  if (!id.success) return empty
  try {
    const [logs, time] = await adminDb.batch([
      { text: `${LOG_SELECT} WHERE l.project_id = $1::uuid ORDER BY l.created_at DESC LIMIT 200`, params: [id.data] },
      q`
        SELECT COALESCE(sum(t.minutes) FILTER (WHERE NOT (t.source = 'timer' AND t.ended_at IS NULL)), 0)::int AS minutes,
               (SELECT m.name FROM public.work_time_entries r JOIN team.members m ON m.id = r.team_member_id
                 WHERE r.project_id = ${id.data} AND r.source = 'timer' AND r.ended_at IS NULL AND r.deleted_at IS NULL
                   AND r.team_member_id IS NOT NULL LIMIT 1) AS running_name,
               (SELECT r.started_at FROM public.work_time_entries r
                 WHERE r.project_id = ${id.data} AND r.source = 'timer' AND r.ended_at IS NULL AND r.deleted_at IS NULL
                   AND r.team_member_id IS NOT NULL LIMIT 1) AS running_at
        FROM public.work_time_entries t
        WHERE t.project_id = ${id.data} AND t.team_member_id IS NOT NULL AND t.deleted_at IS NULL
      `,
    ])
    const t = time[0]
    return {
      logs: logs.map(toAdminWorkLog),
      minutes: Number(t?.minutes ?? 0),
      running: t?.running_name ? { memberName: String(t.running_name), startedAt: iso(t.running_at) ?? '' } : null,
    }
  } catch (err) {
    if (missing(err)) return empty
    throw err
  }
}

/** Soubor ze zápisu práce pro admina (routa ho vydá jen přihlášenému adminovi). */
export async function adminWorkLogFile(fileId: string): Promise<{ storage_path: string; mime: string; filename: string } | null> {
  const id = teamIdSchema.safeParse(fileId)
  if (!id.success) return null
  const rows = await adminDb`SELECT storage_path, mime, filename FROM team.work_log_files WHERE id = ${id.data}`.catch(
    (err: unknown) => {
      if (missing(err)) return []
      throw err
    },
  )
  const r = rows[0] as { storage_path: string; mime: string; filename: string } | undefined
  return r ?? null
}

// ------------------------------------------------------------------ hotová práce ke schválení

export type WorkReview = {
  itemId: string
  body: string
  status: string
  projectId: string
  projectName: string
  memberId: string
  memberName: string
  requestedAt: string
  log: AdminWorkLog | null
}

/** Položky Procesu, které člověk z týmu poslal ke schválení a Kryštof je ještě nevyřídil. */
export async function listWorkReviews(filter: { memberId?: string; projectId?: string } = {}): Promise<WorkReview[]> {
  try {
    const rows = await adminDb`
      SELECT w.id::text AS item_id, w.body, w.status, w.project_id::text,
             COALESCE(NULLIF(btrim(p.company), ''), p.client_name) AS project_name,
             w.team_review_member::text AS member_id, m.name AS member_name, w.team_review_at,
             w.team_review_log::text AS log_id
      FROM portal.work_items w
      JOIN public.projects p ON p.id = w.project_id
      JOIN team.members m ON m.id = w.team_review_member
      WHERE w.team_review_at IS NOT NULL
        AND (${filter.memberId ?? null}::uuid IS NULL OR w.team_review_member = ${filter.memberId ?? null}::uuid)
        AND (${filter.projectId ?? null}::uuid IS NULL OR w.project_id = ${filter.projectId ?? null}::uuid)
      ORDER BY w.team_review_at
      LIMIT 100
    `
    const logIds = rows.map((r) => r.log_id).filter((v): v is string => typeof v === 'string')
    const logs = logIds.length
      ? (await adminDb.batch([{ text: `${LOG_SELECT} WHERE l.id = ANY($1::uuid[])`, params: [logIds] }]))[0]
      : []
    const byId = new Map(logs.map((l) => [String(l.id), toAdminWorkLog(l)]))
    return rows.map((r) => ({
      itemId: String(r.item_id),
      body: String(r.body ?? ''),
      status: String(r.status ?? ''),
      projectId: String(r.project_id),
      projectName: String(r.project_name ?? ''),
      memberId: String(r.member_id),
      memberName: String(r.member_name ?? ''),
      requestedAt: iso(r.team_review_at) ?? '',
      log: typeof r.log_id === 'string' ? (byId.get(r.log_id) ?? null) : null,
    }))
  } catch (err) {
    if (missing(err)) return []
    throw err
  }
}

/** Počet položek čekajících na Kryštofa (Dnes, admin › Tým). */
export async function workReviewCount(): Promise<number> {
  try {
    const rows = await adminDb`SELECT count(*)::int AS n FROM portal.work_items WHERE team_review_at IS NOT NULL`
    return Number(rows[0]?.n ?? 0)
  } catch (err) {
    if (missing(err)) return 0
    throw err
  }
}

/** Stav položky před Kryštofovým rozhodnutím; Zpět ho vrátí. */
export type ReviewSnapshot = {
  status: string
  reviewAt: string
  reviewMember: string
  reviewLog: string | null
  notificationId: string | null
}

type Locked = {
  id: string
  status: string
  project_id: string
  team_review_at: unknown
  team_review_member: string | null
  team_review_log: string | null
  body: string
}

async function lockReview(itemId: string): Promise<Locked | null> {
  const rows = await adminDb`
    SELECT w.id::text, w.status, w.project_id::text, w.team_review_at, w.team_review_member::text,
           w.team_review_log::text, w.body
    FROM portal.work_items w
    WHERE w.id = ${itemId} AND w.team_review_at IS NOT NULL
  `
  return (rows[0] as Locked | undefined) ?? null
}

function snapshot(w: Locked, notificationId: string | null): ReviewSnapshot {
  return {
    status: w.status,
    reviewAt: iso(w.team_review_at) ?? new Date().toISOString(),
    reviewMember: String(w.team_review_member),
    reviewLog: w.team_review_log,
    notificationId,
  }
}

function itemTitle(body: string): string {
  const one = body.replace(/\s+/g, ' ').trim()
  return one.length > 80 ? `${one.slice(0, 79)}…` : one
}

const memberLink = (projectId: string) => `/tym/zakazky/${projectId}`

/**
 * Schválit a poslat: položka jde klientovi na Ke kontrole (Sedí / Ještě
 * upravit), „čeká na Kryštofa" zmizí, člověk dostane zvonek. Vše v jedné
 * transakci. Vrací stav před změnou pro Zpět.
 */
export async function approveWorkReview(itemId: string): Promise<TeamResult<{ snapshot: ReviewSnapshot; projectId: string }>> {
  const id = teamIdSchema.safeParse(itemId)
  if (!id.success) return { ok: false, error: 'Položku jsme nenašli.' }
  try {
    const w = await lockReview(id.data)
    if (!w) return { ok: false, error: 'Tahle položka už na schválení nečeká. Obnovte prosím stránku.' }
    if (w.status !== 'accepted' && w.status !== 'in_progress') {
      return { ok: false, error: 'Položka už není rozpracovaná. Obnovte prosím stránku.' }
    }
    const [, , notif] = await adminDb.batch([
      q`SELECT portal_admin_work_item_set(${id.data}::uuid, 'review', '')`,
      q`UPDATE portal.work_items SET team_review_at = NULL, team_review_member = NULL, team_review_log = NULL,
                                     team_returned_at = NULL, team_return_note = NULL
        WHERE id = ${id.data}`,
      q`INSERT INTO team.notifications (member_id, type, title, body, link, project_id)
        VALUES (${w.team_review_member}::uuid, 'work_approved', ${`Kryštof poslal klientovi: ${itemTitle(w.body)}`.slice(0, 200)},
                'Klient teď potvrdí, jestli to sedí.', ${memberLink(w.project_id)}, ${w.project_id}::uuid)
        RETURNING id::text`,
    ])
    return { ok: true, snapshot: snapshot(w, notif[0] ? String(notif[0].id) : null), projectId: w.project_id }
  } catch (err) {
    if (missing(err)) return { ok: false, error: 'Tahle část ještě není připravená.' }
    return failed(err, 'schválení práce')
  }
}

/**
 * Zpět po schválení: jen dokud klient nerozhodl (položka je pořád Ke kontrole).
 * Položka se vrátí do původního stavu, znovu čeká na Kryštofa, zvonek zmizí.
 */
export async function undoApproveWorkReview(itemId: string, snap: ReviewSnapshot): Promise<TeamResult> {
  const id = teamIdSchema.safeParse(itemId)
  const prev = z.enum(['accepted', 'in_progress']).safeParse(snap?.status)
  if (!id.success || !prev.success) return { ok: false, error: 'Vrátit už to nejde.' }
  try {
    const rows = await adminDb`SELECT status FROM portal.work_items WHERE id = ${id.data}`
    if (rows[0]?.status !== 'review') return { ok: false, error: 'Klient už odpověděl, vrátit to nejde.' }
    await adminDb.batch([
      q`SELECT portal_admin_work_item_set(${id.data}::uuid, ${prev.data}, '')`,
      q`UPDATE portal.work_items SET team_review_at = ${snap.reviewAt}::timestamptz, team_review_member = ${snap.reviewMember}::uuid,
                                     team_review_log = ${snap.reviewLog}::uuid
        WHERE id = ${id.data}`,
      q`DELETE FROM team.notifications WHERE id = ${snap.notificationId}::uuid`,
    ])
    return { ok: true }
  } catch (err) {
    return failed(err, 'vrácení schválení')
  }
}

export const returnWorkSchema = z.object({
  itemId: teamIdSchema,
  note: z.string().trim().min(3, 'Napište krátce, co upravit.').max(500, 'Poznámka může mít nejvýš 500 znaků.'),
})

/** Vrátit s poznámkou: položka zůstane rozpracovaná, člověk uvidí poznámku a zvonek. */
export async function returnWorkReview(raw: unknown): Promise<TeamResult<{ snapshot: ReviewSnapshot; projectId: string }>> {
  const parsed = returnWorkSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím poznámku.' }
  const { itemId, note } = parsed.data
  try {
    const w = await lockReview(itemId)
    if (!w) return { ok: false, error: 'Tahle položka už na schválení nečeká. Obnovte prosím stránku.' }
    const [, notif] = await adminDb.batch([
      q`UPDATE portal.work_items SET team_review_at = NULL, team_review_member = NULL, team_review_log = NULL,
                                     team_returned_at = now(), team_return_note = ${note}
        WHERE id = ${itemId}`,
      q`INSERT INTO team.notifications (member_id, type, title, body, link, project_id)
        VALUES (${w.team_review_member}::uuid, 'work_returned', ${`Kryštof vrátil: ${itemTitle(w.body)}`.slice(0, 200)},
                ${note.slice(0, 400)}, ${memberLink(w.project_id)}, ${w.project_id}::uuid)
        RETURNING id::text`,
    ])
    return { ok: true, snapshot: snapshot(w, notif[0] ? String(notif[0].id) : null), projectId: w.project_id }
  } catch (err) {
    if (missing(err)) return { ok: false, error: 'Tahle část ještě není připravená.' }
    return failed(err, 'vrácení práce')
  }
}

/** Zpět po vrácení: položka znovu čeká na Kryštofa, poznámka a zvonek zmizí. */
export async function undoReturnWorkReview(itemId: string, snap: ReviewSnapshot): Promise<TeamResult> {
  const id = teamIdSchema.safeParse(itemId)
  if (!id.success || !snap?.reviewMember) return { ok: false, error: 'Vrátit už to nejde.' }
  try {
    const rows = await adminDb`
      UPDATE portal.work_items SET team_review_at = ${snap.reviewAt}::timestamptz, team_review_member = ${snap.reviewMember}::uuid,
                                   team_review_log = ${snap.reviewLog}::uuid, team_returned_at = NULL, team_return_note = NULL
      WHERE id = ${id.data} AND team_review_at IS NULL AND status IN ('accepted', 'in_progress')
      RETURNING id
    `
    if (!rows[0]) return { ok: false, error: 'Vrátit už to nejde, položka se mezitím změnila.' }
    await adminDb`DELETE FROM team.notifications WHERE id = ${snap.notificationId}::uuid`
    return { ok: true }
  } catch (err) {
    return failed(err, 'zrušení vrácení')
  }
}

// ------------------------------------------------------------------ upozornění Kryštofovi

type Deps = { sendEmail?: typeof sendBrandedEmail; notify?: typeof createNotification }

/** Člověk poslal položku ke schválení: zvonek a e-mail Kryštofovi. */
export async function notifyWorkReview(itemId: string, deps: Deps = {}): Promise<void> {
  const rows = await adminDb`
    SELECT w.body, m.name, COALESCE(NULLIF(btrim(p.company), ''), p.client_name) AS project_name, l.what, l.link
    FROM portal.work_items w
    JOIN team.members m ON m.id = w.team_review_member
    JOIN public.projects p ON p.id = w.project_id
    LEFT JOIN team.work_log l ON l.id = w.team_review_log
    WHERE w.id = ${itemId} AND w.team_review_at IS NOT NULL
  `
  const r = rows[0] as { body: string; name: string; project_name: string; what: string | null; link: string | null } | undefined
  if (!r) return
  const link = '/dashboard/tym#ke-kontrole'
  const title = `${r.name}: hotová práce čeká na schválení (${r.project_name})`.slice(0, 200)
  const body = [itemTitle(r.body), r.what].filter(Boolean).join(' · ').slice(0, 500)
  await (deps.notify ?? createNotification)({ type: 'team_work_review', title, body, link })
  const to = adminEmail()
  if (!to) return
  await (deps.sendEmail ?? sendBrandedEmail)({
    to,
    subject: title.slice(0, 150),
    heading: 'Hotová práce čeká na schválení',
    intro: `${r.name} poslal(a) práci klientovi ke schválení. Klient ji uvidí, až ji schválíte.`,
    fields: [
      { label: 'Zakázka', value: r.project_name },
      { label: 'Položka', value: r.body.slice(0, 500) },
      ...(r.what ? [{ label: 'Co udělal(a)', value: r.what.slice(0, 1000) }] : []),
      ...(r.link ? [{ label: 'Kde', value: r.link }] : []),
    ],
    ctas: [{ label: 'Zkontrolovat', href: `${appUrl()}${link}` }],
  }).catch((err: unknown) => console.error('[tým/práce] e-mail Kryštofovi neodešel:', err instanceof Error ? err.name : 'unknown'))
}

/**
 * Zapomenuté stopky člověka z týmu: po 4 h jednou zvonek v /tym. Volá minutový
 * spouštěč vedle Kryštofových stopek (`remindForgottenTimers`). Vrací počet.
 */
export async function remindTeamTimers(): Promise<number> {
  try {
    const rows = await adminDb`
      WITH due AS (
        UPDATE public.work_time_entries t SET reminded_at = now()
        WHERE t.source = 'timer' AND t.ended_at IS NULL AND t.deleted_at IS NULL AND t.team_member_id IS NOT NULL
          AND t.reminded_at IS NULL AND t.started_at < now() - make_interval(hours => ${TIMER_REMIND_HOURS})
        RETURNING t.team_member_id, t.project_id
      )
      INSERT INTO team.notifications (member_id, type, title, body, link, project_id)
      SELECT d.team_member_id, 'timer_running', ${`Stopky vám běží už ${TIMER_REMIND_HOURS} hodiny`},
             'Pořád na tom pracujete? Když ne, zastavte je a čas opravte v zápisu.', '/tym/zakazky/' || d.project_id::text, d.project_id
      FROM due d
      RETURNING id
    `
    return rows.length
  } catch (err) {
    if (missing(err)) return 0
    throw err
  }
}

/**
 * Klient u položky Procesu klikl Sedí, nebo Ještě upravit (TM06): zvonek
 * člověku z týmu, který zakázku má (jen aktivnímu). Bez člověka nic.
 */
export async function notifyTeamOfClientReview(itemId: string, decision: 'ok' | 'changes', note: string): Promise<boolean> {
  const id = teamIdSchema.safeParse(itemId)
  if (!id.success) return false
  try {
    const rows = await adminDb`
      INSERT INTO team.notifications (member_id, type, title, body, link, project_id)
      SELECT p.team_member_id,
             ${decision === 'ok' ? 'work_client_ok' : 'work_client_changes'},
             left(${decision === 'ok' ? 'Klient potvrdil: ' : 'Klient chce ještě upravit: '} || regexp_replace(w.body, '\\s+', ' ', 'g'), 200),
             ${decision === 'changes' && note.trim() ? note.trim().slice(0, 400) : null},
             '/tym/zakazky/' || p.id::text, p.id
      FROM portal.work_items w
      JOIN public.projects p ON p.id = w.project_id
      JOIN team.members m ON m.id = p.team_member_id AND m.status = 'active'
      WHERE w.id = ${id.data}
      RETURNING id
    `
    return rows.length > 0
  } catch (err) {
    if (missing(err)) return false
    throw err
  }
}
