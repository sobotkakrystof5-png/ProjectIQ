import 'server-only'
import { sql } from '@/lib/db'
import { contactFromStored, type ClientContact } from '@/lib/client-contact/schema'

/**
 * Kontakt pro klienty v Profilu (KP18, R-162). Jeden sloupec v jediném řádku
 * `admin_settings` (migrace 150); kopii do klientského prostoru (`portal.studio`)
 * dělá trigger, aplikace na `portal` nesahá.
 *
 * Čtení přes `to_jsonb(řádek)` projde i bez migrace a nikdy nespadne — Profil
 * se kvůli kontaktu nesmí rozbít.
 */

export async function loadClientContact(): Promise<ClientContact | null> {
  try {
    const rows = await sql`
      SELECT to_jsonb(s) -> 'client_contact' AS contact
      FROM admin_settings s WHERE s.id = true LIMIT 1
    `
    return contactFromStored((rows[0] as { contact: unknown } | undefined)?.contact)
  } catch (err) {
    console.error('[Profil] Kontakt pro klienty se nepodařilo přečíst.', err instanceof Error ? err.message : String(err))
    return null
  }
}

/** Prázdný kontakt (bez jména, telefonu i e-mailu) se uloží jako NULL a z prostoru zmizí. */
export async function saveClientContact(contact: ClientContact): Promise<{ ok: true } | { ok: false; error: string }> {
  const value = contact.name || contact.phone || contact.email ? JSON.stringify(contact) : null
  try {
    await sql`
      INSERT INTO admin_settings (id, client_contact, updated_at)
      VALUES (true, ${value}::jsonb, now())
      ON CONFLICT (id) DO UPDATE SET client_contact = EXCLUDED.client_contact, updated_at = now()
    `
    return { ok: true }
  } catch (err) {
    if ((err as { code?: string })?.code === '42703') {
      return { ok: false, error: 'Kontakt zatím nejde uložit: v databázi chybí migrace 149_portal_kontakt.' }
    }
    console.error('[Profil] Kontakt pro klienty se nepodařilo uložit.', err instanceof Error ? err.message : String(err))
    return { ok: false, error: 'Kontakt se nepodařilo uložit. Zkuste to prosím znovu.' }
  }
}
