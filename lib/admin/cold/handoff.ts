import 'server-only'
import { adminDb, q } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { absorbIntoContact, isMissingSchema } from '@/lib/admin/contact-sync'
import { normalizeEmail } from '@/lib/contacts/normalize'
import {
  coldCallsNote,
  isColdOutcome,
  isColdStatus,
  type ColdMeetingOutcome,
  type ColdOutcome,
  type ColdStatus,
} from '@/lib/admin/cold/model'

/**
 * Cold calling a zbytek adminu (R-179, plán oddíl 4, CC03): Warm a Schůzka
 * se propíšou do Kontaktů a Hovorů, schůzka domluvená později v Hovorech
 * se přičte firmě, přesun a zrušení schůzky se u firmy zapíšou a převod
 * na zakázku z firmy udělá klienta.
 *
 * Háčky volá služba schůzek a převod v Hovorech. Dokud na databázi chybí
 * migrace 165, nedělají nic; jiná chyba se zapíše do logu a schůzku ani
 * zakázku nezastaví (ty už jsou uložené).
 */

export type ColdHandoffLead = {
  id: string
  company: string
  contactName: string | null
  phone: string | null
  email: string | null
  note: string | null
  status: ColdStatus
  clientLeadId: string | null
  contactId: string | null
  calls: { calledAt: string; outcome: ColdOutcome; note: string | null }[]
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString())
const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v))

/** Firma s hovory pro předání do Hovorů. `null` = není (nebo chybí migrace 165). */
export async function loadColdHandoff(leadId: string): Promise<ColdHandoffLead | null> {
  let rows
  try {
    ;[rows] = await adminDb.batch([
      q`SELECT l.id::text AS id, l.company, l.contact_name, l.phone, l.email, l.note, l.status,
               l.client_lead_id::text AS client_lead_id, l.contact_id::text AS contact_id,
               (SELECT coalesce(json_agg(json_build_object('called_at', c.called_at, 'outcome', c.outcome, 'note', c.note)
                                         ORDER BY c.called_at), '[]'::json)
                  FROM cold_calls c WHERE c.lead_id = l.id) AS calls
          FROM cold_leads l
         WHERE l.id = ${leadId}`,
    ])
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
  const r = rows[0]
  if (!r || !isColdStatus(r.status)) return null
  const calls = ((r.calls as { called_at: string; outcome: string; note: string | null }[] | null) ?? []).flatMap((c) =>
    isColdOutcome(c.outcome) ? [{ calledAt: iso(c.called_at), outcome: c.outcome, note: c.note }] : [],
  )
  return {
    id: String(r.id),
    company: String(r.company),
    contactName: str(r.contact_name),
    phone: str(r.phone),
    email: str(r.email),
    note: str(r.note),
    status: r.status,
    clientLeadId: str(r.client_lead_id),
    contactId: str(r.contact_id),
    calls,
  }
}

/** Kontakt firmy v Kontaktech (R-141); existující se jen doplní. */
export function ensureColdContact(lead: ColdHandoffLead): Promise<string | null> {
  return ensureContact({
    name: lead.contactName ?? lead.company,
    company: lead.company,
    phone: lead.phone,
    email: lead.email,
    source: 'cold',
  })
}

/** Údaje firmy, které se propisují do kontaktu a Hovorů (R-192). */
export type ColdDetails = { company: string; contactName: string | null; phone: string | null; email: string | null }

/**
 * Oprava údajů firmy v cold callingu se propíše do kontaktu a Hovorů (R-192).
 * E-mail a telefon jdou přes kontakt podle pravidla R-141 (nová hodnota nahradí
 * prázdné místo nebo starou hodnotu, ručně jinou nechá být); jméno a název firmy
 * do řádku v Hovorech stejně. Chyba propisu nezastaví uložení firmy, jen se zapíše do logu.
 */
export async function pushColdLeadDetails(
  link: { contactId: string | null; clientLeadId: string | null },
  now: ColdDetails,
  before: ColdDetails,
): Promise<void> {
  try {
    if (link.contactId) {
      await absorbIntoContact(link.contactId, { email: now.email, phone: now.phone }, { email: before.email, phone: before.phone }, 'cold')
    }
    if (!link.clientLeadId) return
    const id = link.clientLeadId
    const replace = (col: string) =>
      `$2::text IS NOT NULL AND (nullif(btrim(${col}), '') IS NULL OR btrim(${col}) = $3::text) AND ${col} IS DISTINCT FROM $2::text`
    await adminDb.batch([
      { text: `UPDATE client_leads SET contact_name = $2 WHERE id = $1::uuid AND ${replace('contact_name')}`, params: [id, now.contactName, before.contactName] },
      { text: `UPDATE client_leads SET company_name = $2 WHERE id = $1::uuid AND ${replace('company_name')}`, params: [id, now.company, before.company] },
      // Bez kontaktu (starší data) jde e-mail a telefon do Hovorů přímo.
      ...(link.contactId
        ? []
        : [
            { text: `UPDATE client_leads SET email = $2 WHERE id = $1::uuid AND ${replace('email')}`, params: [id, now.email, before.email] },
            { text: `UPDATE client_leads SET phone = $2 WHERE id = $1::uuid AND ${replace('phone')}`, params: [id, now.phone, before.phone] },
          ]),
    ])
  } catch (err) {
    if (isMissingSchema(err)) return
    console.error('[cold calling] propis údajů firmy selhal:', (err as Error).message?.slice(0, 160))
  }
}

/**
 * E-mail napsaný ve formuláři schůzky (R-192): uloží se k firmě a propíše do
 * kontaktu i Hovorů, ať pozvánka a firma mají stejnou adresu. Vrací uložený e-mail.
 */
export async function setColdLeadEmail(lead: ColdHandoffLead, email: string): Promise<string | null> {
  const clean = normalizeEmail(email)
  if (!clean || clean === normalizeEmail(lead.email)) return normalizeEmail(lead.email)
  const [rows] = await adminDb.batch([
    q`UPDATE cold_leads SET email = ${clean}, updated_at = now() WHERE id = ${lead.id} AND status <> 'do_not_call' RETURNING id`,
  ])
  if (rows.length === 0) return normalizeEmail(lead.email)
  await pushColdLeadDetails(lead, { ...lead, email: clean }, lead)
  return clean
}

/** Poznámka pro Hovory: všechny hovory firmy včetně toho právě zapsaného. */
export function handoffNote(lead: ColdHandoffLead, current: { outcome: ColdOutcome; note: string | null; at: Date }): string {
  return coldCallsNote([...lead.calls, { calledAt: current.at.toISOString(), outcome: current.outcome, note: current.note }], lead.note)
}

/** Háček služby schůzek: chybějící migrace nevadí, jiná chyba do logu. */
async function hook(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (err) {
    if (isMissingSchema(err)) return
    console.error(`[cold calling] ${name} selhalo:`, (err as Error).message?.slice(0, 160))
  }
}

/**
 * Nová schůzka v Hovorech u kontaktu z cold callingu (plán oddíl 4): firma,
 * která ještě schůzku nemá, ji dostane. Do čísel jde jen první schůzka firmy.
 * Warm firma tím přejde na Schůzka. Bez `leadId` se kontakt najde podle události.
 */
export function noteColdMeeting(leadId: string | null, eventId: string, startsAt: string): Promise<void> {
  return hook('zápis schůzky', () =>
    adminDb.batch([
      q`UPDATE cold_leads c
           SET meeting_booked_at = now(), meeting_at = ${startsAt}::timestamptz, meeting_event_id = ${eventId}::uuid,
               meeting_outcome = NULL, meeting_outcome_at = NULL,
               status = CASE WHEN c.status = 'warm' THEN 'meeting' ELSE c.status END,
               updated_at = now()
         WHERE c.meeting_booked_at IS NULL
           AND c.client_lead_id = coalesce(
                 ${leadId}::uuid,
                 (SELECT lead_id FROM calendar_events WHERE id = ${eventId}::uuid),
                 (SELECT id FROM client_leads WHERE calendar_event_id = ${eventId}::uuid LIMIT 1))`,
    ]),
  )
}

/**
 * „Zpět" po založení schůzky: hovor Schůzka z volacího režimu se vrátí celý
 * (firma podle `lead_before`); schůzka přičtená z Hovorů se od firmy odepíše.
 */
export function forgetColdMeeting(eventId: string): Promise<void> {
  return hook('vrácení schůzky', () =>
    adminDb.batch([
      {
        text: `WITH c AS (
                 DELETE FROM cold_calls c
                  WHERE c.calendar_event_id = $1::uuid AND c.lead_before IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM cold_calls n WHERE n.lead_id = c.lead_id AND n.called_at > c.called_at)
                 RETURNING c.lead_id, c.lead_before AS b
               )${HOVORY_UNDO_CTES}
               UPDATE cold_leads l SET ${RESTORE_FROM_BEFORE}
                 FROM c
                WHERE l.id = c.lead_id`,
        params: [eventId],
      },
      q`UPDATE cold_leads
           SET meeting_booked_at = NULL, meeting_at = NULL, meeting_event_id = NULL,
               meeting_outcome = NULL, meeting_outcome_at = NULL,
               status = CASE WHEN status = 'meeting' THEN 'warm' ELSE status END, updated_at = now()
         WHERE meeting_event_id = ${eventId}::uuid
           AND NOT EXISTS (SELECT 1 FROM cold_calls WHERE calendar_event_id = ${eventId}::uuid)`,
    ]),
  )
}

/** Přesun schůzky: firma drží nový čas (čísla se nemění). */
export function noteColdMeetingMoved(eventId: string): Promise<void> {
  return hook('přesun schůzky', () =>
    adminDb.batch([
      q`UPDATE cold_leads c SET meeting_at = e.starts_at, updated_at = now()
          FROM calendar_events e
         WHERE e.id = ${eventId}::uuid AND c.meeting_event_id = e.id`,
    ]),
  )
}

/** Zrušení schůzky: výsledek Zrušena, čísla domluvených schůzek zůstanou. */
export function noteColdMeetingCancelled(eventId: string): Promise<void> {
  return hook('zrušení schůzky', () =>
    adminDb.batch([
      q`UPDATE cold_leads SET meeting_outcome = 'cancelled', meeting_outcome_at = now(), updated_at = now()
         WHERE meeting_event_id = ${eventId}::uuid AND meeting_outcome IS NULL`,
    ]),
  )
}

/** „Zpět" po zrušení schůzky. */
export function noteColdMeetingRestored(eventId: string): Promise<void> {
  return hook('obnovení schůzky', () =>
    adminDb.batch([
      q`UPDATE cold_leads SET meeting_outcome = NULL, meeting_outcome_at = NULL, updated_at = now()
         WHERE meeting_event_id = ${eventId}::uuid AND meeting_outcome = 'cancelled'`,
    ]),
  )
}

/**
 * Převod kontaktu z Hovorů na zakázku (`convertLeadToProject`): firma z cold
 * callingu je Klient. `projects` vazbu na kontakt v Hovorech nedrží, proto
 * se firma hledá podle `client_lead_id`.
 */
export function noteColdWon(clientLeadId: string, projectId: string): Promise<void> {
  return hook('zápis klienta', () =>
    adminDb.batch([
      q`UPDATE cold_leads
           SET won_project_id = ${projectId}::uuid, status = 'won', next_call_at = NULL, updated_at = now()
         WHERE client_lead_id = ${clientLeadId}::uuid AND won_project_id IS NULL`,
    ]),
  )
}

/**
 * Obnovení firmy ze snímku `lead_before` hovoru (Zpět u hovoru i u schůzky).
 * Starší hovory (CC02) snímek schůzky a vazeb nemají: pak se nemění.
 */
export const RESTORE_FROM_BEFORE = `
  status = c.b->>'status',
  attempts = (c.b->>'attempts')::int,
  last_call_at = (c.b->>'last_call_at')::timestamptz,
  last_outcome = c.b->>'last_outcome',
  next_call_at = (c.b->>'next_call_at')::timestamptz,
  owner_caller_id = (c.b->>'owner_caller_id')::uuid,
  client_lead_id = CASE WHEN c.b ? 'client_lead_id'
                        THEN (SELECT id FROM client_leads WHERE id = (c.b->>'client_lead_id')::uuid) ELSE l.client_lead_id END,
  contact_id = CASE WHEN c.b ? 'contact_id' THEN (SELECT id FROM contacts WHERE id = (c.b->>'contact_id')::uuid) ELSE l.contact_id END,
  meeting_booked_at = CASE WHEN c.b ? 'meeting_booked_at' THEN (c.b->>'meeting_booked_at')::timestamptz ELSE l.meeting_booked_at END,
  meeting_at = CASE WHEN c.b ? 'meeting_at' THEN (c.b->>'meeting_at')::timestamptz ELSE l.meeting_at END,
  meeting_event_id = CASE WHEN c.b ? 'meeting_event_id' THEN (c.b->>'meeting_event_id')::uuid ELSE l.meeting_event_id END,
  meeting_outcome = CASE WHEN c.b ? 'meeting_outcome' THEN c.b->>'meeting_outcome' ELSE l.meeting_outcome END,
  meeting_outcome_at = CASE WHEN c.b ? 'meeting_outcome_at' THEN (c.b->>'meeting_outcome_at')::timestamptz ELSE l.meeting_outcome_at END,
  updated_at = now()`

/**
 * Zpět u hovoru Warm nebo Schůzka (R-192): řádek v Hovorech, do kterého hovor
 * zapsal termín, poznámku nebo stav, se vrátí podle snímku `hovory_before`
 * a poznámka z hovoru zmizí. Navazuje na CTE `c(lead_id, b)` se smazaným hovorem.
 */
export const HOVORY_UNDO_CTES = `
  , hv AS (
      UPDATE client_leads cl SET
        lead_status = coalesce(c.b->'hovory_before'->>'lead_status', cl.lead_status),
        next_action = CASE WHEN c.b->'hovory_before' ? 'next_action' THEN c.b->'hovory_before'->>'next_action' ELSE cl.next_action END,
        next_action_type = CASE WHEN c.b->'hovory_before' ? 'next_action_type' THEN c.b->'hovory_before'->>'next_action_type' ELSE cl.next_action_type END,
        next_action_date = CASE WHEN c.b->'hovory_before' ? 'next_action_date' THEN (c.b->'hovory_before'->>'next_action_date')::date ELSE cl.next_action_date END,
        next_action_time = CASE WHEN c.b->'hovory_before' ? 'next_action_time' THEN (c.b->'hovory_before'->>'next_action_time')::time ELSE cl.next_action_time END,
        updated_at = now()
        FROM c
       WHERE jsonb_typeof(c.b->'hovory_before') = 'object' AND cl.id = (c.b->'hovory_before'->>'id')::uuid
      RETURNING cl.id
  ), hn AS (
      DELETE FROM lead_notes
       WHERE id IN (SELECT (c.b->>'hovory_note_id')::uuid FROM c WHERE c.b->>'hovory_note_id' IS NOT NULL)
      RETURNING id
  )`

// ─── Proběhla? ───────────────────────────────────────────────────────────────

export type ColdMeetingToConfirm = {
  leadId: string
  company: string
  contactName: string | null
  meetingAt: string
  eventId: string | null
  /** Ke schůzce je nahrávka z Voice: nejspíš proběhla. */
  recorded: boolean
}

/**
 * Firmy, jejichž schůzka už začala a nikdo nezapsal, jak dopadla.
 * Nahrávka Voice u schůzky (`voice_meetings.calendar_event_id`) napoví Proběhla.
 */
export function coldMeetingsToConfirmQuery(now: Date) {
  return q`SELECT l.id::text AS id, l.company, l.contact_name, l.meeting_at, l.meeting_event_id::text AS event_id,
                  EXISTS (SELECT 1 FROM voice_meetings v WHERE v.calendar_event_id = l.meeting_event_id) AS recorded
             FROM cold_leads l
            WHERE l.meeting_at IS NOT NULL AND l.meeting_at <= ${now.toISOString()}
              AND l.meeting_outcome IS NULL
            ORDER BY l.meeting_at
            LIMIT 20`
}

export function mapColdMeetingsToConfirm(rows: Record<string, unknown>[]): ColdMeetingToConfirm[] {
  return rows.map((r) => ({
    leadId: String(r.id),
    company: String(r.company),
    contactName: str(r.contact_name),
    meetingAt: iso(r.meeting_at),
    eventId: str(r.event_id),
    recorded: r.recorded === true,
  }))
}

export type ColdMeetingOutcomeResult = { ok: true; previous: { outcome: ColdMeetingOutcome | null; at: string | null } } | { ok: false; error: string }

/** Zápis „Proběhla · Nepřišel · Zrušena" u firmy se schůzkou. */
export async function setColdMeetingOutcome(leadId: string, outcome: ColdMeetingOutcome): Promise<ColdMeetingOutcomeResult> {
  const [rows] = await adminDb.batch([
    q`WITH prev AS (SELECT id, meeting_outcome, meeting_outcome_at FROM cold_leads WHERE id = ${leadId} AND meeting_at IS NOT NULL)
      UPDATE cold_leads l SET meeting_outcome = ${outcome}, meeting_outcome_at = now(), updated_at = now()
        FROM prev WHERE l.id = prev.id
      RETURNING prev.meeting_outcome AS prev_outcome, prev.meeting_outcome_at AS prev_at`,
  ])
  const r = rows[0]
  if (!r) return { ok: false, error: 'Tahle firma schůzku nemá.' }
  const prev = str(r.prev_outcome)
  return {
    ok: true,
    previous: {
      outcome: prev === 'held' || prev === 'no_show' || prev === 'cancelled' ? prev : null,
      at: r.prev_at ? iso(r.prev_at) : null,
    },
  }
}

/** „Zpět" u Proběhla?: vrátí předchozí výsledek. */
export async function restoreColdMeetingOutcome(
  leadId: string,
  previous: { outcome: ColdMeetingOutcome | null; at: string | null },
): Promise<boolean> {
  const [rows] = await adminDb.batch([
    q`UPDATE cold_leads SET meeting_outcome = ${previous.outcome}, meeting_outcome_at = ${previous.at}::timestamptz, updated_at = now()
       WHERE id = ${leadId} AND meeting_at IS NOT NULL RETURNING id`,
  ])
  return rows.length > 0
}

// ─── Odkaz „Historie z cold callingu" ────────────────────────────────────────

/** Firma z cold callingu ke kontaktu v Kontaktech nebo v Hovorech; `null` = žádná nebo chybí migrace. */
export async function coldLeadIdFor(ref: { contactId?: string; clientLeadId?: string }): Promise<string | null> {
  try {
    const rows = ref.clientLeadId
      ? await adminDb<{ id: string }>`SELECT id::text AS id FROM cold_leads WHERE client_lead_id = ${ref.clientLeadId} ORDER BY created_at LIMIT 1`
      : ref.contactId
        ? await adminDb<{ id: string }>`SELECT id::text AS id FROM cold_leads WHERE contact_id = ${ref.contactId} ORDER BY created_at LIMIT 1`
        : []
    return rows[0]?.id ?? null
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}
