import 'server-only'
import { adminDb } from '@/lib/admin/db'
import type { TeamStatus } from '@/lib/admin/team/model'
import { EMPTY_STATS, toStats, type TeamStats } from '@/lib/team/stats-model'

// Čísla týmu pro Kryštofa (R-214, TM09): stejná funkce jako Přehled člověka
// (`team.member_stats`, migrace 203), takže čísla sedí. Bez migrace prázdno.

const missing = (err: unknown) => ['42883', '42P01', '3F000'].includes((err as { code?: string })?.code ?? '')

export type MemberStatsRow = { id: string; name: string; status: TeamStatus; stats: TeamStats }

const ALL_SQL = `
  SELECT m.id::text AS id, m.name, m.status, s.*
  FROM team.members m
  CROSS JOIN LATERAL team.member_stats(m.id) s
  ORDER BY (m.status = 'disabled'), m.name
`

export async function loadTeamStatsAll(): Promise<MemberStatsRow[]> {
  try {
    const [rows] = await adminDb.batch([{ text: ALL_SQL, params: [] }])
    return (rows ?? []).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      status: r.status as TeamStatus,
      stats: toStats(r),
    }))
  } catch (err) {
    if (missing(err)) return []
    throw err
  }
}

export async function loadMemberStats(memberId: string): Promise<TeamStats> {
  try {
    const [rows] = await adminDb.batch([{ text: 'SELECT * FROM team.member_stats($1::uuid)', params: [memberId] }])
    return toStats(rows?.[0])
  } catch (err) {
    if (missing(err)) return EMPTY_STATS
    throw err
  }
}
