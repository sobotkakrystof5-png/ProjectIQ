import 'server-only'
import { adminDb, q, type AdminRow } from '@/lib/admin/db'
import { ensureContact } from '@/lib/admin/contacts'
import { absorbIntoContact, syncOutreachContact } from '@/lib/admin/contact-sync'
import type { BlockReason } from '@/lib/admin/mailing/model'
import { PEOPLE_CTE } from '@/lib/admin/mailing/people'
import { isMailingReady } from '@/lib/admin/mailing/store'
import { KEEP_AFTER_UNSUBSCRIBE_YEARS } from './model'
import { deleteSubscriber, isNewsletterReady } from './store'
import { RECORDED_CONSENT, type NewsletterMark, type TransferResult, type TransferSource, type WaitingContact } from './transfer-model'

/**
 * Kontakty převedené do Newsletteru (R-222, migrace 215). Kontakt zůstává v Kontaktech,
 * tady je na něj jen vazba. Kdo má zapsaný souhlas (R-220), stane se odběratelem a jde do
 * Ecomailu; ostatní čekají a nic jim nechodí. Zánik souhlasu hlídá trigger v databázi.
 */

const PARALLEL = 5
let ready = false
/** Bez migrace 215 (a 209, 214) se převod nikde nenabídne. */
export async function isTransferReady(): Promise<boolean> {
  if (ready) return true
  if (!(await isNewsletterReady()) || !(await isMailingReady())) return false
  const rows = await adminDb`SELECT to_regclass('public.newsletter_contacts') IS NOT NULL AS ok`
  ready = (rows[0] as { ok: boolean } | undefined)?.ok === true
  return ready
}
/** Jen pro testy. */
export function resetTransferReadyForTests(): void {
  ready = false
}

/** Převedený řádek a jeho kontakt (sloučený vede na svůj cíl). Jméno i e-mail jsou vždy z kontaktu. */
const MEMBERS = `
  members AS (
    SELECT n.contact_id, n.source, n.added_at, c.id AS root_id, c.display_name, c.company, lower(btrim(c.email)) AS email
      FROM newsletter_contacts n
      JOIN contacts k ON k.id = n.contact_id
      JOIN contacts c ON c.id = coalesce(k.merged_into, k.id)
  )`

// ─── Souhlas → odběr ─────────────────────────────────────────────────────────

/** Převedené s platným souhlasem zapíše mezi odběratele. Jde pouštět opakovaně. */
const PROMOTE = {
  text: `WITH ${PEOPLE_CTE}, ${MEMBERS}
    INSERT INTO newsletter_subscribers (email, website, source, consent_version, consent_text, requested_at, confirmed_at, mailing_consent_id)
    SELECT DISTINCT ON (m.email) m.email,
           (SELECT left(btrim(o.website), 300) FROM outreach_leads o WHERE o.contact_id = m.root_id AND nullif(btrim(o.website), '') IS NOT NULL LIMIT 1),
           m.source, $1::text,
           left(CASE p.basis WHEN 'client' THEN 'Klient. Jak mohl nabídky odmítnout: ' || p.answer
                             ELSE 'Otázka: ' || p.question || E'\\nOdpověď: ' || p.answer END, 2000),
           p.given_at, p.given_at, p.id
      FROM members m JOIN mailing_consents p ON p.email = m.email AND p.revoked_at IS NULL
     WHERE NOT EXISTS (SELECT 1 FROM blocked b WHERE b.email = m.email)
     ORDER BY m.email, m.added_at
    ON CONFLICT (email) DO NOTHING RETURNING email`,
  params: [RECORDED_CONSENT],
}

export async function promoteContacts(): Promise<number> {
  if (!(await isTransferReady())) return 0
  return (await adminDb.batch([PROMOTE]))[0].length
}

// ─── Převod ──────────────────────────────────────────────────────────────────

/** Firma od asistenta nebo řádek z Hovorů → kontakt. Kdo ho ještě nemá, dostane ho teď. */
async function contactFor(row: AdminRow, source: TransferSource): Promise<string | null> {
  if (source === 'ai-asistent') return syncOutreachContact(String(row.id))
  const email = (row.email as string | null) ?? null
  const phone = (row.phone as string | null) ?? null
  const linked = (row.contact_id as string | null) ?? null
  if (linked) {
    await absorbIntoContact(linked, { email, phone }, undefined, 'hovory')
    return linked
  }
  const name = (row.contact_name as string | null)?.trim() || null
  const id = await ensureContact({ name: name ?? String(row.company_name), company: String(row.company_name), email, phone, source: 'lead' })
  if (id) await adminDb`UPDATE client_leads SET contact_id = ${id}::uuid WHERE id = ${String(row.id)}::uuid AND contact_id IS NULL`
  return id
}

type Resolved = { contacts: string[]; noEmail: number; blocked: number }

/** Koho rovnou vynechat, tomu se kontakt kvůli newsletteru nezakládá. */
async function resolveContacts(source: TransferSource, ids: string[]): Promise<Resolved> {
  if (source === 'kontakty') return { contacts: ids, noEmail: 0, blocked: 0 }
  const from =
    source === 'hovory'
      ? { text: `WITH ${PEOPLE_CTE} SELECT l.id::text AS id, l.company_name, l.contact_name, l.email, l.phone, l.contact_id::text AS contact_id,
                        EXISTS (SELECT 1 FROM blocked b WHERE b.email = lower(btrim(l.email))) AS blocked
                   FROM client_leads l WHERE l.id = ANY($1::uuid[])`, params: [ids] }
      : { text: `WITH ${PEOPLE_CTE} SELECT o.id::text AS id, o.email, o.contact_id::text AS contact_id,
                        o.do_not_call OR EXISTS (SELECT 1 FROM blocked b WHERE b.email = lower(btrim(o.email))) AS blocked
                   FROM outreach_leads o WHERE o.id = ANY($1::uuid[])`, params: [ids] }
  const [rows] = await adminDb.batch([from])
  const out: Resolved = { contacts: [], noEmail: 0, blocked: 0 }
  const open = rows.filter((r) => {
    if (r.blocked === true) out.blocked++
    else if (!String(r.email ?? '').trim() && !r.contact_id) out.noEmail++
    else return true
    return false
  })
  for (let i = 0; i < open.length; i += PARALLEL) {
    for (const id of await Promise.all(open.slice(i, i + PARALLEL).map((r) => contactFor(r, source)))) id ? out.contacts.push(id) : out.noEmail++
  }
  return out
}

export async function transferContacts(source: TransferSource, ids: string[]): Promise<TransferResult> {
  const { contacts, noEmail, blocked } = await resolveContacts(source, [...new Set(ids)])
  const rows = (
    await adminDb.batch([
      {
        text: `WITH ${PEOPLE_CTE}
          SELECT DISTINCT c.id::text AS id, lower(btrim(c.email)) AS email,
                 EXISTS (SELECT 1 FROM blocked b WHERE b.email = lower(btrim(c.email))) AS blocked,
                 EXISTS (SELECT 1 FROM newsletter_contacts n JOIN contacts x ON x.id = n.contact_id WHERE coalesce(x.merged_into, x.id) = c.id)
                   OR EXISTS (SELECT 1 FROM newsletter_subscribers s WHERE s.email = lower(btrim(c.email))) AS already
            FROM contacts k JOIN contacts c ON c.id = coalesce(k.merged_into, k.id) WHERE k.id = ANY($1::uuid[])`,
        params: [contacts],
      },
    ])
  )[0]
  const result: TransferResult = { added: [], subscribed: 0, waiting: 0, noEmail, blocked, already: 0 }
  const fresh: { id: string; email: string }[] = []
  for (const r of rows) {
    if (!r.email) result.noEmail++
    else if (r.blocked === true) result.blocked++
    else if (r.already === true) result.already++
    else fresh.push({ id: String(r.id), email: String(r.email) })
  }
  if (fresh.length === 0) return result

  const [added, , subscribed] = await adminDb.batch([
    q`INSERT INTO newsletter_contacts (contact_id, source) SELECT x, ${source} FROM unnest(${fresh.map((f) => f.id)}::uuid[]) x
      ON CONFLICT (contact_id) DO NOTHING RETURNING contact_id::text AS id`,
    PROMOTE,
    q`SELECT email FROM newsletter_subscribers WHERE email = ANY(${fresh.map((f) => f.email)}::text[])`,
  ])
  result.added = added.map((r) => String(r.id))
  result.already += fresh.length - result.added.length
  result.subscribed = Math.min(subscribed.length, result.added.length)
  result.waiting = result.added.length - result.subscribed
  return result
}

/** „Zpět" po převodu: jen čerstvě přidané a jen odběr, který z převodu vznikl. Kontakt zůstává. */
export async function undoTransfer(contactIds: string[]): Promise<boolean> {
  const [, removed] = await adminDb.batch([
    {
      text: `WITH ${MEMBERS}, gone AS (
          DELETE FROM newsletter_subscribers s USING members m
           WHERE m.contact_id = ANY($1::uuid[]) AND m.added_at > now() - interval '15 minutes' AND s.email = m.email
             AND s.consent_version = $2::text AND s.unsubscribed_at IS NULL AND s.created_at >= m.added_at
          RETURNING s.email, s.ecomail_synced_at)
        INSERT INTO newsletter_ecomail_erase (email) SELECT email FROM gone WHERE ecomail_synced_at IS NOT NULL ON CONFLICT (email) DO NOTHING`,
      params: [contactIds, RECORDED_CONSENT],
    },
    q`DELETE FROM newsletter_contacts WHERE contact_id = ANY(${contactIds}::uuid[]) AND added_at > now() - interval '15 minutes' RETURNING contact_id`,
  ])
  return removed.length > 0
}

/** Čekajícího z Newsletteru odebere, nebo ho hned zase vrátí. */
export async function setWaiting(contactId: string, source: TransferSource, on: boolean): Promise<boolean> {
  const rows = on
    ? await adminDb`INSERT INTO newsletter_contacts (contact_id, source) SELECT id, ${source} FROM contacts WHERE id = ${contactId}::uuid
                    ON CONFLICT (contact_id) DO UPDATE SET source = excluded.source RETURNING contact_id`
    : await adminDb`DELETE FROM newsletter_contacts WHERE contact_id = ${contactId}::uuid RETURNING contact_id`
  return rows.length > 0
}

/**
 * Výmaz odběratele na žádost. U převedeného musí pryč i vazba a zapsaný souhlas, jinak by se
 * mezi odběratele sám vrátil. Pořadí drží trigger v klidu: odběr mizí dřív než souhlas.
 */
export async function eraseSubscriber(id: string): Promise<boolean> {
  if (!(await isTransferReady())) return deleteSubscriber(id)
  const [row] = await adminDb<{ email: string }>`SELECT email FROM newsletter_subscribers WHERE id = ${id}::uuid`
  if (!row) return false
  await adminDb.batch([FORGET(row.email)])
  const done = await deleteSubscriber(id)
  await adminDb`DELETE FROM mailing_consents WHERE email = ${row.email}`
  return done
}

const FORGET = (email: string) => ({
  text: `WITH ${MEMBERS} DELETE FROM newsletter_contacts n USING members m WHERE m.contact_id = n.contact_id AND m.email = $1`,
  params: [email],
})

const LONG_GONE = `SELECT s.email FROM newsletter_subscribers s WHERE s.unsubscribed_at < now() - make_interval(years => $1::int)`

/**
 * Před úklidem odhlášených po 3 letech (`purgeNewsletterRetention`). S nimi musí zmizet i vazba
 * a souhlas: bez řádku o odhlášení by je dřívější souhlas vrátil mezi odběratele i do vln.
 */
export async function purgeTransferred(): Promise<void> {
  if (!(await isTransferReady())) return
  await adminDb.batch([
    { text: `WITH ${MEMBERS} DELETE FROM newsletter_contacts n USING members m WHERE m.contact_id = n.contact_id AND m.email IN (${LONG_GONE})`, params: [KEEP_AFTER_UNSUBSCRIBE_YEARS] },
    { text: `DELETE FROM mailing_consents WHERE email IN (${LONG_GONE})`, params: [KEEP_AFTER_UNSUBSCRIBE_YEARS] },
  ])
}

// ─── Čtení ───────────────────────────────────────────────────────────────────

const WAITING_WHERE = `NOT EXISTS (SELECT 1 FROM newsletter_subscribers s WHERE s.email = m.email)`

/** Kdo je převedený, ale ještě neodebírá. Bez migrace 215 `null` a pohled se neukáže. */
export async function loadWaiting(): Promise<WaitingContact[] | null> {
  if (!(await isTransferReady())) return null
  const [rows] = await adminDb.batch([
    {
      text: `WITH ${PEOPLE_CTE}, ${MEMBERS}
        SELECT m.contact_id::text AS contact_id, m.display_name, m.company, m.email, m.source, m.added_at,
               (SELECT b.reason FROM blocked b WHERE b.email = m.email) AS blocked
          FROM members m WHERE ${WAITING_WHERE} ORDER BY m.added_at DESC, m.display_name LIMIT 1000`,
      params: [],
    },
  ])
  return rows.map((r) => ({
    contactId: String(r.contact_id),
    name: String(r.display_name),
    company: (r.company as string | null) ?? null,
    email: (r.email as string | null) || null,
    source: r.source as TransferSource,
    addedAt: new Date(r.added_at as string | Date).toISOString(),
    blocked: (r.blocked as BlockReason | null) ?? null,
  }))
}

export type NewsletterMarks = Record<string, NewsletterMark>

/** Značky do seznamů: e-mail malými písmeny → stav. `null` = převod zatím nejde, nic neukazovat. */
export async function loadNewsletterMarks(emails: (string | null)[]): Promise<NewsletterMarks | null> {
  try {
    if (!(await isTransferReady())) return null
    const wanted = [...new Set(emails.map((e) => e?.trim().toLowerCase()).filter((e): e is string => Boolean(e)))]
    if (wanted.length === 0) return {}
    const [rows] = await adminDb.batch([
      {
        text: `WITH ${MEMBERS}
          SELECT s.email, CASE WHEN s.unsubscribed_at IS NULL THEN 'odebira' ELSE 'odhlaseny' END AS mark
            FROM newsletter_subscribers s WHERE s.email = ANY($1::text[])
          UNION ALL
          SELECT DISTINCT m.email, 'ceka' FROM members m WHERE m.email = ANY($1::text[]) AND ${WAITING_WHERE}`,
        params: [wanted],
      },
    ])
    return Object.fromEntries(rows.map((r) => [String(r.email), r.mark as NewsletterMark]))
  } catch (err) {
    console.error('[newsletter] značky v seznamu:', (err as { code?: string })?.code ?? 'unknown')
    return null
  }
}
