import 'server-only'

import { createHash } from 'node:crypto'
import { z } from 'zod'
import { adminDb, type AdminQuery } from '@/lib/admin/db'

// Co se děje v týmu (R-214, TM06): jeden proud událostí lidí z týmu pro
// Kryštofa. Zápisy práce, odevzdané úkoly, zprávy klientům a hotová práce
// poslaná ke schválení, hovory s klienty (TM07); schůzky přidá TM08. Filtr (člověk,
// zakázka, druh) jde do SQL jen jako ověřené parametry. Běží rolí admin_app.

import { ACTIVITY_KINDS, type ActivityKind } from './activity-model'

export { ACTIVITY_KINDS, ACTIVITY_LABEL, type ActivityKind } from './activity-model'

export type ActivityFile = { id: string; filename: string; href: string }

export type ActivityItem = {
  kind: ActivityKind
  id: string
  at: string
  memberId: string
  memberName: string
  projectId: string | null
  projectName: string | null
  /** Hlavní věta: co udělal, nadpis úkolu, položka Procesu. */
  title: string | null
  body: string | null
  place: string | null
  link: string | null
  minutes: number | null
  taskId: string | null
  taskTitle: string | null
  files: ActivityFile[]
}

const uuidOrNull = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .pipe(z.string().uuid().nullable())
  .catch(null)

/** Filtr z adresy (?clovek=&zakazka=&druh=). Nesmysl = bez filtru, nikdy do SQL. */
export const activityFilterSchema = z.object({
  memberId: uuidOrNull,
  projectId: uuidOrNull,
  kind: z.enum(ACTIVITY_KINDS).nullable().catch(null),
})
export type ActivityFilter = z.infer<typeof activityFilterSchema>

export function parseActivityFilter(sp: Record<string, string | string[] | undefined>): ActivityFilter {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
  return activityFilterSchema.parse({ memberId: one(sp.clovek), projectId: one(sp.zakazka), kind: one(sp.druh) || null })
}

const PROJECT_NAME = `COALESCE(NULLIF(btrim(p.company), ''), p.client_name)`

// Pevný text dotazu; filtry jen jako $1–$3, počet jako $4.
const ACTIVITY_SQL = `
  SELECT * FROM (
    SELECT 'work' AS kind, l.id::text AS id, l.created_at AS at, l.member_id::text AS member_id, m.name AS member_name,
           l.project_id::text AS project_id, ${PROJECT_NAME} AS project_name,
           l.what AS title, l.how AS body, l.place, l.link, l.minutes, l.task_id::text AS task_id, tk.title AS task_title,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.filename) ORDER BY f.created_at)
                     FROM team.work_log_files f WHERE f.log_id = l.id), '[]'::jsonb) AS files
    FROM team.work_log l
    JOIN team.members m ON m.id = l.member_id
    LEFT JOIN public.projects p ON p.id = l.project_id
    LEFT JOIN team.tasks tk ON tk.id = l.task_id
    UNION ALL
    SELECT 'delivery', d.id::text, d.created_at, d.member_id::text, m.name,
           t.project_id::text, ${PROJECT_NAME},
           d.what, d.how, NULL, NULLIF(d.links->>0, ''), NULL, t.id::text, t.title,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.filename) ORDER BY f.created_at)
                     FROM team.delivery_files f WHERE f.delivery_id = d.id), '[]'::jsonb)
    FROM team.deliveries d
    JOIN team.tasks t ON t.id = d.task_id
    JOIN team.members m ON m.id = d.member_id
    LEFT JOIN public.projects p ON p.id = t.project_id
    UNION ALL
    SELECT 'message', msg.id::text, msg.created_at, msg.team_member_id::text, m.name,
           msg.project_id::text, ${PROJECT_NAME},
           NULL, left(msg.body, 400), NULL, NULL, NULL, NULL, NULL, '[]'::jsonb
    FROM portal.messages msg
    JOIN team.members m ON m.id = msg.team_member_id
    LEFT JOIN public.projects p ON p.id = msg.project_id
    WHERE msg.author = 'team'
    UNION ALL
    SELECT 'review', a.id::text, a.created_at, a.member_id::text, m.name,
           a.project_id::text, ${PROJECT_NAME},
           w.body, NULL, NULL, NULL, NULL, NULL, NULL, '[]'::jsonb
    FROM team.audit a
    JOIN team.members m ON m.id = a.member_id
    LEFT JOIN public.projects p ON p.id = a.project_id
    LEFT JOIN portal.work_items w ON w.id::text = a.detail->>'item'
    WHERE a.action = 'work.review_request'
    UNION ALL
    SELECT 'call', c.id::text, c.created_at, c.member_id::text, m.name,
           c.project_id::text, ${PROJECT_NAME},
           c.summary,
           CASE WHEN c.next_step IS NOT NULL
                THEN 'Další krok do ' || to_char(c.next_on, 'FMDD. FMMM.') || ': ' || c.next_step END,
           CASE c.direction WHEN 'in' THEN 'Volal klient' ELSE 'Volal(a) klientovi' END,
           NULL, c.minutes, NULL, NULL, '[]'::jsonb
    FROM team.calls c
    JOIN team.members m ON m.id = c.member_id
    LEFT JOIN public.projects p ON p.id = c.project_id
  ) x
  WHERE ($1::text IS NULL OR x.member_id = $1::text)
    AND ($2::text IS NULL OR x.project_id = $2::text)
    AND ($3::text IS NULL OR x.kind = $3::text)
  ORDER BY x.at DESC
  LIMIT $4::int
`

/** Dotaz pro dávku (jedno kolo s ostatními částmi stránky). */
export function activityQuery(filter: ActivityFilter, limit = 100): AdminQuery {
  const f = activityFilterSchema.parse(filter)
  return { text: ACTIVITY_SQL, params: [f.memberId, f.projectId, f.kind, Math.min(Math.max(1, Math.trunc(limit)), 200)] }
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

export function toActivity(r: Record<string, unknown>): ActivityItem {
  const kind = (ACTIVITY_KINDS as readonly string[]).includes(String(r.kind)) ? (r.kind as ActivityKind) : 'work'
  const raw = typeof r.files === 'string' ? (JSON.parse(r.files) as unknown) : r.files
  const base = kind === 'delivery' ? '/api/tym-ukoly/soubory/' : '/api/tym-prace/soubory/'
  const files = (Array.isArray(raw) ? raw : []).flatMap((f) => {
    const o = f as Record<string, unknown>
    return typeof o?.id === 'string' && typeof o.filename === 'string' ? [{ id: o.id, filename: o.filename, href: `${base}${o.id}` }] : []
  })
  const link = str(r.link)
  return {
    kind,
    id: String(r.id),
    at: iso(r.at),
    memberId: String(r.member_id),
    memberName: String(r.member_name ?? ''),
    projectId: str(r.project_id),
    projectName: str(r.project_name),
    title: str(r.title),
    body: str(r.body),
    place: str(r.place),
    link: link && link.startsWith('https://') ? link : null,
    minutes: r.minutes == null ? null : Number(r.minutes),
    taskId: str(r.task_id),
    taskTitle: str(r.task_title),
    files,
  }
}

function missing(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703' || code === '3F000' || code === '42883'
}

export async function loadTeamActivity(filter: ActivityFilter, limit = 100): Promise<ActivityItem[]> {
  try {
    const [rows] = await adminDb.batch([activityQuery(filter, limit)])
    return (rows ?? []).map(toActivity)
  } catch (err) {
    if (missing(err)) return []
    throw err
  }
}

/**
 * Otisk proudu pro živé obnovení (ETag). Mění se s každým novým zápisem,
 * odevzdáním, zprávou člověka z týmu nebo posláním ke schválení. Nic nečte
 * z obsahu, jen poslední čas a počet.
 */
export async function teamActivityStamp(): Promise<string> {
  const rows = await adminDb`
    SELECT concat_ws('|',
      (SELECT count(*) || ':' || COALESCE(max(created_at)::text, '') FROM team.work_log),
      (SELECT count(*) || ':' || COALESCE(max(created_at)::text, '') FROM team.deliveries),
      (SELECT count(*) || ':' || COALESCE(max(created_at)::text, '') FROM portal.messages WHERE author = 'team'),
      (SELECT count(*) || ':' || COALESCE(max(created_at)::text, '') FROM team.audit WHERE action = 'work.review_request'),
      (SELECT count(*)::text FROM portal.work_items WHERE team_review_at IS NOT NULL),
      (SELECT count(*) || ':' || COALESCE(max(created_at)::text, '') FROM team.calls)
    ) AS s
  `
  return `"${createHash('sha256').update(String(rows[0]?.s ?? '')).digest('base64url').slice(0, 22)}"`
}

export type ActivityOption = { id: string; name: string }
export type ActivityPage = { items: ActivityItem[]; members: ActivityOption[]; projects: ActivityOption[] }

const OPTION_MEMBERS_SQL = `SELECT m.id::text AS id, m.name FROM team.members m ORDER BY m.status = 'disabled', m.name`
// Zakázky, které někdo z týmu má, nebo na nich kdy pracoval.
const OPTION_PROJECTS_SQL = `
  SELECT p.id::text AS id, ${PROJECT_NAME} AS name
  FROM public.projects p
  WHERE p.team_member_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM team.work_log l WHERE l.project_id = p.id)
     OR EXISTS (SELECT 1 FROM team.assignments a WHERE a.project_id = p.id)
  ORDER BY p.closed_at IS NOT NULL, 2
  LIMIT 300
`

/** Dotazy stránky Co se děje (proud + volby filtru), jedno kolo. */
export function activityPageQueries(filter: ActivityFilter, limit = 100): AdminQuery[] {
  return [activityQuery(filter, limit), { text: OPTION_MEMBERS_SQL, params: [] }, { text: OPTION_PROJECTS_SQL, params: [] }]
}

export async function loadActivityPage(filter: ActivityFilter, limit = 100): Promise<ActivityPage> {
  try {
    const [items, members, projects] = await adminDb.batch(activityPageQueries(filter, limit))
    const opt = (rows: Record<string, unknown>[] | undefined) =>
      (rows ?? []).map((r) => ({ id: String(r.id), name: String(r.name ?? '') || 'Bez názvu' }))
    return { items: (items ?? []).map(toActivity), members: opt(members), projects: opt(projects) }
  } catch (err) {
    if (missing(err)) return { items: [], members: [], projects: [] }
    throw err
  }
}
