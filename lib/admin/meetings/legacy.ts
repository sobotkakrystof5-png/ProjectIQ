import 'server-only'
import { randomUUID } from 'node:crypto'
import { adminDb, type AdminQuery } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { linkOutreachContact } from '@/lib/admin/contact-sync'
import { loadOutreachSource } from '@/lib/admin/outreach'
import { deleteGoogleEvent } from '@/lib/admin/google/calendar'
import { normalizePhone } from '@/lib/contacts/normalize'
import { remindersNote, renderMeetingEmail } from '@/lib/admin/meeting-email'
import { buildMeetingIcs } from '@/lib/admin/meeting-ics'
import { attendanceUrl } from '@/lib/admin/attendance'
import { icsSequence, planReminders } from '@/lib/admin/meeting-reminders'
import { sendVizeonMail } from '@/lib/admin/vizeon-mail'
import { isoToPragueDateAndTime } from '@/lib/prague-time'
import { DEFAULT_LEAD_ORIGIN } from '@/lib/lead-origins'
import { guestsAvailable } from './schema'

/**
 * Zbytek starých cest schůzek (před SC01, R-177). Meet tady už nevzniká, ten
 * zakládá jen služba (`service.ts`). Zůstává:
 *
 * - **„Schůzka domluvena"** (`recordArrangedMeeting`) u firmy od AI asistenta:
 *   termín domluvený jinde se zapíše do kalendáře a Hovorů, bez Googlu
 *   a bez e-mailu; „Zpět" je `undoOutreachMeeting`.
 * - **Pozvánka na úrovni události** (`sendDueInvite`, `sendOverdueInvites`,
 *   `retryInvite`) pro schůzky založené před migrací 162, které ještě nemají
 *   hosty. Nová schůzka posílá pozvánku každému hostovi (`guests.ts`).
 * - `applyMeetingSettings` (telefon a připomínky z okna kalendáře).
 */

type Deps = {
  deleteMeet?: typeof deleteGoogleEvent
}

export const INVITE_DELAY_MS = 15_000
const MIN_MINUTES = 15
const MAX_MINUTES = 180

const OVERLAP_ERROR = 'V tu dobu už máte v kalendáři něco jiného.'

type OutreachSource = NonNullable<Awaited<ReturnType<typeof loadOutreachSource>>>

/**
 * Zápis schůzky do adminu jednou transakcí: kontakt v Hovorech (stávající,
 * nebo nový), událost v kalendáři a firma od asistenta převzatá. Společné
 * pro „Domluvit schůzku" (s Meetem a e-mailem) i „Schůzka domluvena" (jen
 * termín). Vrací id kontaktu v Hovorech; překryv termínů vyhodí `23P01`.
 */
async function writeMeeting(
  source: OutreachSource,
  m: {
    outreachId: string
    eventId: string
    start: Date
    end: Date
    title: string
    description: string
    nextAction: string
  },
): Promise<string> {
  const existingLead = source.client_lead_id
  const leadId = existingLead ?? randomUUID()
  const { date, time } = isoToPragueDateAndTime(m.start.toISOString())

  const queries: AdminQuery[] = []
  if (existingLead) {
    // Kontakt smí mít jen jednu spárovanou událost (migrace 051) — starou odpojit.
    queries.push({ text: `UPDATE calendar_events SET lead_id = NULL WHERE lead_id = $1`, params: [leadId] })
  } else {
    const contactId =
      source.contact_id ??
      (await ensureContact({
        name: source.contact_name ?? source.company_name,
        company: source.company_name,
        email: source.email,
        phone: source.phone,
        source: 'growth-os',
        seenAt: m.start.toISOString(),
      }))
    if (contactId) await linkOutreachContact(m.outreachId, contactId)
    queries.push({
      text: `INSERT INTO client_leads (id, company_name, contact_name, phone, email, lead_status, next_action,
                                       next_action_type, next_action_date, next_action_time, notes, contact_id)
             VALUES ($1, $2, $3, $4, $5, 'new', $6, 'meeting', $7::date, $8::time, $9, $10)`,
      params: [
        leadId,
        source.company_name,
        source.contact_name,
        source.phone,
        source.email,
        m.nextAction,
        date,
        time,
        source.demo_url ? `Z Growth OS. Ukázka: ${source.demo_url}` : 'Z Growth OS.',
        contactId,
      ],
    })
  }
  queries.push(
    {
      text: `INSERT INTO calendar_events (id, title, description, starts_at, ends_at, event_type, lead_origin, lead_id,
                                          outreach_lead_id)
             VALUES ($1, $2, $3, $4, $5, 'manual', $6, $7, $8)`,
      params: [m.eventId, m.title, m.description, m.start.toISOString(), m.end.toISOString(), DEFAULT_LEAD_ORIGIN, leadId, m.outreachId],
    },
    {
      text: `UPDATE client_leads
                SET calendar_event_id = $2, next_action = $3, next_action_type = 'meeting',
                    next_action_date = $4::date, next_action_time = $5::time
              WHERE id = $1`,
      params: [leadId, m.eventId, m.nextAction, date, time],
    },
    {
      text: `UPDATE outreach_leads
                SET handled_at = now(), handled_reason = 'prevzato',
                    client_lead_id = coalesce(client_lead_id, $2::uuid), updated_at = now()
              WHERE id = $1`,
      params: [m.outreachId, leadId],
    },
  )

  await adminDb.batch(queries)
  return leadId
}

export type ArrangedInput = {
  outreachId: string
  startsAt: string
  minutes: number
  /** Kde a o čem, volitelně. Jde do popisu události i do Hovorů. */
  note: string
}

export type ArrangedResult = { ok: true; eventId: string; leadId: string } | { ok: false; error: string }

/**
 * „Schůzka domluvena": s klientem je termín už domluvený (telefonem, osobně),
 * takže se jen zapíše — událost v kalendáři a kontakt v Hovorech. Žádný
 * Google ani e-mail. „Zpět" je stejné jako u schůzky s Meetem (`undoOutreachMeeting`).
 */
export async function recordArrangedMeeting(input: ArrangedInput): Promise<ArrangedResult> {
  const start = new Date(input.startsAt)
  if (Number.isNaN(start.getTime())) return { ok: false, error: 'Neplatný čas schůzky.' }
  if (start.getTime() < Date.now() - 5 * 60_000) return { ok: false, error: 'Schůzka nemůže být v minulosti.' }
  const minutes = Math.round(input.minutes)
  if (minutes < MIN_MINUTES || minutes > MAX_MINUTES) return { ok: false, error: 'Délka schůzky musí být 15 až 180 minut.' }
  const end = new Date(start.getTime() + minutes * 60_000)

  const source = await loadOutreachSource(input.outreachId)
  if (!source) return { ok: false, error: 'Firma nenalezena.' }

  const note = input.note.trim().slice(0, 300)
  const description = [
    note || null,
    source.contact_name ? `Kontakt: ${source.contact_name}` : null,
    source.phone ? `Telefon: ${source.phone}` : null,
    source.demo_url ? `Ukázka: ${source.demo_url}` : null,
    'Domluveno s klientem, firma od AI asistenta (Growth OS).',
  ]
    .filter(Boolean)
    .join('\n')

  const eventId = randomUUID()
  try {
    const leadId = await writeMeeting(source, {
      outreachId: input.outreachId,
      eventId,
      start,
      end,
      title: `Schůzka: ${source.company_name}`.slice(0, 120),
      description,
      nextAction: note ? `Schůzka — ${note}`.slice(0, 200) : 'Schůzka',
    })
    return { ok: true, eventId, leadId }
  } catch (err) {
    if ((err as { code?: string })?.code === '23P01') return { ok: false, error: OVERLAP_ERROR }
    throw err
  }
}

export type SendInviteResult = 'sent' | 'failed' | 'skipped'

/**
 * Pošle e-mail, který už dočkal odkladu. Opakované volání nic nezdvojí:
 * řádek si zamkne UPDATE `pending` → `sending` a Resend dostane stejný
 * `Idempotency-Key`.
 */
export async function sendDueInvite(
  eventId: string,
  send: typeof sendVizeonMail = sendVizeonMail,
  /** Ruční „Poslat znovu": jiný klíč, jinak by Resend do 24 h e-mail podruhé neposlal. */
  keySuffix?: string,
): Promise<SendInviteResult> {
  const rows = await adminDb<{
    invite_to: string
    invite_subject: string
    invite_body: string
    invite_demo_url: string | null
    meet_url: string
    starts_at: string | Date
    ends_at: string | Date
    reminders_on: string | null
    meeting_phone: string | null
    attendance_token: string | null
  }>`
    UPDATE calendar_events SET invite_status = 'sending'
     WHERE id = ${eventId} AND invite_status = 'pending' AND invite_send_after <= now()
    RETURNING invite_to, invite_subject, invite_body, invite_demo_url, meet_url, starts_at, ends_at,
              -- Přes to_jsonb, ať pozvánka odejde i bez migrace 128.
              to_jsonb(calendar_events) ->> 'reminders_on' AS reminders_on,
              to_jsonb(calendar_events) ->> 'meeting_phone' AS meeting_phone,
              -- Odkaz na potvrzení účasti (Z7, migrace 157).
              to_jsonb(calendar_events) ->> 'attendance_token' AS attendance_token
  `
  const row = rows[0]
  if (!row) return 'skipped'

  const startsAt = new Date(row.starts_at).toISOString()
  const minutes = Math.round((new Date(row.ends_at).getTime() - new Date(row.starts_at).getTime()) / 60_000)
  let result: Awaited<ReturnType<typeof sendVizeonMail>>
  try {
    const remindersOn = row.reminders_on === 'true'
    const { text, html } = renderMeetingEmail({
      intro: row.invite_body,
      startsAt,
      minutes,
      meetUrl: row.meet_url,
      demoUrl: row.invite_demo_url,
      note: remindersOn ? remindersNote(Boolean(row.meeting_phone)) : null,
      attendanceUrl: row.attendance_token ? attendanceUrl(row.attendance_token) : null,
    })
    // Soubor do kalendáře (R-137): klient si schůzku uloží i s vlastní připomínkou.
    const ics = buildMeetingIcs({
      eventId,
      startsAt,
      endsAt: new Date(row.ends_at).toISOString(),
      title: 'Schůzka s Kryštofem Sobotkou (VIZEON)',
      meetUrl: row.meet_url,
      description: `Připojit se: ${row.meet_url}`,
      sequence: icsSequence(),
    })
    result = await send({
      to: row.invite_to,
      subject: row.invite_subject,
      text,
      html,
      idempotencyKey: keySuffix ? `meeting-invite:${eventId}:${keySuffix}` : `meeting-invite:${eventId}`,
      attachments: [
        { filename: 'schuzka.ics', contentType: 'text/calendar; charset=utf-8; method=PUBLISH', content: Buffer.from(ics, 'utf8') },
      ],
    })
  } catch (err) {
    result = { ok: false, error: (err as Error).message }
  }

  if (result.ok) {
    await adminDb`
      UPDATE calendar_events
         SET invite_status = 'sent', invite_sent_at = now(), invite_provider_id = ${result.id}, invite_error = NULL
       WHERE id = ${eventId}
    `
    return 'sent'
  }
  await adminDb`
    UPDATE calendar_events SET invite_status = 'failed', invite_error = ${result.error.slice(0, 300)}
     WHERE id = ${eventId}
  `
  console.error('[meeting] E-mail neodešel:', result.error)
  return 'failed'
}

/** Pojistka pro denní cron: e-maily, které po odkladu neodešly (spadlá funkce). */
export async function sendOverdueInvites(): Promise<number> {
  let ids: { id: string }[]
  try {
    ids = await adminDb<{ id: string }>`
      SELECT id::text FROM calendar_events
       WHERE invite_status = 'pending' AND invite_send_after < now() - interval '2 minutes'
         AND starts_at > now()
       LIMIT 20
    `
  } catch (err) {
    if ((err as { code?: string })?.code === '42703') return 0
    throw err
  }
  let sent = 0
  for (const { id } of ids) if ((await sendDueInvite(id)) === 'sent') sent++
  return sent
}

/**
 * „Poslat znovu" u pozvánky, která neodešla, nebo podle webhooku Resendu
 * nedorazila (R-146) — na adresu, která je u schůzky teď (oprava v Kontaktech
 * se do budoucích schůzek propisuje, R-141). Doručenou pozvánku znovu neposílá.
 */
export async function retryInvite(
  eventId: string,
  send: typeof sendVizeonMail = sendVizeonMail,
): Promise<SendInviteResult> {
  try {
    await adminDb`
      UPDATE calendar_events e
         SET invite_status = 'pending', invite_send_after = now(), invite_error = NULL
       WHERE e.id = ${eventId}
         AND (e.invite_status = 'failed'
              OR (e.invite_status = 'sent' AND EXISTS (
                    SELECT 1 FROM email_deliveries d
                     WHERE d.provider_id = e.invite_provider_id
                       AND d.status IN ('bounced', 'failed', 'suppressed'))))
    `
  } catch (err) {
    // Bez migrace 135 jde znovu poslat jen pozvánka, která neodešla.
    if ((err as { code?: string })?.code !== '42P01') throw err
    await adminDb`
      UPDATE calendar_events SET invite_status = 'pending', invite_send_after = now(), invite_error = NULL
       WHERE id = ${eventId} AND invite_status = 'failed'
    `
  }
  return sendDueInvite(eventId, send, `znovu-${Date.now()}`)
}

export type CancelResult = { ok: true } | { ok: false; error: string }

/**
 * „Zpět" do odeslání e-mailu u schůzky od AI asistenta: e-mail se zastaví,
 * událost zmizí z kalendáře adminu i z Googlu. Kontakt v Hovorech zůstává
 * (firma je převzatá). Dřív `cancelMeeting`; to jméno má od SC01 zrušení
 * schůzky ve službě (`service.ts`).
 */
export async function undoOutreachMeeting(eventId: string, deps: Deps = {}): Promise<CancelResult> {
  const deleteMeet = deps.deleteMeet ?? deleteGoogleEvent
  const rows = await adminDb<{ google_event_id: string | null; invite_status: string | null }>`
    SELECT google_event_id, invite_status FROM calendar_events WHERE id = ${eventId}
  `
  const row = rows[0]
  if (!row) return { ok: true }
  if (row.invite_status === 'sent' || row.invite_status === 'sending') {
    return { ok: false, error: 'E-mail klientovi už odešel. Schůzku zrušte v kalendáři a dejte mu vědět.' }
  }

  // Jedním příkazem: událost pryč a u kontaktu místo zrušeného termínu
  // „Domluvit schůzku" bez data (jinak by v kalendáři visel plánovaný hovor).
  const deleted = await adminDb<{ id: string }>`
    WITH del AS (
      DELETE FROM calendar_events
       WHERE id = ${eventId} AND (invite_status IS NULL OR invite_status IN ('pending', 'cancelled', 'failed'))
      RETURNING id, lead_id
    ), lead AS (
      UPDATE client_leads
         SET next_action = 'Domluvit schůzku', next_action_type = 'call',
             next_action_date = NULL, next_action_time = NULL
        FROM del WHERE client_leads.id = del.lead_id
      RETURNING client_leads.id
    )
    SELECT id::text FROM del
  `
  if (!deleted[0]) return { ok: false, error: 'E-mail klientovi už odešel. Schůzku zrušte v kalendáři a dejte mu vědět.' }

  if (row.google_event_id) {
    await deleteMeet(row.google_event_id).catch((e) =>
      console.error('[meeting] Smazání v Googlu selhalo:', (e as Error).message),
    )
  }
  return { ok: true }
}

// ─── Schůzka přímo z kalendáře (R-137) ────────────────────────────────────────
// Přepínač „Schůzka přes Google Meet" v okně události. Pořadí je stejné jako
// u schůzky z AI asistenta: Google → admin v jedné transakci → pozvánka po
// odkladu na „Zpět" → připomínky ve frontě `meeting_reminders`.

function isMissingSchema(err: unknown): boolean {
  const code = (err as { code?: string })?.code
  return code === '42P01' || code === '42703'
}

/**
 * Telefon pro SMS a zapnutí připomínek u události. Bez migrace 128 nedělá
 * nic, ať schůzka z AI asistenta funguje i bez ní.
 */
export async function applyMeetingSettings(
  eventId: string,
  settings: { phone: string | null; remindersOn: boolean; email?: string | null },
): Promise<void> {
  try {
    await adminDb`
      UPDATE calendar_events
         SET meeting_phone = ${settings.phone},
             reminders_on = ${settings.remindersOn},
             invite_to = COALESCE(${settings.email ?? null}::text, invite_to)
       WHERE id = ${eventId}
    `
  } catch (err) {
    if (!isMissingSchema(err)) throw err
    return
  }
  // Schůzka s hosty (SC01, migrace 162): okno kalendáře zatím upravuje jen
  // hlavního hosta — připomínky a SMS jdou podle hostů, ne podle události.
  if (await guestsAvailable()) {
    await adminDb`
      UPDATE meeting_guests
         SET phone = ${settings.phone},
             email = COALESCE(${settings.email ?? null}::text, email)
       WHERE id = (SELECT id FROM meeting_guests WHERE event_id = ${eventId} AND removed_at IS NULL
                    ORDER BY created_at, id LIMIT 1)
    `
  }
}

export type MeetingSetupResult = { ok: true; eventId: string; meetUrl: string } | { ok: false; error: string }
