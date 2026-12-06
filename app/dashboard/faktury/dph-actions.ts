'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { isClientVatReady, setClientVat } from '@/lib/admin/invoice-vat'

/**
 * Ruční zařazení odběratele: plátce, nebo neplátce DPH (migrace 168).
 * Platí pro všechny faktury téhož klienta (IČO, jinak jméno) a má přednost
 * před rejstříkem.
 */

const input = z.object({ id: z.string().uuid(), vatPayer: z.boolean() })

export async function setInvoiceClientVat(
  id: string,
  vatPayer: boolean,
): Promise<{ error?: string; count?: number }> {
  await requireAuth()
  const parsed = input.safeParse({ id, vatPayer })
  if (!parsed.success) return { error: 'Fakturu se nepodařilo najít.' }
  if (!(await isClientVatReady())) return { error: 'Plátce DPH ještě nejde uložit (chybí migrace 168).' }

  try {
    const count = await setClientVat(parsed.data.id, parsed.data.vatPayer)
    if (count === 0) return { error: 'Fakturu se nepodařilo najít.' }
    revalidatePath('/dashboard/faktury')
    revalidatePath(`/dashboard/faktury/${parsed.data.id}`)
    // Od migrace 169 se zápis propíše i do kontaktu klienta (R-182).
    revalidatePath('/dashboard/kontakty', 'layout')
    revalidatePath('/dashboard/finance')
    return { count }
  } catch (err) {
    console.error('[faktury] uložení plátce DPH selhalo', err)
    return { error: 'Nepodařilo se uložit, zkuste to prosím znovu.' }
  }
}
