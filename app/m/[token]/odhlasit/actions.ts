'use server'

import { publicToken } from '@/lib/public-token'
import { unsubscribeByToken } from '@/lib/admin/mailing/store'

/** Veřejná akce: přístup dává jen náhodný token zprávy z e-mailu. */
export async function unsubscribeMailingAction(raw: unknown): Promise<{ ok: boolean }> {
  const token = publicToken(raw)
  if (!token) return { ok: false }
  try {
    return { ok: await unsubscribeByToken(token) }
  } catch (err) {
    console.error('[mailing] odhlášení selhalo:', err instanceof Error ? err.name : 'unknown')
    return { ok: false }
  }
}
