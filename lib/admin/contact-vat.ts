import 'server-only'
import { adminDb, type AdminQuery } from './db'
import { clientVatSql, isContactVatReady } from './invoice-vat'

export { isContactVatReady }

/**
 * Je klient plátce DPH? Označení u kontaktu (migrace 169, R-182).
 *
 * Kontakt je místo, kde Kryštof klienta zná; faktura je místo, odkud se
 * počítají přehledy (migrace 168). Proto se to propisuje oběma směry:
 * - zápis u kontaktu přepíše faktury toho klienta (přes zakázky kontaktu
 *   a jeho sloučených kontaktů, nebo podle stejného IČO),
 * - nová faktura převezme hodnotu z kontaktu triggerem v databázi,
 * - ruční volba v detailu faktury zapíše i kontakt (`invoice-vat.ts`).
 *
 * Když u kontaktu nic není, ukáže se, co víme z jeho faktur (rejstřík ARES),
 * a kontakt bez IČO i DIČ je soukromá osoba, tedy neplátce.
 */

export type ContactVatSource = 'kontakt' | 'faktury' | 'bez-ico'

export type ContactVatState = {
  /** Výsledné zařazení; `null` = nevíme. */
  value: boolean | null
  source: ContactVatSource | null
  /** Kolik faktur klienta se zápisem změní. */
  invoices: number
}

/**
 * Faktury klienta: zakázky kontaktu a kontaktů sloučených do něj, nebo stejné
 * IČO. `$1` je id kontaktu (i sloučeného — vede se na cílový).
 */
const CLIENT_INVOICES = `
  WITH koren AS (
    SELECT r.id, r.vat_payer, r.ico, r.dic,
           NULLIF(regexp_replace(COALESCE(r.ico, ''), '\\s', '', 'g'), '') AS ico_cisty
    FROM contacts c JOIN contacts r ON r.id = COALESCE(c.merged_into, c.id)
    WHERE c.id = $1
  ),
  rodina AS (
    SELECT f.id FROM contacts f, koren WHERE f.id = koren.id OR f.merged_into = koren.id
  ),
  faktury AS (
    SELECT i.id, i.issued_on, i.created_at, ${clientVatSql('i')} AS ucinne
    FROM invoices i LEFT JOIN projects p ON p.id = i.project_id, koren
    WHERE p.contact_id IN (SELECT id FROM rodina)
       OR (koren.ico_cisty IS NOT NULL AND regexp_replace(COALESCE(i.client_ico, ''), '\\s', '', 'g') = koren.ico_cisty)
  )`

export async function loadContactVat(contactId: string): Promise<ContactVatState | null> {
  if (!(await isContactVatReady())) return null
  const [rows] = await adminDb.batch([
    {
      text: `${CLIENT_INVOICES}
             SELECT koren.vat_payer, koren.ico_cisty, NULLIF(btrim(koren.dic), '') AS dic,
                    (SELECT count(*)::int FROM faktury) AS faktur,
                    (SELECT ucinne FROM faktury WHERE ucinne IS NOT NULL
                      ORDER BY issued_on DESC NULLS LAST, created_at DESC NULLS LAST LIMIT 1) AS z_faktur
             FROM koren`,
      params: [contactId],
    },
  ])
  const row = rows[0]
  if (!row) return null
  const invoices = Number(row.faktur)
  if (row.vat_payer !== null) return { value: Boolean(row.vat_payer), source: 'kontakt', invoices }
  if (row.z_faktur !== null) return { value: Boolean(row.z_faktur), source: 'faktury', invoices }
  if (row.ico_cisty === null && row.dic === null) return { value: false, source: 'bez-ico', invoices }
  return { value: null, source: null, invoices }
}

/**
 * Označí klienta a přepíše jeho faktury. Zapisuje se cílový kontakt, ne
 * sloučený. Vrací počet přepsaných faktur, nebo `null`, když kontakt není.
 */
export async function setContactVat(contactId: string, value: boolean): Promise<number | null> {
  const [contact, invoices] = await adminDb.batch([
    {
      text: `UPDATE contacts SET vat_payer = $2
             WHERE id = (SELECT COALESCE(merged_into, id) FROM contacts WHERE id = $1)
             RETURNING id`,
      params: [contactId, value],
    },
    {
      text: `${CLIENT_INVOICES}
             UPDATE invoices SET client_vat_payer = $2, client_vat_source = 'rucne'
             WHERE id IN (SELECT id FROM faktury)
             RETURNING id`,
      params: [contactId, value],
    },
  ] satisfies AdminQuery[])
  if (contact.length === 0) return null
  return invoices.length
}
