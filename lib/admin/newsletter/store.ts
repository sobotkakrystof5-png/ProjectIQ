import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import type { TableParams } from '@/lib/admin-table'
import { likeContains } from '@/lib/security/sql'
import type { NewsletterSubscriberInput } from '@/types/newsletter-subscriber'
import { KEEP_AFTER_UNSUBSCRIBE_YEARS, type CallState, type ExportRow, type NewsletterView } from './model'

/** Odběratelé newsletteru z vizeon.cz (R-215, migrace 207). */

const EXPORT_LIMIT = 20_000

let ready = false
/** Bez migrace 207 stránka řekne, že čeká na nastavení, a příjem vrátí 503 (web pošle e-mail). */
export async function isNewsletterReady(): Promise<boolean> {
  if (ready) return true
  const rows = await adminDb`SELECT to_regclass('public.newsletter_subscribers') IS NOT NULL AS ok`
  ready = (rows[0] as { ok: boolean } | undefined)?.ok === true
  return ready
}

/** Jen pro testy. */
export function resetNewsletterReadyForTests(): void {
  ready = false
}

export type SaveResult = {
  /** `known` = už odebíral a nic se nezměnilo, `returned` = vrátil se po odhlášení. */
  state: 'new' | 'returned' | 'known'
  /** Právě teď přibyl slíbený hovor, který se má domluvit. */
  callNew: boolean
}

/**
 * Zapíše potvrzeného odběratele. Stejný e-mail je vždy jeden řádek:
 * - dvojklik na potvrzení (stejné přihlášení) nechá původní souhlas,
 * - nové přihlášení zapíše nový souhlas a starý odloží do `consent_history`,
 * - souhlas starší než odhlášení nikoho nevrátí,
 * - jednou slíbený hovor zůstává slíbený.
 */
export async function saveSubscriber(input: NewsletterSubscriberInput): Promise<SaveResult> {
  const rows = await adminDb<{ created: boolean; returned: boolean; call_new: boolean }>`
    WITH prev AS (
      SELECT id, call_promised, unsubscribed_at FROM newsletter_subscribers WHERE email = ${input.email}
    ),
    up AS (
      INSERT INTO newsletter_subscribers AS s
        (email, website, source, call_promised, consent_version, consent_text, requested_at, confirmed_at)
      VALUES (${input.email}, ${input.website}, ${input.source}, ${input.callPromised}, ${input.consentVersion},
              ${input.consentText}, ${input.requestedAt}::timestamptz, ${input.confirmedAt}::timestamptz)
      ON CONFLICT (email) DO UPDATE SET
        website = coalesce(excluded.website, s.website),
        call_promised = s.call_promised OR excluded.call_promised,
        source = CASE WHEN s.unsubscribed_at IS NULL AND s.requested_at = excluded.requested_at THEN s.source ELSE excluded.source END,
        consent_version = CASE WHEN s.unsubscribed_at IS NULL AND s.requested_at = excluded.requested_at THEN s.consent_version ELSE excluded.consent_version END,
        consent_text = CASE WHEN s.unsubscribed_at IS NULL AND s.requested_at = excluded.requested_at THEN s.consent_text ELSE excluded.consent_text END,
        requested_at = excluded.requested_at,
        confirmed_at = CASE WHEN s.unsubscribed_at IS NULL AND s.requested_at = excluded.requested_at THEN s.confirmed_at ELSE excluded.confirmed_at END,
        consent_history = CASE WHEN s.unsubscribed_at IS NULL AND s.requested_at = excluded.requested_at THEN s.consent_history
          ELSE s.consent_history || jsonb_build_array(jsonb_build_object(
            'source', s.source, 'version', s.consent_version, 'text', s.consent_text,
            'requested_at', s.requested_at, 'confirmed_at', s.confirmed_at, 'unsubscribed_at', s.unsubscribed_at)) END,
        unsubscribed_at = NULL,
        updated_at = now()
      WHERE s.unsubscribed_at IS NULL OR excluded.confirmed_at > s.unsubscribed_at
      RETURNING s.call_promised
    )
    SELECT prev.id IS NULL AS created, prev.unsubscribed_at IS NOT NULL AS returned,
           up.call_promised AND NOT coalesce(prev.call_promised, false) AS call_new
      FROM up LEFT JOIN prev ON true
  `
  const row = rows[0]
  if (!row) return { state: 'known', callNew: false }
  return { state: row.created ? 'new' : row.returned ? 'returned' : 'known', callNew: row.call_new }
}

// ─── Výpis ───────────────────────────────────────────────────────────────────

/** Klíč v adrese → sloupec. Nic jiného se do ORDER BY nedostane (lib/admin-table.ts). */
export const NEWSLETTER_SORT = {
  email: { sql: 'x.email', dir: 'asc' as const },
  odkud: { sql: 'x.source', dir: 'asc' as const },
  potvrzeno: { sql: 'x.confirmed_at', dir: 'desc' as const },
}

export type Subscriber = {
  id: string
  email: string
  website: string | null
  source: string
  confirmedAt: string
  unsubscribedAt: string | null
  call: CallState
  /** Termín hovoru z kalendáře, nebo kdy se hovor ručně označil. */
  callAt: string | null
  /** Kontakt se stejným e-mailem, když už v Kontaktech je. */
  contactId: string | null
}

export type NewsletterScreen = {
  rows: Subscriber[]
  matched: number
  counts: Record<NewsletterView, number>
  /** Hovory: domluvené a hotové (čekající jsou v `counts.hovor`). */
  planned: number
  done: number
  sources: { source: string; count: number }[]
}

/**
 * Odběratel se stavem hovoru. Termín je schůzka z kalendáře, kde je hostem jeho
 * e-mail a která vznikla po potvrzení odběru. Budoucí má přednost před minulou.
 */
const BASE = `
  SELECT s.*, m.starts_at AS meeting_at,
         CASE WHEN NOT s.call_promised THEN 'none'
              WHEN m.ends_at > now() THEN 'planned'
              WHEN s.call_done_at IS NOT NULL OR m.ends_at IS NOT NULL THEN 'done'
              ELSE 'waiting' END AS call
    FROM newsletter_subscribers s
    LEFT JOIN LATERAL (
      SELECT e.starts_at, e.ends_at
        FROM meeting_guests g JOIN calendar_events e ON e.id = g.event_id
       WHERE lower(g.email) = s.email AND g.removed_at IS NULL AND e.starts_at >= s.confirmed_at
       ORDER BY e.starts_at DESC LIMIT 1
    ) m ON s.call_promised`

const VIEW_SQL: Record<NewsletterView, string> = {
  odebiraji: 'x.unsubscribed_at IS NULL',
  hovor: `x.call = 'waiting'`,
  odhlaseni: 'x.unsubscribed_at IS NOT NULL',
}

const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null)

export async function loadNewsletter(view: NewsletterView, params: TableParams, query: string): Promise<NewsletterScreen> {
  const search = query.trim()
  const where = `${VIEW_SQL[view]}${search ? ' AND (x.email ILIKE $1 OR x.website ILIKE $1)' : ''}`
  const args = search ? [likeContains(search)] : []
  const [rows, matched, counts, sources] = await adminDb.batch([
    {
      text: `WITH x AS (${BASE})
             SELECT x.id::text AS id, x.email, x.website, x.source, x.confirmed_at, x.unsubscribed_at, x.call,
                    CASE WHEN x.call = 'done' AND x.meeting_at IS NULL THEN x.call_done_at ELSE x.meeting_at END AS call_at,
                    (SELECT c.id::text FROM contacts c WHERE lower(c.email) = x.email AND c.merged_into IS NULL LIMIT 1) AS contact_id
               FROM x WHERE ${where} ${params.orderBy}
              LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      params: [...args, params.limit, params.offset],
    },
    { text: `WITH x AS (${BASE}) SELECT count(*)::int AS n FROM x WHERE ${where}`, params: args },
    {
      text: `WITH x AS (${BASE})
             SELECT count(*) FILTER (WHERE ${VIEW_SQL.odebiraji})::int AS odebiraji,
                    count(*) FILTER (WHERE ${VIEW_SQL.hovor})::int AS hovor,
                    count(*) FILTER (WHERE ${VIEW_SQL.odhlaseni})::int AS odhlaseni,
                    count(*) FILTER (WHERE x.call = 'planned')::int AS planned,
                    count(*) FILTER (WHERE x.call = 'done')::int AS done
               FROM x`,
      params: [],
    },
    // I odhlášení: jde o to, odkud lidi přišli.
    q`SELECT source, count(*)::int AS n FROM newsletter_subscribers GROUP BY source ORDER BY n DESC, source`,
  ])
  const c = (counts[0] ?? {}) as Record<string, number>
  return {
    rows: rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      website: (r.website as string | null) ?? null,
      source: String(r.source),
      confirmedAt: iso(r.confirmed_at) ?? '',
      unsubscribedAt: iso(r.unsubscribed_at),
      call: r.call as CallState,
      callAt: iso(r.call_at),
      contactId: (r.contact_id as string | null) ?? null,
    })),
    matched: Number(matched[0]?.n ?? 0),
    counts: { odebiraji: c.odebiraji ?? 0, hovor: c.hovor ?? 0, odhlaseni: c.odhlaseni ?? 0 },
    planned: c.planned ?? 0,
    done: c.done ?? 0,
    sources: sources.map((r) => ({ source: String(r.source), count: Number(r.n) })),
  }
}

/** Jen ti, kdo newsletter právě odebírají. Odhlášení se do Ecomailu nesmí dostat. */
export async function exportSubscribers(): Promise<ExportRow[]> {
  const rows = await adminDb`
    SELECT email, website, source, confirmed_at FROM newsletter_subscribers
     WHERE unsubscribed_at IS NULL ORDER BY confirmed_at LIMIT ${EXPORT_LIMIT}`
  return rows.map((r) => ({
    email: String(r.email),
    website: (r.website as string | null) ?? null,
    source: String(r.source),
    confirmedAt: iso(r.confirmed_at) ?? '',
  }))
}

// ─── Změny ───────────────────────────────────────────────────────────────────

const changed = (rows: unknown[]): boolean => rows.length > 0

export async function setUnsubscribed(id: string, off: boolean): Promise<boolean> {
  return changed(await adminDb`
    UPDATE newsletter_subscribers
       SET unsubscribed_at = CASE WHEN ${off}::boolean THEN coalesce(unsubscribed_at, now()) END, updated_at = now()
     WHERE id = ${id}::uuid RETURNING id`)
}

export async function setCallDone(id: string, done: boolean): Promise<boolean> {
  return changed(await adminDb`
    UPDATE newsletter_subscribers
       SET call_done_at = CASE WHEN ${done}::boolean THEN coalesce(call_done_at, now()) END, updated_at = now()
     WHERE id = ${id}::uuid AND call_promised RETURNING id`)
}

/** Výmaz na žádost (GDPR). Na běžné odhlášení je `setUnsubscribed`, ten nechá důkaz souhlasu. */
export async function deleteSubscriber(id: string): Promise<boolean> {
  return changed(await adminDb`DELETE FROM newsletter_subscribers WHERE id = ${id}::uuid RETURNING id`)
}

/** Denní úklid (cron client-retention): odhlášení starší 3 let. Bez migrace 207 `null`. */
export async function purgeNewsletterRetention(): Promise<number | null> {
  if (!(await isNewsletterReady())) return null
  const rows = await adminDb`
    DELETE FROM newsletter_subscribers
     WHERE unsubscribed_at < now() - make_interval(years => ${KEEP_AFTER_UNSUBSCRIBE_YEARS}::int) RETURNING id`
  return rows.length
}
