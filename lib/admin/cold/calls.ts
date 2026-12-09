import 'server-only'
import { randomUUID } from 'crypto'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { normalizeEmail, normalizeIco, normalizePhone, trimOrNull } from '@/lib/contacts/normalize'
import { COLD_LIMITS, industryKey, normalizeWebsite } from '@/lib/admin/cold/columns'
import { loadIndustryAliasMap } from '@/lib/admin/cold/industry-aliases'
import { ensureColdContact, handoffNote, loadColdHandoff, RESTORE_FROM_BEFORE } from '@/lib/admin/cold/handoff'
import { isoToPragueDateAndTime } from '@/lib/prague-time'
import {
  coldTransition,
  isColdOutcome,
  isColdStatus,
  suggestGiveUp,
  type ColdOutcome,
  type ColdStatus,
} from '@/lib/admin/cold/model'

/**
 * Zápis hovoru a úpravy firmy v cold callingu (R-179, plán oddíl 4 a 7, CC02).
 *
 * Každý pokus je řádek `cold_calls` (D-C5); stav firmy je jen snímek pro frontu.
 * Hovor nese `lead_before`, takže Zpět vrátí firmu přesně do stavu před hovorem.
 * Warm založí kontakt a řádek v Hovorech (CC03); Schůzka jde přes službu schůzek
 * (`lib/admin/meetings/entry.ts`), která sem pak zapíše hovor s `meeting`.
 */

export type ColdResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

export const MISSING = 'Cold calling čeká na nastavení databáze (migrace 165).'
/** Nový výsledek (Zavolat jindy, Nemá cenu volat) na databázi bez migrace 172 narazí na CHECK. */
export const MISSING_172 = 'Tenhle výsledek čeká na nastavení databáze (migrace 172).'
export const isCheckViolation = (err: unknown) => (err as { code?: string })?.code === '23514'
const GONE = 'Tahle firma už se volat nemá, nebo ji někdo smazal.'
/** Jak dlouho jde hovor vrátit. Toast nabízí Zpět 10 s, server je shovívavější. */
const UNDO_WINDOW_MS = 15 * 60 * 1000

export type RecordColdCallInput = {
  leadId: string
  outcome: ColdOutcome
  note: string | null
  /** Povinný u Zavolat znovu. */
  callbackAt: Date | null
  /** Warm call: termín hovoru v Hovorech (R-187). Bez něj řádek v Hovorech termín nemá. */
  warmAt?: Date | null
  callerId: string | null
  durationS: number | null
  now?: Date
  /** Jen pro výsledek Schůzka: schůzka už vznikla ve službě schůzek. */
  meeting?: { eventId: string; startsAt: string; clientLeadId: string; contactId: string | null }
  /**
   * Jen pro výsledek Schůzka: schůzka byla domluvená už dřív (tlačítko Již
   * domluvená schůzka). Počítá se do domluvených, termín ani událost nevzniká.
   */
  existingMeeting?: boolean
}

export type RecordColdCallOk = { callId: string; status: ColdStatus; attempts: number; nextCallAt: string | null; suggestGiveUp: boolean }

export async function recordColdCall(input: RecordColdCallInput): Promise<ColdResult<RecordColdCallOk>> {
  const now = input.now ?? new Date()
  const next = coldTransition(input.outcome, now, input.callbackAt)
  if (!next) return { ok: false, error: 'Vyberte prosím, kdy zavolat znovu.' }
  const existingMeeting = input.outcome === 'meeting' && input.existingMeeting === true && !input.meeting
  if (input.outcome === 'meeting' && !input.meeting && !existingMeeting) return { ok: false, error: 'Schůzku domluvte prosím přes formulář schůzky.' }
  const callId = randomUUID()
  const note = trimOrNull(input.note)?.slice(0, 2000) ?? null
  const nextIso = next.nextCallAt ? next.nextCallAt.toISOString() : null

  try {
    // Warm: kontakt v Kontaktech a řádek v Hovorech (plán oddíl 4). Firma, která
    // už kontakt v Hovorech má, ho jen dál drží; nový „Zpět" smaže.
    let clientLeadId: string | null = input.meeting?.clientLeadId ?? null
    let contactId: string | null = input.meeting?.contactId ?? null
    let createdLead: AdminQuery | null = null
    let createdLeadId: string | null = null
    if (input.outcome === 'warm') {
      const lead = await loadColdHandoff(input.leadId)
      if (!lead || lead.status === 'do_not_call') return { ok: false, error: GONE }
      contactId = lead.contactId ?? (await ensureColdContact(lead))
      clientLeadId = lead.clientLeadId
      if (!clientLeadId) {
        createdLeadId = randomUUID()
        clientLeadId = createdLeadId
        // Termín jde do příští akce; kalendář řádek Hovorů s termínem kreslí sám (R-010).
        const when = input.warmAt ? isoToPragueDateAndTime(input.warmAt.toISOString()) : null
        createdLead = q`INSERT INTO client_leads (id, company_name, contact_name, phone, email, lead_status, next_action,
                                                  next_action_date, next_action_time, next_action_type, notes, contact_id)
                        SELECT ${createdLeadId}, ${lead.company}, ${lead.contactName}, ${lead.phone}, ${lead.email}, 'warm',
                               'Zavolat', ${when?.date ?? null}::date, ${when?.time ?? null}::time, 'call',
                               ${handoffNote(lead, { outcome: 'warm', note, at: now })}, ${contactId}::uuid
                         WHERE EXISTS (SELECT 1 FROM cold_calls WHERE id = ${callId})`
      }
    }
    const meeting = input.meeting ?? null

    const queries: AdminQuery[] = [
      // Firma na Nevolat se už nevolá; snímek stavu před hovorem (i vazeb
      // a schůzky) jde do `lead_before`, ať Zpět vrátí přesně to, co bylo.
      q`INSERT INTO cold_calls (id, lead_id, caller_id, called_at, outcome, note, industry_key, duration_s,
                               calendar_event_id, lead_before)
        SELECT ${callId}, l.id,
               COALESCE((SELECT id FROM cold_callers WHERE id = ${input.callerId}::uuid AND active),
                        (SELECT id FROM cold_callers WHERE active ORDER BY created_at LIMIT 1)),
               ${now.toISOString()}, ${input.outcome}, ${note}, l.industry_key, ${input.durationS},
               ${meeting?.eventId ?? null}::uuid,
               jsonb_build_object(
                 'status', l.status, 'attempts', l.attempts, 'last_call_at', l.last_call_at,
                 'last_outcome', l.last_outcome, 'next_call_at', l.next_call_at, 'owner_caller_id', l.owner_caller_id,
                 'client_lead_id', l.client_lead_id, 'contact_id', l.contact_id,
                 'meeting_booked_at', l.meeting_booked_at, 'meeting_at', l.meeting_at, 'meeting_event_id', l.meeting_event_id,
                 'meeting_outcome', l.meeting_outcome, 'meeting_outcome_at', l.meeting_outcome_at,
                 'created_client_lead', ${createdLeadId}::uuid)
        FROM cold_leads l
        WHERE l.id = ${input.leadId} AND l.status <> 'do_not_call'
        RETURNING id`,
      ...(createdLead ? [createdLead] : []),
      // Schůzka z volacího režimu: do čísel jde první domluvená (`meeting_booked_at`),
      // čas, událost a výsledek drží ta poslední. Již domluvená schůzka jen přičte
      // `meeting_booked_at`, termín a událost nechá, jak jsou.
      q`UPDATE cold_leads
        SET status = ${next.status}, attempts = attempts + 1, last_call_at = ${now.toISOString()},
            last_outcome = ${input.outcome}, next_call_at = ${nextIso},
            owner_caller_id = COALESCE(owner_caller_id, (SELECT caller_id FROM cold_calls WHERE id = ${callId})),
            client_lead_id = COALESCE(${clientLeadId}::uuid, client_lead_id),
            contact_id = COALESCE(contact_id, ${contactId}::uuid),
            meeting_booked_at = CASE WHEN ${meeting !== null || existingMeeting}::boolean THEN COALESCE(meeting_booked_at, ${now.toISOString()}::timestamptz) ELSE meeting_booked_at END,
            meeting_at = CASE WHEN ${meeting !== null}::boolean THEN ${meeting?.startsAt ?? null}::timestamptz ELSE meeting_at END,
            meeting_event_id = CASE WHEN ${meeting !== null}::boolean THEN ${meeting?.eventId ?? null}::uuid ELSE meeting_event_id END,
            meeting_outcome = CASE WHEN ${meeting !== null}::boolean THEN NULL ELSE meeting_outcome END,
            meeting_outcome_at = CASE WHEN ${meeting !== null}::boolean THEN NULL ELSE meeting_outcome_at END,
            updated_at = now()
        WHERE id = ${input.leadId} AND EXISTS (SELECT 1 FROM cold_calls WHERE id = ${callId})
        RETURNING attempts`,
    ]
    const results = await adminDb.batch(queries)
    const inserted = results[0]
    const updated = results[results.length - 1]
    if (inserted.length === 0 || updated.length === 0) return { ok: false, error: GONE }
    const attempts = Number(updated[0].attempts)
    return { ok: true, callId, status: next.status, attempts, nextCallAt: nextIso, suggestGiveUp: suggestGiveUp(next.status, attempts) }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    if (isCheckViolation(err) && (input.outcome === 'later' || input.outcome === 'no_point')) return { ok: false, error: MISSING_172 }
    throw err
  }
}

/**
 * Zpět u hovoru: smaže řádek a vrátí firmu podle `lead_before`. Jen poslední
 * hovor firmy a jen chvíli po zápisu, ať se nepřepíše novější stav. Kontakt
 * v Hovorech, který založil Warm, smaže taky (kontakt v Kontaktech zůstává).
 * Hovor se schůzkou vrací „Zpět" schůzky (`forgetColdMeeting`), ne tohle.
 */
export async function undoColdCall(callId: string, now: Date = new Date()): Promise<ColdResult<{ leadId: string }>> {
  const since = new Date(now.getTime() - UNDO_WINDOW_MS).toISOString()
  try {
    const [rows] = await adminDb.batch([
      {
        text: `WITH c AS (
                 DELETE FROM cold_calls c
                  WHERE c.id = $1 AND c.lead_before IS NOT NULL AND c.called_at > $2 AND c.calendar_event_id IS NULL
                    AND NOT EXISTS (SELECT 1 FROM cold_calls n WHERE n.lead_id = c.lead_id AND n.called_at > c.called_at)
                 RETURNING c.lead_id, c.lead_before AS b
               ), u AS (
                 UPDATE cold_leads l SET ${RESTORE_FROM_BEFORE}
                   FROM c
                  WHERE l.id = c.lead_id
                 RETURNING l.id
               ), d AS (
                 DELETE FROM client_leads
                  WHERE id = (SELECT (b->>'created_client_lead')::uuid FROM c) AND lead_status = 'warm'
                 RETURNING id
               )
               SELECT id::text AS id FROM u`,
        params: [callId, since],
      },
    ])
    if (rows.length === 0) return { ok: false, error: 'Tenhle hovor už vrátit nejde.' }
    return { ok: true, leadId: String(rows[0].id) }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/**
 * Oprava výsledku minulého hovoru (Historie, panel firmy): mění jen to, jak se
 * hovor počítá v Přehledu a Výkonu. Stav firmy, fronta, Hovory ani kontakt se
 * nemění. Hovor se schůzkou se tady neopravuje (patří ke schůzce), a na schůzku
 * se hovor změnit nedá; schůzku navíc jde přičíst ruční úpravou.
 */
export async function changeColdCallOutcome(
  callId: string,
  outcome: Exclude<ColdOutcome, 'meeting'>,
): Promise<ColdResult<{ previous: ColdOutcome }>> {
  try {
    const [rows] = await adminDb.batch([
      q`WITH prev AS (SELECT id, outcome FROM cold_calls WHERE id = ${callId} FOR UPDATE)
        UPDATE cold_calls c SET outcome = ${outcome}
        FROM prev
        WHERE c.id = prev.id AND prev.outcome <> 'meeting' AND c.calendar_event_id IS NULL
        RETURNING prev.outcome AS previous`,
    ])
    const r = rows[0]
    if (!r || !isColdOutcome(r.previous)) return { ok: false, error: 'Tenhle hovor opravit nejde (hovor se schůzkou se mění u schůzky).' }
    return { ok: true, previous: r.previous }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    if (isCheckViolation(err)) return { ok: false, error: MISSING_172 }
    throw err
  }
}

/** Stavy, ze kterých jde firmu vzdát (ne Warm, Schůzka, Klient ani Nevolat). Stejný výčet je v SQL níž. */
const GIVE_UP_FROM: readonly ColdStatus[] = ['new', 'no_answer', 'callback', 'later', 'not_interested', 'no_point', 'bad_number']

/**
 * Poznámka k minulému hovoru (Historie): dopsat nebo opravit, co zaznělo. Výsledek
 * hovoru ani stav firmy se nemění; prázdný text poznámku smaže.
 */
export async function updateColdCallNote(callId: string, note: string | null): Promise<ColdResult<{ note: string | null }>> {
  const clean = trimOrNull(note)?.slice(0, 2000) ?? null
  try {
    const [rows] = await adminDb.batch([q`UPDATE cold_calls SET note = ${clean} WHERE id = ${callId} RETURNING id`])
    if (rows.length === 0) return { ok: false, error: 'Hovor nenalezen. Možná ho mezitím někdo vrátil přes Zpět.' }
    return { ok: true, note: clean }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

export type GiveUpOk = { previous: { status: ColdStatus; nextCallAt: string | null } }

export async function giveUpColdLead(leadId: string): Promise<ColdResult<GiveUpOk>> {
  try {
    const [rows] = await adminDb.batch([
      q`WITH prev AS (SELECT id, status, next_call_at FROM cold_leads WHERE id = ${leadId})
        UPDATE cold_leads l
        SET status = 'gave_up', next_call_at = NULL, updated_at = now()
        FROM prev
        WHERE l.id = prev.id AND prev.status IN ('new', 'no_answer', 'callback', 'later', 'not_interested', 'no_point', 'bad_number')
        RETURNING prev.status, prev.next_call_at`,
    ])
    const r = rows[0]
    if (!r || !isColdStatus(r.status)) return { ok: false, error: 'Tuhle firmu vzdát nejde.' }
    const nextCallAt = r.next_call_at ? (r.next_call_at instanceof Date ? r.next_call_at.toISOString() : String(r.next_call_at)) : null
    return { ok: true, previous: { status: r.status, nextCallAt } }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/** Zpět u Vzdát: jen z `gave_up` a jen do stavu, ze kterého jde vzdát. */
export async function undoGiveUpColdLead(leadId: string, status: ColdStatus, nextCallAt: Date | null): Promise<ColdResult> {
  if (!GIVE_UP_FROM.includes(status)) return { ok: false, error: 'Tenhle stav vrátit nejde.' }
  try {
    const [rows] = await adminDb.batch([
      q`UPDATE cold_leads SET status = ${status}, next_call_at = ${nextCallAt ? nextCallAt.toISOString() : null}, updated_at = now()
        WHERE id = ${leadId} AND status = 'gave_up' RETURNING id`,
    ])
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Firmu už mezitím někdo změnil.' }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

export type ColdLeadFields = {
  company: string
  contactName: string | null
  phone: string
  email: string | null
  website: string | null
  ico: string | null
  city: string | null
  industry: string | null
  note: string | null
}

export type ColdLeadValues = {
  company: string
  contactName: string | null
  phone: string
  email: string | null
  website: string | null
  ico: string | null
  city: string | null
  industry: string | null
  industryKey: string | null
  note: string | null
}

/** Ověření a úprava údajů firmy: stejné pro úpravu v panelu i ruční přidání. */
export async function cleanColdLeadFields(f: ColdLeadFields): Promise<ColdResult<{ values: ColdLeadValues }>> {
  const company = trimOrNull(f.company)
  if (!company) return { ok: false, error: 'Napište prosím název firmy.' }
  const phone = normalizePhone(f.phone)
  if (!phone) return { ok: false, error: 'Telefonu nejde rozumět. Zkuste ho napsat celý, třeba 777 123 456.' }
  const emailRaw = trimOrNull(f.email)
  const email = normalizeEmail(emailRaw)
  if (emailRaw && !email) return { ok: false, error: 'E-mail nejde přečíst. Zkontrolujte ho prosím.' }
  const webRaw = trimOrNull(f.website)
  const website = normalizeWebsite(webRaw)
  if (webRaw && !website) return { ok: false, error: 'Adresa webu nejde přečíst. Stačí třeba firma.cz.' }
  const icoRaw = trimOrNull(f.ico)
  const ico = normalizeIco(icoRaw)
  if (icoRaw && (!ico || ico.length > 10)) return { ok: false, error: 'IČO má 8 číslic.' }
  const industry = trimOrNull(f.industry)?.slice(0, COLD_LIMITS.industry) ?? null
  const custom = await loadIndustryAliasMap()
  return {
    ok: true,
    values: {
      company: company.slice(0, COLD_LIMITS.company),
      contactName: trimOrNull(f.contactName)?.slice(0, COLD_LIMITS.contact_name) ?? null,
      phone,
      email,
      website,
      ico,
      city: trimOrNull(f.city)?.slice(0, COLD_LIMITS.city) ?? null,
      industry,
      industryKey: industryKey(industry, custom),
      note: trimOrNull(f.note)?.slice(0, COLD_LIMITS.note) ?? null,
    },
  }
}

/** Doplnění údajů firmy (panel ve Firmách i ve volacím režimu). */
export async function saveColdLead(id: string, f: ColdLeadFields): Promise<ColdResult> {
  const cleaned = await cleanColdLeadFields(f)
  if (!cleaned.ok) return cleaned
  const v = cleaned.values

  try {
    const [rows] = await adminDb.batch([
      q`UPDATE cold_leads
        SET company = ${v.company}, contact_name = ${v.contactName},
            phone = ${v.phone}, email = ${v.email}, website = ${v.website}, ico = ${v.ico},
            city = ${v.city}, industry = ${v.industry}, industry_key = ${v.industryKey},
            note = ${v.note}, updated_at = now()
        WHERE id = ${id}
        RETURNING id`,
    ])
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Firma nenalezena.' }
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') return { ok: false, error: 'Tohle číslo už má jiná firma v cold callingu.' }
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/** „Na Příkopě 12, 110 00 Praha 1" → „Praha 1". */
export function cityFromAddress(address: string): string | null {
  const last = address.split(',').pop()?.trim() ?? ''
  const city = last.replace(/^\d{3}\s?\d{2}\s*/, '').trim()
  return city === '' ? null : city.slice(0, COLD_LIMITS.city)
}
