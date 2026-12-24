import { z } from 'zod'
import { addDays, daysBetween, isIsoDate, pragueToUtc } from '@/lib/ws/time'

/**
 * Hovory, kalendář a harmonogram člověka z týmu (R-214, TM07, migrace 201).
 * Bez serveru: sdílí ho formulář, akce i stránky. Časy podle Europe/Prague.
 */

export const CALL_UNDO_MINUTES = 15
export const CALL_MAX_DAYS_BACK = 90

export type CallDirection = 'out' | 'in'
export const CALL_DIRECTION_LABEL: Record<CallDirection, string> = { out: 'Volal(a) jsem já', in: 'Volal klient' }

export type TeamCall = {
  id: string
  projectId: string
  projectName: string
  clientPhone: string | null
  calledAt: string
  direction: CallDirection
  minutes: number | null
  summary: string
  nextStep: string | null
  nextOn: string | null
  nextDoneAt: string | null
  author: string
  mine: boolean
  createdAt: string
}

const time = z
  .string()
  .trim()
  .regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Čas napište třeba 14:30.')

/** Formulář Zapsat hovor. Den a čas jsou pražské; na okamžik je převede `callInstant`. */
export const callSchema = z
  .object({
    id: z.string().uuid(),
    projectId: z.string().uuid({ message: 'Vyberte zakázku.' }),
    day: z.string().refine(isIsoDate, 'Vyberte den.'),
    time,
    direction: z.enum(['out', 'in']),
    minutes: z
      .string()
      .trim()
      .transform((v, ctx) => {
        if (v === '') return null
        const n = Number(v.replace(',', '.'))
        if (!Number.isInteger(n) || n < 0 || n > 600) {
          ctx.addIssue({ code: 'custom', message: 'Délku napište v minutách, nejvýš 600.' })
          return z.NEVER
        }
        return n
      }),
    summary: z.string().trim().min(3, 'Napište, co jste se domluvili.').max(2000, 'Shrnutí je moc dlouhé.'),
    nextStep: z
      .string()
      .trim()
      .max(300, 'Další krok je moc dlouhý.')
      .transform((v) => (v === '' ? null : v)),
    nextOn: z
      .string()
      .trim()
      .transform((v) => (v === '' ? null : v))
      .refine((v) => v === null || isIsoDate(v), 'Vyberte den dalšího kroku.'),
  })
  .superRefine((v, ctx) => {
    if (v.nextStep && !v.nextOn) ctx.addIssue({ code: 'custom', path: ['nextOn'], message: 'Ke kroku vyberte termín.' })
    if (!v.nextStep && v.nextOn) ctx.addIssue({ code: 'custom', path: ['nextStep'], message: 'Napište, co je dalším krokem.' })
    if (v.nextStep && v.nextStep.length < 2) ctx.addIssue({ code: 'custom', path: ['nextStep'], message: 'Napište, co je dalším krokem.' })
  })
export type CallInput = z.infer<typeof callSchema>

/** Den a čas v Praze → okamžik. */
export function callInstant(day: string, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number)
  return pragueToUtc(day, h * 60 + m)
}

/** Kontrola dní ještě před databází (ta hlídá totéž). */
export function callDayProblem(input: Pick<CallInput, 'day' | 'time' | 'nextOn'>, today: string, now: Date = new Date()): string | null {
  if (daysBetween(input.day, today) > CALL_MAX_DAYS_BACK) return `Hovor jde zapsat nejvýš ${CALL_MAX_DAYS_BACK} dní zpátky.`
  if (callInstant(input.day, input.time).getTime() > now.getTime() + 10 * 60_000) return 'Hovor nemůže být v budoucnu.'
  if (input.nextOn && input.nextOn < today) return 'Termín dalšího kroku nemůže být v minulosti.'
  if (input.nextOn && daysBetween(today, input.nextOn) > 366) return 'Termín dalšího kroku dejte nejvýš za rok.'
  return null
}

export function canUndoCall(call: Pick<TeamCall, 'mine' | 'createdAt'>, now: Date = new Date()): boolean {
  return call.mine && now.getTime() - new Date(call.createdAt).getTime() < CALL_UNDO_MINUTES * 60_000
}

export function callDbErrorText(code: string | undefined, message: string | undefined): string {
  if (code === 'P0002') return 'Tuhle zakázku už nemáte na starost, nebo hovor nebyl nalezen.'
  if (code === 'P0409' && message === 'too_late') return `Vrátit už to nejde, od zápisu uběhlo víc než ${CALL_UNDO_MINUTES} minut.`
  if (code === 'P0429') return 'Zapisujete hodně za sebou. Zkuste to prosím za chvíli.'
  if (code === 'P0001') return 'Zkontrolujte prosím, co jste vyplnili.'
  if (code === '42501') return 'Přihlaste se prosím znovu.'
  return 'Něco se nepovedlo. Zkuste to prosím znovu.'
}

// ------------------------------------------------------------------ Kalendář

export type CalendarKind = 'task_due' | 'task_planned' | 'phase' | 'project' | 'call_step' | 'meeting'

export const CALENDAR_LABEL: Record<CalendarKind, string> = {
  task_due: 'Termín úkolu',
  task_planned: 'Naplánovaný úkol',
  phase: 'Etapa',
  project: 'Termín zakázky',
  call_step: 'Další krok',
  meeting: 'Schůzka',
}

export type CalendarItem = {
  kind: CalendarKind
  refId: string
  title: string
  projectId: string | null
  projectName: string | null
  startsOn: string | null
  endsOn: string | null
  startsAt: string | null
  endsAt: string | null
  status: string | null
}

/** Odkaz z položky kalendáře. */
export function calendarHref(it: CalendarItem): string | null {
  if (it.kind === 'task_due' || it.kind === 'task_planned') return `/tym/ukoly/${it.refId}`
  if (it.projectId) return `/tym/zakazky/${it.projectId}`
  return null
}

/** Měsíc z adresy (?mesic=YYYY-MM), jinak tento. */
export function parseMonth(raw: unknown, today: string): string {
  const v = Array.isArray(raw) ? raw[0] : raw
  return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) && v >= '2020-01' && v <= '2100-12' ? v : today.slice(0, 7)
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}

/** Rozsah mřížky měsíce: od pondělí prvního týdne do neděle posledního. */
export function monthGrid(month: string): { from: string; to: string; days: string[] } {
  const first = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const wd = (iso: string) => {
    const [yy, mm, dd] = iso.split('-').map(Number)
    const js = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay()
    return js === 0 ? 7 : js
  }
  const from = addDays(first, 1 - wd(first))
  const to = addDays(last, 7 - wd(last))
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)
  return { from, to, days }
}

/** Položky podle dne. Etapa a zakázka padnou na den termínu (konce); schůzka na začátek. */
export function itemsByDay(items: CalendarItem[]): Map<string, CalendarItem[]> {
  const order: Record<CalendarKind, number> = { meeting: 0, call_step: 1, task_due: 2, task_planned: 3, phase: 4, project: 5 }
  const map = new Map<string, CalendarItem[]>()
  for (const it of items) {
    const day = it.kind === 'meeting' ? it.startsOn : it.endsOn
    if (!day) continue
    const list = map.get(day) ?? []
    list.push(it)
    map.set(day, list)
  }
  for (const list of map.values()) {
    list.sort((a, b) => order[a.kind] - order[b.kind] || (a.startsAt ?? '').localeCompare(b.startsAt ?? '') || a.title.localeCompare(b.title, 'cs'))
  }
  return map
}

// ------------------------------------------------------------------ Harmonogram

export const SCHEDULE_WEEKS = 10

export type ScheduleRow = {
  projectId: string
  projectName: string
  deadline: string | null
  phases: { id: string; name: string; from: string; to: string; status: string | null }[]
  marks: { id: string; kind: 'task_due' | 'call_step' | 'meeting'; day: string; title: string }[]
}

export type ScheduleOverlap = { weekStart: string; projects: string[] }

/** Nejbližší termín řádku (etapa, značka, termín zakázky) — podle něj se řadí. */
function firstDate(r: ScheduleRow): string {
  const dates = [r.deadline, ...r.phases.map((p) => p.to), ...r.marks.map((m) => m.day)].filter((d): d is string => Boolean(d))
  return dates.length > 0 ? dates.sort()[0] : '9999-12-31'
}

/**
 * Harmonogram: zakázky a etapy na ose týdnů. Etapa bez začátku začíná týden
 * před termínem. Úkoly bez zakázky jdou do řádku „Bez zakázky“.
 */
export function buildSchedule(items: CalendarItem[], from: string): { rows: ScheduleRow[]; overlaps: ScheduleOverlap[] } {
  const to = addDays(from, SCHEDULE_WEEKS * 7 - 1)
  const rows = new Map<string, ScheduleRow>()
  const row = (id: string, name: string) => {
    let r = rows.get(id)
    if (!r) {
      r = { projectId: id, projectName: name, deadline: null, phases: [], marks: [] }
      rows.set(id, r)
    }
    return r
  }
  for (const it of items) {
    const pid = it.projectId ?? ''
    const pname = it.projectName ?? 'Bez zakázky'
    if (it.kind === 'project') {
      row(pid, pname).deadline = it.endsOn
    } else if (it.kind === 'phase' && it.endsOn) {
      const start = it.startsOn && it.startsOn <= it.endsOn ? it.startsOn : addDays(it.endsOn, -6)
      if (it.endsOn < from || start > to) continue
      row(pid, pname).phases.push({ id: it.refId, name: it.title, from: start < from ? from : start, to: it.endsOn > to ? to : it.endsOn, status: it.status })
    } else if ((it.kind === 'task_due' || it.kind === 'call_step' || it.kind === 'meeting') && (it.endsOn || it.startsOn)) {
      const day = (it.kind === 'meeting' ? it.startsOn : it.endsOn) as string
      if (day < from || day > to) continue
      row(pid, pname).marks.push({ id: it.refId, kind: it.kind, day, title: it.title })
    }
  }
  const list = [...rows.values()]
    .filter((r) => r.phases.length > 0 || r.marks.length > 0 || (r.deadline && r.deadline >= from && r.deadline <= to))
    .sort((a, b) => (a.projectId === '' ? 1 : b.projectId === '' ? -1 : firstDate(a).localeCompare(firstDate(b))))

  // Co se kryje: týden, kdy končí etapa nebo termín u dvou a víc zakázek.
  const weeks = new Map<string, Set<string>>()
  const add = (day: string, name: string) => {
    if (day < from || day > to) return
    const w = addDays(from, Math.floor(daysBetween(from, day) / 7) * 7)
    const s = weeks.get(w) ?? new Set<string>()
    s.add(name)
    weeks.set(w, s)
  }
  for (const r of list) {
    if (!r.projectId) continue
    for (const ph of r.phases) if (ph.status !== 'done') add(ph.to, r.projectName)
    if (r.deadline) add(r.deadline, r.projectName)
  }
  const overlaps = [...weeks.entries()]
    .filter(([, s]) => s.size >= 2)
    .map(([weekStart, s]) => ({ weekStart, projects: [...s].sort((a, b) => a.localeCompare(b, 'cs')) }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
  return { rows: list, overlaps }
}
