'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { TEAM_TASKS_PATH } from '@/lib/team/paths'
import { taskDbError } from '@/lib/team/tasks'
import { planTaskSchema } from '@/lib/team/tasks-model'

// Akce úkolů v prostoru Tým (R-214, TM04). Člověk ze session; že je úkol jeho
// a že přechod stavu dává smysl, ověří databáze (team.accept_task, …).
// Odevzdání se soubory jde přes /api/tym/ukoly/odevzdat.

export type TeamTaskResult = { ok: true } | { ok: false; error: string }

const idSchema = z.string().uuid()

function done(taskId: string): TeamTaskResult {
  revalidatePath(TEAM_TASKS_PATH)
  revalidatePath(`${TEAM_TASKS_PATH}/${taskId}`)
  revalidatePath('/tym', 'layout')
  return { ok: true }
}

async function run(taskId: unknown, call: (memberId: string, id: string) => Promise<unknown>): Promise<TeamTaskResult> {
  const ctx = await getTeamContext()
  if (!ctx) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(taskId)
  if (!id.success) return { ok: false, error: 'Tenhle úkol nebyl nalezen.' }
  try {
    await call(ctx.memberId, id.data)
  } catch (err) {
    return { ok: false, error: taskDbError(err) }
  }
  return done(id.data)
}

export async function acceptTeamTask(taskId: string): Promise<TeamTaskResult> {
  return run(taskId, (memberId, id) => teamDb({ memberId })`SELECT team.accept_task(${id})`)
}

export async function startTeamTask(taskId: string): Promise<TeamTaskResult> {
  return run(taskId, (memberId, id) => teamDb({ memberId })`SELECT team.start_task(${id})`)
}

/** Naplánovat na den (`null` = zrušit plán). Den nejdřív dnes, to hlídá i databáze. */
export async function planTeamTask(taskId: string, day: string | null): Promise<TeamTaskResult> {
  const parsed = planTaskSchema.safeParse({ taskId, day })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Zadejte datum.' }
  return run(parsed.data.taskId, (memberId, id) => teamDb({ memberId })`SELECT team.plan_task(${id}, ${parsed.data.day}::date)`)
}
