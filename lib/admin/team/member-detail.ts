import 'server-only'

import { z } from 'zod'
import { adminDb } from '@/lib/admin/db'
import { teamStatusLabel } from '@/lib/team/projects'
import type { TeamStatus } from '@/lib/admin/team/model'
import { fillWeeks, type WeekTotal } from '@/lib/process/board'
import { activityQuery, toActivity, type ActivityItem } from '@/lib/admin/team/activity'
import { memberCallsQuery, toAdminCall, type AdminCall } from '@/lib/admin/team/calls'

// Detail člověka z týmu pro Kryštofa (R-214, TM06, TM07): kdo to je, jeho
// zakázky, výkaz času po týdnech, chaty u jeho zakázek, hovory s klienty a co
// naposledy udělal. Všechno
// jednou dávkou (jedno kolo do databáze, R-092). Úkoly a práci ke kontrole
// dočítá stránka existujícími funkcemi tasks.ts a work.ts. Role admin_app.

export const MEMBER_WEEKS = 12

export type MemberProject = {
  id: string
  name: string
  statusLabel: string
  closed: boolean
  deadline: string | null
}

export type MemberChat = {
  projectId: string
  projectName: string
  lastAt: string | null
  /** Kdo psal naposledy: klient, Kryštof, nebo člověk z týmu. */
  lastAuthor: 'client' | 'admin' | 'team' | null
  /** Klient čeká na odpověď (poslední zpráva je jeho). */
  waiting: boolean
  mine: number
}

export type MemberDetail = {
  id: string
  name: string
  email: string
  status: TeamStatus
  ndaOn: string | null
  activatedAt: string | null
  projects: MemberProject[]
  weeks: WeekTotal[]
  totalMinutes: number
  chats: MemberChat[]
  calls: AdminCall[]
  activity: ActivityItem[]
}

const PROJECT_NAME = `COALESCE(NULLIF(btrim(p.company), ''), p.client_name)`

const MEMBER_SQL = `
  SELECT m.id::text AS id, m.name, m.email, m.status, m.nda_on::text AS nda_on, m.activated_at
  FROM team.members m WHERE m.id = $1::uuid
`
const PROJECTS_SQL = `
  SELECT p.id::text AS id, ${PROJECT_NAME} AS name, p.status, p.closed_at, p.deadline::text AS deadline
  FROM public.projects p
  WHERE p.team_member_id = $1::uuid
  ORDER BY p.closed_at IS NOT NULL, p.deadline NULLS LAST, p.updated_at DESC
  LIMIT 100
`
// Týdny od pondělí, posledních 12 včetně tohoto. Den zápisu je pražský den.
const WEEKS_SQL = `
  SELECT to_char(date_trunc('week', l.day), 'YYYY-MM-DD') AS week_start, sum(l.minutes)::int AS minutes
  FROM team.work_log l
  WHERE l.member_id = $1::uuid
    AND l.day >= (date_trunc('week', (now() AT TIME ZONE 'Europe/Prague')::date) - interval '${MEMBER_WEEKS - 1} weeks')::date
  GROUP BY 1 ORDER BY 1
`
const TOTAL_SQL = `SELECT COALESCE(sum(minutes), 0)::int AS minutes FROM team.work_log WHERE member_id = $1::uuid`
const CHATS_SQL = `
  SELECT p.id::text AS project_id, ${PROJECT_NAME} AS project_name, last.created_at AS last_at,
         CASE WHEN last.author = 'team' OR last.team_member_id IS NOT NULL THEN 'team' ELSE last.author END AS last_author,
         (SELECT count(*)::int FROM portal.messages x WHERE x.project_id = p.id AND x.team_member_id = $1::uuid) AS mine
  FROM public.projects p
  JOIN portal.projects pp ON pp.id = p.id
  LEFT JOIN LATERAL (
    SELECT msg.created_at, msg.author, msg.team_member_id FROM portal.messages msg
    WHERE msg.project_id = p.id ORDER BY msg.created_at DESC LIMIT 1
  ) last ON true
  WHERE p.team_member_id = $1::uuid AND p.closed_at IS NULL
  ORDER BY last.created_at DESC NULLS LAST
  LIMIT 50
`

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())

/** Jen platné uuid; jinak null a stránka vrátí 404. Nesmysl se do SQL nedostane. */
export function memberIdFrom(raw: unknown): string | null {
  const parsed = z.string().uuid().safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** Dotazy detailu (pro test jednoho kola). */
export function memberDetailQueries(memberId: string) {
  const p = [memberId]
  return [
    { text: MEMBER_SQL, params: p },
    { text: PROJECTS_SQL, params: p },
    { text: WEEKS_SQL, params: p },
    { text: TOTAL_SQL, params: p },
    { text: CHATS_SQL, params: p },
    activityQuery({ memberId, projectId: null, kind: null }, 60),
    memberCallsQuery(memberId),
  ]
}

export async function loadMemberDetail(memberId: string, now: Date = new Date()): Promise<MemberDetail | null> {
  const [members, projects, weeks, total, chats, activity, calls] = await adminDb.batch(memberDetailQueries(memberId))
  const m = members?.[0]
  if (!m) return null
  return {
    id: String(m.id),
    name: String(m.name),
    email: String(m.email),
    status: m.status as TeamStatus,
    ndaOn: m.nda_on ? String(m.nda_on) : null,
    activatedAt: iso(m.activated_at),
    projects: (projects ?? []).map((r) => ({
      id: String(r.id),
      name: String(r.name ?? 'Zakázka'),
      statusLabel: r.closed_at ? 'Uzavřená' : teamStatusLabel(String(r.status ?? '')),
      closed: r.closed_at != null,
      deadline: r.deadline ? String(r.deadline).slice(0, 10) : null,
    })),
    weeks: fillWeeks(
      (weeks ?? []).map((r) => ({ week: String(r.week_start), minutes: Number(r.minutes ?? 0) })),
      now,
      MEMBER_WEEKS,
    ),
    totalMinutes: Number(total?.[0]?.minutes ?? 0),
    chats: (chats ?? []).map((r) => {
      const author = r.last_author === 'client' || r.last_author === 'admin' || r.last_author === 'team' ? r.last_author : null
      return {
        projectId: String(r.project_id),
        projectName: String(r.project_name ?? 'Zakázka'),
        lastAt: iso(r.last_at),
        lastAuthor: author,
        waiting: author === 'client',
        mine: Number(r.mine ?? 0),
      }
    }),
    calls: (calls ?? []).map(toAdminCall),
    activity: (activity ?? []).map(toActivity),
  }
}
