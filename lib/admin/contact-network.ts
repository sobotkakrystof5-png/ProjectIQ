import 'server-only'
import { adminDb, type AdminQuery, type AdminRow } from './db'
import { normalizeEmail, normalizePhone } from '@/lib/contacts/normalize'
import { likeContains, likePrefix } from '@/lib/security/sql'
import { COLD_STATUS_LABELS } from './cold/model'

/**
 * Síť kontaktů (R-198).
 *
 * Hlavní e-mail a telefon člověka drží `contacts` (R-141). Každou další
 * adresu, kterou admin u kontaktu uvidí (jiný e-mail na faktuře, osobní mobil
 * ze schůzky, starý e-mail po změně), si pamatuje `contact_addresses`
 * (migrace 185), takže ji pak najde našeptávač i ⌘K.
 *
 * Hledání bere i firmy z cold callingu a od AI asistenta, které kontakt
 * zatím nemají (R-141, R-179: kontakt vzniká, až s firmou něco domluvíte).
 * Jsou označené zdrojem a kontakt z nich vznikne teprve uložením formuláře.
 */

const MISSING_SCHEMA = new Set(['42P01', '42703', '42883'])
const isMissingSchema = (err: unknown) => MISSING_SCHEMA.has((err as { code?: string })?.code ?? '')

/** Dávka, kde chybějící tabulka (migrace 185, cold calling, AI asistent) vrátí prázdno. Jiná chyba projde. */
async function batchSchemaTolerant(queries: AdminQuery[]): Promise<AdminRow[][]> {
  if (queries.length === 0) return []
  try {
    return await adminDb.batch(queries)
  } catch (err) {
    if (!isMissingSchema(err)) throw err
    const out: AdminRow[][] = []
    for (const query of queries) {
      try {
        out.push((await adminDb.batch([query]))[0])
      } catch (e) {
        if (!isMissingSchema(e)) throw e
        out.push([])
      }
    }
    return out
  }
}

// ─── Zápis adres ─────────────────────────────────────────────────────────────

export type AddressValues = { email?: string | null; phone?: string | null }

/**
 * Zapamatuje si e-mail a telefon u kontaktu (u sloučeného u toho, do kterého
 * patří). Neplatnou hodnotu databáze přeskočí. Selhání nesmí zrušit uložení,
 * kvůli kterému se adresa zapisuje: bez migrace 185 se nestane nic, jiná chyba
 * jde do logu.
 */
export async function rememberAddresses(
  contactId: string | null | undefined,
  values: AddressValues,
  source: string,
  seenAt: string | null = null,
): Promise<void> {
  if (!contactId) return
  const email = normalizeEmail(values.email ?? null)
  const phone = normalizePhone(values.phone ?? null)
  const root = `coalesce((SELECT merged_into FROM contacts WHERE id = $1::uuid), $1::uuid)`
  const queries: AdminQuery[] = []
  if (email !== null) {
    queries.push({
      text: `SELECT contacts_remember_address(${root}, 'email', $2, $3, coalesce($4::timestamptz, now()))`,
      params: [contactId, email, source, seenAt],
    })
  }
  if (phone !== null) {
    queries.push({
      text: `SELECT contacts_remember_address(${root}, 'phone', $2, $3, coalesce($4::timestamptz, now()))`,
      params: [contactId, phone, source, seenAt],
    })
  }
  if (queries.length === 0) return
  try {
    await adminDb.batch(queries)
  } catch (err) {
    if (isMissingSchema(err)) return
    console.error('[kontakty] adresu se nepovedlo zapamatovat', { code: (err as { code?: string })?.code ?? 'unknown' })
  }
}

/** Kontakt podle dřívější nebo další adresy (ne hlavní — tu hledá `findContact`). Telefon má přednost. */
export async function findContactByAddress(phone: string | null, email: string | null): Promise<string | null> {
  if (phone === null && email === null) return null
  const [rows] = await batchSchemaTolerant([
    {
      // Nejčerstvější výskyt vyhrává: společný e-mail firmy patří tomu, kdo ho použil naposledy.
      text: `SELECT coalesce(c.merged_into, c.id)::text AS id
               FROM contact_addresses a JOIN contacts c ON c.id = a.contact_id
              WHERE (a.kind = 'phone' AND $1::text IS NOT NULL AND a.value = $1)
                 OR (a.kind = 'email' AND $2::text IS NOT NULL AND a.value = lower($2))
              ORDER BY (a.kind = 'phone') DESC, a.last_seen_at DESC
              LIMIT 1`,
      params: [phone, email],
    },
  ])
  return rows.length > 0 ? String(rows[0].id) : null
}

// ─── Adresy na kartě kontaktu ────────────────────────────────────────────────

export type ContactAddress = {
  id: string
  kind: 'email' | 'phone'
  value: string
  source: string
  firstSeenAt: string
  lastSeenAt: string
  /** Je to dnešní hlavní e-mail nebo telefon kontaktu. */
  primary: boolean
  /** Adresu má jako hlavní jiný kontakt (duplicita ke sloučení). */
  heldBy: { id: string; name: string } | null
}

/** Všechny adresy rodiny kontaktu (on + sloučené). Bez migrace 185 prázdno. */
export async function loadContactAddresses(contactId: string): Promise<ContactAddress[]> {
  const [rows] = await batchSchemaTolerant([
    {
      text: `WITH root AS (SELECT coalesce(merged_into, id) AS id FROM contacts WHERE id = $1::uuid),
                  fam AS (SELECT f.id FROM contacts f WHERE f.id = (SELECT id FROM root) OR f.merged_into = (SELECT id FROM root)),
                  me AS (SELECT email, phone FROM contacts WHERE id = (SELECT id FROM root))
             SELECT DISTINCT ON (a.kind, a.value)
                    a.id::text, a.kind, a.value, a.source, a.first_seen_at, a.last_seen_at,
                    (a.kind = 'email' AND lower(coalesce((SELECT email FROM me), '')) = a.value)
                      OR (a.kind = 'phone' AND coalesce((SELECT phone FROM me), '') = a.value) AS is_primary,
                    o.id::text AS held_id, o.display_name AS held_name
               FROM contact_addresses a
               LEFT JOIN LATERAL (
                 SELECT d.id, d.display_name FROM contacts d
                  WHERE d.merged_into IS NULL AND d.id NOT IN (SELECT id FROM fam)
                    AND ((a.kind = 'email' AND d.email IS NOT NULL AND lower(d.email) = a.value)
                      OR (a.kind = 'phone' AND d.phone = a.value))
                  LIMIT 1
               ) o ON true
              WHERE a.contact_id IN (SELECT id FROM fam)
              ORDER BY a.kind, a.value, a.last_seen_at DESC`,
      params: [contactId],
    },
  ])
  return rows
    .map((r) => ({
      id: String(r.id),
      kind: r.kind === 'phone' ? ('phone' as const) : ('email' as const),
      value: String(r.value),
      source: String(r.source),
      firstSeenAt: String(r.first_seen_at),
      lastSeenAt: String(r.last_seen_at),
      primary: r.is_primary === true,
      heldBy: r.held_id ? { id: String(r.held_id), name: String(r.held_name) } : null,
    }))
    .sort((a, b) => Number(b.primary) - Number(a.primary) || b.lastSeenAt.localeCompare(a.lastSeenAt))
}

export type ForgottenAddress = { kind: 'email' | 'phone'; value: string; source: string; firstSeenAt: string; lastSeenAt: string; contactId: string }

/**
 * Zapomenout adresu (překlep, cizí adresa). Hlavní e-mail a telefon kontaktu
 * se takhle smazat nedají — mění se v jeho údajích. Vrací smazaný řádek pro „Zpět".
 */
export async function forgetContactAddress(contactId: string, addressId: string): Promise<ForgottenAddress | null> {
  const [rows] = await batchSchemaTolerant([
    {
      text: `DELETE FROM contact_addresses a
              USING contacts c
              WHERE a.id = $2::uuid AND c.id = a.contact_id
                AND coalesce(c.merged_into, c.id) = coalesce((SELECT merged_into FROM contacts WHERE id = $1::uuid), $1::uuid)
                AND NOT EXISTS (SELECT 1 FROM contacts m
                                 WHERE m.id = coalesce(c.merged_into, c.id)
                                   AND ((a.kind = 'email' AND m.email IS NOT NULL AND lower(m.email) = a.value)
                                     OR (a.kind = 'phone' AND m.phone IS NOT NULL AND m.phone = a.value)))
              RETURNING a.contact_id::text AS contact_id, a.kind, a.value, a.source, a.first_seen_at, a.last_seen_at`,
      params: [contactId, addressId],
    },
  ])
  const r = rows[0]
  if (!r) return null
  return {
    contactId: String(r.contact_id),
    kind: r.kind === 'phone' ? 'phone' : 'email',
    value: String(r.value),
    source: String(r.source),
    firstSeenAt: new Date(String(r.first_seen_at)).toISOString(),
    lastSeenAt: new Date(String(r.last_seen_at)).toISOString(),
  }
}

/** „Zpět" po zapomenutí adresy: vrátí ji i s časy, jak byla. */
export async function restoreContactAddress(a: ForgottenAddress): Promise<void> {
  await batchSchemaTolerant([
    {
      text: `INSERT INTO contact_addresses (contact_id, kind, value, source, first_seen_at, last_seen_at)
             SELECT $1::uuid, $2, $3, $4, $5::timestamptz, $6::timestamptz
              WHERE EXISTS (SELECT 1 FROM contacts WHERE id = $1::uuid)
             ON CONFLICT (contact_id, kind, value) DO NOTHING`,
      params: [a.contactId, a.kind, a.value, a.source, a.firstSeenAt, a.lastSeenAt],
    },
  ])
}

// ─── Hledání v celé síti ─────────────────────────────────────────────────────

export type NetworkOrigin = 'kontakt' | 'cold' | 'asistent'

export type NetworkHit = {
  /** Kontakt; `null` = firma z cold callingu nebo od AI asistenta, kontakt vznikne uložením. */
  id: string | null
  /** Klíč do seznamu (unikátní i pro firmy bez kontaktu). */
  key: string
  origin: NetworkOrigin
  /** Řádek v cold callingu nebo u AI asistenta (pro odkaz z ⌘K). */
  sourceId: string | null
  name: string
  company: string | null
  email: string | null
  phone: string | null
  ico: string | null
  dic: string | null
  address: string | null
  /** Dřívější nebo další adresa, podle které se kontakt našel (hlavní údaj je jiný). */
  matched: string | null
  /** Krátká poznámka k původu: „Cold calling · Kadeřnictví", „AI asistent". */
  hint: string | null
}

/** Bez diakritiky a malými písmeny — stejně jako `FOLD` v SQL. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

const ACCENTED = 'áäčďéěëíĺľňóôöŕřšťúůüýžÁÄČĎÉĚËÍĹĽŇÓÔÖŔŘŠŤÚŮÜÝŽ'
const PLAIN = 'aacdeeeillnooorrstuuuyzAACDEEEILLNOOORRSTUUUYZ'
/**
 * Text bez diakritiky malými písmeny. `translate` místo `unaccent`: rozšíření
 * nemusí být na každé databázi (PGlite v testech) a `lower` v locale C neumí
 * velká písmena s háčkem, proto se nejdřív překládají i ta.
 */
const FOLD = (expr: string) => `lower(translate(coalesce(${expr}, ''), '${ACCENTED}', '${PLAIN}'))`
const DIGITS = (expr: string) => `regexp_replace(coalesce(${expr}, ''), '\\D', '', 'g')`

export type NetworkSearchOptions = {
  limit?: number
  /** Jen kontakty (třeba přiřazení nahrávky ke kontaktu). Výchozí: celá síť. */
  contactsOnly?: boolean
}

type Terms = { like: string; prefix: string; digits: string | null; exactEmail: string | null; exactPhone: string | null }

function terms(raw: string): Terms | null {
  const q = raw.trim().slice(0, 80)
  if (q.length < 2) return null
  const folded = foldText(q)
  const digits = q.replace(/\D/g, '')
  // Telefon zapsaný s mezerami a bez předvolby: hledá se podle posledních číslic.
  const tail = digits.length > 9 ? digits.slice(-9) : digits
  return {
    like: likeContains(folded),
    prefix: likePrefix(folded),
    digits: digits.length >= 3 && digits.length >= q.replace(/\s/g, '').length - 1 ? likeContains(tail) : null,
    exactEmail: q.includes('@') ? normalizeEmail(q) : null,
    exactPhone: digits.length >= 9 ? normalizePhone(q) : null,
  }
}

function contactsQuery(t: Terms, limit: number, withAddresses: boolean): AdminQuery {
  const fam = `(SELECT f.id FROM contacts f WHERE f.id = c.id OR f.merged_into = c.id)`
  const addrMatch = withAddresses
    ? `(SELECT a.value FROM contact_addresses a
         WHERE a.contact_id IN ${fam}
           AND ((a.kind = 'email' AND (a.value LIKE $1 OR a.value = $4))
             OR (a.kind = 'phone' AND (($3::text IS NOT NULL AND ${DIGITS('a.value')} LIKE $3) OR a.value = $5)))
         ORDER BY (a.value = $4 OR a.value = $5) DESC, a.last_seen_at DESC LIMIT 1)`
    : `NULL::text`
  return {
    text: `SELECT * FROM (
             SELECT c.id::text AS id, c.display_name AS name, c.company, c.email, c.phone,
                    to_jsonb(c) ->> 'ico' AS ico, to_jsonb(c) ->> 'dic' AS dic,
                    to_jsonb(c) ->> 'address' AS address, c.last_seen_at,
                    ${FOLD('c.display_name')} LIKE $2 OR ${FOLD('c.company')} LIKE $2 AS prefix_hit,
                    ${FOLD('c.display_name')} LIKE $1 OR ${FOLD('c.company')} LIKE $1
                      OR lower(coalesce(c.email, '')) LIKE $1
                      OR ($3::text IS NOT NULL AND ${DIGITS('c.phone')} LIKE $3) AS main_hit,
                    (lower(coalesce(c.email, '')) = $4 OR coalesce(c.phone, '') = $5) AS exact_main,
                    ${addrMatch} AS matched
               FROM contacts c
              WHERE c.merged_into IS NULL
           ) x
           WHERE main_hit OR matched IS NOT NULL
           ORDER BY (exact_main OR (matched IS NOT NULL AND (matched = $4 OR matched = $5))) DESC,
                    prefix_hit DESC, last_seen_at DESC NULLS LAST, name
           LIMIT $6`,
    params: [t.like, t.prefix, t.digits, t.exactEmail ?? '', t.exactPhone ?? '', limit],
  }
}

/**
 * Firmy z cold callingu bez kontaktu. Firma, jejíž telefon nebo e-mail už má
 * kontakt, se vynechá — našla se jako kontakt. Anonymizované (retence R-180) ne.
 */
function coldQuery(t: Terms, limit: number): AdminQuery {
  return {
    text: `SELECT l.id::text AS id, l.company, l.contact_name, l.email, l.phone, l.ico, l.industry, l.status
             FROM cold_leads l
            WHERE l.contact_id IS NULL AND (to_jsonb(l) ->> 'anonymized_at') IS NULL
              AND (${FOLD('l.company')} LIKE $1 OR ${FOLD('l.contact_name')} LIKE $1
                   OR lower(coalesce(l.email, '')) LIKE $1
                   OR ($2::text IS NOT NULL AND ${DIGITS('l.phone')} LIKE $2))
              AND NOT EXISTS (SELECT 1 FROM contacts c WHERE c.merged_into IS NULL
                                AND (c.phone = l.phone OR (l.email IS NOT NULL AND lower(c.email) = lower(l.email))))
            ORDER BY ${FOLD('l.company')} LIKE $3 DESC, l.updated_at DESC NULLS LAST
            LIMIT $4`,
    params: [t.like, t.digits, t.prefix, limit],
  }
}

/** Firmy od AI asistenta (Growth OS) bez kontaktu — R-141 jim kontakt zakládá až se souhlasem. */
function outreachQuery(t: Terms, limit: number): AdminQuery {
  return {
    text: `SELECT o.id::text AS id, o.company_name AS company, o.contact_name, o.email, o.phone
             FROM outreach_leads o
            WHERE o.contact_id IS NULL
              AND (${FOLD('o.company_name')} LIKE $1 OR ${FOLD('o.contact_name')} LIKE $1
                   OR lower(coalesce(o.email, '')) LIKE $1
                   OR ($2::text IS NOT NULL AND ${DIGITS('o.phone')} LIKE $2))
              AND NOT EXISTS (SELECT 1 FROM contacts c WHERE c.merged_into IS NULL
                                AND ((o.phone IS NOT NULL AND c.phone = o.phone)
                                  OR (o.email IS NOT NULL AND lower(c.email) = lower(o.email))))
            ORDER BY ${FOLD('o.company_name')} LIKE $3 DESC, coalesce(o.last_call_at, o.received_at) DESC NULLS LAST
            LIMIT $4`,
    params: [t.like, t.digits, t.prefix, limit],
  }
}


const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)

/**
 * Hledá v celé síti: kontakty (jméno, firma, e-mail, telefon i dřívější
 * adresy, bez ohledu na diakritiku), pak firmy z cold callingu a od AI
 * asistenta, které kontakt nemají. Kontakty první, nejdřív přesná shoda
 * e-mailu nebo telefonu, pak začátek jména, pak poslední kontakt.
 */
export async function searchContactNetwork(raw: string, options: NetworkSearchOptions = {}): Promise<NetworkHit[]> {
  const t = terms(raw)
  if (t === null) return []
  const limit = Math.min(Math.max(options.limit ?? 6, 1), 12)
  const others = options.contactsOnly ? 0 : Math.max(2, Math.ceil(limit / 2))

  let contactRows: AdminRow[]
  let coldRows: AdminRow[] = []
  let outreachRows: AdminRow[] = []
  const extra = others > 0 ? [coldQuery(t, others), outreachQuery(t, others)] : []
  try {
    ;[contactRows, coldRows = [], outreachRows = []] = await adminDb.batch([contactsQuery(t, limit, true), ...extra])
  } catch (err) {
    if (!isMissingSchema(err)) throw err
    // Bez migrace 185 (nebo bez cold callingu či AI asistenta): každá část zvlášť.
    const parts = await batchSchemaTolerant([contactsQuery(t, limit, true), ...extra])
    contactRows = parts[0]
    if (contactRows.length === 0) [contactRows] = await adminDb.batch([contactsQuery(t, limit, false)])
    coldRows = parts[1] ?? []
    outreachRows = parts[2] ?? []
  }

  const hits: NetworkHit[] = contactRows.map((r) => ({
    id: String(r.id),
    key: `kontakt:${String(r.id)}`,
    origin: 'kontakt',
    sourceId: null,
    name: String(r.name),
    company: str(r.company),
    email: str(r.email),
    phone: str(r.phone),
    ico: str(r.ico),
    dic: str(r.dic),
    address: str(r.address),
    matched: r.main_hit === true ? null : str(r.matched),
    hint: null,
  }))

  const room = Math.max(limit - hits.length, Math.min(2, others))
  const firms: NetworkHit[] = [
    ...coldRows.map((r) => {
      const status = (COLD_STATUS_LABELS as Record<string, string>)[String(r.status)] ?? null
      return {
        id: null,
        key: `cold:${String(r.id)}`,
        origin: 'cold' as const,
        sourceId: String(r.id),
        name: str(r.contact_name) ?? String(r.company),
        company: str(r.company),
        email: str(r.email),
        phone: str(r.phone),
        ico: str(r.ico),
        dic: null,
        address: null,
        matched: null,
        hint: ['Cold calling', str(r.industry), status].filter(Boolean).join(' · '),
      }
    }),
    ...outreachRows.map((r) => ({
      id: null,
      key: `asistent:${String(r.id)}`,
      origin: 'asistent' as const,
      sourceId: String(r.id),
      name: str(r.contact_name) ?? String(r.company),
      company: str(r.company),
      email: str(r.email),
      phone: str(r.phone),
      ico: null,
      dic: null,
      address: null,
      matched: null,
      hint: 'AI asistent',
    })),
  ]
  return [...hits, ...firms.slice(0, room)]
}
