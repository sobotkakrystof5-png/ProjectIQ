import 'server-only'
import { createHash } from 'crypto'
import { adminDb } from '@/lib/admin/db'
import { ADMIN_AUTHOR_NAME } from '@/lib/admin/chat'
import { sendVizeonMail, type SendResult, type VizeonMail } from '@/lib/admin/vizeon-mail'
import {
  SUMMARY_SEND_DELAY_MS,
  clientChatBody,
  normalizeContent,
  sendError,
  type SummaryContent,
  type SummarySource,
  type SummaryStatus,
} from './model'
import { summaryEmail } from './email'

/**
 * Shrnutí schůzky pro klienta (KP21, R-162, migrace 152): databáze a odeslání.
 *
 * Odeslání jde ve dvou krocích kvůli „Zpět": `scheduleSend` posune shrnutí do
 * stavu „sending" s časem odeslání za 15 s, `deliverSummary` ho teprve po
 * tomhle čase atomicky zabere (UPDATE … WHERE status = 'sending'), takže
 * „Zpět" (návrat do „draft") i souběh `after()` s cronem spolehlivě rozhodne
 * databáze. Zabrané shrnutí odejde právě jednou: zpráva do chatu zakázky,
 * e-mail všem aktivním členům klienta a položky Procesu, které si Kryštof
 * zaškrtl. Selhání jednoho kroku nezruší ostatní; když neodejde ani chat,
 * ani e-mail, shrnutí se vrátí do konceptu i s důvodem.
 */

export type Deps = {
  send?: (mail: VizeonMail) => Promise<SendResult>
  /**
   * Bez e-mailů členům prostoru: klient shrnutí dostane e-mailem s PDF přímo
   * z karty schůzky (R-167), prostor dostane jen zprávu v chatu a Proces.
   */
  skipEmail?: boolean
}

type DbRow = Record<string, unknown>
/** Dotaz s číslovanými parametry (`adminDb` má jen šablonový tvar a dávku). */
async function run(text: string, params: readonly unknown[]): Promise<DbRow[]> {
  return (await adminDb.batch([{ text, params }]))[0]
}

export function missingSummaries(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42883' || code === '42703'
}

type Row = {
  id: string
  project_id: string
  source: SummarySource
  voice_meeting_id: string | null
  consultation_id: string | null
  meeting_at: string | Date | null
  subject: string
  intro: string
  agreements: unknown
  my_steps: unknown
  client_steps: unknown
  open_questions: unknown
  internal_notes: unknown
  item_picks: unknown
  status: SummaryStatus
  send_at: string | Date | null
  sent_at: string | Date | null
  recipients: number | null
  emails_sent: number | null
  message_id: string | null
  item_ids: unknown
  send_error: string | null
  dropped: number
  created_at: string | Date
  project_name?: string | null
}

export interface ClientSummary {
  id: string
  projectId: string
  projectName: string | null
  source: SummarySource
  voiceMeetingId: string | null
  consultationId: string | null
  meetingAt: string | null
  content: SummaryContent
  status: SummaryStatus
  sendAt: string | null
  sentAt: string | null
  recipients: number | null
  emailsSent: number | null
  hasMessage: boolean
  itemCount: number
  sendError: string | null
  dropped: number
  createdAt: string
}

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

function toSummary(r: Row): ClientSummary {
  return {
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name ?? null,
    source: r.source,
    voiceMeetingId: r.voice_meeting_id,
    consultationId: r.consultation_id,
    meetingAt: iso(r.meeting_at),
    content: normalizeContent({
      subject: r.subject,
      intro: r.intro,
      agreements: r.agreements,
      mySteps: r.my_steps,
      clientSteps: r.client_steps,
      openQuestions: r.open_questions,
      internalNotes: r.internal_notes,
      itemPicks: r.item_picks,
    }),
    status: r.status,
    sendAt: iso(r.send_at),
    sentAt: iso(r.sent_at),
    recipients: r.recipients,
    emailsSent: r.emails_sent,
    hasMessage: r.message_id !== null,
    itemCount: arr(r.item_ids).length,
    sendError: r.send_error,
    dropped: Number(r.dropped),
    createdAt: iso(r.created_at) ?? '',
  }
}

const SELECT = `
  SELECT s.id::text, s.project_id::text, s.source, s.voice_meeting_id::text, s.consultation_id::text, s.meeting_at,
         s.subject, s.intro, s.agreements, s.my_steps, s.client_steps, s.open_questions, s.internal_notes, s.item_picks,
         s.status, s.send_at, s.sent_at, s.recipients, s.emails_sent, s.message_id::text, s.item_ids, s.send_error,
         s.dropped, s.created_at, p.client_name AS project_name
  FROM meeting_summaries s JOIN projects p ON p.id = s.project_id`

export async function loadSummary(id: string): Promise<ClientSummary | null> {
  try {
    const rows = (await run(`${SELECT} WHERE s.id = $1::uuid`, [id])) as Row[]
    return rows[0] ? toSummary(rows[0]) : null
  } catch (err) {
    if (missingSummaries(err)) return null
    throw err
  }
}

export async function loadSummaryForMeeting(voiceMeetingId: string): Promise<ClientSummary | null> {
  try {
    const rows = (await run(`${SELECT} WHERE s.voice_meeting_id = $1::uuid`, [voiceMeetingId])) as Row[]
    return rows[0] ? toSummary(rows[0]) : null
  } catch (err) {
    if (missingSummaries(err)) return null
    throw err
  }
}

export async function loadSummariesForProject(projectId: string): Promise<ClientSummary[]> {
  try {
    const rows = (await run(`${SELECT} WHERE s.project_id = $1::uuid ORDER BY s.created_at DESC LIMIT 20`, [projectId])) as Row[]
    return rows.map(toSummary)
  } catch (err) {
    if (missingSummaries(err)) return []
    throw err
  }
}

export type ContactProject = { id: string; name: string }

/** Zakázky kontaktu (i sloučeného), které jsou v klientském prostoru — jen do těch jde shrnutí poslat. */
export async function portalProjectsForContact(contactId: string): Promise<ContactProject[]> {
  try {
    const rows = (await adminDb`
      SELECT p.id::text AS id, p.client_name AS name
        FROM projects p JOIN portal.projects pp ON pp.id = p.id
       WHERE p.contact_id IN (
         SELECT c.id FROM contacts c
          WHERE coalesce(c.merged_into, c.id) = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}))
       ORDER BY p.created_at DESC
       LIMIT 20
    `) as { id: string; name: string }[]
    return rows.map((r) => ({ id: r.id, name: r.name }))
  } catch (err) {
    if (missingSummaries(err)) return []
    throw err
  }
}

export type NewSummary = {
  projectId: string
  source: SummarySource
  voiceMeetingId?: string | null
  consultationId?: string | null
  meetingAt: string | Date | null
  content: SummaryContent
  dropped?: number
  model?: string | null
  costUsd?: number
}

/**
 * Založí koncept. Ze schůzky a z konzultace nejvýš jeden: opakované klepnutí
 * vrátí ten první a `created: false`.
 */
export async function createSummary(input: NewSummary): Promise<{ id: string; created: boolean }> {
  const c = input.content
  const params = [
    input.projectId,
    input.source,
    input.voiceMeetingId ?? null,
    input.consultationId ?? null,
    input.meetingAt ? new Date(input.meetingAt).toISOString() : null,
    c.subject || 'Shrnutí schůzky',
    c.intro,
    JSON.stringify(c.agreements),
    JSON.stringify(c.mySteps),
    JSON.stringify(c.clientSteps),
    JSON.stringify(c.openQuestions),
    JSON.stringify(c.internalNotes),
    JSON.stringify(c.itemPicks),
    input.dropped ?? 0,
    input.model ?? null,
    Number((input.costUsd ?? 0).toFixed(6)),
  ]
  const rows = (await run(
    `INSERT INTO meeting_summaries (project_id, source, voice_meeting_id, consultation_id, meeting_at, subject, intro,
        agreements, my_steps, client_steps, open_questions, internal_notes, item_picks, dropped, model, cost_usd)
     VALUES ($1::uuid, $2, $3::uuid, $4::uuid, $5::timestamptz, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb,
             $13::jsonb, $14, $15, $16)
     ON CONFLICT DO NOTHING
     RETURNING id::text`,
    params,
  )) as { id: string }[]
  if (rows[0]) return { id: rows[0].id, created: true }
  const existing = (await run(
    `SELECT id::text FROM meeting_summaries WHERE (voice_meeting_id IS NOT NULL AND voice_meeting_id = $1::uuid)
        OR (consultation_id IS NOT NULL AND consultation_id = $2::uuid) LIMIT 1`,
    [input.voiceMeetingId ?? null, input.consultationId ?? null],
  )) as { id: string }[]
  if (!existing[0]) throw new Error('summary_conflict')
  return { id: existing[0].id, created: false }
}

/** Uloží úpravy konceptu. Odeslané ani odesílané shrnutí se nemění. */
export async function saveSummaryContent(id: string, c: SummaryContent): Promise<boolean> {
  const rows = (await run(
    `UPDATE meeting_summaries
        SET subject = $2, intro = $3, agreements = $4::jsonb, my_steps = $5::jsonb, client_steps = $6::jsonb,
            open_questions = $7::jsonb, internal_notes = $8::jsonb, item_picks = $9::jsonb, send_error = NULL, updated_at = now()
      WHERE id = $1::uuid AND status = 'draft' RETURNING id`,
    [
      id,
      c.subject || 'Shrnutí schůzky',
      c.intro,
      JSON.stringify(c.agreements),
      JSON.stringify(c.mySteps),
      JSON.stringify(c.clientSteps),
      JSON.stringify(c.openQuestions),
      JSON.stringify(c.internalNotes),
      JSON.stringify(c.itemPicks),
    ],
  )) as { id: string }[]
  return rows.length > 0
}

/** Smaže koncept (odeslané se nemažou). */
export async function deleteDraft(id: string): Promise<boolean> {
  const rows = (await run(`DELETE FROM meeting_summaries WHERE id = $1::uuid AND status = 'draft' RETURNING id`, [id])) as { id: string }[]
  return rows.length > 0
}

/** Koncept → odesílá se za 15 s. `null` = není koncept (už odesláno nebo smazáno). */
export async function scheduleSend(id: string): Promise<{ sendAt: string } | null> {
  const rows = (await run(
    `UPDATE meeting_summaries
        SET status = 'sending', send_at = now() + make_interval(secs => $2::double precision), send_error = NULL, updated_at = now()
      WHERE id = $1::uuid AND status = 'draft' RETURNING send_at`,
    [id, SUMMARY_SEND_DELAY_MS / 1000],
  )) as { send_at: string | Date }[]
  return rows[0] ? { sendAt: new Date(rows[0].send_at).toISOString() } : null
}

/** „Zpět": jen dokud odeslání nezačalo. */
export async function cancelSend(id: string): Promise<boolean> {
  const rows = (await run(
    `UPDATE meeting_summaries SET status = 'draft', send_at = NULL, updated_at = now()
      WHERE id = $1::uuid AND status = 'sending' AND send_at > now() RETURNING id`,
    [id],
  )) as { id: string }[]
  return rows.length > 0
}

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.zakaziq.cz').replace(/\/+$/, '')
}

export type DeliverOutcome = 'sent' | 'skipped' | 'failed'

/**
 * Odešle shrnutí, které je „sending" a jehož čas už nadešel. Zabrání se
 * atomicky, takže podruhé (cron, druhá instance) nic neudělá.
 */
export async function deliverSummary(id: string, deps: Deps = {}): Promise<DeliverOutcome> {
  const claimed = (await run(
    `UPDATE meeting_summaries SET status = 'sent', sent_at = now(), updated_at = now()
      WHERE id = $1::uuid AND status = 'sending' AND send_at <= now() RETURNING id`,
    [id],
  )) as { id: string }[]
  if (claimed.length === 0) return 'skipped'

  const summary = await loadSummary(id)
  if (!summary) return 'failed'
  const c = summary.content
  const revert = async (why: string) => {
    await run(
      `UPDATE meeting_summaries SET status = 'draft', sent_at = NULL, send_at = NULL, send_error = $2, updated_at = now() WHERE id = $1::uuid`,
      [id, why.slice(0, 300)],
    ).catch((err: unknown) => console.error('[shrnuti-klientovi] vrácení konceptu selhalo:', err instanceof Error ? err.name : 'unknown'))
  }
  const invalid = sendError(c)
  if (invalid) {
    await revert(invalid)
    return 'failed'
  }

  let messageId: string | null = null
  try {
    const rows = (await adminDb`
      SELECT portal_admin_post(${summary.projectId}, 'text', ${clientChatBody(c, summary.meetingAt)}, NULL, NULL, '[]'::jsonb,
                               ${ADMIN_AUTHOR_NAME})::text AS id
    `) as { id: string }[]
    messageId = rows[0]?.id ?? null
  } catch (err) {
    console.error('[shrnuti-klientovi] zpráva do chatu selhala:', err instanceof Error ? err.name : 'unknown')
  }

  let recipients = 0
  let emailsSent = 0
  if (!deps.skipEmail) try {
    const head = (await adminDb`SELECT name, client_id::text AS client_id FROM portal.projects WHERE id = ${summary.projectId}`) as {
      name: string
      client_id: string
    }[]
    if (head[0]) {
      const members = (await adminDb`
        SELECT DISTINCT lower(email) AS email FROM portal.members
         WHERE client_id = ${head[0].client_id} AND removed_at IS NULL AND email IS NOT NULL
      `) as { email: string }[]
      recipients = members.length
      const mail = summaryEmail({
        content: c,
        projectName: head[0].name,
        meetingAt: summary.meetingAt,
        link: `${appUrl()}/klient/zpravy/${summary.projectId}`,
      })
      for (const m of members) {
        const res = await (deps.send ?? sendVizeonMail)({
          to: m.email,
          ...mail,
          idempotencyKey: `shrnuti-${id}-${createHash('sha256').update(m.email).digest('hex').slice(0, 16)}`,
        }).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : 'unknown' }))
        if (res.ok) emailsSent += 1
        else console.error('[shrnuti-klientovi] e-mail klientovi neodešel:', res.error)
      }
    }
  } catch (err) {
    console.error('[shrnuti-klientovi] e-mail selhal:', err instanceof Error ? err.name : 'unknown')
  }

  if (messageId === null && (deps.skipEmail || emailsSent === 0)) {
    await revert('Neodešlo ani zprávu do chatu, ani e-mail. Zkuste to prosím znovu.')
    return 'failed'
  }

  // Položky Procesu jen tam, kde si je Kryštof zaškrtl; klient je potvrdí „Ano, chci".
  const itemIds: string[] = []
  for (const pick of c.itemPicks) {
    const body = c.mySteps[pick]
    if (!body || body.length < 3) continue
    try {
      const rows = (await adminDb`SELECT portal_admin_work_item_add(${summary.projectId}, NULL, ${body})::text AS id`) as { id: string }[]
      if (rows[0]) itemIds.push(rows[0].id)
    } catch (err) {
      console.error('[shrnuti-klientovi] položka Procesu selhala:', err instanceof Error ? err.name : 'unknown')
    }
  }

  await run(
    `UPDATE meeting_summaries SET message_id = $2::uuid, recipients = $3, emails_sent = $4, item_ids = $5::jsonb, send_error = NULL,
            updated_at = now() WHERE id = $1::uuid`,
    [id, messageId, recipients, emailsSent, JSON.stringify(itemIds)],
  )
  return 'sent'
}

/**
 * Odešle hned, bez 15 s čekání (karta schůzky má vlastní „Zpět" před odesláním,
 * R-167). Jen koncept; odeslané nebo odesílané shrnutí znovu neodejde.
 */
export async function sendSummaryNow(id: string, deps: Deps = {}): Promise<DeliverOutcome> {
  const rows = (await run(
    `UPDATE meeting_summaries SET status = 'sending', send_at = now(), send_error = NULL, updated_at = now()
      WHERE id = $1::uuid AND status = 'draft' RETURNING id`,
    [id],
  )) as { id: string }[]
  if (rows.length === 0) return 'skipped'
  return deliverSummary(id, deps)
}

/** Pro `after()`: počká na „Zpět" a pak odešle. */
export async function deliverAfterDelay(id: string, deps: Deps = {}): Promise<DeliverOutcome> {
  await new Promise((resolve) => setTimeout(resolve, SUMMARY_SEND_DELAY_MS + 500))
  return deliverSummary(id, deps)
}

/** Záchrana pro cron: shrnutí, které mělo odejít, ale `after()` nedoběhlo. */
export async function flushDueSummaries(deps: Deps = {}): Promise<number> {
  let rows: { id: string }[]
  try {
    rows = (await adminDb`
      SELECT id::text AS id FROM meeting_summaries
       WHERE status = 'sending' AND send_at <= now() - interval '20 seconds' LIMIT 20
    `) as { id: string }[]
  } catch (err) {
    if (missingSummaries(err)) return 0
    throw err
  }
  let sent = 0
  for (const r of rows) if ((await deliverSummary(r.id, deps).catch(() => 'failed')) === 'sent') sent += 1
  return sent
}

// ─── Co čeká na Kryštofa (karta na Dnes) ─────────────────────────────────────

export type SummaryTodo =
  | { kind: 'draft'; id: string; projectId: string; label: string; sending: boolean }
  | { kind: 'meeting'; id: string; label: string; at: string }
  | { kind: 'consultation'; id: string; projectId: string; label: string; at: string }

export async function loadSummaryTodos(): Promise<SummaryTodo[]> {
  try {
    const [drafts, meetings, consultations] = await adminDb.batch([
      {
        text: `SELECT s.id::text, s.project_id::text, s.status, p.client_name
                 FROM meeting_summaries s JOIN projects p ON p.id = s.project_id
                WHERE s.status <> 'sent' ORDER BY s.created_at DESC LIMIT 5`,
        params: [],
      },
      {
        text: `SELECT m.id::text, coalesce(c.display_name, m.title, 'Schůzka') AS label, m.started_at
                 FROM voice_meetings m JOIN contacts c ON c.id = m.contact_id
                WHERE m.status = 'done' AND m.started_at > now() - interval '7 days'
                  AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.voice_meeting_id = m.id)
                  -- Shrnutí poslané jen e-mailem z karty schůzky (R-167) se počítá taky.
                  AND jsonb_array_length(coalesce(m.summary->'shares', '[]'::jsonb)) = 0
                  AND EXISTS (SELECT 1 FROM voice_meeting_turns t WHERE t.meeting_id = m.id AND t.status = 'ok')
                  AND EXISTS (SELECT 1 FROM projects p JOIN portal.projects pp ON pp.id = p.id
                               WHERE p.contact_id IN (SELECT x.id FROM contacts x WHERE coalesce(x.merged_into, x.id) = coalesce(c.merged_into, c.id)))
                ORDER BY m.started_at DESC LIMIT 5`,
        params: [],
      },
      {
        text: `SELECT cs.id::text, cs.project_id::text, p.client_name AS label, cs.scheduled_at
                 FROM consultation_slots cs JOIN projects p ON p.id = cs.project_id
                 JOIN portal.projects pp ON pp.id = cs.project_id
                WHERE cs.scheduled_at < now() - interval '30 minutes' AND cs.scheduled_at > now() - interval '7 days'
                  AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.consultation_id = cs.id)
                ORDER BY cs.scheduled_at DESC LIMIT 5`,
        params: [],
      },
    ])
    return [
      ...drafts.map((r) => ({
        kind: 'draft' as const,
        id: String(r.id),
        projectId: String(r.project_id),
        label: String(r.client_name),
        sending: r.status === 'sending',
      })),
      ...meetings.map((r) => ({ kind: 'meeting' as const, id: String(r.id), label: String(r.label), at: new Date(r.started_at as string).toISOString() })),
      ...consultations.map((r) => ({
        kind: 'consultation' as const,
        id: String(r.id),
        projectId: String(r.project_id),
        label: String(r.label),
        at: new Date(r.scheduled_at as string).toISOString(),
      })),
    ].slice(0, 8)
  } catch (err) {
    if (missingSummaries(err)) return []
    throw err
  }
}

/** Retence (cron `client-retention`): 3 roky. Bez migrace 152 0. */
export async function purgeSummaries(): Promise<number> {
  try {
    const rows = (await adminDb`SELECT purge_meeting_summaries(3) AS n`) as { n: number }[]
    return Number(rows[0]?.n ?? 0)
  } catch (err) {
    if (missingSummaries(err)) return 0
    throw err
  }
}

