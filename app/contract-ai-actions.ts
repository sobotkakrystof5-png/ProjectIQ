'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { decideRuleSuggestion, undoRuleSuggestion } from '@/lib/admin/contracts/learn'
import { chatWithContract, fillContractWithAi, type ChatAiResult, type FillAiResult } from '@/lib/admin/contracts/ai'
import { CHAT_MESSAGE_MAX } from '@/lib/admin/contracts/ai-model'
import type { ContractResult } from '@/lib/admin/contracts/store'

// Smlouvy (R-205) — akce kolem AI: návrhy pravidel z oprav, vyplnění, chat a rozbor.
// Logika v lib/admin/contracts/ai.ts a learn.ts, tady přihlášení, Zod a obnovení stránek.

const fail = (error: string) => ({ ok: false as const, error })
const idSchema = z.string().uuid()

export async function decideRuleSuggestionAction(id: unknown, decision: unknown): Promise<ContractResult<{ rulesVersionId: string | null }>> {
  await requireAuth()
  const parsed = z.object({ id: idSchema, decision: z.enum(['accepted', 'dropped']) }).safeParse({ id, decision })
  if (!parsed.success) return fail('Neplatné údaje.')
  const res = await decideRuleSuggestion(parsed.data.id, parsed.data.decision)
  if (res.ok) revalidatePath('/dashboard/smlouvy/pravidla')
  return res
}

export async function undoRuleSuggestionAction(id: unknown, rulesVersionId: unknown): Promise<ContractResult> {
  await requireAuth()
  const parsed = z.object({ id: idSchema, v: idSchema.nullable() }).safeParse({ id, v: rulesVersionId ?? null })
  if (!parsed.success) return fail('Neplatné údaje.')
  const res = await undoRuleSuggestion(parsed.data.id, parsed.data.v)
  if (res.ok) revalidatePath('/dashboard/smlouvy/pravidla')
  return res
}

export async function fillContractAiAction(contractId: unknown): Promise<FillAiResult> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const res = await fillContractWithAi(id.data)
  if (res.ok && res.versionId) revalidatePath(`/dashboard/smlouvy/${id.data}`)
  return res
}

export async function chatContractAction(contractId: unknown, message: unknown, baseVersionId: unknown): Promise<ChatAiResult> {
  await requireAuth()
  const parsed = z
    .object({ id: idSchema, message: z.string().trim().min(1, 'Napište, co se má změnit.').max(CHAT_MESSAGE_MAX, 'Zpráva je moc dlouhá.'), base: idSchema.nullable() })
    .safeParse({ id: contractId, message, base: baseVersionId ?? null })
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Neplatné údaje.')
  const res = await chatWithContract(parsed.data.id, parsed.data.message, parsed.data.base)
  if (res.ok) revalidatePath(`/dashboard/smlouvy/${parsed.data.id}`)
  return res
}
