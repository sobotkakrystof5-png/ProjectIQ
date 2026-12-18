'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import {
  attachCostDocument,
  confirmCostDocument,
  rejectCostDocument,
  undoCostDocument,
  type CostDocDuplicate,
} from '@/lib/admin/cost-docs/documents'
import { attachSchema, confirmSchema } from '@/lib/admin/cost-docs/model'

/**
 * Kontrola dokladů k nákladům (R-202, NA01). Náklad vzniká jen tady, po
 * klepnutí člověka (D-NA1). Výsledek vždy `{ ok }`, chyby česky, nic nevyhazuje.
 */

export type CostDocActionResult = { ok: true } | { ok: false; error: string; duplicate?: CostDocDuplicate }

const idSchema = z.string().uuid()

function refresh() {
  revalidatePath('/dashboard/naklady')
  revalidatePath('/dashboard/finance')
  revalidatePath('/dashboard')
}

function fail(err: unknown): CostDocActionResult {
  console.error('[naklady] akce selhala:', err instanceof Error ? err.name : 'unknown')
  return { ok: false, error: 'Nepodařilo se to uložit. Zkuste to prosím znovu.' }
}

export async function confirmCostDocAction(input: unknown): Promise<CostDocActionResult> {
  await requireAuth()
  const parsed = confirmSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte údaje.' }
  try {
    const result = await confirmCostDocument(parsed.data)
    if (!result.ok) return { ok: false, error: result.error, duplicate: result.duplicate }
    refresh()
    return { ok: true }
  } catch (err) {
    return fail(err)
  }
}

export async function attachCostDocAction(input: unknown): Promise<CostDocActionResult> {
  await requireAuth()
  const parsed = attachSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Vyberte fixní náklad.' }
  try {
    const result = await attachCostDocument(parsed.data.id, parsed.data.costId)
    if (result.ok) refresh()
    return result.ok ? { ok: true } : { ok: false, error: result.error }
  } catch (err) {
    return fail(err)
  }
}

export async function rejectCostDocAction(id: unknown): Promise<CostDocActionResult> {
  await requireAuth()
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Doklad neexistuje.' }
  try {
    const result = await rejectCostDocument(parsed.data)
    if (result.ok) refresh()
    return result.ok ? { ok: true } : { ok: false, error: result.error }
  } catch (err) {
    return fail(err)
  }
}

export async function undoCostDocAction(id: unknown): Promise<CostDocActionResult> {
  await requireAuth()
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Doklad neexistuje.' }
  try {
    const result = await undoCostDocument(parsed.data)
    if (result.ok) refresh()
    return result.ok ? { ok: true } : { ok: false, error: result.error }
  } catch (err) {
    return fail(err)
  }
}
