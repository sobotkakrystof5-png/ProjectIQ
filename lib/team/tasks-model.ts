import { z } from 'zod'
import { addDays, isIsoDate, pragueToday } from '@/lib/ws/time'

// Úkoly týmu (R-214, TM04, migrace 198): stavy, popisky, ověření vstupů
// a řazení. Čisté funkce bez databáze, sdílené prostorem /tym i adminem.

export const TASK_STATUSES = ['assigned', 'accepted', 'in_progress', 'submitted', 'returned', 'approved', 'cancelled'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

/** Stavy, ve kterých úkol čeká na člověka z týmu. */
export const OPEN_TASK_STATUSES: readonly TaskStatus[] = ['assigned', 'accepted', 'in_progress', 'returned']

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  assigned: 'Nový',
  accepted: 'Přijatý',
  in_progress: 'Rozpracovaný',
  submitted: 'Odevzdaný',
  returned: 'Vrácený k opravě',
  approved: 'Schválený',
  cancelled: 'Zrušený',
}

/** Varianta štítku (components/ui/badge): barva nese naléhavost (R-103). */
export function taskTone(status: TaskStatus, overdue: boolean): 'danger' | 'signal' | 'strong' | 'confirmed' | 'neutral' {
  if (status === 'returned' || overdue) return 'danger'
  if (status === 'assigned' || status === 'submitted') return 'signal'
  if (status === 'in_progress') return 'strong'
  if (status === 'accepted') return 'confirmed'
  return 'neutral'
}

export const TASK_EVENT_KINDS = [
  'assigned', 'accepted', 'planned', 'started', 'submitted', 'returned', 'approved', 'cancelled', 'edited',
] as const
export type TaskEventKind = (typeof TASK_EVENT_KINDS)[number]

const dayShort = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric' })

/** `2026-12-28` → „28. 12.“ (den bez časové zóny, poledne kvůli posunu). */
export function formatTaskDay(iso: string): string {
  return dayShort.format(new Date(`${iso}T12:00:00Z`)).replace(/\s/g, ' ')
}

/** Věta do historie úkolu. Kdo: Kryštof, nebo jméno člověka z týmu. */
export function taskEventLine(kind: TaskEventKind, who: string, body: string | null): string {
  switch (kind) {
    case 'assigned':
      return `${who} zadal úkol`
    case 'accepted':
      return `${who} úkol přijal(a)`
    case 'planned':
      return body && isIsoDate(body) ? `${who} naplánoval(a) na ${formatTaskDay(body)}` : `${who} zrušil(a) plán`
    case 'started':
      return `${who} začal(a) pracovat`
    case 'submitted':
      return `${who} odevzdal(a)`
    case 'returned':
      return `${who} vrátil k opravě`
    case 'approved':
      return `${who} schválil`
    case 'cancelled':
      return `${who} úkol zrušil`
    case 'edited':
      return `${who} upravil zadání`
  }
}

/** Kdy je termín, slovy vůči dnešku. */
export function dueLabel(dueOn: string | null, today: string = pragueToday()): string | null {
  if (!dueOn) return null
  if (dueOn === today) return 'Termín dnes'
  if (dueOn === addDays(today, 1)) return 'Termín zítra'
  if (dueOn < today) return `Po termínu (${formatTaskDay(dueOn)})`
  return `Termín ${formatTaskDay(dueOn)}`
}

export function isOverdue(t: { dueOn: string | null; status: TaskStatus }, today: string = pragueToday()): boolean {
  return Boolean(t.dueOn && t.dueOn < today && OPEN_TASK_STATUSES.includes(t.status))
}

// ------------------------------------------------------------------ Seznam v /tym

export type TeamTaskItem = {
  id: string
  projectId: string | null
  projectName: string | null
  title: string
  brief: string | null
  dueOn: string | null
  plannedOn: string | null
  status: TaskStatus
  feedback: string | null
  createdAt: string
  updatedAt: string
  overdue: boolean
}

export type TaskGroupKey = 'returned' | 'new' | 'today' | 'planned' | 'later' | 'submitted' | 'done'

export const TASK_GROUP_LABEL: Record<TaskGroupKey, string> = {
  returned: 'Vrácené k opravě',
  new: 'Nové od Kryštofa',
  today: 'Na dnes',
  planned: 'Naplánované',
  later: 'Zatím bez plánu',
  submitted: 'Čeká na Kryštofa',
  done: 'Hotové za poslední měsíc',
}

const GROUP_ORDER: TaskGroupKey[] = ['returned', 'new', 'today', 'planned', 'later', 'submitted', 'done']

/** Do které skupiny úkol patří. Vrácené vždy nahoře (zadání TM04). */
export function taskGroup(t: Pick<TeamTaskItem, 'status' | 'plannedOn' | 'dueOn'>, today: string = pragueToday()): TaskGroupKey {
  if (t.status === 'returned') return 'returned'
  if (t.status === 'assigned') return 'new'
  if (t.status === 'submitted') return 'submitted'
  if (t.status === 'approved' || t.status === 'cancelled') return 'done'
  // Přijatý nebo rozpracovaný: dnes = naplánovaný na dnes (nebo zapomenutý plán v minulosti),
  // termín dnes či po termínu.
  if ((t.plannedOn && t.plannedOn <= today) || (t.dueOn && t.dueOn <= today)) return 'today'
  if (t.plannedOn) return 'planned'
  return 'later'
}

const byDue = (a: TeamTaskItem, b: TeamTaskItem) =>
  (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.createdAt.localeCompare(b.createdAt)

export function groupTeamTasks(tasks: TeamTaskItem[], today: string = pragueToday()): { key: TaskGroupKey; items: TeamTaskItem[] }[] {
  const groups = new Map<TaskGroupKey, TeamTaskItem[]>()
  for (const t of tasks) {
    const key = taskGroup(t, today)
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  return GROUP_ORDER.filter((k) => groups.has(k)).map((key) => {
    const items = [...(groups.get(key) ?? [])]
    if (key === 'planned') items.sort((a, b) => (a.plannedOn ?? '').localeCompare(b.plannedOn ?? '') || byDue(a, b))
    else if (key === 'done') items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    else items.sort(byDue)
    return { key, items }
  })
}

/** Co může člověk z týmu s úkolem udělat (hlavní akce první). */
export function memberActions(status: TaskStatus): ('accept' | 'start' | 'submit' | 'plan')[] {
  switch (status) {
    case 'assigned':
      return ['accept', 'start', 'submit', 'plan']
    case 'accepted':
    case 'returned':
      return ['start', 'submit', 'plan']
    case 'in_progress':
      return ['submit', 'plan']
    default:
      return []
  }
}

// ------------------------------------------------------------------ Vstupy

const httpsLink = z
  .string()
  .trim()
  .max(490, 'Odkaz je moc dlouhý.')
  .regex(/^https:\/\/[^\s<>"]{3,}$/, 'Odkaz musí být celá adresa začínající https://.')

/** Odkazy z textového pole: jeden na řádek, prázdné řádky pryč, nejvýš 10. */
export function parseLinks(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
}

export const submitTaskSchema = z.object({
  taskId: z.string().uuid(),
  what: z.string().trim().min(1, 'Napište, co jste udělali.').max(4000, 'Popis může mít nejvýše 4000 znaků.'),
  how: z.string().trim().max(4000, 'Popis postupu může mít nejvýše 4000 znaků.'),
  links: z.array(httpsLink).max(10, 'Přidat jde nejvýš 10 odkazů.'),
})
export type SubmitTaskInput = z.infer<typeof submitTaskSchema>

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Zadejte datum.').refine(isIsoDate, 'Zadejte platné datum.')

export const planTaskSchema = z.object({
  taskId: z.string().uuid(),
  day: isoDay.nullable(),
})

/** Zadání úkolu v adminu. Termín nepovinný, ale ne v minulosti. */
export const createTaskSchema = z.object({
  memberId: z.string().uuid('Vyberte, komu úkol je.'),
  projectId: z.string().uuid().nullable(),
  title: z.string().trim().min(1, 'Napište, co je potřeba udělat.').max(160, 'Název může mít nejvýše 160 znaků.'),
  brief: z.string().trim().max(4000, 'Zadání může mít nejvýše 4000 znaků.'),
  dueOn: isoDay.nullable(),
})
export type CreateTaskInput = z.infer<typeof createTaskSchema>

export const returnTaskSchema = z.object({
  taskId: z.string().uuid(),
  feedback: z.string().trim().min(1, 'Napište, co je potřeba opravit.').max(2000, 'Důvod může mít nejvýše 2000 znaků.'),
})
