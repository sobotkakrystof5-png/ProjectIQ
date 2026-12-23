'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { TEAM_PROFILE_PATH } from '@/lib/team/paths'

// Profil člověka z týmu (R-214, TM02). Kdo mění, bere se z přihlášení;
// databáze (team.update_profile) délky a tvar telefonu ověří znovu.

export type TeamProfileResult = { ok: true } | { ok: false; error: string }

const profileSchema = z.object({
  chatName: z.string().trim().max(60, 'Jméno v chatu může mít nejvýše 60 znaků.'),
  phone: z
    .string()
    .trim()
    .max(40, 'Telefon může mít nejvýše 40 znaků.')
    .refine((v) => v === '' || /^\+?[0-9 ]{6,40}$/.test(v), 'Telefon pište jen číslicemi, třeba +420 777 123 456.'),
})

export async function updateTeamProfile(input: { chatName: string; phone: string }): Promise<TeamProfileResult> {
  const ctx = await getTeamContext()
  if (!ctx) return { ok: false, error: 'Přihlaste se znovu.' }
  const parsed = profileSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte údaje.' }
  const { chatName, phone } = parsed.data
  try {
    await teamDb({ memberId: ctx.memberId })`
      SELECT team.update_profile(${chatName || null}, ${phone || null})
    `
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === '22001' || code === '22023') return { ok: false, error: 'Zkontrolujte jméno a telefon.' }
    console.error('[tym/profil] uložení profilu', err)
    return { ok: false, error: 'Uložení se nepovedlo. Zkuste to znovu.' }
  }
  revalidatePath('/tym', 'layout')
  revalidatePath(TEAM_PROFILE_PATH)
  return { ok: true }
}
