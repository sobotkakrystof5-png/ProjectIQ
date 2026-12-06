'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { isContactVatReady, setContactVat } from '@/lib/admin/contact-vat'

/**
 * Plátce, nebo neplátce DPH u kontaktu (migrace 169, R-182). Přepíše
 * i faktury klienta, takže se změní přehledy ve Fakturách a Financích.
 */

const input = z.object({ id: z.string().uuid(), vatPayer: z.boolean() })

export async function setContactVatAction(
  id: string,
  vatPayer: boolean,
): Promise<{ error?: string; count?: number }> {
  await requireAuth()
  const parsed = input.safeParse({ id, vatPayer })
  if (!parsed.success) return { error: 'Kontakt se nepodařilo najít.' }
  if (!(await isContactVatReady())) return { error: 'Plátce DPH u kontaktu ještě nejde uložit (chybí migrace 169).' }

  try {
    const count = await setContactVat(parsed.data.id, parsed.data.vatPayer)
    if (count === null) return { error: 'Kontakt se nepodařilo najít.' }
    revalidatePath(`/dashboard/kontakty/${parsed.data.id}`)
    revalidatePath('/dashboard/faktury')
    revalidatePath('/dashboard/finance')
    return { count }
  } catch (err) {
    console.error('[kontakty] uložení plátce DPH selhalo', err)
    return { error: 'Nepodařilo se uložit, zkuste to prosím znovu.' }
  }
}
