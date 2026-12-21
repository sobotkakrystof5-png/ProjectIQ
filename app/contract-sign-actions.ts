'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { suggestObligations, syncDeadlineObligations } from '@/lib/admin/contracts/obligations'
import { z } from 'zod'
import { getAdminSession, requireAuth } from '@/lib/auth'
import { clientIpFromHeaders } from '@/lib/security/client-ip'
import { deferAfterUndo } from '@/lib/admin/deferred-jobs'
import { saveSignature, signContract, undoSignatureSave } from '@/lib/admin/contracts/sign'
import { CONTRACT_SEND_DELAY_MS, cancelContractSend, markContractForSend } from '@/lib/admin/contracts/send'
import { SIGNATURE_MAX } from '@/lib/admin/contracts/signature'
import type { ContractResult } from '@/lib/admin/contracts/store'

// Podpis a odeslání smlouvy (R-205, D-SM6, D-SM7). Podpis jen na výslovné
// kliknutí s potvrzením; IP, prohlížeč a účet jdou do záznamu podpisu.

const idSchema = z.string().uuid()
const fail = (error: string) => ({ ok: false as const, error })

const signSchema = z.object({
  contractId: idSchema,
  versionId: idSchema,
  confirmed: z.literal(true, { error: 'Potvrďte, že podepisujete tuto verzi.' }),
  sendTo: z.string().trim().max(254).optional().nullable(),
})

function refresh(id?: string) {
  revalidatePath('/dashboard/smlouvy')
  if (id) revalidatePath(`/dashboard/smlouvy/${id}`)
}

export async function signContractAction(raw: unknown): Promise<ContractResult<{ number: string; queued: boolean }>> {
  await requireAuth()
  const parsed = signSchema.safeParse(raw)
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Neplatný požadavek.')
  const input = parsed.data
  const h = await headers()
  const session = await getAdminSession()
  const res = await signContract({
    contractId: input.contractId,
    versionId: input.versionId,
    ip: clientIpFromHeaders(h) || null,
    userAgent: h.get('user-agent'),
    authUserId: session?.userId || null,
  })
  if (!res.ok) return res
  const signedId = input.contractId
  after(async () => {
    await syncDeadlineObligations(signedId).catch(() => {})
    await suggestObligations(signedId).catch(() => null)
  })
  let queued = false
  if (input.sendTo) {
    const marked = await markContractForSend(input.contractId, input.sendTo)
    if (marked.ok) {
      await deferAfterUndo({ kind: 'contract_send', refId: input.contractId, delayMs: CONTRACT_SEND_DELAY_MS })
      queued = true
    }
  }
  refresh(input.contractId)
  return { ok: true, number: res.number, queued }
}

export async function sendContractAction(raw: unknown): Promise<ContractResult> {
  await requireAuth()
  const parsed = z.object({ contractId: idSchema, to: z.string().trim().min(3).max(254) }).safeParse(raw)
  if (!parsed.success) return fail('Zadejte e-mail klienta.')
  const marked = await markContractForSend(parsed.data.contractId, parsed.data.to)
  if (!marked.ok) return marked
  await deferAfterUndo({ kind: 'contract_send', refId: parsed.data.contractId, delayMs: CONTRACT_SEND_DELAY_MS })
  refresh(parsed.data.contractId)
  return { ok: true }
}

export async function cancelContractSendAction(contractId: unknown): Promise<ContractResult<{ stopped: boolean }>> {
  await requireAuth()
  const id = idSchema.safeParse(contractId)
  if (!id.success) return fail('Smlouva nenalezena.')
  const res = await cancelContractSend(id.data)
  refresh(id.data)
  return res
}

export async function saveSignatureAction(svg: unknown): Promise<ContractResult<{ id: string; previousId: string | null }>> {
  await requireAuth()
  const parsed = z.string().max(SIGNATURE_MAX).safeParse(svg)
  if (!parsed.success) return fail('Soubor podpisu je moc velký.')
  const res = await saveSignature(parsed.data)
  if (res.ok) revalidatePath('/dashboard/profil')
  return res
}

export async function undoSignatureSaveAction(id: unknown, previousId: unknown): Promise<ContractResult> {
  await requireAuth()
  const a = idSchema.safeParse(id)
  const b = idSchema.nullable().safeParse(previousId ?? null)
  if (!a.success || !b.success) return fail('Podpis nenalezen.')
  const res = await undoSignatureSave(a.data, b.data)
  revalidatePath('/dashboard/profil')
  return res
}
