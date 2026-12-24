import { z } from 'zod'
import { parseDuration } from '@/lib/process/time'

/**
 * Zápis práce člověka z týmu (R-214, TM05, migrace 199): co, jak, kde, odkaz,
 * obrázek a čas, vazba na zakázku, úkol nebo položku Procesu. Bez serveru,
 * sdílí ho formulář i routa. Hotovou položku jde poslat ke schválení: nejdřív
 * ji vidí Kryštof („čeká na Kryštofa"), klient až po jeho klepnutí (D-T3).
 */

export const WORK_LOG_MAX_FILES = 5
/** Jak dlouho jde zápis vrátit tlačítkem Zpět (stejně hlídá team.undo_work_log). */
export const WORK_LOG_UNDO_MINUTES = 15
/** Den práce smí být nejvýš tolik dní zpátky (team.insert_work_log). */
export const WORK_LOG_MAX_DAYS_BACK = 30

const optionalUuid = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .pipe(z.string().uuid().nullable())

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((v) => (v === '' ? null : v))

/** Odkaz „kde": jen https, jinak nic. */
export const workLinkSchema = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .pipe(
    z
      .string()
      .max(500, 'Odkaz je moc dlouhý.')
      .regex(/^https:\/\/[^\s<>"]{3,}$/, 'Odkaz musí začínat https:// a nesmí mít mezery.')
      .nullable(),
  )

/** Čas slovy („1:30", „45 min", „2 h") → minuty, prázdné = bez času. */
export const workMinutesSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === '') return null
    const m = parseDuration(v)
    if (m === null || m < 1 || m > 1440) {
      ctx.addIssue({ code: 'custom', message: 'Čas napište třeba 45 min nebo 1:30, nejvýš 24 hodin.' })
      return z.NEVER
    }
    return m
  })

const fields = {
  what: z
    .string()
    .trim()
    .min(3, 'Napište, co jste udělali.')
    .max(2000, 'Popis může mít nejvýš 2000 znaků.'),
  how: optionalText(2000, 'Jak jste to udělali, napište nejvýš na 2000 znaků.'),
  place: optionalText(300, 'Kde na webu, napište nejvýš na 300 znaků.'),
  link: workLinkSchema,
  review: z.boolean(),
}

/** Ruční zápis. Zakázka, nebo aspoň úkol; položka jen se zakázkou. */
export const workLogSchema = z
  .object({
    projectId: optionalUuid,
    taskId: optionalUuid,
    itemId: optionalUuid,
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Vyberte den.'),
    minutes: workMinutesSchema,
    ...fields,
  })
  .superRefine((v, ctx) => {
    if (!v.projectId && !v.taskId) ctx.addIssue({ code: 'custom', path: ['projectId'], message: 'Vyberte zakázku nebo úkol.' })
    if (v.itemId && !v.projectId) ctx.addIssue({ code: 'custom', path: ['itemId'], message: 'Položka patří k zakázce, vyberte ji.' })
    if (v.review && !v.itemId) {
      ctx.addIssue({ code: 'custom', path: ['review'], message: 'Ke schválení jde poslat jen hotová položka Procesu. Vyberte ji.' })
    }
  })

/** Zastavení stopek se zápisem (zakázku, úkol, položku a čas mají stopky). */
export const stopTimerSchema = z.object(fields)

export const startTimerSchema = z.object({
  projectId: z.string().uuid(),
  taskId: z.string().uuid().nullable(),
  itemId: z.string().uuid().nullable(),
})

export type WorkLogFile = { id: string; filename: string; mime: string }

export type TeamWorkLog = {
  id: string
  projectId: string | null
  projectName: string | null
  taskId: string | null
  taskTitle: string | null
  workItemId: string | null
  itemBody: string | null
  day: string
  what: string
  how: string | null
  place: string | null
  link: string | null
  minutes: number | null
  author: string
  mine: boolean
  createdAt: string
  files: WorkLogFile[]
}

export type TeamTimer = {
  id: string
  projectId: string
  projectName: string
  taskId: string | null
  taskTitle: string | null
  workItemId: string | null
  itemBody: string | null
  startedAt: string
}

/** Položka Procesu s tím, co z ní potřebuje stav pro tým (TeamWorkItem v lib/team/projects). */
type ItemState = { status: string; teamReviewAt: string | null; teamReturnedAt: string | null }

/** Jde k položce psát práci a poslat ji ke schválení? */
export function itemOpenForWork(item: Pick<ItemState, 'status'>): boolean {
  return item.status === 'accepted' || item.status === 'in_progress'
}

/** Stav položky z pohledu člověka z týmu (štítek vedle stavu pro klienta). */
export function itemTeamState(item: ItemState): 'waiting' | 'returned' | null {
  if (item.teamReviewAt) return 'waiting'
  if (item.teamReturnedAt && itemOpenForWork(item)) return 'returned'
  return null
}

/** Jde zápis ještě vrátit (Zpět)? */
export function canUndoLog(createdAt: string, now: Date = new Date()): boolean {
  return now.getTime() - new Date(createdAt).getTime() < WORK_LOG_UNDO_MINUTES * 60_000
}

/** Česká hláška k chybě z funkcí team.* zápisu práce. */
export function workDbErrorText(code: string | undefined, message: string | undefined): string {
  if (code === 'P0002') {
    if (message === 'no_timer') return 'Stopky už neběží. Obnovte prosím stránku.'
    return 'Tohle už nemáte na starost, nebo to nebylo nalezeno.'
  }
  if (code === 'P0409') {
    if (message === 'timer_running') return 'Už vám běží jiné stopky. Nejdřív je zastavte.'
    if (message === 'already_waiting') return 'Tahle položka už čeká na Kryštofa.'
    if (message === 'too_late') return 'Vrátit už to nejde, od zápisu uběhlo víc než 15 minut.'
    return 'Položka už není rozpracovaná. Obnovte prosím stránku.'
  }
  if (code === 'P0429') return 'Zapisujete hodně za sebou. Zkuste to prosím za chvíli.'
  if (code === 'P0001') return 'Zkontrolujte prosím, co jste vyplnili.'
  if (code === '42501') return 'Přihlaste se prosím znovu.'
  return 'Něco se nepovedlo. Zkuste to prosím znovu.'
}
