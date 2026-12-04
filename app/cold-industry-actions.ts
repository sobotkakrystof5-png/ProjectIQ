'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { addIndustryAlias, removeIndustryAlias, type AliasAdded } from '@/lib/admin/cold/industry-aliases'
import type { ColdResult } from '@/lib/admin/cold/calls'
import type { IndustryAlias } from '@/lib/admin/cold/industry'

// Cold calling › Importy › Stejné obory (R-179, CC05). Logika a SQL jsou
// v lib/admin/cold/industry-aliases.ts; tady je jen přihlášení a Zod.

const PATH = '/dashboard/cold-calling'
const NAME = z.string().trim().min(1, 'Vyplňte oba obory.').max(80, 'Název oboru je moc dlouhý (nejvýš 80 znaků).')

const addSchema = z.object({ alias: NAME, canonical: NAME })
const removeSchema = z.object({ aliasKey: z.string().min(1).max(80) })

export async function addIndustryAliasAction(raw: unknown): Promise<ColdResult<AliasAdded>> {
  await requireAuth()
  const parsed = addSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Neplatné údaje.' }
  const res = await addIndustryAlias(parsed.data.alias, parsed.data.canonical)
  if (res.ok) revalidatePath(PATH)
  return res
}

export async function removeIndustryAliasAction(raw: unknown): Promise<ColdResult<{ alias: IndustryAlias }>> {
  await requireAuth()
  const parsed = removeSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Tohle spojení už neexistuje.' }
  const res = await removeIndustryAlias(parsed.data.aliasKey)
  if (res.ok) revalidatePath(PATH)
  return res
}
