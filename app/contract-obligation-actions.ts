'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import {
  addObligation,
  addObligationToDiary,
  restoreObligation,
  setClientReminders,
  setObligationStatus,
  suggestObligations,
  updateObligation,
  type ObligationSnapshot,
} from '@/lib/admin/contracts/obligations'
import { OBLIGATION_DETAIL_MAX, OBLIGATION_TITLE_MAX } from '@/lib/admin/contracts/obligations-model'
import type { ContractResult } from '@/lib/admin/contracts/store'

// Povinnosti ze smluv (R-205, SM06): přidat, upravit, potvrdit, zahodit, Hotovo, Zpět, do Efektivity.

const idSchema = z.string().uuid()
const fail = (error: string) => ({ ok: false as const, error })

const inputSchema = z.object({
  title: z.string().trim().min(1, 'Napište, co je potřeba udělat.').max(OBLIGATION_TITLE_MAX),
  detail: z.string().trim().max(OBLIGATION_DETAIL_MAX).nullable().optional().transform((v) => v || null),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().transform((v) => v ?? null),
  party: z.enum(['us', 'client']),
  monthlyDay: z.number().int().min(1).max(31).nullable().optional().transform((v) => v ?? null),
  clientVisible: z.boolean().default(true),
})

const snapshotSchema = z.object({
  status: z.enum(['suggested', 'active', 'done', 'dropped']),
  dueOn: z.string().nullable(),
  doneAt: z.string().nullable(),
  lastRemindedFor: z.string().nullable(),
})

function refresh(contractId: string) {
  revalidatePath(`/dashboard/smlouvy/${contractId}`)
  revalidatePath('/dashboard')
}

export async function addObligationAction(contractId: unknown, raw: unknown): Promise<ContractResult<{ id: string }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  const input = inputSchema.safeParse(raw)
  if (!id.success) return fail('Smlouva nenalezena.')
  if (!input.success) return fail(input.error.issues[0]?.message ?? 'Neplatné údaje.')
  const res = await addObligation(id.data, input.data)
  if (res.ok) refresh(id.data)
  return res
}

export async function updateObligationAction(contractId: unknown, obligationId: unknown, raw: unknown): Promise<ContractResult> {
  await requireAuth()
  const ids = z.object({ c: idSchema, o: idSchema }).safeParse({ c: contractId, o: obligationId })
  const input = inputSchema.safeParse(raw)
  if (!ids.success) return fail('Povinnost nenalezena.')
  if (!input.success) return fail(input.error.issues[0]?.message ?? 'Neplatné údaje.')
  const res = await updateObligation(ids.data.o, input.data)
  if (res.ok) refresh(ids.data.c)
  return res
}

export async function setObligationStatusAction(
  contractId: unknown,
  obligationId: unknown,
  action: unknown,
): Promise<ContractResult<{ before: ObligationSnapshot; nextDueOn: string | null }>> {
  await requireAuth()
  const p = z.object({ c: idSchema, o: idSchema, a: z.enum(['confirm', 'drop', 'done']) }).safeParse({ c: contractId, o: obligationId, a: action })
  if (!p.success) return fail('Neplatné údaje.')
  const res = await setObligationStatus(p.data.o, p.data.a)
  if (res.ok) refresh(p.data.c)
  return res
}

export async function restoreObligationAction(contractId: unknown, obligationId: unknown, before: unknown): Promise<ContractResult> {
  await requireAuth()
  const p = z.object({ c: idSchema, o: idSchema, b: snapshotSchema }).safeParse({ c: contractId, o: obligationId, b: before })
  if (!p.success) return fail('Neplatné údaje.')
  const res = await restoreObligation(p.data.o, p.data.b)
  if (res.ok) refresh(p.data.c)
  return res
}

export async function suggestObligationsAction(contractId: unknown): Promise<ContractResult<{ added: number; note: string | null }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const res = await suggestObligations(id.data)
  if (res.ok) refresh(id.data)
  return res
}

export async function addObligationToDiaryAction(obligationId: unknown): Promise<ContractResult<{ day: string }>> {
  await requireAuth()
  const id = idSchema.safeParse(obligationId)
  if (!id.success) return fail('Povinnost nenalezena.')
  const res = await addObligationToDiary(id.data)
  if (res.ok) revalidatePath('/dashboard/efektivita')
  return res
}

export async function setClientRemindersAction(contractId: unknown, on: unknown): Promise<ContractResult<{ previous: boolean }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  const value = z.boolean().safeParse(on)
  if (!id.success || !value.success) return fail('Smlouva nenalezena.')
  const res = await setClientReminders(id.data, value.data)
  if (res.ok) refresh(id.data)
  return res
}
