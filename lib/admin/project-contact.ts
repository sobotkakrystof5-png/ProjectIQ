import 'server-only'
import { adminDb } from './db'
import { ensureContact } from './contacts'
import { absorbIntoContact } from './contact-sync'
import { normalizeEmail, normalizePhone } from '@/lib/contacts/normalize'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ProjectContactInput = {
  /** Kontakt vybraný v našeptávači; `null` = odpojit, `undefined` = formulář ho neposlal. */
  contactId?: string | null
  name: string | null
  email: string | null
  phone: string | null
}

/**
 * Zakázka a kontakt (R-198). Ručně založená zakázka se dřív ke kontaktu
 * nepřipojila vůbec, takže ji karta kontaktu neukázala a e-mail se nikde
 * nezapamatoval.
 *
 * - vybraný kontakt se připojí (i místo jiného, když ho uživatel změnil),
 * - bez vybraného a bez připojeného se kontakt najde nebo založí podle
 *   telefonu a e-mailu (jen jméno nestačí: stejné jméno ≠ stejný člověk),
 * - e-mail a telefon ze zakázky jdou do kontaktu jen na prázdné místo,
 *   jiný se zapamatuje v síti adres.
 *
 * Selhání uložení zakázky nezruší — zakázka už je uložená. Vrací kontakt.
 */
export async function linkProjectContact(projectId: string, input: ProjectContactInput): Promise<string | null> {
  try {
    const [current] = await adminDb.batch([
      {
        text: `SELECT p.contact_id::text AS contact_id,
                      (SELECT coalesce(c.merged_into, c.id)::text FROM contacts c WHERE c.id::text = $2) AS picked
                 FROM projects p WHERE p.id = $1::uuid`,
        params: [projectId, input.contactId && UUID.test(input.contactId) ? input.contactId : null],
      },
    ])
    const row = current[0]
    if (!row) return null
    const linked = (row.contact_id as string | null) ?? null
    const picked = (row.picked as string | null) ?? null

    if (input.contactId === null) {
      // Odpojit: zakázka si nechá text, kontakt přestane počítat tuhle zakázku.
      if (linked !== null) await adminDb`UPDATE projects SET contact_id = NULL WHERE id = ${projectId}::uuid`
      return null
    }

    const email = normalizeEmail(input.email)
    const phone = normalizePhone(input.phone)
    let contactId = picked ?? linked
    if (contactId === null && (email !== null || phone !== null)) {
      contactId = await ensureContact({ name: input.name, email, phone, source: 'zakazka' })
    }
    if (contactId === null) return null
    if (contactId !== linked) {
      await adminDb`UPDATE projects SET contact_id = ${contactId}::uuid WHERE id = ${projectId}::uuid`
    }
    if (email !== null || phone !== null) await absorbIntoContact(contactId, { email, phone }, { email: null, phone: null }, 'zakazka')
    return contactId
  } catch (err) {
    console.error('[kontakty] zakázku se nepovedlo připojit ke kontaktu', { code: (err as { code?: string })?.code ?? 'unknown' })
    return null
  }
}
