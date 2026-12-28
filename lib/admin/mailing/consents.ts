import 'server-only'
import { adminDb, type AdminRow } from '@/lib/admin/db'
import type { Consent, ConsentBasis, ConsentSource } from './consent-model'
import type { BlockReason } from './model'
import { PEOPLE_CTE } from './people'
import { isMailingReady } from './store'

/** Souhlas s obchodními e-maily (R-220, migrace 214): zápis, odvolání a stav jedné adresy. */

export type ConsentState = {
  consent: Consent | null
  /** Kdo má zákaz, nedostane nic ani se souhlasem. */
  blocked: BlockReason | null
  /** Něco si u nás koupil, takže jde uvažovat o výjimce pro klienty. */
  client: boolean
}

const toConsent = (r: AdminRow): Consent => ({
  id: String(r.id),
  basis: r.basis as ConsentBasis,
  source: r.source as ConsentSource,
  givenAt: new Date(r.given_at as string | Date).toISOString(),
  question: (r.question as string | null) ?? null,
  answer: String(r.answer),
})

/** Koupě = potvrzená zakázka s cenou, na tenhle e-mail nebo u kontaktu s ním. */
const CLIENT_SQL = `EXISTS (
  SELECT 1 FROM projects p
   WHERE NOT coalesce(p.lead_pending, false) AND p.price > 0
     AND (lower(btrim(p.client_email)) = $1
          OR p.contact_id IN (SELECT unnest(ARRAY[c.id, c.merged_into]) FROM contacts c WHERE lower(c.email) = $1)))`

/** `email` je už malými písmeny. Bez migrace 214 `null`. */
export async function loadConsentState(email: string): Promise<ConsentState | null> {
  if (!(await isMailingReady())) return null
  const [consent, other] = await adminDb.batch([
    { text: 'SELECT id::text AS id, basis, source, given_at, question, answer FROM mailing_consents WHERE email = $1 AND revoked_at IS NULL', params: [email] },
    { text: `WITH ${PEOPLE_CTE} SELECT (SELECT reason FROM blocked WHERE email = $1) AS blocked, ${CLIENT_SQL} AS client`, params: [email] },
  ])
  return {
    consent: consent[0] ? toConsent(consent[0]) : null,
    blocked: (other[0]?.blocked as BlockReason | null) ?? null,
    client: other[0]?.client === true,
  }
}

export type ConsentInput = { email: string; basis: ConsentBasis; source: ConsentSource; givenAt: string; question: string | null; answer: string }

/** `null` = platný souhlas už adresa má. */
export async function recordConsent(c: ConsentInput): Promise<string | null> {
  const [r] = await adminDb`
    INSERT INTO mailing_consents (email, basis, source, given_at, question, answer)
    VALUES (${c.email}, ${c.basis}, ${c.source}, ${c.givenAt}::timestamptz, ${c.question}, ${c.answer})
    ON CONFLICT (email) WHERE revoked_at IS NULL DO NOTHING RETURNING id::text AS id`
  return (r?.id as string | undefined) ?? null
}

/** „Zpět" hned po zápisu. Jakmile podle záznamu něco odešlo, je to doklad a smazat nejde. */
export async function undoConsent(id: string): Promise<boolean> {
  const rows = await adminDb`
    DELETE FROM mailing_consents c WHERE c.id = ${id}::uuid AND c.created_at > now() - interval '15 minutes'
       AND NOT EXISTS (SELECT 1 FROM mailing_messages m WHERE m.consent_id = c.id) RETURNING c.id`
  return rows.length > 0
}

export async function revokeConsent(id: string): Promise<boolean> {
  return (await adminDb`UPDATE mailing_consents SET revoked_at = now() WHERE id = ${id}::uuid AND revoked_at IS NULL RETURNING id`).length > 0
}

/** „Zpět" po odvolání. Později už jen nový souhlas. */
export async function undoRevoke(id: string): Promise<boolean> {
  const rows = await adminDb`
    UPDATE mailing_consents c SET revoked_at = NULL
     WHERE c.id = ${id}::uuid AND c.revoked_at > now() - interval '15 minutes'
       AND NOT EXISTS (SELECT 1 FROM mailing_consents o WHERE o.email = c.email AND o.revoked_at IS NULL) RETURNING c.id`
  return rows.length > 0
}
