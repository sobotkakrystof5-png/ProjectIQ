'use server'

import { after } from 'next/server'
import { publicToken } from '@/lib/public-token'
import { unsubscribeByToken } from '@/lib/admin/mailing/store'
import { pushSoon } from '@/lib/admin/newsletter/sync'

/** Veřejná akce: přístup dává jen náhodný token zprávy z e-mailu. */
export async function unsubscribeMailingAction(raw: unknown): Promise<{ ok: boolean }> {
  const token = publicToken(raw)
  if (!token) return { ok: false }
  try {
    const ok = await unsubscribeByToken(token)
    // Odhlášení platí i pro newsletter, ať to hned ví i Ecomail (R-217).
    if (ok) after(pushSoon)
    return { ok }
  } catch (err) {
    console.error('[mailing] odhlášení selhalo:', err instanceof Error ? err.name : 'unknown')
    return { ok: false }
  }
}
