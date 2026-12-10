'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth'
import { loadBriefingSettings, saveBriefingSettings, type BriefingSettings } from '@/lib/admin/briefing/load'

// Vypínač ranního e-mailu v Profilu (R-190, D-RP7). Druhý klíč `prep`
// (e-mail s podklady ke schůzce, R-191) má vlastní přepínač.

const input = z.object({ key: z.enum(['morning', 'prep']), on: z.boolean() })

export async function setBriefingSetting(
  key: keyof BriefingSettings,
  on: boolean,
): Promise<{ success: true; settings: BriefingSettings } | { success: false; error: string }> {
  await requireAuth()
  const parsed = input.safeParse({ key, on })
  if (!parsed.success) return { success: false, error: 'Nastavení se nepodařilo uložit.' }
  const current = await loadBriefingSettings()
  const next: BriefingSettings = { ...current, [parsed.data.key]: parsed.data.on }
  const res = await saveBriefingSettings(next)
  if (!res.ok) return { success: false, error: res.error }
  revalidatePath('/dashboard/profil')
  return { success: true, settings: next }
}
