import { addIsoDays, addIsoMonths, isoWeekday, pragueDayOf, pragueMinutesOf } from '@/lib/prague-time'
import { slotTime } from '@/lib/consultations/rules'

/**
 * Společný kalendář klienta (KP22, R-162, D-K21). Čisté funkce bez databáze:
 * skládají jednu řadu položek z konzultací, událostí, které Kryštof označil
 * „Vidí klient", a termínů (etapy, předání, úkoly, splatnost faktur), a staví
 * z nich mřížku měsíce, týdne a seznam. Smí do prohlížeče i na server.
 */

export type CalendarItemKind = 'consultation' | 'event' | 'deadline'

/** Kdo je na tahu: klient, Kryštof, nebo oba (konzultace, schůzka). */
export type CalendarWho = 'vy' | 'my' | 'spolu'

export interface CalendarItem {
  /** Jedinečný klíč položky v kalendáři. */
  key: string
  kind: CalendarItemKind
  /** Id konzultace nebo události v projekci; termín ho nemá. */
  id: string | null
  /** Pražský den 'YYYY-MM-DD', na který položka padá. */
  day: string
  /** Začátek a konec (ISO); termín je celodenní, tedy `null`. */
  startsAt: string | null
  endsAt: string | null
  title: string
  note: string | null
  projectId: string
  projectName: string
  /** Jen odkaz na Google Meet. */
  meetUrl: string | null
  who: CalendarWho
  /** U termínu, jinak `null`: v plánu, blíží se, po termínu. */
  state: 'planned' | 'soon' | 'overdue' | null
  /** Kam termín vede (etapa, faktura); konzultace a událost ho nemají. */
  href: string | null
}

export interface CalendarConsultationInput {
  id: string
  startsAt: string
  endsAt: string
  topic: string
  meetUrl: string | null
  projectId: string
  projectName: string
}

export interface CalendarEventInput {
  id: string
  startsAt: string
  endsAt: string
  title: string
  note: string | null
  meetUrl: string | null
  projectId: string
  projectName: string
}

export interface CalendarDeadlineInput {
  key: string
  day: string
  title: string
  projectId: string
  projectName: string
  who: CalendarWho
  state: 'planned' | 'soon' | 'overdue'
  href: string
}

export function buildCalendarItems(input: {
  consultations: CalendarConsultationInput[]
  events: CalendarEventInput[]
  deadlines: CalendarDeadlineInput[]
}): CalendarItem[] {
  const items: CalendarItem[] = []
  for (const c of input.consultations) {
    items.push({
      key: `consultation-${c.id}`,
      kind: 'consultation',
      id: c.id,
      day: pragueDayOf(c.startsAt),
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      title: c.topic ? `Konzultace: ${c.topic}` : 'Konzultace',
      note: null,
      projectId: c.projectId,
      projectName: c.projectName,
      meetUrl: c.meetUrl,
      who: 'spolu',
      state: null,
      href: null,
    })
  }
  for (const e of input.events) {
    items.push({
      key: `event-${e.id}`,
      kind: 'event',
      id: e.id,
      day: pragueDayOf(e.startsAt),
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      title: e.title,
      note: e.note,
      projectId: e.projectId,
      projectName: e.projectName,
      meetUrl: e.meetUrl,
      who: 'spolu',
      state: null,
      href: null,
    })
  }
  for (const d of input.deadlines) {
    items.push({
      key: `deadline-${d.key}`,
      kind: 'deadline',
      id: null,
      day: d.day,
      startsAt: null,
      endsAt: null,
      title: d.title,
      note: null,
      projectId: d.projectId,
      projectName: d.projectName,
      meetUrl: null,
      who: d.who,
      state: d.state,
      href: d.href,
    })
  }
  return items.sort(compareItems)
}

/** Termíny (celodenní) před časovanými, ty podle začátku, pak podle klíče. */
export function compareItems(a: CalendarItem, b: CalendarItem): number {
  return (
    a.day.localeCompare(b.day) ||
    Number(a.startsAt !== null) - Number(b.startsAt !== null) ||
    (a.startsAt ?? '').localeCompare(b.startsAt ?? '') ||
    a.key.localeCompare(b.key)
  )
}

export function groupItemsByDay(items: CalendarItem[]): Map<string, CalendarItem[]> {
  const map = new Map<string, CalendarItem[]>()
  for (const item of items) {
    const list = map.get(item.day)
    if (list) list.push(item)
    else map.set(item.day, [item])
  }
  return map
}

/* ─── Mřížka ──────────────────────────────────────────────────────────────── */

export type CalendarView = 'mesic' | 'tyden' | 'seznam'

/** Pondělí týdne, do kterého den patří (týden začíná pondělím). */
export function weekStart(day: string): string {
  const back = (isoWeekday(day) + 6) % 7
  return addIsoDays(day, -back)
}

/** Sedm dní od pondělí. */
export function weekDays(anchor: string): string[] {
  const start = weekStart(anchor)
  return Array.from({ length: 7 }, (_, i) => addIsoDays(start, i))
}

/** Týdny měsíce, ve kterém leží kotva; každý od pondělí do neděle, vždy plné týdny. */
export function monthWeeks(anchor: string): string[][] {
  const first = `${anchor.slice(0, 8)}01`
  const next = addIsoMonths(first, 1)
  const weeks: string[][] = []
  let cursor = weekStart(first)
  while (cursor < next) {
    weeks.push(weekDays(cursor))
    cursor = addIsoDays(cursor, 7)
  }
  return weeks
}

/** Posun kotvy o jeden krok zobrazení: měsíc o měsíc, týden o týden, seznam o týden. */
export function shiftAnchor(anchor: string, view: CalendarView, direction: -1 | 1): string {
  if (view === 'mesic') return addIsoMonths(`${anchor.slice(0, 8)}01`, direction)
  return addIsoDays(anchor, 7 * direction)
}

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec']
const MONTHS_GENITIVE = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince']
export const WEEKDAY_HEADS = ['po', 'út', 'st', 'čt', 'pá', 'so', 'ne'] as const
const WEEKDAYS_LONG = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota']

/** „listopad 2026" */
export function monthTitle(anchor: string): string {
  const [y, m] = anchor.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

/** „23. – 29. listopadu 2026" nebo „30. listopadu – 6. prosince 2026". */
export function weekTitle(anchor: string): string {
  const days = weekDays(anchor)
  const [fy, fm, fd] = days[0].split('-').map(Number)
  const [ty, tm, td] = days[6].split('-').map(Number)
  if (fy === ty && fm === tm) return `${fd}. – ${td}. ${MONTHS_GENITIVE[tm - 1]} ${ty}`
  const left = fy === ty ? `${fd}. ${MONTHS_GENITIVE[fm - 1]}` : `${fd}. ${MONTHS_GENITIVE[fm - 1]} ${fy}`
  return `${left} – ${td}. ${MONTHS_GENITIVE[tm - 1]} ${ty}`
}

/** „čtvrtek 26. listopadu" */
export function longDay(day: string): string {
  const [, m, d] = day.split('-').map(Number)
  return `${WEEKDAYS_LONG[isoWeekday(day)]} ${d}. ${MONTHS_GENITIVE[m - 1]}`
}

/** Číslo dne v měsíci bez nuly. */
export const dayNumber = (day: string): number => Number(day.slice(8, 10))

/** „14:30–15:00" v pražském čase, termín bez času `null`. */
export function itemTimeRange(item: Pick<CalendarItem, 'startsAt' | 'endsAt'>): string | null {
  if (!item.startsAt) return null
  const from = slotTime(item.startsAt)
  if (!item.endsAt) return from
  // Konec po půlnoci (jiný pražský den) se neukazuje, jen začátek.
  return pragueDayOf(item.endsAt) === pragueDayOf(item.startsAt) && pragueMinutesOf(item.endsAt) > pragueMinutesOf(item.startsAt)
    ? `${from}–${slotTime(item.endsAt)}`
    : from
}
