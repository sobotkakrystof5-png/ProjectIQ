import 'server-only'

import { z } from 'zod'
import { adminDb, type AdminQuery } from '@/lib/admin/db'

// Hovory lidí z týmu s klienty pro Kryštofa (R-214, TM07, D-T6): u zakázky
// (záložka Proces) a v detailu člověka. Jen čtení rolí admin_app.

export type AdminCall = {
  id: string
  memberId: string
  memberName: string
  projectId: string
  projectName: string
  calledAt: string
  direction: 'out' | 'in'
  minutes: number | null
  summary: string
  nextStep: string | null
  nextOn: string | null
  nextDoneAt: string | null
}

const PROJECT_NAME = `COALESCE(NULLIF(btrim(p.company), ''), p.client_name)`
const CALL_SELECT = `
  SELECT c.id::text AS id, c.member_id::text AS member_id, m.name AS member_name, c.project_id::text AS project_id,
         ${PROJECT_NAME} AS project_name, c.called_at, c.direction, c.minutes, c.summary, c.next_step,
         to_char(c.next_on, 'YYYY-MM-DD') AS next_on, c.next_done_at
  FROM team.calls c
  JOIN team.members m ON m.id = c.member_id
  JOIN public.projects p ON p.id = c.project_id
`

const uuid = z.string().uuid()
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

export function toAdminCall(r: Record<string, unknown>): AdminCall {
  return {
    id: String(r.id),
    memberId: String(r.member_id),
    memberName: String(r.member_name ?? ''),
    projectId: String(r.project_id),
    projectName: String(r.project_name ?? 'Zakázka'),
    calledAt: iso(r.called_at) ?? new Date(0).toISOString(),
    direction: r.direction === 'in' ? 'in' : 'out',
    minutes: r.minutes == null ? null : Number(r.minutes),
    summary: String(r.summary ?? ''),
    nextStep: text(r.next_step),
    nextOn: text(r.next_on),
    nextDoneAt: iso(r.next_done_at),
  }
}

/** Hovory člověka za 120 dní a jeho nehotové další kroky (do dávky detailu člověka). */
export function memberCallsQuery(memberId: string): AdminQuery {
  return {
    text: `${CALL_SELECT}
      WHERE c.member_id = $1::uuid AND (c.called_at > now() - interval '120 days' OR (c.next_step IS NOT NULL AND c.next_done_at IS NULL))
      ORDER BY c.called_at DESC LIMIT 100`,
    params: [memberId],
  }
}

const missing = (err: unknown) => ['42P01', '42703', '3F000'].includes((err as { code?: string })?.code ?? '')

/** Hovory týmu u zakázky (detail zakázky, záložka Proces). */
export async function loadProjectTeamCalls(projectId: string): Promise<AdminCall[]> {
  const id = uuid.safeParse(projectId)
  if (!id.success) return []
  try {
    const [rows] = await adminDb.batch([
      { text: `${CALL_SELECT} WHERE c.project_id = $1::uuid ORDER BY c.called_at DESC LIMIT 100`, params: [id.data] },
    ])
    return (rows ?? []).map(toAdminCall)
  } catch (err) {
    if (missing(err)) return []
    throw err
  }
}
