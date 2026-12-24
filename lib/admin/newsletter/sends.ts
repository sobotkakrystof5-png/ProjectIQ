import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { pragueMonthOf } from '@/lib/client-web/stats'
import { lastYear, mergeLinks, type LinkRow, type MonthCount, type SendNumbers } from './analytics'
import type { CallState, EcomailState, UnsubscribedVia } from './model'
import { isNewsletterReady } from './store'

/** Rozesílky z Ecomailu a co s nimi kdo udělal (R-217, migrace 209). Jen čtení. */

const SENDS_LIMIT = 100
const PEOPLE_LIMIT = 200
/** Za jak dlouho zpátky se hledá zájem. */
export const INTEREST_DAYS = 90

const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null)

export type SendKind = 'campaign' | 'automation'
export type Send = SendNumbers & {
  kind: SendKind
  id: number
  /** Klíč do adresy: `r-12` rozesílka, `a-3` automatizace. */
  slug: string
  title: string
  subject: string | null
  sentAt: string | null
  recipients: number
  bounced: number
  spam: number
  archiveUrl: string | null
  /** Otevření, která udělal poštovní program sám (z celkového počtu, ne z lidí). */
  machineOpens: number
}

export function parseSlug(slug: string): { kind: SendKind; id: number } | null {
  const m = /^([ra])-(\d{1,15})$/.exec(slug)
  return m ? { kind: m[1] === 'r' ? 'campaign' : 'automation', id: Number(m[2]) } : null
}

const toSend = (r: Record<string, unknown>): Send => ({
  kind: r.kind as SendKind,
  id: Number(r.ecomail_id),
  slug: `${r.kind === 'campaign' ? 'r' : 'a'}-${r.ecomail_id}`,
  title: String(r.title),
  subject: (r.subject as string | null) ?? null,
  sentAt: iso(r.sent_at),
  recipients: Number(r.recipients),
  delivered: Number(r.delivered),
  opened: Number(r.opened),
  clicked: Number(r.clicked),
  bounced: Number(r.bounced),
  unsubscribed: Number(r.unsubscribed),
  spam: Number(r.spam),
  archiveUrl: (r.archive_url as string | null) ?? null,
  machineOpens: Number((r.stats as Record<string, unknown> | null)?.machine_open ?? 0) || 0,
})

export type Interested = {
  id: string
  email: string
  website: string | null
  contactId: string | null
  call: CallState
  /** V kolika e-mailech klikl a kdy naposled. */
  sends: number
  lastAt: string
  lastUrl: string | null
}

export type SendsScreen = { campaigns: Send[]; automations: Send[]; interested: Interested[]; growth: MonthCount[] }

export async function loadSends(): Promise<SendsScreen> {
  const [sends, people, months] = await adminDb.batch([
    q`SELECT * FROM newsletter_sends ORDER BY sent_at DESC NULLS LAST, ecomail_id DESC LIMIT ${SENDS_LIMIT}::int`,
    // Kdo klikal nejvíc za poslední tři měsíce a pořád odebírá. Hovor, který už je
    // domluvený nebo proběhl, pozná stránka z kalendáře stejně jako seznam odběratelů.
    q`SELECT s.id::text AS id, s.email, s.website,
             (SELECT c.id::text FROM contacts c WHERE lower(c.email) = s.email AND c.merged_into IS NULL LIMIT 1) AS contact_id,
             (SELECT CASE WHEN max(e.ends_at) > now() THEN 'planned' WHEN max(e.ends_at) IS NOT NULL OR s.call_done_at IS NOT NULL THEN 'done' ELSE 'none' END
                FROM meeting_guests g JOIN calendar_events e ON e.id = g.event_id
               WHERE lower(g.email) = s.email AND g.removed_at IS NULL AND e.starts_at >= s.confirmed_at) AS call,
             count(DISTINCT (v.kind, v.ecomail_id))::int AS sends, max(v.occurred_at) AS last_at,
             (array_agg(v.url ORDER BY v.occurred_at DESC) FILTER (WHERE v.url IS NOT NULL))[1] AS last_url
        FROM newsletter_events v JOIN newsletter_subscribers s ON s.id = v.subscriber_id
       WHERE v.type = 'click' AND s.unsubscribed_at IS NULL AND v.occurred_at > now() - make_interval(days => ${INTEREST_DAYS}::int)
       GROUP BY s.id ORDER BY sends DESC, last_at DESC LIMIT 10`,
    // Kdy člověk poprvé přibyl; pozdější odhlášení na tom nic nemění.
    q`SELECT to_char(created_at AT TIME ZONE 'Europe/Prague', 'YYYY-MM') AS month, count(*)::int AS n
        FROM newsletter_subscribers WHERE created_at > now() - interval '13 months' GROUP BY 1`,
  ])
  const all = sends.map(toSend)
  return {
    campaigns: all.filter((s) => s.kind === 'campaign'),
    automations: all.filter((s) => s.kind === 'automation'),
    growth: lastYear(months.map((r) => ({ month: String(r.month), count: Number(r.n) })), pragueMonthOf()),
    interested: people.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      website: (r.website as string | null) ?? null,
      contactId: (r.contact_id as string | null) ?? null,
      call: r.call as CallState,
      sends: Number(r.sends),
      lastAt: iso(r.last_at) ?? '',
      lastUrl: (r.last_url as string | null) ?? null,
    })),
  }
}

export type SendPerson = { id: string; email: string; website: string | null; type: 'click' | 'open' | 'unsub' | 'spam' | 'hard_bounce'; at: string; count: number }
export type SendDetail = { send: Send; others: Send[]; links: LinkRow[]; people: SendPerson[] }

export async function loadSend(slug: string): Promise<SendDetail | null> {
  const key = parseSlug(slug)
  if (!key) return null
  const [sends, clicks, people] = await adminDb.batch([
    q`SELECT * FROM newsletter_sends WHERE kind = ${key.kind} ORDER BY sent_at DESC NULLS LAST LIMIT ${SENDS_LIMIT}::int`,
    q`SELECT url, subscriber_id::text AS subscriber_id FROM newsletter_events
       WHERE kind = ${key.kind} AND ecomail_id = ${key.id}::bigint AND type = 'click' AND url IS NOT NULL LIMIT 20000`,
    // U každého člověka to nejdůležitější, co udělal: odhlášení > klik > otevření.
    q`SELECT * FROM (
        SELECT DISTINCT ON (e.subscriber_id) s.id::text AS id, s.email, s.website, e.type, e.occurred_at AS at,
               count(*) OVER (PARTITION BY e.subscriber_id, e.type)::int AS n
          FROM newsletter_events e JOIN newsletter_subscribers s ON s.id = e.subscriber_id
         WHERE e.kind = ${key.kind} AND e.ecomail_id = ${key.id}::bigint AND e.type IN ('click', 'open', 'unsub', 'spam', 'hard_bounce')
         ORDER BY e.subscriber_id, array_position(ARRAY['spam', 'unsub', 'hard_bounce', 'click', 'open'], e.type), e.occurred_at DESC) x
       ORDER BY array_position(ARRAY['click', 'open', 'unsub', 'spam', 'hard_bounce'], type), n DESC, at DESC LIMIT ${PEOPLE_LIMIT}::int`,
  ])
  const all = sends.map(toSend)
  const send = all.find((s) => s.id === key.id)
  if (!send) return null
  return {
    send,
    others: all.filter((s) => s.id !== key.id),
    links: mergeLinks(clicks.map((r) => ({ url: String(r.url), subscriberId: String(r.subscriber_id) }))),
    people: people.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      website: (r.website as string | null) ?? null,
      type: r.type as SendPerson['type'],
      at: iso(r.at) ?? '',
      count: Number(r.n),
    })),
  }
}

export type SubscriberEvent = { type: string; url: string | null; at: string; title: string; slug: string }
export type SubscriberDetail = {
  id: string
  email: string
  website: string | null
  source: string
  requestedAt: string
  confirmedAt: string
  consentVersion: string
  consentText: string
  earlierConsents: number
  unsubscribedAt: string | null
  unsubscribedVia: UnsubscribedVia | null
  undeliverable: boolean
  ecomail: EcomailState
  ecomailError: string | null
  ecomailAt: string | null
  contactId: string | null
  events: SubscriberEvent[]
}

export async function loadSubscriber(id: string): Promise<SubscriberDetail | null> {
  const [rows, events] = await adminDb.batch([
    q`SELECT s.*, jsonb_array_length(s.consent_history) AS earlier,
             (SELECT c.id::text FROM contacts c WHERE lower(c.email) = s.email AND c.merged_into IS NULL LIMIT 1) AS contact_id
        FROM newsletter_subscribers s WHERE s.id = ${id}::uuid`,
    q`SELECT e.type, e.url, e.occurred_at, coalesce(n.subject, n.title) AS title, n.kind, n.ecomail_id::text AS ecomail_id
        FROM newsletter_events e JOIN newsletter_sends n ON n.kind = e.kind AND n.ecomail_id = e.ecomail_id
       WHERE e.subscriber_id = ${id}::uuid ORDER BY e.occurred_at DESC LIMIT 200`,
  ])
  const r = rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    email: String(r.email),
    website: (r.website as string | null) ?? null,
    source: String(r.source),
    requestedAt: iso(r.requested_at) ?? '',
    confirmedAt: iso(r.confirmed_at) ?? '',
    consentVersion: String(r.consent_version),
    consentText: String(r.consent_text),
    earlierConsents: Number(r.earlier),
    unsubscribedAt: iso(r.unsubscribed_at),
    unsubscribedVia: (r.unsubscribed_via as UnsubscribedVia | null) ?? null,
    undeliverable: r.undeliverable_at != null,
    ecomail: r.ecomail_state as EcomailState,
    ecomailError: (r.ecomail_error as string | null) ?? null,
    ecomailAt: iso(r.ecomail_synced_at),
    contactId: (r.contact_id as string | null) ?? null,
    events: events.map((e) => ({
      type: String(e.type),
      url: (e.url as string | null) ?? null,
      at: iso(e.occurred_at) ?? '',
      title: String(e.title),
      slug: `${e.kind === 'campaign' ? 'r' : 'a'}-${e.ecomail_id}`,
    })),
  }
}

export type ContactNewsletter = { id: string; email: string; since: string; unsubscribedAt: string | null; opened: number; clicked: number; lastUrl: string | null }

/** Karta kontaktu: odebírá newsletter? Bez migrace nebo bez odběru `null`, karta kvůli tomu nespadne. */
export async function loadContactNewsletter(contactId: string): Promise<ContactNewsletter | null> {
  try {
    if (!(await isNewsletterReady())) return null
    const rows = await adminDb`
      SELECT s.id::text AS id, s.email, s.confirmed_at, s.unsubscribed_at,
             count(DISTINCT (e.kind, e.ecomail_id)) FILTER (WHERE e.type IN ('open', 'click'))::int AS opened,
             count(DISTINCT (e.kind, e.ecomail_id)) FILTER (WHERE e.type = 'click')::int AS clicked,
             (array_agg(e.url ORDER BY e.occurred_at DESC) FILTER (WHERE e.type = 'click' AND e.url IS NOT NULL))[1] AS last_url
        FROM contacts c JOIN newsletter_subscribers s ON s.email = lower(c.email)
        LEFT JOIN newsletter_events e ON e.subscriber_id = s.id
       WHERE c.id = ${contactId}::uuid GROUP BY s.id`
    const r = rows[0]
    if (!r) return null
    return {
      id: String(r.id),
      email: String(r.email),
      since: iso(r.confirmed_at) ?? '',
      unsubscribedAt: iso(r.unsubscribed_at),
      opened: Number(r.opened),
      clicked: Number(r.clicked),
      lastUrl: (r.last_url as string | null) ?? null,
    }
  } catch (err) {
    console.error('[newsletter] karta kontaktu:', (err as { code?: string })?.code ?? 'unknown')
    return null
  }
}
