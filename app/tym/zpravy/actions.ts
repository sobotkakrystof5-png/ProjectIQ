'use server'

import { z } from 'zod'
import { getTeamContext } from '@/lib/team/context'
import { teamDb } from '@/lib/team/db'
import { isMissingChat } from '@/lib/team/chat'

// Akce chatu v prostoru Tým (R-214, TM03). Člověk ze session, zakázku ověří
// databáze (team.touch_thread): cizí nebo po přeřazení = nic se nezapíše.

const idSchema = z.string().uuid()

/** Vlákno je otevřené (každých 10 s); `read` jen když je karta vidět. */
export async function touchTeamThread(projectId: string, read: boolean): Promise<void> {
  const ctx = await getTeamContext()
  const id = idSchema.safeParse(projectId)
  if (!ctx || !id.success) return
  try {
    await teamDb({ memberId: ctx.memberId })`SELECT team.touch_thread(${id.data}, ${read === true})`
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code !== 'P0002' && !isMissingChat(err)) console.error('[tym] zápis přečtení selhal:', err instanceof Error ? err.name : 'unknown')
  }
}

/** Zvonek: otevřená stránka Upozornění označí vše jako přečtené. */
export async function readTeamNotifications(): Promise<void> {
  const ctx = await getTeamContext()
  if (!ctx) return
  try {
    await teamDb({ memberId: ctx.memberId })`SELECT team.read_notifications()`
  } catch (err) {
    if (!isMissingChat(err)) console.error('[tym] přečtení upozornění selhalo:', err instanceof Error ? err.name : 'unknown')
  }
}
