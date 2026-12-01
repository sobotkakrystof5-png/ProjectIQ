'use server'

import { headers } from 'next/headers'
import { z } from 'zod'
import { publicToken } from '@/lib/public-token'
import { clientIpFromHeaders } from '@/lib/security/client-ip'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { respondAttendance } from '@/lib/admin/attendance'

/**
 * Odpověď klienta na stránce schůzky (Z7, R-174), bez přihlášení. Odkaz
 * s tokenem je jediný přístup: tvar tokenu se ověří dřív, než jde do dotazu,
 * vstupy přes Zod s délkou a limit na IP i na token (počítají se i neúspěšné
 * pokusy). Klient smí jen potvrdit účast, nebo požádat o jiný termín.
 */

export type AttendanceActionResult =
  | { ok: true; state: 'confirmed' | 'reschedule' }
  | { ok: false; error: 'not_found' | 'past' | 'limited' | 'invalid' | 'failed' }

const input = z.object({
  choice: z.enum(['confirmed', 'reschedule']),
  note: z.string().max(500).optional().default(''),
})

export async function respondAttendanceAction(token: string, raw: unknown): Promise<AttendanceActionResult> {
  const t = publicToken(token)
  if (t === null) return { ok: false, error: 'not_found' }
  const parsed = input.safeParse(raw)
  if (!parsed.success) return { ok: false, error: 'invalid' }

  const from = clientIpFromHeaders(await headers())
  // Na IP 20 odpovědí za 10 minut, na jeden odkaz 6 — víc klient nepotřebuje.
  if (
    (await isApiRateLimited('meeting_attendance', from, 10, 20)) ||
    (await isApiRateLimited('meeting_attendance_token', t, 10, 6))
  ) {
    return { ok: false, error: 'limited' }
  }
  await Promise.all([recordApiRequest('meeting_attendance', from), recordApiRequest('meeting_attendance_token', t)])

  try {
    const result = await respondAttendance(t, parsed.data.choice, parsed.data.note || null)
    if (!result.ok) return result
    return { ok: true, state: parsed.data.choice }
  } catch (err) {
    console.error('[schuzka] odpověď selhala:', err instanceof Error ? err.name : 'unknown')
    return { ok: false, error: 'failed' }
  }
}
