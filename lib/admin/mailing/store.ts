import 'server-only'
import { adminDb, type AdminRow } from '@/lib/admin/db'
import type { TableParams } from '@/lib/admin-table'
import { likeContains } from '@/lib/security/sql'
import { KEEP_CONSENT_YEARS, type ConsentBasis, type ConsentSource } from './consent-model'
import { EMPTY_STATS, needsCompany, needsDemo, type BlockReason, type Recipient, type WaveStats, type WaveStatus } from './model'
import { PEOPLE_CTE } from './people'

/** E-mailové vlny (R-216, migrace 208, souhlasy 214): výpisy, čísla a změny. Odesílání je v `send.ts`. */

let ready = false
/** Bez tabulky souhlasů (R-220) se nic neukáže ani neodešle. */
export async function isMailingReady(): Promise<boolean> {
  if (ready) return true
  const rows = await adminDb`SELECT to_regclass('public.mailing_messages') IS NOT NULL AND to_regclass('public.mailing_consents') IS NOT NULL AS ok`
  ready = (rows[0] as { ok: boolean } | undefined)?.ok === true
  return ready
}
/** Jen pro testy. */
export function resetMailingReadyForTests(): void {
  ready = false
}

const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null)
const run = async (text: string, params: readonly unknown[] = []): Promise<AdminRow[]> => (await adminDb.batch([{ text, params }]))[0]

// ─── Vlny a jejich čísla ─────────────────────────────────────────────────────

export type Wave = {
  id: string
  parentId: string | null
  parentName: string | null
  name: string
  subject: string
  body: string
  segments: string[]
  dailyLimit: number
  status: WaveStatus
  pauseReason: string | null
  sendAt: string | null
  startedAt: string | null
  finishedAt: string | null
  stats: WaveStats
}

/**
 * Schůzka se připíše poslednímu e-mailu, který člověk dostal před jejím domluvením
 * (nejvýš 30 dní), zakázka stejně do 90 dní. Jedna schůzka ani zakázka se tak
 * nezapočítá dvěma vlnám.
 */
const STATS_CTE = `
  msg AS (
    SELECT m.*, lead(m.sent_at) OVER (PARTITION BY m.email ORDER BY m.sent_at NULLS LAST, m.id) AS next_at FROM mailing_messages m
  ),
  stats AS (
    SELECT m.wave_id,
           count(*)::int AS total,
           count(m.sent_at)::int AS sent,
           count(*) FILTER (WHERE d.status IN ('delivered', 'complained'))::int AS delivered,
           count(*) FILTER (WHERE d.status IN ('bounced', 'failed', 'suppressed'))::int AS undelivered,
           count(*) FILTER (WHERE d.status = 'complained')::int AS complained,
           count(m.clicked_at)::int AS clicked,
           count(m.replied_at)::int AS replied,
           count(o.email)::int AS unsubscribed,
           coalesce(sum(c.meetings), 0)::int AS meetings,
           count(*) FILTER (WHERE p.projects > 0)::int AS clients,
           coalesce(sum(p.revenue), 0)::float8 AS revenue
      FROM msg m
      LEFT JOIN email_deliveries d ON d.provider_id = m.provider_id
      LEFT JOIN mailing_optouts o ON o.message_id = m.id AND o.reason = 'unsubscribed'
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT g.event_id) AS meetings FROM meeting_guests g
         WHERE m.sent_at IS NOT NULL AND lower(g.email) = m.email AND g.removed_at IS NULL
           AND g.created_at > m.sent_at AND g.created_at <= least(coalesce(m.next_at, 'infinity'), m.sent_at + interval '30 days')
      ) c ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS projects, sum(pr.price) AS revenue FROM projects pr
         WHERE m.sent_at IS NOT NULL AND lower(btrim(pr.client_email)) = m.email AND NOT coalesce(pr.lead_pending, false)
           AND pr.created_at > m.sent_at AND pr.created_at <= least(coalesce(m.next_at, 'infinity'), m.sent_at + interval '90 days')
      ) p ON true
     GROUP BY m.wave_id
  )`

const WAVES_SQL = `WITH ${STATS_CTE}
  SELECT w.*, w.id::text AS id, w.parent_id::text AS parent_id, pw.name AS parent_name,
         s.total, s.sent, s.delivered, s.undelivered, s.complained, s.clicked, s.replied, s.unsubscribed, s.meetings, s.clients, s.revenue
    FROM mailing_waves w LEFT JOIN stats s ON s.wave_id = w.id LEFT JOIN mailing_waves pw ON pw.id = w.parent_id`

function toWave(r: AdminRow): Wave {
  const stats = { ...EMPTY_STATS }
  for (const key of Object.keys(stats) as (keyof WaveStats)[]) stats[key] = Number(r[key] ?? 0)
  return {
    id: String(r.id),
    parentId: (r.parent_id as string | null) ?? null,
    parentName: (r.parent_name as string | null) ?? null,
    name: String(r.name),
    subject: String(r.subject),
    body: String(r.body),
    segments: (r.segments as string[]) ?? [],
    dailyLimit: Number(r.daily_limit),
    status: r.status as WaveStatus,
    pauseReason: (r.pause_reason as string | null) ?? null,
    sendAt: iso(r.send_at),
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
    stats,
  }
}

export type MailingOverview = {
  waves: Wave[]
  /** Dny odeslání (1 = pondělí) s podílem kliknutí. */
  weekdays: { day: number; sent: number; clicked: number; replied: number }[]
  /** Co poslal AI asistent z Growth OS mimo vlny; kliknutí a odpovědi u nich nikdo neměří. */
  assistant: { cold: number; demo: number }
}

export async function loadOverview(): Promise<MailingOverview> {
  const [waves, days, assistant] = await adminDb.batch([
    { text: `${WAVES_SQL} ORDER BY coalesce(w.started_at, w.send_at, w.created_at) DESC`, params: [] },
    {
      text: `SELECT extract(isodow FROM sent_at AT TIME ZONE 'Europe/Prague')::int AS day, count(*)::int AS sent,
                    count(clicked_at)::int AS clicked, count(replied_at)::int AS replied
               FROM mailing_messages WHERE sent_at IS NOT NULL GROUP BY 1 ORDER BY 1`,
      params: [],
    },
    { text: 'SELECT count(cold_email_sent_at)::int AS cold, count(demo_email_sent_at)::int AS demo FROM outreach_leads', params: [] },
  ])
  return {
    waves: waves.map(toWave),
    weekdays: days.map((r) => ({ day: Number(r.day), sent: Number(r.sent), clicked: Number(r.clicked), replied: Number(r.replied) })),
    assistant: { cold: Number(assistant[0]?.cold ?? 0), demo: Number(assistant[0]?.demo ?? 0) },
  }
}

export async function getWave(id: string): Promise<Wave | null> {
  const rows = await run(`${WAVES_SQL} WHERE w.id = $1::uuid`, [id])
  return rows[0] ? toWave(rows[0]) : null
}

// ─── Lidé ────────────────────────────────────────────────────────────────────

export const PEOPLE_SORT = {
  email: { sql: 'x.email', dir: 'asc' as const },
  poslano: { sql: 'x.sent', dir: 'desc' as const },
  naposledy: { sql: 'x.last_sent', dir: 'desc' as const },
}
export const PEOPLE_VIEWS = ['posilat', 'bez-souhlasu', 'neposilat'] as const
export type PeopleView = (typeof PEOPLE_VIEWS)[number]

export type Person = {
  email: string
  company: string | null
  segments: string[]
  blocked: BlockReason | null
  consent: { basis: ConsentBasis; source: ConsentSource; givenAt: string } | null
  sent: number
  clicked: number
  replied: number
  lastSentAt: string | null
}

const PEOPLE_SQL = `WITH ${PEOPLE_CTE},
  x AS (
    SELECT p.*, b.reason, c.basis, c.source, c.given_at,
           CASE WHEN b.reason IS NOT NULL THEN 'neposilat' WHEN c.id IS NULL THEN 'bez-souhlasu' ELSE 'posilat' END AS view, coalesce(h.sent, 0) AS sent, coalesce(h.clicked, 0) AS clicked, coalesce(h.replied, 0) AS replied, h.last_sent
      FROM people p LEFT JOIN blocked b ON b.email = p.email LEFT JOIN permitted c ON c.email = p.email
      LEFT JOIN (SELECT email, count(sent_at)::int AS sent, count(clicked_at)::int AS clicked, count(replied_at)::int AS replied, max(sent_at) AS last_sent
                   FROM mailing_messages GROUP BY email) h ON h.email = p.email
  )`

export async function loadPeople(view: PeopleView, segment: string | null, query: string, params: TableParams) {
  const args: unknown[] = [view, segment]
  const search = query.trim()
  if (search) args.push(likeContains(search))
  const where = `x.view = $1::text AND ($2::text IS NULL OR $2::text = ANY(x.segments))${search ? ' AND (x.email ILIKE $3 OR x.company ILIKE $3)' : ''}`
  const [rows, matched, counts] = await adminDb.batch([
    { text: `${PEOPLE_SQL} SELECT * FROM x WHERE ${where} ${params.orderBy} LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, params: [...args, params.limit, params.offset] },
    { text: `${PEOPLE_SQL} SELECT count(*)::int AS n FROM x WHERE ${where}`, params: args },
    { text: `${PEOPLE_SQL} SELECT view, count(*)::int AS n FROM x GROUP BY view`, params: [] },
  ])
  return {
    rows: rows.map((r): Person => ({
      email: String(r.email),
      company: (r.company as string | null) ?? null,
      segments: r.segments as string[],
      blocked: (r.reason as BlockReason | null) ?? null,
      consent: r.given_at ? { basis: r.basis as ConsentBasis, source: r.source as ConsentSource, givenAt: iso(r.given_at)! } : null,
      sent: Number(r.sent),
      clicked: Number(r.clicked),
      replied: Number(r.replied),
      lastSentAt: iso(r.last_sent),
    })),
    matched: Number(matched[0]?.n ?? 0),
    counts: Object.fromEntries(PEOPLE_VIEWS.map((v) => [v, Number(counts.find((r) => r.view === v)?.n ?? 0)])) as Record<PeopleView, number>,
  }
}

export type SegmentCount = { ok: number; missing: number }

/** Kolik lidí v segmentu smí dostat e-mail a kolika chybí jen souhlas. Jeden člověk může být ve více segmentech. */
export async function segmentCounts(): Promise<Record<string, SegmentCount>> {
  const rows = await run(`WITH ${PEOPLE_CTE}
    SELECT s AS segment, count(c.id)::int AS ok, count(*) FILTER (WHERE c.id IS NULL)::int AS missing FROM people p CROSS JOIN unnest(p.segments) s LEFT JOIN permitted c ON c.email = p.email
     WHERE NOT EXISTS (SELECT 1 FROM blocked b WHERE b.email = p.email) GROUP BY s`)
  return Object.fromEntries(rows.map((r) => [String(r.segment), { ok: Number(r.ok), missing: Number(r.missing) }]))
}

/**
 * Příjemci vlny, vždy jen s platným souhlasem (R-220). Parametry: $1 segmenty, $2 předchozí vlna nebo NULL, $3 text chce
 * firmu, $4 text chce ukázku. U navazující vlny rozhodují lidé z předchozí
 * (segmenty se neptají), kteří neklikli, neodpověděli a nemají od té doby schůzku.
 */
export const AUDIENCE_SQL = `
  SELECT p.email, p.company, p.demo_url, p.main_segment, c.basis, c.given_at FROM people p JOIN permitted c ON c.email = p.email
   WHERE NOT EXISTS (SELECT 1 FROM blocked b WHERE b.email = p.email)
     AND (NOT $3::boolean OR p.company IS NOT NULL) AND (NOT $4::boolean OR p.demo_url IS NOT NULL)
     AND CASE WHEN $2::uuid IS NULL THEN p.segments && $1::text[]
              ELSE EXISTS (SELECT 1 FROM mailing_messages pm
                            WHERE pm.wave_id = $2::uuid AND pm.email = p.email AND pm.sent_at IS NOT NULL
                              AND pm.clicked_at IS NULL AND pm.replied_at IS NULL
                              AND NOT EXISTS (SELECT 1 FROM meeting_guests g WHERE lower(g.email) = pm.email AND g.removed_at IS NULL AND g.created_at > pm.sent_at))
         END`

export const audienceParams = (w: { segments: string[]; parentId: string | null; subject: string; body: string }): unknown[] =>
  [w.segments, w.parentId, needsCompany(w), needsDemo(w)]

export async function audience(w: { segments: string[]; parentId: string | null; subject: string; body: string }): Promise<{ count: number; sample: (Recipient & { email: string; consent: { basis: ConsentBasis; givenAt: string } }) | null }> {
  const rows = await run(`WITH ${PEOPLE_CTE}, a AS (${AUDIENCE_SQL}) SELECT a.*, count(*) OVER ()::int AS n FROM a ORDER BY a.email LIMIT 1`, audienceParams(w))
  const r = rows[0]
  return {
    count: Number(r?.n ?? 0),
    sample: r ? { email: String(r.email), company: (r.company as string | null) ?? null, demoUrl: (r.demo_url as string | null) ?? null, consent: { basis: r.basis as ConsentBasis, givenAt: iso(r.given_at)! } } : null,
  }
}

// ─── Zprávy jedné vlny ───────────────────────────────────────────────────────

export type WaveMessage = {
  id: string
  email: string
  company: string | null
  status: string
  delivery: string | null
  sentAt: string | null
  clickedAt: string | null
  repliedAt: string | null
  optedOut: boolean
}

export async function loadMessages(waveId: string, params: TableParams): Promise<WaveMessage[]> {
  const rows = await run(
    `SELECT m.id::text AS id, m.email, m.company, m.status, d.status AS delivery, m.sent_at, m.clicked_at, m.replied_at, o.email IS NOT NULL AS opted_out
       FROM mailing_messages m LEFT JOIN email_deliveries d ON d.provider_id = m.provider_id LEFT JOIN mailing_optouts o ON o.email = m.email
      WHERE m.wave_id = $1::uuid ${params.orderBy} LIMIT $2 OFFSET $3`,
    [waveId, params.limit, params.offset],
  )
  return rows.map((r) => ({
    id: String(r.id),
    email: String(r.email),
    company: (r.company as string | null) ?? null,
    status: String(r.status),
    delivery: (r.delivery as string | null) ?? null,
    sentAt: iso(r.sent_at),
    clickedAt: iso(r.clicked_at),
    repliedAt: iso(r.replied_at),
    optedOut: r.opted_out === true,
  }))
}
export const MESSAGE_SORT = {
  odeslano: { sql: 'm.sent_at', dir: 'desc' as const },
  kliknuti: { sql: 'm.clicked_at', dir: 'desc' as const },
  odpoved: { sql: 'm.replied_at', dir: 'desc' as const },
}

// ─── Změny ───────────────────────────────────────────────────────────────────

export type WaveInput = { name: string; subject: string; body: string; segments: string[]; parentId: string | null; dailyLimit: number }
const changed = (rows: unknown[]): boolean => rows.length > 0

/** Upravit jde jen rozepsaná vlna: po spuštění z ní měřené odkazy čtou svůj cíl. */
export async function saveWave(id: string | null, w: WaveInput): Promise<string | null> {
  const rows = id
    ? await adminDb`UPDATE mailing_waves SET name = ${w.name}, subject = ${w.subject}, body = ${w.body}, segments = ${w.segments}::text[],
                           daily_limit = ${w.dailyLimit}, updated_at = now()
                     WHERE id = ${id}::uuid AND status = 'draft' RETURNING id::text AS id`
    : await adminDb`INSERT INTO mailing_waves (name, subject, body, segments, parent_id, daily_limit)
                    VALUES (${w.name}, ${w.subject}, ${w.body}, ${w.segments}::text[], ${w.parentId}::uuid, ${w.dailyLimit}) RETURNING id::text AS id`
  return (rows[0]?.id as string | undefined) ?? null
}

export async function scheduleWave(id: string, sendAt: string): Promise<boolean> {
  return changed(await adminDb`UPDATE mailing_waves SET status = 'scheduled', send_at = ${sendAt}::timestamptz, updated_at = now()
                                WHERE id = ${id}::uuid AND status = 'draft' RETURNING id`)
}
export async function unscheduleWave(id: string): Promise<boolean> {
  return changed(await adminDb`UPDATE mailing_waves SET status = 'draft', send_at = NULL, updated_at = now()
                                WHERE id = ${id}::uuid AND status = 'scheduled' RETURNING id`)
}
export async function pauseWave(id: string, on: boolean, reason: string | null = null): Promise<boolean> {
  return changed(await adminDb`UPDATE mailing_waves SET status = ${on ? 'paused' : 'sending'}, pause_reason = ${on ? reason : null}, updated_at = now()
                                WHERE id = ${id}::uuid AND status = ${on ? 'sending' : 'paused'} RETURNING id`)
}
export async function deleteDraft(id: string): Promise<boolean> {
  return changed(await adminDb`DELETE FROM mailing_waves WHERE id = ${id}::uuid AND status = 'draft' RETURNING id`)
}
export async function setReplied(messageId: string, on: boolean): Promise<boolean> {
  return changed(await adminDb`UPDATE mailing_messages SET replied_at = CASE WHEN ${on}::boolean THEN coalesce(replied_at, now()) END
                                WHERE id = ${messageId}::uuid AND sent_at IS NOT NULL RETURNING id`)
}
/** Ruční zákaz jde vzít zpátky, odhlášení člověka ne. */
export async function setManualBlock(email: string, on: boolean): Promise<boolean> {
  return changed(on
    ? await adminDb`INSERT INTO mailing_optouts (email, reason) VALUES (${email}, 'manual') ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING email`
    : await adminDb`DELETE FROM mailing_optouts WHERE email = ${email} AND reason = 'manual' RETURNING email`)
}

// ─── Veřejné odkazy z e-mailu ────────────────────────────────────────────────

/** Cizí `token` už ověřil `publicToken()`. */
export async function findMessage(token: string): Promise<(Recipient & { id: string; email: string; body: string; unsubscribed: boolean }) | null> {
  const [r] = await adminDb`
    SELECT m.id::text AS id, m.email, m.company, m.demo_url, w.body, o.reason = 'unsubscribed' AS unsubscribed
      FROM mailing_messages m JOIN mailing_waves w ON w.id = m.wave_id LEFT JOIN mailing_optouts o ON o.email = m.email
     WHERE m.token = ${token}::uuid`
  if (!r) return null
  return { id: String(r.id), email: String(r.email), company: (r.company as string | null) ?? null, demoUrl: (r.demo_url as string | null) ?? null, body: String(r.body), unsubscribed: r.unsubscribed === true }
}

/** Kliknutí do 20 s od odeslání dělá kontrola odkazů na poštovním serveru, ne člověk. */
export async function recordClick(messageId: string): Promise<void> {
  await adminDb`UPDATE mailing_messages SET clicked_at = coalesce(clicked_at, now()), clicks = clicks + 1
                 WHERE id = ${messageId}::uuid AND sent_at < now() - interval '20 seconds'`
}

/** Odhlásí z vln i z newsletteru. `pending` = dozví se to i Ecomail (R-217). */
export async function unsubscribeByToken(token: string): Promise<boolean> {
  const [rows] = await adminDb.batch([
    {
      text: `INSERT INTO mailing_optouts (email, reason, message_id) SELECT email, 'unsubscribed', id FROM mailing_messages WHERE token = $1::uuid
             ON CONFLICT (email) DO UPDATE SET reason = 'unsubscribed', message_id = coalesce(mailing_optouts.message_id, excluded.message_id) RETURNING email`,
      params: [token],
    },
    {
      text: `UPDATE newsletter_subscribers
                SET unsubscribed_at = now(), unsubscribed_via = 'ecomail', ecomail_state = 'pending', ecomail_attempts = 0, updated_at = now()
              WHERE unsubscribed_at IS NULL AND email = (SELECT email FROM mailing_messages WHERE token = $1::uuid)`,
      params: [token],
    },
  ])
  return rows.length > 0
}

/** Denní úklid: zprávy starší 3 let a doklady souhlasu 3 roky po odvolání nebo odhlášení. Zákazy posílání zůstávají. */
export async function purgeMailingRetention(): Promise<number | null> {
  if (!(await isMailingReady())) return null
  await adminDb`DELETE FROM mailing_consents c
                 WHERE c.revoked_at < now() - make_interval(years => ${KEEP_CONSENT_YEARS}::int)
                    OR EXISTS (SELECT 1 FROM mailing_optouts o WHERE o.email = c.email AND o.reason = 'unsubscribed'
                                  AND o.created_at < now() - make_interval(years => ${KEEP_CONSENT_YEARS}::int))`
  return (await adminDb`DELETE FROM mailing_messages WHERE created_at < now() - interval '3 years' RETURNING id`).length
}
