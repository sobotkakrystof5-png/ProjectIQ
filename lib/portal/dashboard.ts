import { addIsoDays, pragueDayOf } from '@/lib/prague-time'
import { dayLabel, slotTime } from '@/lib/consultations/rules'
import { openTasks } from './phases'
import { countLabel } from './format'
import type { OverviewProject, WaitingItem } from './overview'

/**
 * Nový Přehled klienta (KP18, R-162): stavový řádek, Termíny, odpočet do
 * předání a „Co je nového". Čisté funkce nad daty, která už načetl
 * `loadClientOverview` jedním požadavkem — žádný další dotaz do databáze
 * a žádná nová projekce (plán F1 počítal s pohledem portal.deadlines, ale
 * všechno potřebné už v přehledu je).
 */

export const isDoneStatus = (s: string) => s === 'done' || s === 'paid'

export type DeadlineKind = 'phase' | 'handover' | 'task' | 'invoice' | 'consultation'
/** Kdo je na tahu: klient, Kryštof, nebo oba (konzultace). */
export type DeadlineWho = 'vy' | 'my' | 'spolu'
export type DeadlineState = 'planned' | 'soon' | 'overdue'

export interface Deadline {
  key: string
  kind: DeadlineKind
  /** 'YYYY-MM-DD' v Praze. */
  day: string
  /** Čas začátku u konzultace (ISO), jinak `null`. */
  at: string | null
  title: string
  projectId: string
  projectName: string
  who: DeadlineWho
  state: DeadlineState
  href: string
}

/** Blíží se = do tří dnů včetně. */
export const SOON_DAYS = 3

function stateOf(day: string, today: string): DeadlineState {
  if (day < today) return 'overdue'
  return day <= addIsoDays(today, SOON_DAYS) ? 'soon' : 'planned'
}

/**
 * Co musíme dodržet a do kdy: termíny etap, předání zakázky, úkoly klienta
 * s termínem etapy, splatnost nezaplacených faktur a domluvené konzultace.
 * Hotové věci ani hotové zakázky tu nejsou (kromě nezaplacené faktury).
 */
export function buildDeadlines(projects: OverviewProject[], today: string): Deadline[] {
  const out: Deadline[] = []
  for (const p of projects) {
    const { id, name } = p.project
    const done = isDoneStatus(p.project.status)
    const base = { projectId: id, projectName: name, at: null }
    if (!done) {
      for (const phase of p.phases) {
        if (phase.status === 'done' || !phase.dueDate) continue
        out.push({ ...base, key: `phase-${phase.id}`, kind: 'phase', day: phase.dueDate, title: phase.name, who: 'my', state: stateOf(phase.dueDate, today), href: `/klient/projekt/${id}#etapy` })
      }
      for (const { task, phase } of openTasks(p.phases)) {
        if (!phase.dueDate) continue
        out.push({ ...base, key: `task-${task.id}`, kind: 'task', day: phase.dueDate, title: task.body, who: 'vy', state: stateOf(phase.dueDate, today), href: `/klient/projekt/${id}#etapy` })
      }
      if (p.project.deadline) {
        const day = pragueDayOf(p.project.deadline)
        out.push({ ...base, key: `handover-${id}`, kind: 'handover', day, title: 'Předání zakázky', who: 'my', state: stateOf(day, today), href: `/klient/projekt/${id}` })
      }
    }
    for (const inv of p.invoices) {
      if ((inv.state !== 'open' && inv.state !== 'overdue') || !inv.dueOn) continue
      out.push({ ...base, key: `invoice-${inv.id}`, kind: 'invoice', day: inv.dueOn, title: `Zaplatit fakturu ${inv.number}`, who: 'vy', state: inv.state === 'overdue' ? 'overdue' : stateOf(inv.dueOn, today), href: `/klient/faktury#faktura-${inv.id}` })
    }
    for (const c of p.consultations) {
      const day = pragueDayOf(c.startsAt)
      out.push({ ...base, key: `consultation-${c.id}`, kind: 'consultation', day, at: c.startsAt, title: c.topic ? `Konzultace: ${c.topic}` : 'Konzultace', who: 'spolu', state: day <= addIsoDays(today, SOON_DAYS) ? 'soon' : 'planned', href: '/klient/konzultace' })
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || (a.at ?? '').localeCompare(b.at ?? '') || a.key.localeCompare(b.key))
}

/** „dnes", „zítra", „pátek 12. 12." a u konzultace i čas. */
export function deadlineWhen(d: Deadline, today: string): string {
  const day = dayLabel(d.day, today)
  return d.at ? `${day} v ${slotTime(d.at)}` : day
}

export type StatusTone = 'signal' | 'info' | 'success' | 'late'
export interface StatusLine {
  tone: StatusTone
  title: string
  detail: string | null
}

const ITEM_FORMS = ['věc', 'věci', 'věcí'] as const

function waitingLabel(item: WaitingItem): string {
  switch (item.kind) {
    case 'approval':
      return 'schválit návrh'
    case 'work_item':
      return item.turn === 'review' ? 'zkontrolovat hotovou práci' : 'potvrdit, co se má udělat'
    case 'task':
      return item.body
    case 'unread':
      return 'přečíst nové zprávy'
    case 'invoice':
      return `zaplatit fakturu ${item.invoice.number}`
    case 'survey':
      return 'ohodnotit spolupráci'
  }
}

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/**
 * Jedna věta nahoře na Přehledu místo „Teď od vás nic nepotřebujeme". Pořadí:
 * co čeká na klienta, náš zpožděný termín, všechno hotové, jinak jak zakázka
 * běží a kdy je další termín. Nic se nevymýšlí, všechno je z dat.
 */
export function statusLine(projects: OverviewProject[], deadlines: Deadline[], waiting: WaitingItem[], today: string): StatusLine {
  const active = projects.filter((p) => !isDoneStatus(p.project.status))
  if (waiting.length > 0) {
    return {
      tone: 'signal',
      title: `Čeká na vás ${countLabel(waiting.length, ITEM_FORMS)}.`,
      detail: `Nejdřív: ${waitingLabel(waiting[0])}.`,
    }
  }
  const late = deadlines.find((d) => d.who === 'my' && d.state === 'overdue')
  if (late) {
    const what = late.kind === 'handover' ? 'Předání zakázky' : `Etapa ${late.title}`
    return {
      tone: 'late',
      title: `${what} je po plánovaném termínu.`,
      detail: `${active.length > 1 ? `${late.projectName} · ` : ''}Plán byl ${dayLabel(late.day, today)}. Když chcete vědět víc, napište mi.`,
    }
  }
  if (active.length === 0) {
    return { tone: 'success', title: 'Všechno je hotové.', detail: 'Kdybyste cokoli potřebovali, napište mi.' }
  }
  const next = deadlines.find((d) => d.state !== 'overdue')
  const detail = next
    ? `Další termín ${deadlineWhen(next, today)}: ${next.title}${active.length > 1 ? ` (${next.projectName})` : ''}.`
    : 'Termíny doplním po první konzultaci.'
  if (active.length > 1) return { tone: 'info', title: `Pracujeme na ${active.length} zakázkách podle plánu.`, detail }
  const only = active[0]
  if (only.project.status === 'new' && only.phases.length === 0) {
    return { tone: 'info', title: 'Zakázku máme a brzy začneme.', detail }
  }
  const running = only.current
  return {
    tone: 'info',
    title: running ? `${capital(running.name)} běží podle plánu.` : `${only.project.name} běží podle plánu.`,
    detail,
  }
}

export interface Countdown {
  projectId: string
  projectName: string
  days: number
  text: string
}

const DAY_FORMS = ['den', 'dny', 'dní'] as const

function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)
  return Math.round(ms / 86_400_000)
}

/** Nejbližší předání rozpracované zakázky, které ještě nebylo (N7). */
export function handoverCountdown(projects: OverviewProject[], today: string): Countdown | null {
  let best: Countdown | null = null
  for (const p of projects) {
    if (isDoneStatus(p.project.status) || !p.project.deadline) continue
    const days = daysBetween(today, pragueDayOf(p.project.deadline))
    if (days < 0 || (best && best.days <= days)) continue
    const text = days === 0 ? 'Předání je dnes' : days === 1 ? 'Předání je zítra' : `Do předání ${days >= 2 && days <= 4 ? 'zbývají' : 'zbývá'} ${countLabel(days, DAY_FORMS)}`
    best = { projectId: p.project.id, projectName: p.project.name, days, text }
  }
  return best
}

export interface FeedItem {
  key: string
  title: string
  at: string
  /** Novinka ZakazIQ (R-195) zakázku nemá. */
  projectId: string | null
  projectName: string | null
  /** Text novinky ZakazIQ; u položek zakázky není. */
  body?: string
}

/** Novinka ZakazIQ pro klientský prostor (portal.product_news, migrace 183). */
export interface ProductNewsLite {
  id: string
  title: string
  body: string
  publishedAt: string
}

export interface ActivityLite {
  id: string
  projectId: string
  title: string
  publishedAt: string
}

/**
 * Co je nového: schválené zprávy o práci, hotové etapy a novinky ZakazIQ
 * v prostoru (R-195), nejnovější první.
 */
export function newsFeed(projects: OverviewProject[], activity: ActivityLite[], product: ProductNewsLite[] = [], limit = 5): FeedItem[] {
  const name = new Map(projects.map((p) => [p.project.id, p.project.name]))
  const items: FeedItem[] = []
  for (const a of activity) {
    const projectName = name.get(a.projectId)
    if (projectName) items.push({ key: `a-${a.id}`, title: a.title, at: a.publishedAt, projectId: a.projectId, projectName })
  }
  for (const p of projects) {
    for (const phase of p.phases) {
      if (phase.status === 'done' && phase.doneAt) {
        items.push({ key: `p-${phase.id}`, title: `Hotová etapa: ${phase.name}`, at: phase.doneAt, projectId: p.project.id, projectName: p.project.name })
      }
    }
  }
  for (const n of product) {
    items.push({ key: `n-${n.id}`, title: n.title, body: n.body, at: n.publishedAt, projectId: null, projectName: null })
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
}
