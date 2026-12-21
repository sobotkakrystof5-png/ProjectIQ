'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { convertToEditable, terminateContract, undoTerminateContract } from '@/lib/admin/contracts/lifecycle'
import { deleteClientSignedFile } from '@/lib/admin/contracts/import'
import type { ContractResult } from '@/lib/admin/contracts/store'

// Životní cyklus smlouvy (R-205, SM05): ukončení se Zpět, nová upravitelná verze, kopie od klienta.

const idSchema = z.string().uuid()
const fail = (error: string) => ({ ok: false as const, error })

function refresh(id: string) {
  revalidatePath('/dashboard/smlouvy')
  revalidatePath(`/dashboard/smlouvy/${id}`)
}

export async function terminateContractAction(contractId: unknown, endedOn: unknown): Promise<ContractResult<{ previousStatus: string }>> {
  await requireAuth()
  const parsed = z.object({ id: idSchema, day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }).safeParse({ id: contractId, day: endedOn || null })
  if (!parsed.success) return fail('Neplatné datum.')
  const res = await terminateContract(parsed.data.id, parsed.data.day)
  if (res.ok) refresh(parsed.data.id)
  return res
}

export async function undoTerminateContractAction(contractId: unknown, previousStatus: unknown): Promise<ContractResult> {
  await requireAuth()
  const parsed = z.object({ id: idSchema, s: z.enum(['signed', 'active']) }).safeParse({ id: contractId, s: previousStatus })
  if (!parsed.success) return fail('Neplatné údaje.')
  const res = await undoTerminateContract(parsed.data.id, parsed.data.s)
  if (res.ok) refresh(parsed.data.id)
  return res
}

export async function convertToEditableAction(contractId: unknown): Promise<ContractResult<{ id: string }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const res = await convertToEditable(id.data)
  if (res.ok) refresh(id.data)
  return res
}

export async function deleteClientSignedFileAction(contractId: unknown, fileId: unknown): Promise<ContractResult> {
  await requireAuth()
  const parsed = z.object({ c: idSchema, f: idSchema }).safeParse({ c: contractId, f: fileId })
  if (!parsed.success) return fail('Soubor nenalezen.')
  const res = await deleteClientSignedFile(parsed.data.c, parsed.data.f)
  if (res.ok) refresh(parsed.data.c)
  return res
}
