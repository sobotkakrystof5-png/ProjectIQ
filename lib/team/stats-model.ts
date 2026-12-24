/**
 * Čísla člověka z týmu (R-214, TM09). Bez serveru: sdílí Přehled člověka
 * i admin (Tým › Čísla týmu, detail člověka). Počítá je jedna funkce v databázi
 * (`team.member_stats`, migrace 203), tady se jen převádějí a popisují.
 */

export type TeamStats = {
  doneTotal: number
  doneMonth: number
  openProjects: number
  phases: { name: string; count: number }[]
  tasksOnTime: number
  tasksLate: number
  tasksOverdue: number
  tasksOpen: number
  weekMinutes: number
  monthMinutes: number
}

export const EMPTY_STATS: TeamStats = {
  doneTotal: 0,
  doneMonth: 0,
  openProjects: 0,
  phases: [],
  tasksOnTime: 0,
  tasksLate: 0,
  tasksOverdue: 0,
  tasksOpen: 0,
  weekMinutes: 0,
  monthMinutes: 0,
}

const num = (v: unknown) => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function phasesOf(v: unknown): TeamStats['phases'] {
  const arr = typeof v === 'string' ? (JSON.parse(v) as unknown) : v
  if (!Array.isArray(arr)) return []
  return arr
    .map((p) => (p && typeof p === 'object' ? (p as { name?: unknown; count?: unknown }) : {}))
    .filter((p) => typeof p.name === 'string' && p.name.trim() !== '')
    .map((p) => ({ name: String(p.name).slice(0, 120), count: num(p.count) }))
    .filter((p) => p.count > 0)
}

export function toStats(r: Record<string, unknown> | undefined | null): TeamStats {
  if (!r) return EMPTY_STATS
  return {
    doneTotal: num(r.done_total),
    doneMonth: num(r.done_month),
    openProjects: num(r.open_projects),
    phases: phasesOf(r.phases),
    tasksOnTime: num(r.tasks_on_time),
    tasksLate: num(r.tasks_late),
    tasksOverdue: num(r.tasks_overdue),
    tasksOpen: num(r.tasks_open),
    weekMinutes: num(r.week_minutes),
    monthMinutes: num(r.month_minutes),
  }
}

/** Podíl úkolů hotových včas v procentech; bez hotových úkolů s termínem null. */
export function onTimeShare(s: TeamStats): number | null {
  const all = s.tasksOnTime + s.tasksLate
  return all === 0 ? null : Math.round((s.tasksOnTime / all) * 100)
}

/** „3 zakázky“, „1 zakázka“, „5 zakázek“. */
export function projectsWord(n: number): string {
  if (n === 1) return '1 zakázka'
  if (n >= 2 && n <= 4) return `${n} zakázky`
  return `${n} zakázek`
}
