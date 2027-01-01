import 'server-only'
import { randomUUID } from 'crypto'
import { adminDb, q, type AdminQuery } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { absorbIntoContact, isMissingSchema } from '@/lib/admin/contact-sync'
import { normalizeEmail, normalizePhone, trimOrNull } from '@/lib/contacts/normalize'
import { isoToPragueDateAndTime } from '@/lib/prague-time'
import { HOVORY_CANDIDATES, type WarmPerson } from '@/lib/admin/warm/people'
import { isWarmStatus, type WarmStatus } from '@/lib/admin/warm/model'
import { WARM_MISSING, warmReady, type WarmResult } from '@/lib/admin/warm/ready'

/** Warm Calls: seznamy, zařazení a vyřazení lidí, úprava údajů (R-219). */

const UNDO_WINDOW_MS = 15 * 60 * 1000
const DUPLICATE_LIST = 'Seznam s tímhle názvem už máte.'
const code = (err: unknown) => (err as { code?: string })?.code

async function guard<R>(run: () => Promise<R>): Promise<R | { ok: false; error: string }> {
  try {
    return await run()
  } catch (err) {
    if (isMissingSchema(err)) return { ok: false, error: WARM_MISSING }
    throw err
  }
}

// ── Seznamy ──────────────────────────────────────────────────────────────────

export function createWarmList(name: string): Promise<WarmResult<{ id: string; name: string }>> {
  return guard(async () => {
    try {
      const rows = await adminDb<{ id: string; name: string }>`INSERT INTO warm_lists (name) VALUES (${name.trim()}) RETURNING id::text AS id, name`
      return { ok: true, id: rows[0].id, name: rows[0].name }
    } catch (err) {
      if (code(err) === '23505') return { ok: false, error: DUPLICATE_LIST }
      throw err
    }
  })
}

export function renameWarmList(id: string, name: string): Promise<WarmResult> {
  return guard(async () => {
    try {
      const rows = await adminDb`UPDATE warm_lists SET name = ${name.trim()} WHERE id = ${id} RETURNING id`
      return rows.length > 0 ? { ok: true } : { ok: false, error: 'Seznam nenalezen.' }
    } catch (err) {
      if (code(err) === '23505') return { ok: false, error: DUPLICATE_LIST }
      throw err
    }
  })
}

export type DeletedWarmList = { id: string; name: string; leadIds: string[] }

/** Smaže jen seznam; lidé i hovory zůstanou bez seznamu. Vrací, co potřebuje Zpět. */
export function deleteWarmList(id: string): Promise<WarmResult<{ deleted: DeletedWarmList }>> {
  return guard(async () => {
    const [leads, rows] = await adminDb.batch([
      q`SELECT id::text AS id FROM warm_leads WHERE list_id = ${id}`,
      q`DELETE FROM warm_lists WHERE id = ${id} RETURNING name`,
    ])
    if (!rows[0]) return { ok: false, error: 'Seznam nenalezen.' }
    return { ok: true, deleted: { id, name: String(rows[0].name), leadIds: leads.map((r) => String(r.id)) } }
  })
}

export function restoreWarmList(d: DeletedWarmList): Promise<WarmResult> {
  return guard(async () => {
    try {
      await adminDb.batch([
        q`INSERT INTO warm_lists (id, name) VALUES (${d.id}, ${d.name.trim()}) ON CONFLICT (id) DO NOTHING`,
        q`UPDATE warm_leads SET list_id = ${d.id} WHERE id = ANY(${d.leadIds}::uuid[]) AND list_id IS NULL`,
      ])
      return { ok: true }
    } catch (err) {
      if (code(err) === '23505') return { ok: false, error: DUPLICATE_LIST }
      throw err
    }
  })
}

export function setWarmLeadList(leadId: string, listId: string | null): Promise<WarmResult<{ previous: string | null }>> {
  return guard(async () => {
    try {
      const rows = await adminDb<{ previous: string | null }>`
        WITH prev AS (SELECT id, list_id FROM warm_leads WHERE id = ${leadId})
        UPDATE warm_leads w SET list_id = ${listId}::uuid, updated_at = now() FROM prev WHERE w.id = prev.id
        RETURNING prev.list_id::text AS previous`
      return rows[0] ? { ok: true, previous: rows[0].previous } : { ok: false, error: 'Člověk nenalezen. Obnovte prosím stránku.' }
    } catch (err) {
      if (code(err) === '23503') return { ok: false, error: 'Seznam nenalezen. Obnovte prosím stránku.' }
      throw err
    }
  })
}

export async function warmListOptions(): Promise<{ id: string; name: string }[] | null> {
  try {
    return await adminDb<{ id: string; name: string }>`SELECT id::text AS id, name FROM warm_lists ORDER BY created_at, name LIMIT 200`
  } catch (err) {
    if (isMissingSchema(err)) return null
    throw err
  }
}

// ── Zařazení ─────────────────────────────────────────────────────────────────

type Enroll = {
  clientLeadId: string
  source: 'cold' | 'hovory' | 'manual'
  listId: string | null
  coldLeadId?: string | null
  originCallId?: string | null
  talkedAt?: string | null
}

/**
 * Řádek Hovorů do Warm Calls. Kdo tam už je, zůstane se svou historií; uzavřený
 * se vrátí mezi lidi k zavolání. Klient ani člověk s domluvenou schůzkou ne.
 */
function enrollQuery(e: Enroll): AdminQuery {
  return q`INSERT INTO warm_leads (id, client_lead_id, cold_lead_id, list_id, source, origin_call_id, talked_at, owner_caller_id)
    SELECT gen_random_uuid(), l.id, coalesce(${e.coldLeadId ?? null}::uuid, (SELECT c.id FROM cold_leads c WHERE c.client_lead_id = l.id ORDER BY c.created_at LIMIT 1)),
           (SELECT id FROM warm_lists WHERE id = ${e.listId}::uuid), ${e.source}, ${e.originCallId ?? null}::uuid, ${e.talkedAt ?? null}::timestamptz,
           (SELECT id FROM cold_callers WHERE active ORDER BY created_at LIMIT 1)
      FROM client_leads l
     WHERE l.id = ${e.clientLeadId}
       AND (${e.originCallId ?? null}::uuid IS NULL OR EXISTS (SELECT 1 FROM cold_calls k WHERE k.id = ${e.originCallId ?? null}::uuid))
    ON CONFLICT (client_lead_id) WHERE client_lead_id IS NOT NULL DO UPDATE
      SET status = CASE WHEN warm_leads.status IN ('not_interested', 'no_point', 'gave_up', 'later') THEN 'new' ELSE warm_leads.status END,
          list_id = coalesce(EXCLUDED.list_id, warm_leads.list_id),
          cold_lead_id = coalesce(warm_leads.cold_lead_id, EXCLUDED.cold_lead_id),
          talked_at = greatest(warm_leads.talked_at, EXCLUDED.talked_at),
          updated_at = now()
    RETURNING id::text AS id, (xmax = 0) AS created`
}

/** Dotaz pro hovor Warm z cold callingu; `[]`, dokud chybí migrace 213. */
export async function enrollFromColdCall(e: { clientLeadId: string; coldLeadId: string; callId: string; listId: string | null; at: Date }): Promise<AdminQuery[]> {
  if (!(await warmReady())) return []
  return [
    enrollQuery({
      clientLeadId: e.clientLeadId,
      source: 'cold',
      listId: e.listId,
      coldLeadId: e.coldLeadId,
      originCallId: e.callId,
      talkedAt: e.at.toISOString(),
    }),
  ]
}

/** Zpět u hovoru Warm v cold callingu: koho ten hovor zařadil a ještě se mu nevolalo, ten zmizí i odsud. */
export async function withdrawColdCall(callId: string): Promise<AdminQuery[]> {
  if (!(await warmReady())) return []
  return [
    q`DELETE FROM warm_leads w WHERE w.origin_call_id = ${callId}::uuid AND w.attempts = 0
        AND NOT EXISTS (SELECT 1 FROM cold_calls c WHERE c.id = ${callId}::uuid)`,
  ]
}

export type EnrollOk = { id: string; name: string; /** Zpět ho smí smazat (do Warm Calls přibyl teď). */ created: boolean; createdClientLead: string | null }

export function addWarmFromHovory(clientLeadId: string, listId: string | null): Promise<WarmResult<EnrollOk>> {
  return guard(async () => {
    const [lead] = await adminDb<{ company_name: string; phone: string | null; lead_status: string }>`
      SELECT company_name, phone, lead_status FROM client_leads WHERE id = ${clientLeadId}`
    if (!lead) return { ok: false, error: 'Kontakt v Hovorech už není. Obnovte prosím stránku.' }
    if (!trimOrNull(lead.phone)) return { ok: false, error: 'Nejdřív prosím doplňte telefon, ať je kam volat.' }
    if (lead.lead_status === 'converted') return { ok: false, error: 'Tenhle člověk už je klient.' }
    const [rows] = await adminDb.batch([enrollQuery({ clientLeadId, source: 'hovory', listId }), reviveHovory(clientLeadId)])
    if (!rows[0]) return { ok: false, error: 'Člověka se nepodařilo přidat. Zkuste to prosím znovu.' }
    return { ok: true, id: String(rows[0].id), name: lead.company_name, created: rows[0].created === true, createdClientLead: null }
  })
}

/** Studený nebo ztracený řádek v Hovorech je po zařazení zase „zájem", jinak by se ve frontě neukázal. */
const reviveHovory = (id: string): AdminQuery =>
  q`UPDATE client_leads SET lead_status = 'warm', updated_at = now() WHERE id = ${id} AND lead_status IN ('cold', 'new', 'lost')`

export type NewWarmPerson = {
  company: string
  contactName: string | null
  phone: string
  email: string | null
  note: string | null
  listId: string | null
  /** Kdy zavolat; bez termínu je na řadě hned. */
  callAt: Date | null
  /** Kdy jste spolu mluvili naposledy (den). */
  talkedOn: string | null
}

/** Ruční přidání: kontakt v Kontaktech, řádek v Hovorech (nebo ten, který už číslo má) a Warm Calls. */
export function addWarmPerson(p: NewWarmPerson): Promise<WarmResult<EnrollOk>> {
  return guard(async () => {
    if (!(await warmReady())) return { ok: false, error: WARM_MISSING }
    const company = trimOrNull(p.company)?.slice(0, 200)
    if (!company) return { ok: false, error: 'Napište prosím jméno nebo firmu.' }
    const phone = normalizePhone(p.phone)
    if (!phone) return { ok: false, error: 'Telefonu nejde rozumět. Zkuste ho napsat celý, třeba 777 123 456.' }
    const emailRaw = trimOrNull(p.email)
    const email = normalizeEmail(emailRaw)
    if (emailRaw && !email) return { ok: false, error: 'E-mail nejde přečíst. Zkontrolujte ho prosím.' }
    const contactName = trimOrNull(p.contactName)?.slice(0, 120) ?? null
    const note = trimOrNull(p.note)?.slice(0, 2000) ?? null

    const contactId = await ensureContact({ name: contactName ?? company, company: contactName ? company : null, phone, email, source: 'lead' })
    const [known] = await adminDb<{ id: string; lead_status: string; linked: boolean }>`
      SELECT id::text AS id, lead_status, calendar_event_id IS NOT NULL AS linked FROM client_leads
       WHERE lead_status <> 'converted' AND (phone = ${phone} OR contact_id = ${contactId}::uuid)
       ORDER BY (phone = ${phone}) DESC, created_at DESC LIMIT 1`
    const when = p.callAt ? isoToPragueDateAndTime(p.callAt.toISOString()) : null
    const clientLeadId = known?.id ?? randomUUID()
    // Řádek s termínem z kalendáře má svůj čas; ten se tady nepřepisuje.
    const setDate = when !== null && !known?.linked
    const talkedAt = p.talkedOn ? `${p.talkedOn}T12:00:00Z` : null

    const queries: AdminQuery[] = known
      ? [
          reviveHovory(known.id),
          q`UPDATE client_leads SET
                next_action = CASE WHEN ${setDate}::boolean THEN 'Zavolat' ELSE next_action END,
                next_action_type = CASE WHEN ${setDate}::boolean THEN 'call' ELSE next_action_type END,
                next_action_date = CASE WHEN ${setDate}::boolean THEN ${when?.date ?? null}::date ELSE next_action_date END,
                next_action_time = CASE WHEN ${setDate}::boolean THEN ${when?.time ?? null}::time ELSE next_action_time END,
                email = coalesce(nullif(btrim(email), ''), ${email}), contact_id = coalesce(contact_id, ${contactId}::uuid), updated_at = now()
             WHERE id = ${known.id}`,
          ...(note ? [q`INSERT INTO lead_notes (lead_id, content) VALUES (${known.id}, ${note})`] : []),
        ]
      : [
          q`INSERT INTO client_leads (id, company_name, contact_name, phone, email, lead_status, next_action, next_action_type,
                                      next_action_date, next_action_time, notes, contact_id)
            VALUES (${clientLeadId}, ${company}, ${contactName}, ${phone}, ${email}, 'warm', 'Zavolat', 'call',
                    ${when?.date ?? null}::date, ${when?.time ?? null}::time, ${note}, ${contactId}::uuid)`,
        ]
    const results = await adminDb.batch([...queries, enrollQuery({ clientLeadId, source: 'manual', listId: p.listId, talkedAt })])
    const row = results[results.length - 1][0]
    if (!row) return { ok: false, error: 'Člověka se nepodařilo přidat. Zkuste to prosím znovu.' }
    return { ok: true, id: String(row.id), name: company, created: row.created === true, createdClientLead: known ? null : clientLeadId }
  })
}

/** Zpět po přidání: jen čerstvě přidaný, komu se ještě nevolalo; nový řádek v Hovorech zmizí taky. */
export function undoAddWarm(id: string, clientLeadId: string | null, now: Date = new Date()): Promise<WarmResult> {
  return guard(async () => {
    const since = new Date(now.getTime() - UNDO_WINDOW_MS).toISOString()
    const [rows] = await adminDb.batch([
      q`DELETE FROM warm_leads WHERE id = ${id} AND attempts = 0 AND created_at > ${since} RETURNING client_lead_id::text AS client_lead_id`,
      ...(clientLeadId
        ? [
            q`DELETE FROM client_leads l WHERE l.id = ${clientLeadId} AND l.created_at > ${since} AND l.calendar_event_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM warm_leads w WHERE w.client_lead_id = l.id)
                AND NOT EXISTS (SELECT 1 FROM lead_notes n WHERE n.lead_id = l.id)`,
          ]
        : []),
    ])
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Tohle už vrátit nejde.' }
  })
}

/** Všichni se zájmem z Hovorů, kteří tu ještě nejsou (s telefonem a bez domluvené schůzky). */
export function addAllFromHovory(listId: string | null): Promise<WarmResult<{ ids: string[] }>> {
  return guard(async () => {
    const [rows] = await adminDb.batch([
      {
        text: `INSERT INTO warm_leads (client_lead_id, cold_lead_id, list_id, source, owner_caller_id)
               SELECT l.id, (SELECT c.id FROM cold_leads c WHERE c.client_lead_id = l.id ORDER BY c.created_at LIMIT 1),
                      (SELECT id FROM warm_lists WHERE id = $1::uuid), 'hovory',
                      (SELECT id FROM cold_callers WHERE active ORDER BY created_at LIMIT 1)
                 FROM client_leads l WHERE ${HOVORY_CANDIDATES}
               ON CONFLICT (client_lead_id) WHERE client_lead_id IS NOT NULL DO NOTHING
               RETURNING id::text AS id`,
        params: [listId],
      },
    ])
    return { ok: true, ids: rows.map((r) => String(r.id)) }
  })
}

export function undoAddAll(ids: string[], now: Date = new Date()): Promise<WarmResult> {
  return guard(async () => {
    const since = new Date(now.getTime() - UNDO_WINDOW_MS).toISOString()
    await adminDb`DELETE FROM warm_leads WHERE id = ANY(${ids}::uuid[]) AND attempts = 0 AND source = 'hovory' AND created_at > ${since}`
    return { ok: true }
  })
}

// ── Vyřazení a návrat ────────────────────────────────────────────────────────

/** Odebrat z Warm Calls: historie a čísla zůstanou, řádek v Hovorech se nemění. */
export function removeWarmLead(id: string): Promise<WarmResult<{ previous: WarmStatus }>> {
  return guard(async () => {
    const rows = await adminDb<{ status: string }>`
      WITH prev AS (SELECT id, status FROM warm_leads WHERE id = ${id})
      UPDATE warm_leads w SET status = 'gave_up', updated_at = now() FROM prev WHERE w.id = prev.id AND prev.status <> 'gave_up'
      RETURNING prev.status`
    const previous = rows[0]?.status
    return isWarmStatus(previous) ? { ok: true, previous } : { ok: false, error: 'Tenhle člověk už odebraný je.' }
  })
}

export function undoRemoveWarmLead(id: string, status: WarmStatus): Promise<WarmResult> {
  return guard(async () => {
    const rows = await adminDb`UPDATE warm_leads SET status = ${status}, updated_at = now() WHERE id = ${id} AND status = 'gave_up' RETURNING id`
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Člověka už mezitím někdo změnil.' }
  })
}

/** Uzavřeného nebo „Bez termínu" zpátky mezi lidi k zavolání, na řadu jde hned. */
export function returnWarmLead(id: string): Promise<WarmResult> {
  return guard(async () => {
    const [rows] = await adminDb.batch([
      q`UPDATE warm_leads SET status = 'new', updated_at = now()
         WHERE id = ${id} AND client_lead_id IS NOT NULL AND (status IN ('later', 'not_interested', 'no_point', 'gave_up') OR (status = 'meeting' AND (meeting_at IS NULL OR meeting_at <= now()))) RETURNING id`,
      q`UPDATE client_leads SET lead_status = 'warm', updated_at = now()
         WHERE id = (SELECT client_lead_id FROM warm_leads WHERE id = ${id} AND status = 'new') AND lead_status IN ('cold', 'new', 'lost')`,
    ])
    return rows.length > 0 ? { ok: true } : { ok: false, error: 'Tohohle člověka vrátit nejde.' }
  })
}

// ── Údaje ────────────────────────────────────────────────────────────────────

export type WarmFields = { company: string; contactName: string | null; phone: string; email: string | null; note: string | null }

/** Údaje člověka jsou údaje řádku v Hovorech; telefon a e-mail se propíšou do Kontaktů (R-141). */
export function saveWarmPerson(id: string, f: WarmFields): Promise<WarmResult> {
  return guard(async () => {
    const company = trimOrNull(f.company)?.slice(0, 200)
    if (!company) return { ok: false, error: 'Napište prosím jméno nebo firmu.' }
    const phone = normalizePhone(f.phone)
    if (!phone) return { ok: false, error: 'Telefonu nejde rozumět. Zkuste ho napsat celý, třeba 777 123 456.' }
    const emailRaw = trimOrNull(f.email)
    const email = normalizeEmail(emailRaw)
    if (emailRaw && !email) return { ok: false, error: 'E-mail nejde přečíst. Zkontrolujte ho prosím.' }
    const [row] = await adminDb<{ contact_id: string | null; phone: string | null; email: string | null }>`
      WITH old AS (SELECT cl.id, cl.contact_id, cl.phone, cl.email FROM client_leads cl JOIN warm_leads w ON w.client_lead_id = cl.id WHERE w.id = ${id})
      UPDATE client_leads cl SET company_name = ${company}, contact_name = ${trimOrNull(f.contactName)?.slice(0, 120) ?? null},
             phone = ${phone}, email = ${email}, notes = ${trimOrNull(f.note)?.slice(0, 4000) ?? null}, updated_at = now()
        FROM old WHERE cl.id = old.id
      RETURNING old.contact_id::text AS contact_id, old.phone, old.email`
    if (!row) return { ok: false, error: 'Člověk nenalezen. Obnovte prosím stránku.' }
    if (row.contact_id && (row.phone !== phone || row.email !== email)) {
      await absorbIntoContact(row.contact_id, { email, phone }, { email: row.email, phone: row.phone }, 'hovory').catch((err: unknown) => {
        console.error('[warm calls] propsání údajů do kontaktu selhalo:', (err as Error).message?.slice(0, 160))
      })
    }
    return { ok: true }
  })
}


/** E-mail napsaný u schůzky: do Hovorů i do Kontaktů. Schůzku nesmí shodit, chyba jde jen do logu. */
export async function setWarmEmail(person: WarmPerson, email: string): Promise<void> {
  try {
    await adminDb`UPDATE client_leads SET email = ${email}, updated_at = now() WHERE id = ${person.clientLeadId}`
    if (person.contactId) await absorbIntoContact(person.contactId, { email, phone: null }, { email: person.email, phone: person.phone }, 'hovory')
  } catch (err) {
    console.error('[warm calls] uložení e-mailu selhalo:', (err as Error).message?.slice(0, 160))
  }
}
