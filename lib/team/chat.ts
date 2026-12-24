import 'server-only'
import { chatEtag, toChatMessages, toThreadSummary } from '@/lib/chat/map'
import type { ChatMessage, ChatReads, ChatThreadSummary } from '@/lib/chat/types'
import { teamDb, tq, type TeamRow } from './db'

// Chat s klientem v prostoru Tým (R-214, TM03, migrace 197). Vše přes funkce
// team.chat_*: vrací jen přidělené zakázky aktivního člověka (D-T9, D-T11).
// Cizí zakázka = žádný řádek, takže stránka ukáže 404 a nic neprozradí.
// Bez migrace 197 (42883/42P01) je chat prázdný, ne rozbitá stránka.

const TOLERATED = new Set(['42P01', '42883', '42703', '3F000'])
const pgCode = (err: unknown): string =>
  typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : ''

export const isMissingChat = (err: unknown): boolean => TOLERATED.has(pgCode(err))

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null)

export interface TeamThread {
  projectId: string
  clientId: string
  projectName: string
  clientName: string
  messages: ChatMessage[]
  reads: ChatReads
}

/** Vlákna přidělených zakázek propojených s klientským prostorem. */
export async function listTeamThreads(memberId: string): Promise<ChatThreadSummary[]> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.chat_threads()`
    return rows.map((r) => toThreadSummary(r, String(r.client_name ?? '')))
  } catch (err) {
    if (isMissingChat(err)) return []
    throw err
  }
}

/** Vlákno jedné zakázky, nebo `null`, když zakázka člověku nepatří (nebo není v prostoru). */
export async function loadTeamThread(memberId: string, projectId: string): Promise<TeamThread | null> {
  let head: TeamRow | undefined
  let messageRows: TeamRow[]
  let requestRows: TeamRow[]
  try {
    const [h, m, r] = await teamDb({ memberId }).batch([
      tq`SELECT * FROM team.chat_head(${projectId})`,
      tq`SELECT * FROM team.chat_messages(${projectId})`,
      tq`SELECT * FROM team.chat_requests(${projectId})`,
    ])
    head = h[0]
    messageRows = m
    requestRows = r
  } catch (err) {
    if (isMissingChat(err)) return null
    throw err
  }
  if (!head) return null
  return {
    projectId,
    clientId: String(head.client_id),
    projectName: String(head.name ?? ''),
    clientName: String(head.client_name ?? ''),
    messages: toChatMessages(messageRows, requestRows),
    reads: { otherReadAt: iso(head.client_read_at), otherReaderName: null, myReadAt: iso(head.my_read_at) },
  }
}

/** Klient zakázky (složka příloh), nebo `null`, když zakázka člověku nepatří. */
export async function teamThreadClient(memberId: string, projectId: string): Promise<string | null> {
  try {
    const rows = await teamDb({ memberId })<{ client_id: string }>`SELECT client_id::text FROM team.chat_head(${projectId})`
    return rows[0]?.client_id ?? null
  } catch (err) {
    if (isMissingChat(err)) return null
    throw err
  }
}

/** Otisk pro živé obnovení (zprávy, přečteno klientem, nová upozornění). */
export async function teamChatStamp(memberId: string): Promise<string> {
  const rows = await teamDb({ memberId })`SELECT * FROM team.chat_stamp()`
  return chatEtag(['team', memberId, rows[0] ?? null])
}

export interface TeamBadges {
  unreadMessages: number
  unreadNotifications: number
  /** Nové a vrácené úkoly (TM04, migrace 198). */
  openTasks: number
}

/** Odznaky v menu. Bez migrace 197 nuly. */
export async function loadTeamBadges(memberId: string): Promise<TeamBadges> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.badges()`
    const r = rows[0]
    return {
      unreadMessages: Number(r?.unread_messages ?? 0),
      unreadNotifications: Number(r?.unread_notifications ?? 0),
      openTasks: Number(r?.open_tasks ?? 0),
    }
  } catch (err) {
    if (isMissingChat(err)) return { unreadMessages: 0, unreadNotifications: 0, openTasks: 0 }
    throw err
  }
}

export interface TeamNotification {
  id: string
  /** `client_message` nebo `task_*` (TM04). */
  type: string
  title: string
  body: string | null
  link: string | null
  createdAt: string
  read: boolean
}

/** Zvonek: posledních 50 upozornění. */
export async function loadTeamNotifications(memberId: string): Promise<TeamNotification[]> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.my_notifications()`
    return rows.map((r) => ({
      id: String(r.id),
      type: String(r.type ?? ''),
      title: String(r.title ?? ''),
      body: typeof r.body === 'string' ? r.body : null,
      // Jen vlastní cesty v /tym (hlídá i CHECK v tabulce).
      link: typeof r.link === 'string' && r.link.startsWith('/tym/') ? r.link : null,
      createdAt: iso(r.created_at) ?? new Date(0).toISOString(),
      read: r.read_at != null,
    }))
  } catch (err) {
    if (isMissingChat(err)) return []
    throw err
  }
}
