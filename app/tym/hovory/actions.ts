'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { callDbError } from '@/lib/team/calls'
import { callDayProblem, callInstant, callSchema } from '@/lib/team/calls-model'
import { pragueToday } from '@/lib/ws/time'

// Hovory v prostoru Tým (R-214, TM07). Člověk ze session; že je zakázka jeho
// a dny dávají smysl, ověří znovu databáze (team.add_call, …).

export type TeamCallResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; field?: string }

const idSchema = z.string().uuid()

async function member(): Promise<string | null> {
  return (await getTeamContext())?.memberId ?? null
}

function refresh() {
  revalidatePath('/tym', 'layout')
}

export async function addTeamCall(raw: unknown): Promise<TeamCallResult<{ id: string }>> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = callSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { ok: false, error: issue?.message ?? 'Zkontrolujte prosím, co jste vyplnili.', field: issue?.path[0]?.toString() }
  }
  const v = parsed.data
  const problem = callDayProblem(v, pragueToday())
  if (problem) return { ok: false, error: problem }
  try {
    await teamDb({ memberId })`
      SELECT team.add_call(${v.id}, ${v.projectId}, ${callInstant(v.day, v.time).toISOString()}::timestamptz, ${v.direction},
                           ${v.minutes}::int, ${v.summary}, ${v.nextStep}, ${v.nextOn}::date)`
  } catch (err) {
    return { ok: false, error: callDbError(err) }
  }
  refresh()
  return { ok: true, id: v.id }
}

/** Zpět u hovoru (do 15 minut). */
export async function undoTeamCall(callId: string): Promise<TeamCallResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(callId)
  if (!id.success) return { ok: false, error: 'Vrátit už to nejde.' }
  try {
    await teamDb({ memberId })`SELECT team.undo_call(${id.data})`
  } catch (err) {
    return { ok: false, error: callDbError(err) }
  }
  refresh()
  return { ok: true }
}

/** Další krok hotový / zpátky nehotový (Zpět). */
export async function setTeamCallStep(callId: string, done: boolean): Promise<TeamCallResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(callId)
  if (!id.success) return { ok: false, error: 'Krok jsme nenašli.' }
  try {
    await teamDb({ memberId })`SELECT team.set_call_step(${id.data}, ${done === true})`
  } catch (err) {
    return { ok: false, error: callDbError(err) }
  }
  refresh()
  return { ok: true }
}
