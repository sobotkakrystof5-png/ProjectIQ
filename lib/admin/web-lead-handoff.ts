import 'server-only'
import { randomUUID } from 'node:crypto'
import { adminDb, q } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { LEAD_ORIGINS, toLeadOrigin } from '@/lib/lead-origins'
import { isoToPragueDateAndTime } from '@/lib/prague-time'

/**
 * Poptávka z webu → kontakt, Hovory nebo schůzka (2026-12-01).
 *
 * 1. Každá poptávka hned po příjmu dostane kontakt v Kontaktech (telefon
 *    a e-mail), ne jen ta s webem firmy kvůli rozboru (R-158).
 * 2. Z inboxu Poptávky jde poptávku přesunout do Hovorů (termín hovoru), nebo
 *    z ní rovnou naplánovat schůzku. Obojí je pak v kalendáři: řádek Hovorů
 *    s termínem kalendář čte sám, schůzka je kalendářní událost s dvojicí
 *    v Hovorech (R-010). Poptávka (nepotvrzená zakázka) se přitom smaže, její
 *    text jde do poznámky řádku v Hovorech. Zakázka z něj pak vznikne
 *    převodem v Hovorech jako dosud.
 */

/** Najde nebo založí kontakt k poptávce a naváže ho na ni. Nikdy nevyhazuje. */
export async function linkWebLeadContact(
  projectId: string,
  lead: { name: string; email: string | null; phone: string | null },
): Promise<string | null> {
  try {
    // Údaje z veřejného formuláře nikdo neověřil: existujícímu kontaktu se nic
    // nedoplní, jen se najde (stejně jako u rozboru firmy, R-158).
    const contactId = await ensureContact({
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      source: 'web',
      fillMissing: false,
    })
    if (contactId === null) return null
    await adminDb`UPDATE projects SET contact_id = ${contactId} WHERE id = ${projectId} AND contact_id IS NULL`
    return contactId
  } catch (err) {
    console.error('[poptávky] kontakt k poptávce se nepodařilo založit:', err instanceof Error ? err.message.slice(0, 120) : 'unknown')
    return null
  }
}

type PendingLead = {
  id: string
  client_name: string
  client_email: string | null
  client_phone: string | null
  service_type: string | null
  description: string | null
  created_at: string | Date
  lead_origin: string | null
  contact_id: string | null
  event_id: string | null
}

async function loadPending(projectId: string): Promise<PendingLead | null> {
  const rows = await adminDb<PendingLead>`
    SELECT p.id::text, p.client_name, p.client_email, p.client_phone, p.service_type, p.description,
           p.created_at, p.lead_origin, p.contact_id::text AS contact_id, e.id::text AS event_id
      FROM projects p
      LEFT JOIN LATERAL (
        SELECT id FROM calendar_events WHERE project_id = p.id ORDER BY starts_at LIMIT 1
      ) e ON true
     WHERE p.id = ${projectId} AND p.lead_pending
  `
  return rows[0] ?? null
}

/** Text poptávky do poznámky v Hovorech: odkud, kdy, co a zpráva klienta. */
export function webLeadNote(lead: Pick<PendingLead, 'lead_origin' | 'created_at' | 'service_type' | 'description'>): string {
  const cfg = LEAD_ORIGINS[toLeadOrigin(lead.lead_origin)]
  const when = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric',
  }).format(new Date(lead.created_at))
  const head = `Poptávka z ${cfg.domain ?? cfg.name} (${when})${lead.service_type ? `: ${lead.service_type}` : ''}`
  return [head, lead.description?.trim() || null].filter(Boolean).join('\n\n').slice(0, 4000)
}

/**
 * Co potřebuje formulář schůzky z poptávky (R-177, SC02): kontakt poptávky
 * (založí se, když chybí) a termín z objednávky, který se upraví na schůzku.
 */
export type WebLeadForMeeting = {
  contactId: string | null
  /** Termín z objednávky; schůzka ho upraví, nezakládá druhý (R-176). */
  eventId: string | null
  name: string
  email: string | null
  phone: string | null
}

export async function webLeadForMeeting(projectId: string): Promise<WebLeadForMeeting | null> {
  const lead = await loadPending(projectId)
  if (lead === null) return null
  const contactId =
    lead.contact_id ?? (await linkWebLeadContact(projectId, { name: lead.client_name, email: lead.client_email, phone: lead.client_phone }))
  return { contactId, eventId: lead.event_id, name: lead.client_name, email: lead.client_email, phone: lead.client_phone }
}

export type HandoffResult = { ok: true; leadId: string } | { ok: false; error: string }

const GONE = 'Poptávka už mezi poptávkami není. Obnovte prosím stránku.'
const OVERLAP = 'Tento termín se překrývá s jinou událostí v kalendáři. Vyberte prosím jiný čas.'

/**
 * Poptávka → Hovory s termínem hovoru. Poptávka s termínem z objednávky
 * (`bookingPostHandler`) už událost v kalendáři má: ta se stane dvojicí
 * nového řádku v Hovorech a posune se na zvolený čas. Jinak řádek v Hovorech
 * stačí — kalendář čte Hovory s termínem sám (`lib/admin/calendar.ts`).
 *
 * Smazání poptávky a založení řádku v Hovorech je jeden příkaz, takže dvojklik
 * nezaloží dva řádky.
 */
export async function moveWebLeadToCalls(projectId: string, startsAt: string): Promise<HandoffResult> {
  const lead = await loadPending(projectId)
  if (lead === null) return { ok: false, error: GONE }

  const contactId =
    lead.contact_id ?? (await linkWebLeadContact(projectId, { name: lead.client_name, email: lead.client_email, phone: lead.client_phone }))
  const leadId = randomUUID()
  const { date, time } = isoToPragueDateAndTime(startsAt)

  const move = q`
    WITH gone AS (
      DELETE FROM projects WHERE id = ${projectId} AND lead_pending RETURNING id
    ),
    ld AS (
      INSERT INTO client_leads (
        id, company_name, phone, email, lead_status,
        next_action, next_action_date, next_action_time, next_action_type,
        notes, contact_id, calendar_event_id
      )
      SELECT ${leadId}::uuid, ${lead.client_name}, ${lead.client_phone}, ${lead.client_email}, 'warm',
             'Zavolat kvůli poptávce', ${date}::date, ${time}::time, 'call',
             ${webLeadNote(lead)}, ${contactId}::uuid, ${lead.event_id}::uuid
        FROM gone
      RETURNING id
    )
    SELECT id::text FROM ld
  `
  // Termín z objednávky se stane dvojicí řádku v Hovorech (R-010) a posune se
  // na zvolený čas se stejnou délkou. Jen když řádek opravdu vznikl.
  const pairEvent = q`
    UPDATE calendar_events
       SET lead_id = ${leadId}::uuid,
           starts_at = ${startsAt}::timestamptz,
           ends_at = ${startsAt}::timestamptz + (ends_at - starts_at)
     WHERE id = ${lead.event_id}::uuid
       AND EXISTS (SELECT 1 FROM client_leads WHERE id = ${leadId}::uuid)
  `

  let rows: Record<string, unknown>[]
  try {
    ;[rows] = await adminDb.batch(lead.event_id ? [move, pairEvent] : [move])
  } catch (err) {
    if ((err as { code?: string })?.code === '23P01') return { ok: false, error: OVERLAP }
    throw err
  }
  if (rows.length === 0) return { ok: false, error: GONE }
  return { ok: true, leadId }
}

/**
 * Schůzku z poptávky zakládá okno kalendáře (nová událost, nebo úprava
 * termínu z objednávky) a tím vzniká i řádek v Hovorech. Tady se k němu
 * připíše text poptávky a kontakt a poptávka se smaže.
 */
export async function finishWebLeadMeeting(projectId: string, eventId: string): Promise<HandoffResult> {
  const lead = await loadPending(projectId)
  if (lead === null) return { ok: false, error: GONE }
  const note = webLeadNote(lead)

  const [rows] = await adminDb.batch([
    q`
      WITH gone AS (
        DELETE FROM projects WHERE id = ${projectId} AND lead_pending RETURNING id
      ),
      ld AS (
        UPDATE client_leads cl
           SET notes = CASE WHEN coalesce(cl.notes, '') = '' THEN ${note} ELSE cl.notes || E'\n\n' || ${note} END,
               contact_id = coalesce(cl.contact_id, ${lead.contact_id}::uuid),
               lead_status = CASE WHEN cl.lead_status = 'cold' THEN 'warm' ELSE cl.lead_status END,
               updated_at = now()
         WHERE EXISTS (SELECT 1 FROM gone)
           AND (cl.calendar_event_id = ${eventId}::uuid
                OR cl.id = (SELECT lead_id FROM calendar_events WHERE id = ${eventId}::uuid))
        RETURNING cl.id
      )
      SELECT (SELECT id::text FROM ld LIMIT 1) AS lead_id, (SELECT count(*) FROM gone)::int AS gone
    `,
  ])
  const row = rows[0] as { lead_id: string | null; gone: number } | undefined
  if (!row || row.gone === 0) return { ok: false, error: GONE }
  if (!row.lead_id) {
    // Událost nemá řádek v Hovorech (nemělo by nastat, kalendář ho zakládá
    // vždy). Poptávka je pryč, text se nesmí ztratit — dostane vlastní řádek.
    const leadId = randomUUID()
    await adminDb`
      INSERT INTO client_leads (id, company_name, phone, email, lead_status, next_action, next_action_type, notes, contact_id, calendar_event_id)
      VALUES (${leadId}::uuid, ${lead.client_name}, ${lead.client_phone}, ${lead.client_email}, 'warm',
              'Schůzka z poptávky', 'meeting', ${note}, ${lead.contact_id}::uuid, ${eventId}::uuid)
    `
    return { ok: true, leadId }
  }
  return { ok: true, leadId: row.lead_id }
}
