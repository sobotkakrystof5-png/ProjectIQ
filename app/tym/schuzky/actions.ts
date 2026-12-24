'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getTeamContext } from '@/lib/team/context'
import { disconnectTeamGoogle } from '@/lib/team/google'
import { cancelTeamMeeting, createTeamMeeting, moveTeamMeeting } from '@/lib/team/meetings'
import { meetingSchema, moveMeetingSchema } from '@/lib/team/meetings-model'

// Schůzky s klientem z Google účtu člověka (R-214, TM08). Člověk ze session,
// zakázku, kolize a limity ověří znovu databáze (team.add_meeting, …).

export type TeamMeetingResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

async function member(): Promise<string | null> {
  return (await getTeamContext())?.memberId ?? null
}

function refresh() {
  revalidatePath('/tym', 'layout')
}

export async function createMeetingAction(raw: unknown): Promise<TeamMeetingResult<{ invited: boolean; guest: boolean }>> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = meetingSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zkontrolujte prosím, co jste vyplnili.' }
  const res = await createTeamMeeting(memberId, parsed.data)
  if (!res.ok) return res
  refresh()
  return { ok: true, invited: res.invited, guest: parsed.data.guest !== null }
}

export async function moveMeetingAction(raw: unknown): Promise<TeamMeetingResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = moveMeetingSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Zkontrolujte prosím den, čas a délku.' }
  const res = await moveTeamMeeting(memberId, parsed.data)
  if (res.ok) refresh()
  return res
}

export async function cancelMeetingAction(id: string): Promise<TeamMeetingResult<{ googleFailed: boolean }>> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = z.string().uuid().safeParse(id)
  if (!parsed.success) return { ok: false, error: 'Schůzku jsme nenašli.' }
  const res = await cancelTeamMeeting(memberId, parsed.data)
  if (res.ok) refresh()
  return res
}

export async function disconnectGoogleAction(): Promise<TeamMeetingResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  try {
    await disconnectTeamGoogle(memberId)
  } catch (err) {
    console.error('[tym/google] odpojení selhalo:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'Odpojení se nepovedlo. Zkuste to prosím znovu.' }
  }
  refresh()
  return { ok: true }
}
