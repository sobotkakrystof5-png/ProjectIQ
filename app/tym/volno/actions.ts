'use server'

import { revalidatePath } from 'next/cache'
import { getTeamContext } from '@/lib/team/context'
import { addTeamAvailability, removeTeamAvailability, restoreTeamAvailability } from '@/lib/team/availability'
import { availabilitySchema, availabilitySnapshotSchema, removeAvailabilitySchema } from '@/lib/team/availability-model'

// Volno pro klienty člověka z týmu (R-214, TM08b, D-T14). Člověk ze session,
// pravidla ověří znovu databáze (team.add_availability, …).

export type TeamAvailabilityResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

async function member(): Promise<string | null> {
  return (await getTeamContext())?.memberId ?? null
}

function refresh() {
  revalidatePath('/tym/kalendar')
}

export async function addAvailabilityAction(raw: unknown): Promise<TeamAvailabilityResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = availabilitySchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím, co jste vyplnili.' }
  const res = await addTeamAvailability(memberId, parsed.data)
  if (!res.ok) return res
  refresh()
  return { ok: true }
}

export async function removeAvailabilityAction(raw: unknown): Promise<TeamAvailabilityResult<{ snapshot: Record<string, unknown> }>> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = removeAvailabilitySchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Tohle volno jsme nenašli.' }
  const res = await removeTeamAvailability(memberId, parsed.data.id, parsed.data.day)
  if (res.ok) refresh()
  return res
}

export async function restoreAvailabilityAction(raw: unknown): Promise<TeamAvailabilityResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = availabilitySnapshotSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Volno se nepodařilo vrátit.' }
  const res = await restoreTeamAvailability(memberId, parsed.data)
  if (res.ok) refresh()
  return res
}
