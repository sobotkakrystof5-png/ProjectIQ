import 'server-only'
import { teamDb, type TeamRow } from './db'
import { callDbErrorText, type CalendarItem, type CalendarKind, type TeamCall } from './calls-model'

// Hovory a kalendář v prostoru Tým (R-214, TM07, migrace 201). Vše přes
// funkce team.*: jen přidělené zakázky aktivního člověka. Bez migrace 201
// (42883/42P01) je seznam prázdný, nic nespadne.

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null)
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown): string | null => {
  if (!v) return null
  if (v instanceof Date) {
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return `${v.getFullYear()}-${m}-${d}`
  }
  return String(v).slice(0, 10)
}

const pgCode = (err: unknown): string | undefined => (err as { code?: string })?.code
const missing = (err: unknown) => ['42883', '42P01', '3F000'].includes(pgCode(err) ?? '')

export function toCall(r: TeamRow): TeamCall {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    projectName: String(r.project_name ?? 'Zakázka'),
    clientPhone: text(r.client_phone),
    calledAt: iso(r.called_at) ?? new Date(0).toISOString(),
    direction: r.direction === 'in' ? 'in' : 'out',
    minutes: r.minutes == null ? null : Number(r.minutes),
    summary: String(r.summary ?? ''),
    nextStep: text(r.next_step),
    nextOn: day(r.next_on),
    nextDoneAt: iso(r.next_done_at),
    author: String(r.author ?? ''),
    mine: r.mine === true,
    createdAt: iso(r.created_at) ?? new Date(0).toISOString(),
  }
}

/** Hovory u zakázky, nebo (bez zakázky) moje hovory a otevřené další kroky. */
export async function loadTeamCalls(memberId: string, projectId: string | null): Promise<TeamCall[]> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.call_list(${projectId}::uuid)`
    return rows.map(toCall)
  } catch (err) {
    if (missing(err)) return []
    throw err
  }
}

const KINDS: readonly CalendarKind[] = ['task_due', 'task_planned', 'phase', 'project', 'call_step', 'meeting']

export function toCalendarItem(r: TeamRow): CalendarItem | null {
  const kind = KINDS.find((k) => k === r.kind)
  if (!kind) return null
  return {
    kind,
    refId: String(r.ref_id),
    title: String(r.title ?? ''),
    projectId: r.project_id ? String(r.project_id) : null,
    projectName: text(r.project_name),
    startsOn: day(r.starts_on),
    endsOn: day(r.ends_on),
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    status: text(r.status),
  }
}

/** Kalendář a harmonogram v rozsahu dní (nejvýš 400 dní, hlídá i databáze). */
export async function loadTeamCalendar(memberId: string, from: string, to: string): Promise<CalendarItem[]> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.my_calendar(${from}::date, ${to}::date)`
    return rows.flatMap((r) => {
      const it = toCalendarItem(r)
      return it ? [it] : []
    })
  } catch (err) {
    if (missing(err)) return []
    throw err
  }
}

export function callDbError(err: unknown): string {
  const e = err as { code?: string; message?: string }
  if (!['P0001', 'P0002', 'P0409', 'P0429', '42501'].includes(e?.code ?? '')) {
    console.error('[tym/hovory] databáze:', err instanceof Error ? err.name : 'unknown', e?.code ?? '')
  }
  return callDbErrorText(e?.code, e?.message)
}
