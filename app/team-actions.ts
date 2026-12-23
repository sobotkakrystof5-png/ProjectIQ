'use server'

import { revalidatePath } from 'next/cache'
import { requireAuth } from '@/lib/auth'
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

// Tým (R-214, TM01): pozvat člověka, vypnout a zapnout, NDA, přidělit zakázku.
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
