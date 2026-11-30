import 'server-only'
import { getPragueTodayISO } from '@/lib/prague-time'
import { buildCalendarItems, type CalendarItem } from '@/lib/client-calendar/model'
import { portalDb, pq, type PortalQuery, type PortalRow } from './db'
import { buildDeadlines } from './dashboard'
import type { ClientOverview } from './overview'

/**
 * Společný kalendář klienta (KP22, migrace 153, R-162). Z projekcí
 * `portal.consultations` a `portal.events` (jen události, které Kryštof označil
 * „Vidí klient") plus z termínů přehledu (`buildDeadlines`) složí jednu řadu
 * položek. Vše přes portalDb(clientId) — RLS a výslovný filtr client_id.
 *
 * Bez migrace 153 (nebo bez práv) chybí jen události z adminu a odběr, ostatní
 * se zobrazí: chybějící část je prázdná, kalendář nespadne.
 */

/** Kolik dní zpět a dopředu se do kalendáře čte. */
export const CALENDAR_PAST_DAYS = 45
export const CALENDAR_FUTURE_DAYS = 400

const TOLERATED = new Set(['42P01', '42883', '42501', '42703'])

function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : undefined
}

const iso = (v: unknown): string => new Date(v as string).toISOString()
const meet = (v: unknown): string | null => (typeof v === 'string' && v.startsWith('https://meet.google.com/') ? v : null)

export interface CalendarFeedState {
  /** Odběr je zapnutý (existuje odkaz). Samotný odkaz se nikdy nevrací, v databázi je jen otisk. */
  active: boolean
  createdAt: string | null
  lastReadAt: string | null
  /** Migrace 153 v databázi je a odběr jde zapnout. */
  available: boolean
}

export interface ClientCalendar {
  items: CalendarItem[]
  feed: CalendarFeedState
  /** Událost z adminu se zobrazí jen s migrací 153; bez ní je kalendář jen z termínů a konzultací. */
  eventsAvailable: boolean
}

async function tolerantBatch(clientId: string, queries: PortalQuery[]): Promise<(PortalRow[] | null)[]> {
  const db = portalDb({ clientId })
  try {
    return await db.batch(queries)
  } catch (err) {
    if (!TOLERATED.has(pgCode(err) ?? '')) throw err
  }
  return Promise.all(
    queries.map((q) =>
      db.batch([q]).then(
        ([rows]) => rows,
        (err: unknown) => {
          if (TOLERATED.has(pgCode(err) ?? '')) return null
          throw err
        },
      ),
    ),
  )
}

export async function loadClientCalendar(
  clientId: string,
  memberId: string,
  overview: ClientOverview,
): Promise<ClientCalendar> {
  const from = new Date(Date.now() - CALENDAR_PAST_DAYS * 86_400_000).toISOString()
  const to = new Date(Date.now() + CALENDAR_FUTURE_DAYS * 86_400_000).toISOString()
  const [consultationRows, eventRows, feedRows] = await tolerantBatch(clientId, [
    pq`SELECT id::text, project_id::text, starts_at, ends_at, topic, meet_url FROM portal.consultations
       WHERE client_id = ${clientId} AND ends_at > ${from} AND starts_at < ${to} ORDER BY starts_at LIMIT 500`,
    pq`SELECT id::text, project_id::text, starts_at, ends_at, title, note, meet_url FROM portal.events
       WHERE client_id = ${clientId} AND ends_at > ${from} AND starts_at < ${to} ORDER BY starts_at LIMIT 500`,
    pq`SELECT created_at, last_read_at FROM portal.calendar_feeds WHERE client_id = ${clientId} AND member_id = ${memberId}`,
  ])

  const names = new Map(overview.projects.map((p) => [p.project.id, p.project.name]))
  const known = (rows: PortalRow[] | null) => (rows ?? []).filter((r) => names.has(String(r.project_id)))
  const today = getPragueTodayISO()

  const items = buildCalendarItems({
    consultations: known(consultationRows).map((r) => ({
      id: String(r.id),
      startsAt: iso(r.starts_at),
      endsAt: iso(r.ends_at),
      topic: String(r.topic ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
      meetUrl: meet(r.meet_url),
      projectId: String(r.project_id),
      projectName: names.get(String(r.project_id)) ?? '',
    })),
    events: known(eventRows).map((r) => ({
      id: String(r.id),
      startsAt: iso(r.starts_at),
      endsAt: iso(r.ends_at),
      title: String(r.title),
      note: typeof r.note === 'string' && r.note.trim() ? r.note : null,
      meetUrl: meet(r.meet_url),
      projectId: String(r.project_id),
      projectName: names.get(String(r.project_id)) ?? '',
    })),
    deadlines: buildDeadlines(overview.projects, today)
      .filter((d) => d.kind !== 'consultation')
      .map((d) => ({
        key: d.key,
        day: d.day,
        title: d.title,
        projectId: d.projectId,
        projectName: d.projectName,
        who: d.who,
        state: d.state,
        href: d.href,
      })),
  })

  const feed = feedRows?.[0]
  return {
    items,
    eventsAvailable: eventRows !== null,
    feed: {
      available: feedRows !== null,
      active: Boolean(feed),
      createdAt: feed ? iso(feed.created_at) : null,
      lastReadAt: feed?.last_read_at ? iso(feed.last_read_at) : null,
    },
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Jedna konzultace nebo událost klienta pro stažení `.ics`. Jen z projekce
 * klienta (RLS + výslovný filtr); cizí nebo neexistující id je `null`, takže
 * se neprozrazuje, jestli existuje.
 */
export async function loadClientCalendarItem(
  clientId: string,
  kind: 'konzultace' | 'udalost',
  id: string,
): Promise<CalendarItem | null> {
  if (!UUID_RE.test(id)) return null
  const rows =
    kind === 'konzultace'
      ? await portalDb({ clientId })`
          SELECT c.id::text, c.project_id::text, c.starts_at, c.ends_at, c.topic AS title, NULL::text AS note, c.meet_url, p.name AS project_name
          FROM portal.consultations c JOIN portal.projects p ON p.client_id = c.client_id AND p.id = c.project_id
          WHERE c.client_id = ${clientId} AND c.id = ${id}`
      : await portalDb({ clientId })`
          SELECT e.id::text, e.project_id::text, e.starts_at, e.ends_at, e.title, e.note, e.meet_url, p.name AS project_name
          FROM portal.events e JOIN portal.projects p ON p.client_id = e.client_id AND p.id = e.project_id
          WHERE e.client_id = ${clientId} AND e.id = ${id}`
  const r = rows[0]
  if (!r) return null
  const base = {
    id: String(r.id),
    startsAt: iso(r.starts_at),
    endsAt: iso(r.ends_at),
    meetUrl: meet(r.meet_url),
    projectId: String(r.project_id),
    projectName: String(r.project_name),
  }
  const items =
    kind === 'konzultace'
      ? buildCalendarItems({
          consultations: [{ ...base, topic: String(r.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) }],
          events: [],
          deadlines: [],
        })
      : buildCalendarItems({
          consultations: [],
          events: [{ ...base, title: String(r.title), note: typeof r.note === 'string' && r.note.trim() ? r.note : null }],
          deadlines: [],
        })
  return items[0] ?? null
}
