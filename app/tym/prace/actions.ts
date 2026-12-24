'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { notifyWorkReview } from '@/lib/admin/team/work'
import { deleteStoredFiles } from '@/lib/chat/storage'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { loadTeamProjects } from '@/lib/team/projects'
import { loadTeamTasks } from '@/lib/team/tasks'
import { OPEN_TASK_STATUSES } from '@/lib/team/tasks-model'
import { loadTeamWorkItems, workDbError } from '@/lib/team/work'
import { itemOpenForWork, startTimerSchema } from '@/lib/team/work-model'

// Akce zápisu práce a stopek v prostoru Tým (R-214, TM05). Člověk ze session;
// že je zakázka jeho, úkol jeho a položka rozpracovaná, ověří databáze
// (team.start_timer, team.request_review, …). Zápis se soubory jde přes
// /api/tym/prace.

export type TeamWorkResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

const idSchema = z.string().uuid()

function refresh() {
  revalidatePath('/tym', 'layout')
}

async function member(): Promise<string | null> {
  return (await getTeamContext())?.memberId ?? null
}

export type WorkOptions = {
  projects: { id: string; name: string }[]
  tasks: { id: string; title: string; projectId: string | null }[]
}

/** Co jde vybrat do zápisu práce: moje zakázky a otevřené úkoly. */
export async function loadWorkOptions(): Promise<TeamWorkResult<WorkOptions>> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  try {
    const [projects, tasks] = await Promise.all([loadTeamProjects(memberId), loadTeamTasks(memberId)])
    return {
      ok: true,
      projects: projects.map((p) => ({ id: p.id, name: p.title })),
      tasks: tasks
        .filter((t) => (OPEN_TASK_STATUSES as readonly string[]).includes(t.status))
        .map((t) => ({ id: t.id, title: t.title, projectId: t.projectId })),
    }
  } catch (err) {
    console.error('[tym/prace] volby zápisu selhaly:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'Nepodařilo se načíst zakázky. Zkuste to prosím znovu.' }
  }
}

/** Rozpracované položky Procesu zakázky (k zápisu a ke schválení). */
export async function loadOpenWorkItems(
  projectId: string,
): Promise<TeamWorkResult<{ items: { id: string; body: string; waiting: boolean }[] }>> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(projectId)
  if (!id.success) return { ok: true, items: [] }
  const items = await loadTeamWorkItems(memberId, id.data).catch(() => [])
  return {
    ok: true,
    items: items.filter(itemOpenForWork).map((w) => ({ id: w.id, body: w.body, waiting: w.teamReviewAt !== null })),
  }
}

export async function startTeamTimer(raw: unknown): Promise<TeamWorkResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const parsed = startTimerSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'Vyberte zakázku.' }
  const { projectId, taskId, itemId } = parsed.data
  try {
    await teamDb({ memberId })`SELECT team.start_timer(${projectId}, ${taskId}, ${itemId})`
  } catch (err) {
    return { ok: false, error: workDbError(err) }
  }
  refresh()
  return { ok: true }
}

export async function discardTeamTimer(): Promise<TeamWorkResult<{ entryId: string }>> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  try {
    const rows = await teamDb({ memberId })<{ id: string }>`SELECT team.discard_timer()::text AS id`
    refresh()
    return { ok: true, entryId: String(rows[0]?.id ?? '') }
  } catch (err) {
    return { ok: false, error: workDbError(err) }
  }
}

export async function restoreTeamTimer(entryId: string): Promise<TeamWorkResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(entryId)
  if (!id.success) return { ok: false, error: 'Vrátit už to nejde.' }
  try {
    await teamDb({ memberId })`SELECT team.restore_timer(${id.data})`
  } catch (err) {
    return { ok: false, error: workDbError(err) }
  }
  refresh()
  return { ok: true }
}

/** Poslat hotovou položku Kryštofovi ke schválení (klient ji uvidí až po něm). */
export async function requestTeamReview(itemId: string): Promise<TeamWorkResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(itemId)
  if (!id.success) return { ok: false, error: 'Položku jsme nenašli.' }
  try {
    await teamDb({ memberId })`SELECT team.request_review(${id.data})`
  } catch (err) {
    return { ok: false, error: workDbError(err) }
  }
  after(() =>
    notifyWorkReview(id.data).catch((err: unknown) =>
      console.error('[tym/prace] upozornění Kryštofa selhalo:', err instanceof Error ? err.name : 'unknown'),
    ),
  )
  refresh()
  return { ok: true }
}

/** Vzít zpátky „čeká na Kryštofa" (Zpět), dokud ho Kryštof nevyřídil. */
export async function cancelTeamReview(itemId: string): Promise<TeamWorkResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(itemId)
  if (!id.success) return { ok: false, error: 'Položku jsme nenašli.' }
  try {
    await teamDb({ memberId })`SELECT team.cancel_review(${id.data})`
  } catch (err) {
    return { ok: false, error: workDbError(err) }
  }
  refresh()
  return { ok: true }
}

/** Zpět u zápisu práce (do 15 minut): zápis, jeho čas a soubory zmizí. */
export async function undoTeamWorkLog(logId: string): Promise<TeamWorkResult> {
  const memberId = await member()
  if (!memberId) return { ok: false, error: 'Přihlaste se prosím znovu.' }
  const id = idSchema.safeParse(logId)
  if (!id.success) return { ok: false, error: 'Vrátit už to nejde.' }
  let paths: string[]
  try {
    const rows = await teamDb({ memberId })<{ path: string }>`SELECT p AS path FROM team.undo_work_log(${id.data}) AS p`
    paths = rows.map((r) => String(r.path))
  } catch (err) {
    return { ok: false, error: workDbError(err) }
  }
  if (paths.length > 0) {
    await deleteStoredFiles(paths).catch((err: unknown) =>
      console.error('[tym/prace] smazání souborů zápisu selhalo:', err instanceof Error ? err.name : 'unknown'),
    )
  }
  refresh()
  return { ok: true }
}
