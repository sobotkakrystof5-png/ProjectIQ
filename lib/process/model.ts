/**
 * Proces v klientském prostoru (KP19, R-162, D-K25) — tvar položek, stavy,
 * popisky a čisté výpočty. Sdílí ho klientský prostor i admin. Databáze
 * (migrace 150) drží stejná pravidla; tady jsou jen pro to, co se ukáže
 * a jaká tlačítka dávají smysl.
 */

export type WorkItemStatus = 'pending' | 'accepted' | 'in_progress' | 'review' | 'done' | 'postponed' | 'declined'
export type WorkItemSide = 'client' | 'admin'
export type WorkItemEventKind = 'created' | 'confirmed' | 'status' | 'review_ok' | 'review_changes'

export interface WorkItemEvent {
  id: string
  actor: WorkItemSide
  memberName: string | null
  kind: WorkItemEventKind
  status: WorkItemStatus | null
  note: string | null
  createdAt: string
}

/** Věta ze záznamu práce (KP20) — co se udělalo a kdy, bez délky (D-K23). */
export interface WorkItemNote {
  id: string
  /** Pražský den „YYYY-MM-DD". */
  day: string
  note: string
}

export interface WorkItem {
  id: string
  projectId: string
  projectName: string
  sourceMessageId: string | null
  body: string
  status: WorkItemStatus
  reason: string | null
  proposedBy: WorkItemSide
  proposedByName: string | null
  proposedAt: string
  confirmedBy: WorkItemSide | null
  confirmedByName: string | null
  confirmedAt: string | null
  updatedAt: string
  events: WorkItemEvent[]
  /** Věty ze záznamů práce, od nejstarší (jen klientský prostor; admin vidí záznamy s délkou). */
  notes?: WorkItemNote[]
}

export const WORK_ITEM_STATUSES: WorkItemStatus[] = [
  'pending', 'accepted', 'in_progress', 'review', 'done', 'postponed', 'declined',
]

/** Popisek stavu z pohledu toho, kdo se dívá. „Čeká na potvrzení" říká, kdo je na tahu. */
export function statusLabel(item: Pick<WorkItem, 'status' | 'proposedBy'>, viewer: WorkItemSide): string {
  switch (item.status) {
    case 'pending':
      if (item.proposedBy === viewer) return viewer === 'client' ? 'Čeká, až to Kryštof přijme' : 'Čeká na potvrzení klienta'
      return viewer === 'client' ? 'Potvrďte, prosím' : 'Čeká na vaše přijetí'
    case 'accepted':
      return 'Přijato'
    case 'in_progress':
      return 'Pracuji na tom'
    case 'review':
      return 'Ke kontrole'
    case 'done':
      return 'Hotovo'
    case 'postponed':
      return 'Odloženo'
    case 'declined':
      return 'Nebude'
  }
}

/** Krátký název stavu do časové osy a PDF. */
export const STATUS_SHORT: Record<WorkItemStatus, string> = {
  pending: 'navrženo',
  accepted: 'přijato',
  in_progress: 'pracuji na tom',
  review: 'ke kontrole',
  done: 'hotovo',
  postponed: 'odloženo',
  declined: 'nebude',
}

/** Skupiny na stránce Proces, v tomhle pořadí. Prázdné se nevykreslují. */
export const STATUS_GROUPS: { key: string; title: string; statuses: WorkItemStatus[] }[] = [
  { key: 'na-tahu', title: 'Čeká na potvrzení', statuses: ['pending'] },
  { key: 'kontrola', title: 'Ke kontrole', statuses: ['review'] },
  { key: 'rozpracovano', title: 'Rozpracované', statuses: ['in_progress', 'accepted'] },
  { key: 'hotovo', title: 'Hotovo', statuses: ['done'] },
  { key: 'stranou', title: 'Odloženo nebo nebude', statuses: ['postponed', 'declined'] },
]

/** Dohoda (D-K25) = položka potvrzená oběma stranami. */
export function isAgreement(item: Pick<WorkItem, 'confirmedAt'>): boolean {
  return item.confirmedAt !== null
}

/** Je na tahu klient? (Potvrdit Kryštofův návrh, nebo zkontrolovat hotovou práci.) */
export function clientOnTurn(item: Pick<WorkItem, 'status' | 'proposedBy'>): 'confirm' | 'review' | null {
  if (item.status === 'pending' && item.proposedBy === 'admin') return 'confirm'
  if (item.status === 'review') return 'review'
  return null
}

/** Je na tahu Kryštof? (Přijmout požadavek klienta.) */
export function adminOnTurn(item: Pick<WorkItem, 'status' | 'proposedBy'>): boolean {
  return item.status === 'pending' && item.proposedBy === 'client'
}

/**
 * Kam smí admin položku posunout (stejná pravidla jako
 * `public.portal_admin_work_item_set`). Hotovo dává jen klient („Sedí").
 */
export function adminNextStatuses(item: Pick<WorkItem, 'status' | 'proposedBy' | 'confirmedAt'>): WorkItemStatus[] {
  if (item.status === 'done') return []
  if (item.status === 'pending' && item.proposedBy === 'admin') return ['declined']
  // První je další krok (hlavní tlačítko), pak stranou.
  const forward: Record<WorkItemStatus, WorkItemStatus | null> = {
    pending: 'accepted',
    accepted: 'in_progress',
    in_progress: 'review',
    review: 'in_progress',
    postponed: 'accepted',
    declined: 'accepted',
    done: null,
  }
  const first = forward[item.status]
  // Odložené nebo zamítnuté bez potvrzení klienta znovu otevřít nejde, když
  // ho navrhl Kryštof — to musí potvrdit klient (databáze to odmítne taky).
  if (item.confirmedAt === null && item.proposedBy === 'admin') return (['postponed', 'declined'] as WorkItemStatus[]).filter((s) => s !== item.status)
  return [first, 'postponed', 'declined'].filter((s): s is WorkItemStatus => s !== null && s !== item.status)
}

/** Název tlačítka admina pro cílový stav. */
export const ADMIN_ACTION_LABEL: Record<WorkItemStatus, string> = {
  pending: '',
  accepted: 'Přijmout',
  in_progress: 'Pracuji na tom',
  review: 'Poslat ke kontrole',
  done: '',
  postponed: 'Odložit',
  declined: 'Nebude',
}

export function needsReason(status: WorkItemStatus): boolean {
  return status === 'postponed' || status === 'declined'
}

const DAY = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric' })
const DAY_YEAR = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' })

/** „28. 11." (letos) nebo „28. 11. 2025". */
export function shortDay(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const sameYear = DAY_YEAR.format(d).slice(-4) === DAY_YEAR.format(now).slice(-4)
  return (sameYear ? DAY : DAY_YEAR).format(d)
}

/** Kdo krok udělal, z pohledu toho, kdo se dívá. */
export function eventActor(e: Pick<WorkItemEvent, 'actor' | 'memberName'>, viewer: WorkItemSide): string {
  if (e.actor === viewer) return 'vy'
  return e.actor === 'admin' ? 'Kryštof' : e.memberName ?? 'klient'
}

/** Co se v časové ose stalo, krátce a bez data. */
export function eventLabel(e: Pick<WorkItemEvent, 'kind' | 'status'>): string {
  switch (e.kind) {
    case 'created':
      return 'navrženo'
    case 'confirmed':
      return e.status && e.status !== 'accepted' ? `přijato, ${STATUS_SHORT[e.status]}` : 'přijato'
    case 'status':
      return e.status ? STATUS_SHORT[e.status] : 'změna'
    case 'review_ok':
      return 'sedí, hotovo'
    case 'review_changes':
      return 'ještě upravit'
  }
}

/** Osa „28. 11. navrženo · 29. 11. přijato · 2. 12. ke kontrole". */
export function timeline(item: Pick<WorkItem, 'events'>, now: Date = new Date()): string {
  return item.events.map((e) => `${shortDay(e.createdAt, now)} ${eventLabel(e)}`).join(' · ')
}

/** Kolik položek čeká na klienta — do „Na tahu jste vy" a odznaku v menu. */
export function countClientTurn(items: Pick<WorkItem, 'status' | 'proposedBy'>[]): number {
  return items.filter((i) => clientOnTurn(i) !== null).length
}

export function groupItems<T extends Pick<WorkItem, 'status'>>(items: T[]): { key: string; title: string; items: T[] }[] {
  return STATUS_GROUPS.map((g) => ({ key: g.key, title: g.title, items: items.filter((i) => g.statuses.includes(i.status)) })).filter(
    (g) => g.items.length > 0,
  )
}

/** Přeloží chybu z databáze (ERRCODE z migrace 150) na větu pro člověka. */
export function workItemError(code: string | undefined, message: string | undefined): string {
  if (code === 'P0429') return 'Teď jste toho poslali hodně naráz. Zkuste to prosím za chvíli.'
  if (code === 'P0409' && message?.includes('needs_client')) return 'Tuhle položku musí nejdřív potvrdit klient.'
  if (code === 'P0409') return 'Tahle položka se mezitím změnila. Obnovte prosím stránku.'
  if (code === 'P0002') return 'Položku jsme nenašli.'
  if (code === 'P0001') return 'Tohle u položky udělat nejde.'
  return 'Nepodařilo se to uložit. Zkuste to prosím znovu.'
}
