'use server'

import { revalidatePath } from 'next/cache'
import { requireAuth } from '@/lib/auth'
import { saveClientContact } from '@/lib/admin/client-contact'
import { clientContactInputSchema } from '@/lib/client-contact/schema'

/** Kontakt pro klienty z Profilu (KP18, R-162). Validuje server, ne formulář. */
export async function saveClientContactAction(
  input: unknown,
): Promise<{ success: true } | { success: false; error: string; field?: string }> {
  await requireAuth()
  const parsed = clientContactInputSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { success: false, error: issue?.message ?? 'Zkontrolujte prosím údaje.', field: issue?.path[0]?.toString() }
  }
  const res = await saveClientContact(parsed.data)
  if (!res.ok) return { success: false, error: res.error }
  revalidatePath('/dashboard/profil')
  revalidatePath('/klient', 'layout')
  return { success: true }
}
