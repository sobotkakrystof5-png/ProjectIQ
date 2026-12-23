import 'server-only'
import { headers } from 'next/headers'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { emailLimitKey } from '@/lib/portal/auth-limits'
import { clientIpFromHeaders } from '@/lib/security/client-ip'

// Limit pokusů o přihlášení do prostoru Tým (R-214, TM02). Stejný důvod jako
// u klientského prostoru (lib/portal/auth-limits.ts): Supabase vidí jen IP
// Vercelu, počítáme proto sami na IP člověka, na e-mail a u kódu z ověřovací
// aplikace na účet. Vlastní počítadla, ať tým a klienti nesdílí limit.

export type TeamAuthLimit = { endpoint: string; max: number; windowMinutes: number }

export const TEAM_AUTH_LIMITS = {
  passwordPerIp: { endpoint: 'tym-auth-pass-ip', max: 20, windowMinutes: 10 },
  perEmail: { endpoint: 'tym-auth-email', max: 10, windowMinutes: 10 },
  resetPerIp: { endpoint: 'tym-auth-reset-ip', max: 10, windowMinutes: 10 },
  signupPerIp: { endpoint: 'tym-auth-signup-ip', max: 5, windowMinutes: 60 },
  /** Kód z ověřovací aplikace na jeden účet (6 číslic = milion možností). */
  codePerUser: { endpoint: 'tym-auth-code', max: 10, windowMinutes: 10 },
} satisfies Record<string, TeamAuthLimit>

async function hit(limit: TeamAuthLimit, key: string): Promise<boolean> {
  if (await isApiRateLimited(limit.endpoint, key, limit.windowMinutes, limit.max)) return true
  await recordApiRequest(limit.endpoint, key)
  return false
}

/** Započítá pokus z IP (a na e-mail). `true` = moc pokusů. Výpadek počítadla nic neblokuje. */
export async function tooManyTeamAttempts(ipLimit: TeamAuthLimit, email?: string): Promise<boolean> {
  try {
    if (await hit(ipLimit, clientIpFromHeaders(await headers()))) return true
    return email ? await hit(TEAM_AUTH_LIMITS.perEmail, emailLimitKey(email)) : false
  } catch (err) {
    console.error('[tym/auth] počítadlo pokusů selhalo:', err instanceof Error ? err.name : 'unknown')
    return false
  }
}

/** Pokus o kód z ověřovací aplikace na účet. */
export async function tooManyCodeAttempts(userId: string): Promise<boolean> {
  try {
    return await hit(TEAM_AUTH_LIMITS.codePerUser, `u:${userId.slice(0, 64)}`)
  } catch (err) {
    console.error('[tym/auth] počítadlo kódů selhalo:', err instanceof Error ? err.name : 'unknown')
    return false
  }
}
