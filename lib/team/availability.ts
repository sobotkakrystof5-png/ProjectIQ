import 'server-only'
import { teamDb } from './db'
import { availabilityDbErrorText, type AvailabilityInput, type TeamAvailability } from './availability-model'

// Volno pro klienty člověka z týmu (R-214, TM08b, D-T14, migrace 206). Klient
// si v něm u přidělené zakázky v /klient domluví konzultaci; Meet založí
// Google z účtu člověka (lib/admin/consultations.ts). Jen vlastní volno,
// člověka bere databáze z app.member_id.

export type AvailabilityResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const missing = (err: unknown) => ['42883', '42P01', '3F000', '42703'].includes((err as { code?: string })?.code ?? '')
const dayOnly = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10)

function dbError(err: unknown): string {
  const code = (err as { code?: string })?.code
  if (!['P0001', 'P0002', 'P0429', '42501'].includes(code ?? '')) {
    console.error('[tym/volno] databáze:', err instanceof Error ? err.name : 'unknown', code ?? '')
  }
  return availabilityDbErrorText(code)
}

/** Výskyty volna od–do (pražské dny včetně). Bez migrace 206 nic. */
export async function loadTeamAvailability(memberId: string, from: string, to: string): Promise<TeamAvailability[] | null> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.my_availability(${from}::date, ${to}::date)`
    return rows.map((r) => ({
      id: String(r.availability_id),
      day: dayOnly(r.day),
      startsAt: new Date(r.starts_at as string).toISOString(),
      endsAt: new Date(r.ends_at as string).toISOString(),
      slotMinutes: Number(r.slot_minutes),
      repeatWeekly: r.repeat_weekly === true,
      repeatUntil: r.repeat_until ? dayOnly(r.repeat_until) : null,
    }))
  } catch (err) {
    if (missing(err)) return null
    throw err
  }
}

export async function addTeamAvailability(memberId: string, input: AvailabilityInput): Promise<AvailabilityResult<{ id: string }>> {
  try {
    const rows = await teamDb({ memberId })<{ id: string }>`
      SELECT team.add_availability(${input.day}::date, ${input.from}::time, ${input.to}::time, ${input.slotMinutes}::int,
                                   ${input.repeat}, ${input.until}::date)::text AS id`
    return { ok: true, id: String(rows[0].id) }
  } catch (err) {
    return { ok: false, error: dbError(err) }
  }
}

export async function removeTeamAvailability(
  memberId: string,
  id: string,
  day: string | null,
): Promise<AvailabilityResult<{ snapshot: Record<string, unknown> }>> {
  try {
    const rows = await teamDb({ memberId })<{ s: Record<string, unknown> }>`SELECT team.remove_availability(${id}, ${day}::date) AS s`
    return { ok: true, snapshot: rows[0].s }
  } catch (err) {
    return { ok: false, error: dbError(err) }
  }
}

export async function restoreTeamAvailability(memberId: string, snapshot: Record<string, unknown>): Promise<AvailabilityResult> {
  try {
    await teamDb({ memberId })`SELECT team.restore_availability(${JSON.stringify(snapshot)}::jsonb)`
    return { ok: true }
  } catch (err) {
    return { ok: false, error: dbError(err) }
  }
}
