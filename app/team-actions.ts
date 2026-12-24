'use server'

import { revalidatePath } from 'next/cache'
import { adminActorEmail, requireAuth } from '@/lib/auth'
import { deferAfterUndo, sealPayload } from '@/lib/admin/deferred-jobs'
import { TEAM_STATUSES, type TeamResult, type TeamStatus } from '@/lib/admin/team/model'
import {
  TEAM_INVITE_DELAY_MS,
  assignProject,
  inviteTeamMember,
  restoreMemberStatus,
  setMemberEnabled,
  setMemberNda,
  undoTeamInvite,
} from '@/lib/admin/team/service'
import {
  TEAM_TASK_NOTICE_DELAY_MS,
  approveTask,
  cancelTask,
  createTask,
  returnTask,
  undoCreateTask,
  undoTaskChange,
  type ReviewOutcome,
} from '@/lib/admin/team/tasks'
import {
  approveWorkReview,
  returnWorkReview,
  undoApproveWorkReview,
  undoReturnWorkReview,
  type ReviewSnapshot,
} from '@/lib/admin/team/work'
import { TASK_STATUSES, type TaskStatus } from '@/lib/team/tasks-model'

// Tým (R-214, TM01, TM04): pozvat člověka, vypnout a zapnout, NDA, přidělit zakázku, úkoly.
// Přihlášení admina ověřuje requireAuth v každé akci; vstupy ověřuje služba Zodem.

const BASE = '/dashboard/tym'

export type InviteActionResult = TeamResult<{
  inviteId: string
  created: boolean
  emailScheduled: boolean
  /** Odkaz ukázat jen tehdy, když e-mail nejde poslat (chybí klíč Resendu). */
  url: string | null
}>

export async function inviteTeamMemberAction(raw: unknown): Promise<InviteActionResult> {
  await requireAuth()
  const res = await inviteTeamMember(raw)
  if (!res.ok) return res
  if (res.emailScheduled) {
    // Odkaz s kódem zná paměť `after()` a zašifrovaná kopie v řádku fronty.
    await deferAfterUndo({
      kind: 'team_invite',
      refId: res.inviteId,
      delayMs: TEAM_INVITE_DELAY_MS,
      payload: sealPayload(res.delivery),
      memo: res.delivery,
    })
  }
  revalidatePath(BASE)
  return {
    ok: true,
    inviteId: res.inviteId,
    created: res.created,
    emailScheduled: res.emailScheduled,
    url: res.emailScheduled ? null : res.url,
  }
}

export async function undoTeamInviteAction(inviteId: string, created: boolean): Promise<TeamResult> {
  await requireAuth()
  const res = await undoTeamInvite(inviteId, created === true)
  revalidatePath(BASE)
  return res
}

export async function setMemberEnabledAction(memberId: string, enabled: boolean): Promise<TeamResult<{ previous: TeamStatus }>> {
  await requireAuth()
  const res = await setMemberEnabled(memberId, enabled === true)
  revalidatePath(BASE)
  return res
}

export async function restoreMemberStatusAction(memberId: string, previous: string): Promise<TeamResult> {
  await requireAuth()
  if (!(TEAM_STATUSES as readonly string[]).includes(previous)) return { ok: false, error: 'Neplatný stav.' }
  const res = await restoreMemberStatus(memberId, previous as TeamStatus)
  revalidatePath(BASE)
  return res
}

export async function setMemberNdaAction(raw: unknown): Promise<TeamResult> {
  await requireAuth()
  const res = await setMemberNda(raw)
  revalidatePath(BASE)
  return res
}

export async function assignProjectAction(raw: unknown): Promise<TeamResult<{ previous: string | null; changed: boolean }>> {
  await requireAuth()
  const res = await assignProject(raw)
  if (res.ok && res.changed) {
    const projectId = (raw as { projectId?: unknown })?.projectId
    if (typeof projectId === 'string') revalidatePath(`/dashboard/${projectId}`)
    revalidatePath(BASE)
  }
  return res
}

// ------------------------------------------------------------------ Úkoly (TM04)

/** Upozornění člověku po vypršení Zpět (fronta odkladu, ref = záznam historie). */
async function deferTaskNotice(eventId: string): Promise<void> {
  await deferAfterUndo({ kind: 'team_task_notice', refId: eventId, delayMs: TEAM_TASK_NOTICE_DELAY_MS })
}

function revalidateTask(taskId: string): void {
  revalidatePath(BASE)
  revalidatePath(`${BASE}/ukoly/${taskId}`)
}

export async function createTeamTaskAction(raw: unknown): Promise<TeamResult<{ taskId: string; eventId: string; memberName: string }>> {
  await requireAuth()
  const res = await createTask(raw, await adminActorEmail())
  if (!res.ok) return res
  await deferTaskNotice(res.eventId)
  revalidateTask(res.taskId)
  const projectId = (raw as { projectId?: unknown })?.projectId
  if (typeof projectId === 'string') revalidatePath(`/dashboard/${projectId}`)
  return res
}

export async function undoCreateTeamTaskAction(taskId: string, eventId: string): Promise<TeamResult> {
  await requireAuth()
  const res = await undoCreateTask(taskId, eventId)
  revalidateTask(taskId)
  return res
}

type ReviewResult = TeamResult<ReviewOutcome>

async function review(taskId: string, run: () => Promise<ReviewResult>): Promise<ReviewResult> {
  await requireAuth()
  const res = await run()
  if (res.ok) await deferTaskNotice(res.eventId)
  revalidateTask(taskId)
  return res
}

export async function approveTeamTaskAction(taskId: string): Promise<ReviewResult> {
  return review(taskId, () => approveTask(taskId))
}

export async function returnTeamTaskAction(taskId: string, feedback: string): Promise<ReviewResult> {
  return review(taskId, () => returnTask({ taskId, feedback }))
}

export async function cancelTeamTaskAction(taskId: string): Promise<ReviewResult> {
  return review(taskId, () => cancelTask(taskId))
}

export async function undoTeamTaskChangeAction(
  taskId: string,
  eventId: string,
  previous: { status: string; feedback: string | null },
): Promise<TeamResult> {
  await requireAuth()
  if (!(TASK_STATUSES as readonly string[]).includes(previous?.status)) return { ok: false, error: 'Neplatný stav.' }
  const feedback = typeof previous.feedback === 'string' ? previous.feedback.slice(0, 2000) : null
  const res = await undoTaskChange(taskId, eventId, { status: previous.status as TaskStatus, feedback })
  revalidateTask(taskId)
  return res
}

// ------------------------------------------------------------------ TM05: hotová práce přes Kryštofa

type WorkReviewResult = TeamResult<{ snapshot: ReviewSnapshot }>

function refreshWork(projectId: string | null) {
  revalidatePath('/dashboard/tym')
  revalidatePath('/dashboard')
  if (projectId) revalidatePath(`/dashboard/${projectId}`)
}

/** Schválit a poslat: klient uvidí položku na Ke kontrole (Sedí / Ještě upravit). */
export async function approveTeamWorkAction(itemId: string): Promise<WorkReviewResult> {
  await requireAuth()
  const res = await approveWorkReview(itemId)
  if (!res.ok) return res
  refreshWork(res.projectId)
  return { ok: true, snapshot: res.snapshot }
}

/** Vrátit s poznámkou: člověk ji uvidí u položky. */
export async function returnTeamWorkAction(itemId: string, note: string): Promise<WorkReviewResult> {
  await requireAuth()
  const res = await returnWorkReview({ itemId, note })
  if (!res.ok) return res
  refreshWork(res.projectId)
  return { ok: true, snapshot: res.snapshot }
}

export async function undoTeamWorkAction(itemId: string, kind: 'approve' | 'return', snapshot: ReviewSnapshot): Promise<TeamResult> {
  await requireAuth()
  const res = kind === 'approve' ? await undoApproveWorkReview(itemId, snapshot) : await undoReturnWorkReview(itemId, snapshot)
  if (res.ok) refreshWork(null)
  return res
}
