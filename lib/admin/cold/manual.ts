import 'server-only'
import { randomUUID } from 'crypto'
import { adminDb, q } from '@/lib/admin/db'
import { isMissingSchema } from '@/lib/admin/contact-sync'
import { cleanColdLeadFields, isCheckViolation, MISSING, MISSING_172, type ColdLeadFields, type ColdResult } from '@/lib/admin/cold/calls'
import { knownPhones } from '@/lib/admin/cold/import'
import { COLD_MANUAL_FROM, isColdStatus, noAnswerRetryAt, type ColdManualStatus, type ColdStatus } from '@/lib/admin/cold/model'
import type { SkipReason } from '@/lib/admin/cold/columns'

/**
 * Ruční práce s firmami v cold callingu: přidání jedné firmy bez importu
 * a nastavení stavu bez hovoru. Hovor se nezapisuje, takže čísla v Přehledu
 * (počítaná z `cold_calls`) se tím nemění.
 */

/** Jak dlouho jde ručně přidanou firmu vrátit (toast nabízí Zpět 10 s). */
const UNDO_WINDOW_MS = 15 * 60 * 1000

const KNOWN: Partial<Record<SkipReason, string>> = {
  do_not_call: 'Tohle číslo je v cold callingu na Nevolat.',
  cold: 'Tuhle firmu už v cold callingu máte. Najdete ji ve Firmách podle telefonu.',
  calls: 'Tohle číslo už je v Hovorech, znovu ho neobvoláváme.',
  contact: 'Tohle číslo už je v Kontaktech, znovu ho neobvoláváme.',
  assistant: 'Tohle číslo už oslovil AI asistent, znovu ho neobvoláváme.',
}

export async function createColdLead(f: ColdLeadFields): Promise<ColdResult<{ id: string; company: string }>> {
  const cleaned = await cleanColdLeadFields(f)
  if (!cleaned.ok) return cleaned
  const v = cleaned.values
  const id = randomUUID()
  try {
    const known = (await knownPhones([v.phone])).get(v.phone)
    if (known) return { ok: false, error: KNOWN[known] ?? 'Tohle číslo už znáte.' }
    const [rows] = await adminDb.batch([
      q`INSERT INTO cold_leads (id, company, contact_name, phone, email, website, ico, city, industry, industry_key, note, owner_caller_id)
        VALUES (${id}, ${v.company}, ${v.contactName}, ${v.phone}, ${v.email}, ${v.website}, ${v.ico}, ${v.city},
                ${v.industry}, ${v.industryKey}, ${v.note},
                (SELECT id FROM cold_callers WHERE active ORDER BY created_at LIMIT 1))
        ON CONFLICT (phone) DO NOTHING
        RETURNING id`,
    ])
    if (rows.length === 0) return { ok: false, error: KNOWN.cold as string }
    return { ok: true, id, company: v.company }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/** Zpět u ručně přidané firmy: jen dokud se jí nevolalo a jen chvíli po přidání. */
export async function undoCreateColdLead(id: string, now: Date = new Date()): Promise<ColdResult> {
  const since = new Date(now.getTime() - UNDO_WINDOW_MS).toISOString()
  try {
    const [rows] = await adminDb.batch([
      q`DELETE FROM cold_leads l
        WHERE l.id = ${id} AND l.list_id IS NULL AND l.attempts = 0 AND l.created_at > ${since}
          AND NOT EXISTS (SELECT 1 FROM cold_calls c WHERE c.lead_id = l.id)
        RETURNING id`,
    ])
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Tuhle firmu už vrátit nejde.' }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

export type ColdStatusSnapshot = { status: ColdStatus; nextCallAt: string | null }

const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v))

/**
 * Ruční stav firmy. Ze stavu Warm, Schůzka, Klient a Nevolat ručně nejde
 * (podmínka je i v SQL, ať se nepřepíše stav, který mezitím změnil hovor).
 */
export async function setColdLeadStatus(
  id: string,
  to: ColdManualStatus,
  nextCallAt: Date | null,
): Promise<ColdResult<{ previous: ColdStatusSnapshot }>> {
  if (to === 'callback' && !nextCallAt) return { ok: false, error: 'Vyberte prosím, kdy zavolat znovu.' }
  // Nezvedl bez hovoru: znovu na řadě za dva pracovní dny, stejně jako po hovoru (R-192).
  const next = to === 'callback' && nextCallAt ? nextCallAt.toISOString() : to === 'no_answer' ? noAnswerRetryAt(new Date()).toISOString() : null
  try {
    const [rows] = await adminDb.batch([
      q`WITH prev AS (SELECT id, status, next_call_at FROM cold_leads WHERE id = ${id} FOR UPDATE)
        UPDATE cold_leads l
        SET status = ${to}, next_call_at = ${next}, updated_at = now()
        FROM prev
        WHERE l.id = prev.id AND prev.status = ANY(${[...COLD_MANUAL_FROM]}::text[])
        RETURNING prev.status, prev.next_call_at`,
    ])
    const r = rows[0]
    if (!r || !isColdStatus(r.status)) return { ok: false, error: 'U téhle firmy stav ručně změnit nejde.' }
    return { ok: true, previous: { status: r.status, nextCallAt: isoOrNull(r.next_call_at) } }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    if (isCheckViolation(err)) return { ok: false, error: MISSING_172 }
    throw err
  }
}

/** Zpět u ručního stavu: jen když firma pořád má stav, který se nastavil. */
export async function restoreColdLeadStatus(id: string, current: ColdManualStatus, previous: ColdStatusSnapshot): Promise<ColdResult> {
  if (!COLD_MANUAL_FROM.includes(previous.status)) return { ok: false, error: 'Tenhle stav vrátit nejde.' }
  try {
    const [rows] = await adminDb.batch([
      q`UPDATE cold_leads SET status = ${previous.status}, next_call_at = ${previous.nextCallAt}, updated_at = now()
        WHERE id = ${id} AND status = ${current} RETURNING id`,
    ])
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Firmu už mezitím někdo změnil.' }
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}

/**
 * Smazání firmy z cold callingu natrvalo (R-186): firma i všechny její hovory.
 * Čísla se předtím přičtou do měsíčního souhrnu (`cold_archive_leads`, migrace 167),
 * takže Přehled ukazuje pořád stejné počty, jen bez jména firmy. Kontakt, řádek
 * v Hovorech, schůzka ani zakázka, které z firmy vznikly, se nemažou: mají svůj
 * vlastní výmaz (GDPR v kartě kontaktu). Archiv i smazání jdou jednou dávkou,
 * na Neonu v jedné transakci.
 */
export async function deleteColdLead(id: string): Promise<ColdResult<{ company: string }>> {
  try {
    const [, rows] = await adminDb.batch([
      q`SELECT cold_archive_leads(ARRAY[${id}::uuid])`,
      q`DELETE FROM cold_leads WHERE id = ${id}::uuid RETURNING company`,
    ])
    const r = rows[0]
    if (!r) return { ok: false, error: 'Tahle firma už v cold callingu není.' }
    return { ok: true, company: String(r.company) }
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === '42883') return { ok: false, error: 'Mazání firem čeká na nastavení databáze (migrace 167).' }
    if (isMissingSchema(err)) return { ok: false, error: MISSING }
    throw err
  }
}
