'use server'

import { revalidatePath } from 'next/cache'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { getPortalContext } from '@/lib/portal/context'
import { portalDb } from '@/lib/portal/db'
import { feedUrls, generateFeedToken, isFeedConfigured } from '@/lib/portal/calendar-feed'
import { pgErrorCode } from '@/lib/ws/db'

// Odběr kalendáře klienta (KP22, R-162): zapnout (nebo vyměnit odkaz) a vypnout.
// Člen se bere ze session, nikdy z formuláře. Odkaz se vrací jen tady, jednou;
// v databázi zůstane jen jeho otisk, takže ho nikdo nezjistí zpětně.

export type FeedResult =
  | { success: true; url: string; webcalUrl: string }
  | { success: false; error: string }

const ENDPOINT = 'klient_kalendar_odkaz'
const WINDOW_MINUTES = 60
const MAX_PER_WINDOW = 10

const GENERIC = 'Odběr se nepodařilo nastavit. Zkuste to prosím znovu.'

export async function createCalendarFeedAction(): Promise<FeedResult> {
  const ctx = await getPortalContext()
  if (!ctx) return { success: false, error: 'Přihlaste se prosím znovu.' }
  if (!isFeedConfigured()) return { success: false, error: 'Odběr kalendáře zatím není zapnutý. Napište mi prosím zprávu.' }
  // Limit na člena: nový odkaz zneplatní starý, takže rychlé opakování nedává smysl.
  if (await isApiRateLimited(ENDPOINT, ctx.memberId, WINDOW_MINUTES, MAX_PER_WINDOW)) {
    return { success: false, error: 'Odkaz jste teď vytvářeli příliš často. Zkuste to prosím za chvíli.' }
  }
  await recordApiRequest(ENDPOINT, ctx.memberId)

  const { token, hash } = generateFeedToken()
  try {
    await portalDb({ clientId: ctx.clientId })`SELECT portal.create_calendar_feed(${ctx.memberId}, ${hash})`
  } catch (err) {
    if (pgErrorCode(err) === '42883') return { success: false, error: 'Odběr kalendáře zatím není zapnutý. Napište mi prosím zprávu.' }
    console.error('[klient] odběr kalendáře se nevytvořil:', err instanceof Error ? err.name : 'unknown')
    return { success: false, error: GENERIC }
  }
  revalidatePath('/klient/konzultace')
  const { https, webcal } = feedUrls(token)
  return { success: true, url: https, webcalUrl: webcal }
}

export async function revokeCalendarFeedAction(): Promise<{ success: boolean; error?: string }> {
  const ctx = await getPortalContext()
  if (!ctx) return { success: false, error: 'Přihlaste se prosím znovu.' }
  try {
    await portalDb({ clientId: ctx.clientId })`SELECT portal.revoke_calendar_feed(${ctx.memberId})`
  } catch (err) {
    console.error('[klient] odběr kalendáře se nevypnul:', err instanceof Error ? err.name : 'unknown')
    return { success: false, error: 'Odběr se nepodařilo vypnout. Zkuste to prosím znovu.' }
  }
  revalidatePath('/klient/konzultace')
  return { success: true }
}
