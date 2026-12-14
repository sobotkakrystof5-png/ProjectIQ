'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import {
  mergeContact,
  saveContactFields,
  suggestContacts,
  unmergeContact,
  type ContactSuggestion,
  type ContactWriteResult,
  type MergeResult,
} from '@/lib/admin/contacts'
import { propagateContact } from '@/lib/admin/contact-sync'
import { forgetContactAddress, restoreContactAddress, type ForgottenAddress } from '@/lib/admin/contact-network'
import { eraseContact, type EraseResult } from '@/lib/admin/contact-gdpr'
import { adminDb } from '@/lib/admin/db'

/**
 * Kontakty (AD09): úprava údajů a sloučení duplicit.
 *
 * Kontakt je jediný zdroj e-mailu a telefonu klienta (R-141): po uložení se
 * nový údaj propíše do Hovorů, zakázek a budoucích schůzek. Selhání propisu
 * uložení nezruší — kontakt je uložený a propis doběhne při další úpravě.
 *
 * Sloučení se nikdy nedělá samo — vždy na kliknutí a vždy se dá vzít zpět
 * (`unmerge`), protože se při něm nic nemaže. Výsledek se vrací jako
 * `{ ok, error }`, ne výjimkou: obrazovka má co ukázat.
 */

const uuid = z.string().uuid()

const fieldsSchema = z.object({
  display_name: z.string().trim().min(1).max(200),
  company: z.string().trim().max(200).nullable(),
  email: z.string().trim().max(320).nullable(),
  phone: z.string().trim().max(40).nullable(),
  ico: z.string().trim().max(20).nullable(),
  dic: z.string().trim().max(20).nullable(),
  address: z.string().trim().max(400).nullable(),
  note: z.string().trim().max(2000).nullable(),
})

export type ContactFormValues = z.infer<typeof fieldsSchema>

function refresh(...ids: string[]) {
  revalidatePath('/dashboard/kontakty')
  for (const id of ids) revalidatePath(`/dashboard/kontakty/${id}`)
}

export async function saveContact(id: string, raw: unknown): Promise<ContactWriteResult> {
  await requireAuth()
  const contactId = uuid.safeParse(id)
  if (!contactId.success) return { ok: false, error: 'Kontakt neexistuje.' }

  const parsed = fieldsSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: 'Jméno musí být vyplněné a ostatní údaje kratší, než jsou teď.' }
  }

  const result = await saveContactFields(contactId.data, parsed.data)
  if (!result.ok) return result
  try {
    await propagateContact(result.id, result.previous)
  } catch (err) {
    console.error('[kontakty] propsání údajů do Hovorů a schůzek selhalo', (err as Error).message)
  }
  refresh(contactId.data)
  revalidatePath('/dashboard/calls')
  revalidatePath('/dashboard/calendar')
  revalidatePath('/dashboard/ai-asistent')
  revalidatePath('/dashboard/faktury')
  return { ok: true, id: result.id }
}

export async function mergeDuplicate(sourceId: string, targetId: string): Promise<MergeResult> {
  await requireAuth()
  const source = uuid.safeParse(sourceId)
  const target = uuid.safeParse(targetId)
  if (!source.success || !target.success) return { ok: false, error: 'Kontakt neexistuje.' }

  const result = await mergeContact(source.data, target.data)
  if (result.ok) {
    // Sloučené řádky dostanou údaje cíle jen tam, kde žádné nemají — sloučení jde vzít zpět, propis ne.
    try {
      await propagateContact(result.target)
    } catch (err) {
      console.error('[kontakty] doplnění údajů po sloučení selhalo', (err as Error).message)
    }
    refresh(source.data, target.data)
  }
  return result
}

export async function undoMerge(sourceId: string): Promise<ContactWriteResult> {
  await requireAuth()
  const source = uuid.safeParse(sourceId)
  if (!source.success) return { ok: false, error: 'Kontakt neexistuje.' }

  const result = await unmergeContact(source.data)
  if (result.ok) refresh(source.data)
  return result
}

/**
 * Našeptávač kontaktů (R-141, R-199): kontakty i s dřívějšími adresami,
 * a pokud `contactsOnly` není, i firmy z cold callingu a od AI asistenta.
 */
export async function findContacts(raw: unknown, options: unknown = {}): Promise<ContactSuggestion[]> {
  await requireAuth()
  const query = z.string().trim().min(2).max(80).safeParse(raw)
  if (!query.success) return []
  const opts = z.object({ contactsOnly: z.boolean().optional(), limit: z.number().int().min(1).max(12).optional() }).safeParse(options)
  const { contactsOnly, limit } = opts.success ? opts.data : {}
  return suggestContacts(query.data, limit ?? 6, { contactsOnly })
}

/** Zapomenout dřívější nebo další adresu kontaktu (R-199). Vrací data pro „Zpět". */
export async function forgetAddress(contactId: unknown, addressId: unknown): Promise<{ ok: true; undo: ForgottenAddress } | { ok: false; error: string }> {
  await requireAuth()
  const c = uuid.safeParse(contactId)
  const a = uuid.safeParse(addressId)
  if (!c.success || !a.success) return { ok: false, error: 'Adresa neexistuje.' }
  const removed = await forgetContactAddress(c.data, a.data)
  if (removed === null) return { ok: false, error: 'Tuhle adresu smazat nejde. Hlavní e-mail a telefon se mění v údajích kontaktu.' }
  refresh(c.data)
  return { ok: true, undo: removed }
}

const forgottenSchema = z.object({
  contactId: z.string().uuid(),
  kind: z.enum(['email', 'phone']),
  value: z.string().min(3).max(254),
  source: z.string().min(1).max(40),
  firstSeenAt: z.string().datetime(),
  lastSeenAt: z.string().datetime(),
})

/** „Zpět" po zapomenutí adresy. */
export async function restoreAddress(raw: unknown): Promise<ContactWriteResult> {
  await requireAuth()
  const parsed = forgottenSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Adresu nejde vrátit.' }
  await restoreContactAddress(parsed.data)
  refresh(parsed.data.contactId)
  return { ok: true, id: parsed.data.contactId }
}

/**
 * Výmaz kontaktu na žádost (GDPR čl. 17, plán Z3). Nevratné: kopie se
 * nedrží, jinak by výmaz nebyl výmazem. Proto bez „Zpět“, ale s potvrzením
 * v kartě a s jménem napsaným znovu.
 */
export async function eraseContactOnRequest(id: string, confirmName: string): Promise<EraseResult> {
  await requireAuth()
  const contactId = uuid.safeParse(id)
  if (!contactId.success) return { ok: false, error: 'Kontakt neexistuje.' }
  if (typeof confirmName !== 'string' || confirmName.trim().length === 0 || confirmName.length > 200) {
    return { ok: false, error: 'Pro potvrzení napište jméno kontaktu.' }
  }
  // Jméno se ověří i na serveru: potvrzení nesmí jít obejít voláním akce napřímo.
  const [row] = await adminDb<{ display_name: string }>`SELECT display_name FROM contacts WHERE id = ${contactId.data}::uuid`
  if (!row) return { ok: false, error: 'Kontakt už neexistuje.' }
  const norm = (value: string) => value.trim().toLocaleLowerCase('cs')
  if (norm(row.display_name) !== norm(confirmName)) return { ok: false, error: 'Jméno nesedí. Napište ho přesně tak, jak je u kontaktu.' }
  const result = await eraseContact(contactId.data)
  if (result.ok) {
    refresh(contactId.data)
    for (const path of ['/dashboard', '/dashboard/calls', '/dashboard/calendar', '/dashboard/zakazky', '/dashboard/ai-asistent', '/dashboard/schuzky']) {
      revalidatePath(path)
    }
  }
  return result
}
