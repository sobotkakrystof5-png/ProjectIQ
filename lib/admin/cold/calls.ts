import 'server-only'
import { randomUUID } from 'crypto'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { normalizeEmail, normalizeIco, normalizePhone, trimOrNull } from '@/lib/contacts/normalize'
import { COLD_LIMITS, industryKey, normalizeWebsite } from '@/lib/admin/cold/columns'
import {
  coldTransition,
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
 * Warm a Schůzka v CC02 jen přepnou stav; předání do Hovorů a Kontaktů dodá CC03.
 */

export type ColdResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const MISSING = 'Cold calling čeká na nastavení databáze (migrace 165).'
/** Jak dlouho jde hovor vrátit. Toast nabízí Zpět 10 s, server je shovívavější. */
const UNDO_WINDOW_MS = 15 * 60 * 1000

export type RecordColdCallInput = {
  leadId: string
  outcome: ColdOutcome
  note: string | null
  /** Povinný u Zavolat znovu. */
  callbackAt: Date | null
  callerId: string | null
  durationS: number | null
  now?: Date
}

export type RecordColdCallOk = { callId: string; status: ColdStatus; attempts: number; nextCallAt: string | null; suggestGiveUp: boolean }

export async function recordColdCall(input: RecordColdCallInput): Promise<ColdResult<RecordColdCallOk>> {
  const now = input.now ?? new Date()
  const next = coldTransition(input.outcome, now, input.callbackAt)
  if (!next) return { ok: false, error: 'Vyberte prosím, kdy zavolat znovu.' }
  const callId = randomUUID()
  const note = trimOrNull(input.note)?.slice(0, 2000) ?? null
  const nextIso = next.nextCallAt ? next.nextCallAt.toISOString() : null

  try {
    const [inserted, updated] = await adminDb.batch([
      // Firma na Nevolat se už nevolá; snímek stavu před hovorem jde do `lead_before`.
      q`INSERT INTO cold_calls (id, lead_id, caller_id, called_at, outcome, note, industry_key, duration_s, lead_before)
        SELECT ${callId}, l.id,
               COALESCE((SELECT id FROM cold_callers WHERE id = ${input.callerId}::uuid AND active),
                        (SELECT id FROM cold_callers WHERE active ORDER BY created_at LIMIT 1)),
               ${now.toISOString()}, ${input.outcome}, ${note}, l.industry_key, ${input.durationS},
               jsonb_build_object(
                 'status', l.status, 'attempts', l.attempts, 'last_call_at', l.last_call_at,
                 'last_outcome', l.last_outcome, 'next_call_at', l.next_call_at, 'owner_caller_id', l.owner_caller_id)
        FROM cold_leads l
        WHERE l.id = ${input.leadId} AND l.status <> 'do_not_call'
        RETURNING id`,
      q`UPDATE cold_leads
        SET status = ${next.status}, attempts = attempts + 1, last_call_at = ${now.toISOString()},
            last_outcome = ${input.outcome}, next_call_at = ${nextIso},
            owner_caller_id = COALESCE(owner_caller_id, (SELECT caller_id FROM cold_calls WHERE id = ${callId})),
            updated_at = now()
        WHERE id = ${input.leadId} AND EXISTS (SELECT 1 FROM cold_calls WHERE id = ${callId})
        RETURNING attempts`,
    ])
    if (inserted.length === 0 || updated.length === 0) {
      return { ok: false, error: 'Tahle firma už se volat nemá, nebo ji někdo smazal.' }
    }
    const attempts = Number(updated[0].attempts)
    return { ok: true, callId, status: next.status, attempts, nextCallAt: nextIso, suggestGiveUp: suggestGiveUp(next.status, attempts) }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/**
 * Zpět u hovoru: smaže řádek a vrátí firmu podle `lead_before`. Jen poslední
 * hovor firmy a jen chvíli po zápisu, ať se nepřepíše novější stav.
 */
export async function undoColdCall(callId: string, now: Date = new Date()): Promise<ColdResult<{ leadId: string }>> {
  const since = new Date(now.getTime() - UNDO_WINDOW_MS).toISOString()
  try {
    const [rows] = await adminDb.batch([
      q`WITH c AS (
          DELETE FROM cold_calls c
          WHERE c.id = ${callId} AND c.lead_before IS NOT NULL AND c.called_at > ${since}
            AND NOT EXISTS (SELECT 1 FROM cold_calls n WHERE n.lead_id = c.lead_id AND n.called_at > c.called_at)
          RETURNING c.lead_id, c.lead_before AS b
        )
        UPDATE cold_leads l
        SET status = c.b->>'status',
            attempts = (c.b->>'attempts')::int,
            last_call_at = (c.b->>'last_call_at')::timestamptz,
            last_outcome = c.b->>'last_outcome',
            next_call_at = (c.b->>'next_call_at')::timestamptz,
            owner_caller_id = (c.b->>'owner_caller_id')::uuid,
            updated_at = now()
        FROM c
        WHERE l.id = c.lead_id
        RETURNING l.id`,
    ])
    if (rows.length === 0) return { ok: false, error: 'Tenhle hovor už vrátit nejde.' }
    return { ok: true, leadId: String(rows[0].id) }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/** Stavy, ze kterých jde firmu vzdát (ne Warm, Schůzka, Klient ani Nevolat). Stejný výčet je v SQL níž. */
const GIVE_UP_FROM: readonly ColdStatus[] = ['new', 'no_answer', 'callback', 'not_interested', 'bad_number']

export type GiveUpOk = { previous: { status: ColdStatus; nextCallAt: string | null } }

export async function giveUpColdLead(leadId: string): Promise<ColdResult<GiveUpOk>> {
  try {
    const [rows] = await adminDb.batch([
      q`WITH prev AS (SELECT id, status, next_call_at FROM cold_leads WHERE id = ${leadId})
        UPDATE cold_leads l
        SET status = 'gave_up', next_call_at = NULL, updated_at = now()
        FROM prev
        WHERE l.id = prev.id AND prev.status IN ('new', 'no_answer', 'callback', 'not_interested', 'bad_number')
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

/** Doplnění údajů firmy (panel ve Firmách i ve volacím režimu). */
export async function saveColdLead(id: string, f: ColdLeadFields): Promise<ColdResult> {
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

  try {
    const [rows] = await adminDb.batch([
      q`UPDATE cold_leads
        SET company = ${company.slice(0, COLD_LIMITS.company)},
            contact_name = ${trimOrNull(f.contactName)?.slice(0, COLD_LIMITS.contact_name) ?? null},
            phone = ${phone}, email = ${email}, website = ${website}, ico = ${ico},
            city = ${trimOrNull(f.city)?.slice(0, COLD_LIMITS.city) ?? null},
            industry = ${industry}, industry_key = ${industryKey(industry)},
            note = ${trimOrNull(f.note)?.slice(0, COLD_LIMITS.note) ?? null},
            updated_at = now()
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
