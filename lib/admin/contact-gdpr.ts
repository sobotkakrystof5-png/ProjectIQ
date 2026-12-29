import 'server-only'
import { adminDb, batchTolerant, q, type AdminRow } from '@/lib/admin/db'
import { deleteMeetingInGoogle } from '@/lib/admin/meetings/google'
import { eraseContactContracts } from '@/lib/admin/contracts/gdpr'
import { deleteTeamMeetingInGoogle } from '@/lib/team/meetings'
import { pushSoon } from '@/lib/admin/newsletter/sync'

/**
 * GDPR kontaktu v adminu (plán Z3, R-172 D-Z2–D-Z4).
 *
 * Výmaz dělá jediná funkce v databázi `admin_erase_contact` (migrace 156):
 * kontakt i se sloučenými, Hovory, AI asistent, Voice a údaje klienta
 * v zakázkách a kalendáři. Zakázky se anonymizují (peníze zůstanou),
 * vystavené faktury se nemění. Tady jen zbývá smazat schůzky v Googlu,
 * na které databáze nedosáhne.
 *
 * Cold calling (R-179, migrace 167): firma, kterou kontakt má z obvolávání,
 * se smaže celá i s hovory (i stav Nevolat), ve stejné transakci a dřív, než
 * zmizí vazby na kontakt a Hovory. Její čísla se předtím přičtou do souhrnu.
 *
 * Reklamy (R-206, RK06): přiřazení k reklamě se smaže ve stejné transakci před
 * výmazem kontaktu (jinak by po smazaných Hovorech zůstalo s `fbclid`).
 * Smlouvy (SM07, migrace 190): koncepty kontaktu se smažou, podepsané zůstanou
 * jako doklad o smluvním vztahu, jen bez AI chatu. Běží před hlavním výmazem,
 * dokud vazby na kontakt a zakázky platí; bez migrace 190 se přeskočí.
 *
 * Tým (R-214, TM10, migrace 204): `team.erase_for_contact` v téže dávce před
 * hlavním výmazem smaže hovory týmu, zápisy práce a úkoly u zakázek kontaktu
 * zbaví textu a souborů (čas a čísla zůstanou) a vrátí schůzky týmu; jejich
 * události v Googlu se smažou tokenem toho člověka, ne Kryštofovým.
 *
 * Newsletter (R-215, migrace 207): odběr pod e-mailem kontaktu se smaže celý
 * i se záznamem o souhlasu a kliknutími a zařadí se k výmazu v Ecomailu (R-217);
 * když Ecomail neodpoví, zkusí to hodinová synchronizace znovu. Běžné odhlášení
 * dělá stránka Newsletter, ne výmaz.
 *
 * Export čte tytéž tabulky. Každá skupina je samostatný dotaz v jedné dávce,
 * a když tabulka na databázi chybí, skupina je prázdná a zbytek projde.
 */

export type EraseResult =
  | { ok: true; counts: Record<string, number>; googleFailed: number }
  | { ok: false; error: string }

export type EraseDeps = {
  deleteGoogle?: (id: string) => Promise<void>
  /** Smazání schůzky týmu v Googlu člověka (TM10). */
  deleteTeamGoogle?: (memberId: string, id: string) => Promise<void>
  /** Předání výmazu do Ecomailu (R-217). */
  pushNewsletter?: () => Promise<void>
}

type TeamMeetingRef = { member: string; google: string }

function teamMeetingsOf(raw: unknown): TeamMeetingRef[] {
  const list = raw && typeof raw === 'object' ? (raw as { meetings?: unknown }).meetings : null
  if (!Array.isArray(list)) return []
  return list
    .map((m) => (m && typeof m === 'object' ? (m as { member?: unknown; google?: unknown }) : {}))
    .filter((m): m is { member: string; google: string } => typeof m.member === 'string' && typeof m.google === 'string')
}

export async function eraseContact(contactId: string, deps: EraseDeps = {}): Promise<EraseResult> {
  let raw: Record<string, unknown>
  let coldLeads = 0
  let adsAttributions = 0
  let managedSites = 0
  let newsletter = 0
  let contracts = { drafts: 0, kept: 0 }
  let team: Record<string, unknown> = {}
  try {
    contracts = await eraseContactContracts(contactId)
  } catch (err) {
    console.error('[gdpr] výmaz konceptů smluv selhal', { code: (err as { code?: string })?.code ?? 'unknown' })
    return { ok: false, error: 'Výmaz se nepovedl, nic se nesmazalo. Zkuste to znovu.' }
  }
  try {
    // Reklamy (R-206, RK06): přiřazení k reklamě nese `fbclid` a ID leadu z formuláře Mety.
    // Tabulka je až od migrace 188; bez ní se krok vynechá, ať výmaz funguje dál.
    const [hasAds, hasSites, hasTeam, hasNewsletter, hasMailing, hasConsents] = await adminDb.batch([
      q`SELECT to_regclass('public.ads_attributions') IS NOT NULL AS ok`,
      q`SELECT to_regclass('public.managed_sites') IS NOT NULL AS ok`,
      q`SELECT to_regprocedure('team.erase_for_contact(uuid)') IS NOT NULL AS ok`,
      q`SELECT to_regclass('public.newsletter_ecomail_erase') IS NOT NULL AS ok`,
      q`SELECT to_regclass('public.mailing_messages') IS NOT NULL AS ok`,
      q`SELECT to_regclass('public.mailing_consents') IS NOT NULL AS ok`,
    ])
    const adsStep = hasAds[0]?.ok === true ? [adsAttributionsEraseQuery(contactId)] : []
    // Tým (migrace 204): dřív než admin_erase_contact, dokud zakázky nesou kontakt.
    const teamStep = hasTeam[0]?.ok === true ? [q`SELECT team.erase_for_contact(${contactId}::uuid) AS r`] : []
    // Správa webů (R-210, migrace 192): weby a deník odejdou s kontaktem kaskádou,
    // pravidelnou fakturu webu a její neodeslané koncepty (nesou jméno a adresu) smaže tenhle krok.
    const sitesStep = hasSites[0]?.ok === true ? sitesEraseQueries(contactId) : []
    // Newsletter (migrace 207): dřív než admin_erase_contact, dokud jsou znát adresy kontaktu.
    const newsStep = hasNewsletter[0]?.ok === true ? [newsletterEraseQuery(contactId)] : []
    // E-mailové vlny (R-216, migrace 208): zprávy pryč, zákaz posílání (`mailing_optouts`) zůstává,
    // jinak by člověku po výmazu mohl znovu přijít e-mail.
    // Doklady o souhlasu (R-220, migrace 214) odejdou taky, stejně jako u newsletteru.
    const mailStep = [
      ...(hasMailing[0]?.ok === true ? [mailingEraseQuery(contactId)] : []),
      ...(hasConsents[0]?.ok === true ? [consentsEraseQuery(contactId)] : []),
    ]
    const results = await adminDb.batch([
      ...adsStep,
      ...sitesStep,
      ...teamStep,
      ...newsStep,
      ...mailStep,
      q`SELECT admin_erase_cold_for_contact(${contactId}::uuid) AS n`,
      q`SELECT admin_erase_contact(${contactId}::uuid) AS r`,
    ])
    const beforeNews = adsStep.length + sitesStep.length + teamStep.length
    const [cold, erased] = results.slice(beforeNews + newsStep.length + mailStep.length)
    if (newsStep.length > 0) newsletter = results[beforeNews].length
    if (teamStep.length > 0) team = (results[adsStep.length + sitesStep.length][0]?.r as Record<string, unknown> | undefined) ?? {}
    if (adsStep.length > 0) adsAttributions = results[0].length
    if (sitesStep.length > 0) managedSites = Number(results[adsStep.length][0]?.n ?? 0)
    coldLeads = Number(cold[0]?.n ?? 0)
    raw = (erased[0]?.r as Record<string, unknown> | undefined) ?? {}
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === 'P0002') return { ok: false, error: 'Kontakt už neexistuje.' }
    if (code === '42883' || code === '42P01') return { ok: false, error: 'Výmaz zatím nejde: v databázi chybí migrace 156 nebo 167.' }
    console.error('[gdpr] výmaz kontaktu selhal', { code: code ?? 'unknown' })
    return { ok: false, error: 'Výmaz se nepovedl, nic se nesmazalo. Zkuste to znovu.' }
  }

  // Google: best effort. Schůzka v kalendáři Kryštofa nese jméno a e-mail klienta.
  // Schůzky týmu jsou v kalendáři člověka: maže je jeho token (Kryštofův by dostal 404).
  const teamMeetings = teamMeetingsOf(team)
  const teamIds = new Set(teamMeetings.map((m) => m.google))
  const google = (Array.isArray(raw.google_event_ids) ? (raw.google_event_ids as unknown[]).map(String) : []).filter((id) => !teamIds.has(id))
  const del = deps.deleteGoogle ?? ((id: string) => deleteMeetingInGoogle(id))
  let googleFailed = 0
  for (const id of google) {
    await del(id).catch(() => {
      googleFailed += 1
    })
  }
  const delTeam = deps.deleteTeamGoogle ?? deleteTeamMeetingInGoogle
  let teamGoogleFailed = 0
  for (const m of teamMeetings) {
    await delTeam(m.member, m.google).catch(() => {
      teamGoogleFailed += 1
    })
  }
  googleFailed += teamGoogleFailed
  if (googleFailed > 0) console.error('[gdpr] smazání v Google Kalendáři selhalo', { count: googleFailed, team: teamGoogleFailed })

  const counts: Record<string, number> = {}
  for (const [key, value] of Object.entries(raw)) if (typeof value === 'number') counts[key] = value
  for (const [key, value] of Object.entries(team)) if (typeof value === 'number') counts[key] = value
  counts.google_events = google.length + teamMeetings.length - googleFailed
  counts.cold_leads = coldLeads
  counts.ads_attributions = adsAttributions
  counts.managed_sites = managedSites
  counts.newsletter = newsletter
  // Výmaz v Ecomailu hned, jinak ho z fronty vezme hodinová synchronizace.
  if (newsletter > 0) await (deps.pushNewsletter ?? pushSoon)()
  counts.contract_drafts = contracts.drafts
  counts.contracts_kept = contracts.kept
  return { ok: true, counts, googleFailed }
}

/**
 * Přiřazení k reklamě u kontaktu, jeho sloučených, jeho řádků v Hovorech
 * a poptávek z webu, i těch navázaných jen e-mailem nebo telefonem (stejně
 * jako výmaz Hovorů v `admin_erase_contact` a export).
 */
function adsAttributionsEraseQuery(contactId: string) {
  return q`
    WITH fam AS (
      SELECT f.id, lower(f.email) AS email, f.phone FROM contacts f
       WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
          OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
    )
    DELETE FROM ads_attributions a
     WHERE a.contact_id IN (SELECT id FROM fam)
        OR a.client_lead_id IN (SELECT l.id FROM client_leads l
                                 WHERE l.contact_id IN (SELECT id FROM fam)
                                    OR lower(l.email) IN (SELECT email FROM fam WHERE email IS NOT NULL)
                                    OR l.phone IN (SELECT phone FROM fam WHERE phone IS NOT NULL))
        OR a.web_lead_id IN (SELECT p.id FROM projects p
                              WHERE p.contact_id IN (SELECT id FROM fam)
                                 OR lower(p.client_email) IN (SELECT email FROM fam WHERE email IS NOT NULL)
                                 OR p.client_phone IN (SELECT phone FROM fam WHERE phone IS NOT NULL))
    RETURNING a.id`
}

/**
 * Odběr newsletteru pod kteroukoli adresou kontaktu a jeho sloučených. Adresa, kterou
 * má i jiný kontakt, zůstává: nejde říct, čí odběr je (stejně jako výmaz Hovorů).
 */
function newsletterEraseQuery(contactId: string) {
  return q`
    WITH fam AS (
      SELECT f.id, lower(f.email) AS email FROM contacts f
       WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
          OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
    ), mine AS (
      SELECT email FROM fam WHERE email IS NOT NULL
      UNION SELECT a.value FROM contact_addresses a WHERE a.kind = 'email' AND a.contact_id IN (SELECT id FROM fam)
    ), gone AS (
      DELETE FROM newsletter_subscribers s
       WHERE s.email IN (SELECT email FROM mine)
         AND NOT EXISTS (SELECT 1 FROM contacts o WHERE lower(o.email) = s.email AND o.id NOT IN (SELECT id FROM fam))
         AND NOT EXISTS (SELECT 1 FROM contact_addresses b WHERE b.kind = 'email' AND b.value = s.email AND b.contact_id NOT IN (SELECT id FROM fam))
      RETURNING s.id, s.email, s.ecomail_synced_at
    ), queued AS (
      INSERT INTO newsletter_ecomail_erase (email) SELECT email FROM gone WHERE ecomail_synced_at IS NOT NULL ON CONFLICT (email) DO NOTHING
    )
    SELECT id FROM gone`
}

/** Zprávy z e-mailových vln, stejné pravidlo pro sdílenou adresu jako u newsletteru. */
function mailingEraseQuery(contactId: string) {
  return q`
    WITH fam AS (
      SELECT f.id, lower(f.email) AS email FROM contacts f
       WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
          OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
    ), mine AS (
      SELECT email FROM fam WHERE email IS NOT NULL
      UNION SELECT a.value FROM contact_addresses a WHERE a.kind = 'email' AND a.contact_id IN (SELECT id FROM fam)
    )
    DELETE FROM mailing_messages s
     WHERE s.email IN (SELECT email FROM mine)
       AND NOT EXISTS (SELECT 1 FROM contacts o WHERE lower(o.email) = s.email AND o.id NOT IN (SELECT id FROM fam))
       AND NOT EXISTS (SELECT 1 FROM contact_addresses b WHERE b.kind = 'email' AND b.value = s.email AND b.contact_id NOT IN (SELECT id FROM fam))
    RETURNING s.id`
}

/** Souhlasy s e-maily (R-220), stejné pravidlo pro sdílenou adresu. */
function consentsEraseQuery(contactId: string) {
  return q`
    WITH fam AS (
      SELECT f.id, lower(f.email) AS email FROM contacts f
       WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
          OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
    ), mine AS (
      SELECT email FROM fam WHERE email IS NOT NULL
      UNION SELECT a.value FROM contact_addresses a WHERE a.kind = 'email' AND a.contact_id IN (SELECT id FROM fam)
    )
    DELETE FROM mailing_consents s
     WHERE s.email IN (SELECT email FROM mine)
       AND NOT EXISTS (SELECT 1 FROM contacts o WHERE lower(o.email) = s.email AND o.id NOT IN (SELECT id FROM fam))
       AND NOT EXISTS (SELECT 1 FROM contact_addresses b WHERE b.kind = 'email' AND b.value = s.email AND b.contact_id NOT IN (SELECT id FROM fam))
    RETURNING s.id`
}

/**
 * Weby ve správě (R-210): počet pro souhrn, pak neodeslané koncepty a pravidelná
 * faktura webů kontaktu a jeho sloučených. Weby samy a deník smaže kaskáda s řádkem kontaktu.
 */
function sitesEraseQueries(contactId: string) {
  return [
    q`SELECT count(*)::int AS n FROM managed_sites
       WHERE contact_id IN (SELECT f.id FROM contacts f
               WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
                  OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid))`,
    q`WITH fam AS (SELECT f.id FROM contacts f
                    WHERE f.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
                       OR f.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)),
           rec AS (SELECT invoice_recurring_id AS id FROM managed_sites
                    WHERE invoice_recurring_id IS NOT NULL AND contact_id IN (SELECT id FROM fam)),
           drafts AS (DELETE FROM invoice_drafts WHERE recurring_id IN (SELECT id FROM rec) AND status <> 'issued' RETURNING 1)
      DELETE FROM invoice_recurring WHERE id IN (SELECT id FROM rec) RETURNING id`,
  ]
}

export type ContactExport = {
  exportedAt: string
  note: string
  contacts: AdminRow[]
  sections: Record<string, AdminRow[]>
}

/** Všechno, co o člověku admin drží, jako jeden JSON (právo na přístup a přenositelnost, čl. 15 a 20). */
export async function exportContactData(contactId: string): Promise<ContactExport | null> {
  const [family] = await adminDb.batch([
    q`SELECT to_jsonb(c) AS row, c.id, lower(c.email) AS email, c.phone
        FROM contacts c
       WHERE c.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)
          OR c.merged_into = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactId}::uuid)`,
  ])
  if (family.length === 0) return null
  const ids = family.map((r) => String(r.id))
  const emails = family.map((r) => r.email).filter((v): v is string => typeof v === 'string' && v !== '')
  const phones = family.map((r) => r.phone).filter((v): v is string => typeof v === 'string' && v !== '')

  // Síť kontaktů (R-199): všechny adresy kontaktu jdou do exportu; hledá se
  // i podle nich, kromě těch, které má i jiný kontakt (stejně jako výmaz).
  const [addressRows] = await batchTolerant([
    q`SELECT jsonb_build_object('kind', a.kind, 'value', a.value, 'source', a.source,
            'first_seen_at', a.first_seen_at, 'last_seen_at', a.last_seen_at) AS row,
            a.kind, a.value,
            NOT EXISTS (SELECT 1 FROM contact_addresses b WHERE b.kind = a.kind AND b.value = a.value AND NOT b.contact_id = ANY(${ids}::uuid[]))
              AND NOT EXISTS (SELECT 1 FROM contacts o WHERE NOT o.id = ANY(${ids}::uuid[])
                                AND ((a.kind = 'email' AND lower(o.email) = a.value) OR (a.kind = 'phone' AND o.phone = a.value))) AS own
        FROM contact_addresses a WHERE a.contact_id = ANY(${ids}::uuid[]) ORDER BY a.kind, a.value`,
  ])
  for (const r of addressRows ?? []) {
    if (r.own !== true) continue
    const list = r.kind === 'phone' ? phones : emails
    if (!list.includes(String(r.value))) list.push(String(r.value))
  }

  const names = [
    'hovory', 'poznamky_k_hovorum', 'zakazky', 'konzultace', 'kalendar', 'dotazniky',
    'pozadavky', 'zpravy_o_praci', 'faktury', 'od_ai_asistenta', 'hovory_ai_asistenta',
    'ai_leady', 'schuzky_voice', 'rozbory_firmy', 'nabidky', 'pamet',
    'cold_calling_firmy', 'cold_calling_hovory', 'ukazka_poslana_znovu', 'reklamy',
    'smlouvy', 'povinnosti_ze_smluv', 'weby_ve_sprave', 'denik_spravy', 'zpravy_o_webu',
    'tym_hovory', 'tym_zapisy_prace', 'tym_ukoly', 'tym_schuzky', 'newsletter', 'emaily_z_vln', 'newsletter_aktivita',
    'warm_calls', 'souhlasy_s_emaily', 'newsletter_prevedeno',
  ] as const
  const results = await batchTolerant([
    q`SELECT to_jsonb(l) AS row FROM client_leads l
       WHERE l.contact_id = ANY(${ids}::uuid[]) OR lower(l.email) = ANY(${emails}::text[]) OR l.phone = ANY(${phones}::text[])`,
    q`SELECT to_jsonb(n) AS row FROM lead_notes n JOIN client_leads l ON l.id = n.lead_id
       WHERE l.contact_id = ANY(${ids}::uuid[]) OR lower(l.email) = ANY(${emails}::text[]) OR l.phone = ANY(${phones}::text[])`,
    q`SELECT to_jsonb(p) - 'public_token' - 'survey_token' AS row FROM projects p
       WHERE p.contact_id = ANY(${ids}::uuid[]) OR lower(p.client_email) = ANY(${emails}::text[]) OR p.client_phone = ANY(${phones}::text[])`,
    q`SELECT to_jsonb(s) AS row FROM consultation_slots s
       WHERE s.contact_id = ANY(${ids}::uuid[]) OR lower(s.client_email) = ANY(${emails}::text[])
          OR s.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))`,
    q`SELECT jsonb_build_object('title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'meet_url', e.meet_url,
            'invite_to', e.invite_to, 'invite_sent_at', e.invite_sent_at, 'meeting_phone', e.meeting_phone, 'client_note', e.client_note) AS row
        FROM calendar_events e
       WHERE lower(e.invite_to) = ANY(${emails}::text[]) OR e.meeting_phone = ANY(${phones}::text[])
          OR e.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))
          OR e.lead_id IN (SELECT id FROM client_leads WHERE contact_id = ANY(${ids}::uuid[]) OR lower(email) = ANY(${emails}::text[]) OR phone = ANY(${phones}::text[]))`,
    q`SELECT to_jsonb(s) - 'id' AS row FROM project_surveys s
       WHERE s.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))`,
    q`SELECT jsonb_build_object('created_at', r.created_at, 'source', r.source, 'text', r.raw_text, 'status', r.status) AS row FROM client_requests r
       WHERE r.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))`,
    q`SELECT jsonb_build_object('created_at', a.created_at, 'title', a.title, 'body', a.body) AS row FROM project_activity a
       WHERE a.status = 'published' AND a.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))`,
    q`SELECT jsonb_build_object('number', i.number, 'issued_on', i.issued_on, 'amount', i.amount, 'currency', i.currency,
            'client_name', i.client_name, 'client_email', i.client_email, 'status', i.status) AS row FROM invoices i
       WHERE i.contact_id = ANY(${ids}::uuid[])
          OR i.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))`,
    q`SELECT to_jsonb(o) - 'research' AS row FROM outreach_leads o
       WHERE o.contact_id = ANY(${ids}::uuid[]) OR lower(o.email) = ANY(${emails}::text[]) OR o.phone = ANY(${phones}::text[])`,
    q`SELECT jsonb_build_object('called_at', c.called_at, 'result', c.result, 'summary', c.summary, 'transcript', c.transcript) AS row FROM outreach_calls c
       WHERE c.lead_external_id IN (SELECT external_id FROM outreach_leads
              WHERE contact_id = ANY(${ids}::uuid[]) OR lower(email) = ANY(${emails}::text[]) OR phone = ANY(${phones}::text[]))`,
    q`SELECT to_jsonb(a) - 'score_breakdown' - 'communication_strategy' AS row FROM agent_leads a
       WHERE a.contact_id = ANY(${ids}::uuid[]) OR lower(a.client_email) = ANY(${emails}::text[]) OR a.client_phone = ANY(${phones}::text[])`,
    q`SELECT jsonb_build_object('title', m.title, 'started_at', m.started_at, 'summary', m.summary,
            'transcript', (SELECT jsonb_agg(jsonb_build_object('strana', t.track, 'text', t.text) ORDER BY t.start_ms)
                             FROM voice_meeting_turns t WHERE t.meeting_id = m.id AND t.text IS NOT NULL)) AS row
        FROM voice_meetings m WHERE m.contact_id = ANY(${ids}::uuid[])`,
    q`SELECT jsonb_build_object('created_at', r.created_at, 'status', r.status, 'result', r.result) AS row FROM offer_research r
       WHERE r.contact_id = ANY(${ids}::uuid[])`,
    q`SELECT jsonb_build_object('created_at', o.created_at, 'status', o.status, 'company', o.company, 'variants', o.variants, 'sent_at', o.sent_at) AS row
        FROM offer_proposals o WHERE o.contact_id = ANY(${ids}::uuid[])`,
    q`SELECT jsonb_build_object('created_at', m.created_at, 'kind', m.kind, 'text', m.text) AS row FROM project_memory m
       WHERE (m.scope = 'contact' AND m.ref_id = ANY(${ids}::uuid[]))
          OR (m.scope = 'project' AND m.ref_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[])))`,
    // Cold calling (R-179): firma a každý hovor s ní; stav před hovorem (jen pro Zpět) ne.
    q`SELECT to_jsonb(x) AS row FROM (
        SELECT l.company, l.contact_name, l.phone, l.email, l.website, l.ico, l.city, l.industry, l.note,
               l.status, l.attempts, l.last_call_at, l.next_call_at, l.meeting_at, l.meeting_outcome, l.created_at
          FROM cold_leads l
         WHERE l.contact_id = ANY(${ids}::uuid[]) OR l.phone = ANY(${phones}::text[]) OR lower(l.email) = ANY(${emails}::text[])
            OR l.client_lead_id IN (SELECT id FROM client_leads
                                     WHERE contact_id = ANY(${ids}::uuid[]) OR lower(email) = ANY(${emails}::text[]) OR phone = ANY(${phones}::text[]))) x`,
    q`SELECT jsonb_build_object('company', l.company, 'called_at', c.called_at, 'outcome', c.outcome, 'note', c.note,
            'duration_s', c.duration_s) AS row
        FROM cold_calls c JOIN cold_leads l ON l.id = c.lead_id
       WHERE l.contact_id = ANY(${ids}::uuid[]) OR l.phone = ANY(${phones}::text[]) OR lower(l.email) = ANY(${emails}::text[])
          OR l.client_lead_id IN (SELECT id FROM client_leads
                                   WHERE contact_id = ANY(${ids}::uuid[]) OR lower(email) = ANY(${emails}::text[]) OR phone = ANY(${phones}::text[]))
       ORDER BY c.called_at`,
    // Ukázka webu poslaná znovu z AI asistenta (migrace 178).
    q`SELECT jsonb_build_object('sent_at', r.sent_at, 'to_email', r.to_email, 'subject', r.subject, 'demo_url', r.demo_url) AS row
        FROM outreach_demo_resends r
       WHERE r.outreach_lead_id IN (SELECT id FROM outreach_leads
              WHERE contact_id = ANY(${ids}::uuid[]) OR lower(email) = ANY(${emails}::text[]) OR phone = ANY(${phones}::text[]))
       ORDER BY r.sent_at`,
    // Z které reklamy člověk přišel (R-206, RK06): kampaň, ID reklamy, značky z odkazu, ID leadu z formuláře Mety.
    q`SELECT jsonb_build_object('captured_at', a.captured_at, 'source', a.source, 'campaign', c.name, 'campaign_id', a.campaign_ext,
            'adset_id', a.adset_ext, 'ad_id', a.ad_ext, 'utm', a.utm, 'fbclid', a.fbclid, 'meta_lead_id', a.external_lead_id) AS row
        FROM ads_attributions a
        LEFT JOIN ads_campaigns c ON c.account_id = a.account_id AND c.external_id = a.campaign_ext
       WHERE a.contact_id = ANY(${ids}::uuid[])
          OR a.client_lead_id IN (SELECT id FROM client_leads WHERE contact_id = ANY(${ids}::uuid[]) OR lower(email) = ANY(${emails}::text[]) OR phone = ANY(${phones}::text[]))
          OR a.web_lead_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))
       ORDER BY a.captured_at`,
    // Smlouvy (SM07, migrace 190): údaje a text podepsané nebo aktuální verze, povinnosti.
    q`SELECT jsonb_build_object('number', c.number, 'title', c.title, 'kind', c.kind, 'status', c.status,
            'counterparty', c.counterparty, 'valid_from', c.valid_from, 'valid_to', c.valid_to,
            'signed_at', c.signed_at, 'sent_at', c.sent_at, 'sent_to', c.sent_to,
            'fields', v.fields, 'articles', v.articles) AS row
        FROM contracts c
        LEFT JOIN contract_versions v ON v.id = coalesce(c.signed_version_id, c.current_version_id)
       WHERE c.contact_id = ANY(${ids}::uuid[])
          OR lower(c.counterparty->>'email') = ANY(${emails}::text[])
          OR c.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))
       ORDER BY c.created_at`,
    q`SELECT jsonb_build_object('contract', coalesce(c.number, c.title), 'party', o.party, 'title', o.title, 'detail', o.detail,
            'due_on', o.due_on, 'status', o.status) AS row
        FROM contract_obligations o JOIN contracts c ON c.id = o.contract_id
       WHERE o.status <> 'dropped' AND (c.contact_id = ANY(${ids}::uuid[])
          OR lower(c.counterparty->>'email') = ANY(${emails}::text[])
          OR c.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[])))
       ORDER BY o.due_on NULLS LAST`,
    // Správa webů (R-210, migrace 192): weby a co se na nich dělalo.
    q`SELECT jsonb_build_object('name', s.name, 'url', s.url, 'status', s.status, 'monthly_price', s.monthly_price,
            'billing', s.billing, 'started_on', s.started_on, 'ended_on', s.ended_on, 'note', s.note,
            'report_email', s.report_email) AS row
        FROM managed_sites s WHERE s.contact_id = ANY(${ids}::uuid[]) ORDER BY s.created_at`,
    q`SELECT jsonb_build_object('web', s.name, 'done_on', w.done_on, 'kind', w.kind, 'text', w.text, 'minutes', w.minutes) AS row
        FROM site_work_log w JOIN managed_sites s ON s.id = w.site_id
       WHERE s.contact_id = ANY(${ids}::uuid[]) ORDER BY w.done_on`,
    // Měsíční zprávy o webu (R-213, migrace 194); bez otisku tokenu.
    q`SELECT jsonb_build_object('web', s.name, 'period', r.period, 'status', r.status, 'intro', r.intro,
            'sent_at', r.sent_at, 'sent_to', r.sent_to, 'data', r.data) AS row
        FROM site_reports r JOIN managed_sites s ON s.id = r.site_id
       WHERE s.contact_id = ANY(${ids}::uuid[]) ORDER BY r.period`,
    // Tým (R-214, TM10): hovory, zápisy práce a úkoly lidí z týmu u zakázek kontaktu, bez souborů.
    q`SELECT jsonb_build_object('called_at', c.called_at, 'direction', c.direction, 'minutes', c.minutes, 'summary', c.summary,
            'next_step', c.next_step, 'next_on', c.next_on, 'who', m.name) AS row
        FROM team.calls c LEFT JOIN team.members m ON m.id = c.member_id
       WHERE c.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))
       ORDER BY c.called_at`,
    q`SELECT jsonb_build_object('day', l.day, 'what', l.what, 'how', l.how, 'place', l.place, 'link', l.link, 'minutes', l.minutes, 'who', m.name) AS row
        FROM team.work_log l LEFT JOIN team.members m ON m.id = l.member_id
       WHERE l.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))
       ORDER BY l.day, l.created_at`,
    q`SELECT jsonb_build_object('title', t.title, 'brief', t.brief, 'due_on', t.due_on, 'status', t.status, 'who', m.name) AS row
        FROM team.tasks t LEFT JOIN team.members m ON m.id = t.member_id
       WHERE t.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))
       ORDER BY t.created_at`,
    q`SELECT jsonb_build_object('title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'invite_to', e.invite_to, 'who', m.name) AS row
        FROM calendar_events e JOIN team.members m ON m.id::text = to_jsonb(e) ->> 'organizer_member_id'
       WHERE lower(e.invite_to) = ANY(${emails}::text[])
          OR e.project_id IN (SELECT id FROM projects WHERE contact_id = ANY(${ids}::uuid[]) OR lower(client_email) = ANY(${emails}::text[]) OR client_phone = ANY(${phones}::text[]))
       ORDER BY e.starts_at`,
    // Newsletter (R-215, migrace 207): odběr i s doklady souhlasu.
    q`SELECT to_jsonb(s) - 'id' AS row FROM newsletter_subscribers s WHERE s.email = ANY(${emails}::text[]) ORDER BY s.confirmed_at`,
    // E-mailové vlny (R-216, migrace 208).
    q`SELECT jsonb_build_object('email', m.email, 'subject', w.subject, 'body', w.body, 'sent_at', m.sent_at,
            'clicked_at', m.clicked_at, 'replied_at', m.replied_at) AS row
        FROM mailing_messages m JOIN mailing_waves w ON w.id = m.wave_id
       WHERE m.email = ANY(${emails}::text[]) ORDER BY m.created_at`,
    q`SELECT jsonb_build_object('email', n.title, 'type', e.type, 'url', e.url, 'at', e.occurred_at) AS row
        FROM newsletter_events e JOIN newsletter_subscribers s ON s.id = e.subscriber_id
        JOIN newsletter_sends n ON n.kind = e.kind AND n.ecomail_id = e.ecomail_id
       WHERE s.email = ANY(${emails}::text[]) ORDER BY e.occurred_at`,
    // Warm Calls (R-219, migrace 213): hovory s ohřátým kontaktem. Výmaz dělá trigger na `client_leads`.
    q`SELECT jsonb_build_object('called_at', c.called_at, 'outcome', c.outcome, 'note', c.note, 'duration_s', c.duration_s) AS row
        FROM warm_calls c JOIN warm_leads w ON w.id = c.lead_id JOIN client_leads l ON l.id = w.client_lead_id
       WHERE l.contact_id = ANY(${ids}::uuid[]) OR lower(l.email) = ANY(${emails}::text[]) OR l.phone = ANY(${phones}::text[])
       ORDER BY c.called_at`,
    // Souhlas s obchodními e-maily (R-220, migrace 214), i odvolaný.
    q`SELECT to_jsonb(c) - 'id' AS row FROM mailing_consents c WHERE c.email = ANY(${emails}::text[]) ORDER BY c.given_at`,
    // Převod do Newsletteru (R-222, migrace 215). Výmaz: řádek odejde s kontaktem kaskádou.
    q`SELECT to_jsonb(n) - 'contact_id' AS row FROM newsletter_contacts n WHERE n.contact_id = ANY(${ids}::uuid[])`,
  ])

  const sections: Record<string, AdminRow[]> = { vsechny_adresy: (addressRows ?? []).map((r) => r.row as AdminRow) }
  names.forEach((name, i) => {
    sections[name] = (results[i] ?? []).map((r) => r.row as AdminRow)
  })
  return {
    exportedAt: new Date().toISOString(),
    note: 'Údaje, které o vás vede Kryštof Sobotka (VIZEON) ve svém systému ZakazIQ. Údaje z klientského prostoru se exportují zvlášť.',
    contacts: family.map((r) => r.row as AdminRow),
    sections,
  }
}

/** Denní úklid (cron client-retention): firmy od Growth OS, jejich kontakty, předávací dokumenty. */
export async function purgeContactRetention(): Promise<Record<string, number> | null> {
  try {
    const rows = await adminDb<{ r: Record<string, number> }>`SELECT purge_contact_retention() AS r`
    return rows[0]?.r ?? null
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === '42883' || code === '42P01') return null
    throw err
  }
}

/**
 * Denní úklid cold callingu (cron client-retention, R-179, migrace 167): nezájem,
 * vzdané a špatné číslo po 12 měsících od posledního hovoru pryč, z Nevolat jen
 * telefon. Čísla se předtím přičtou do `cold_stats_monthly`.
 */
export async function purgeColdRetention(): Promise<Record<string, number> | null> {
  try {
    const rows = await adminDb<{ r: Record<string, number> }>`SELECT purge_cold_retention() AS r`
    return rows[0]?.r ?? null
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === '42883' || code === '42P01') return null
    throw err
  }
}
