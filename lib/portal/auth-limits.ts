import 'server-only'
import { createHash, createHmac } from 'crypto'
import { headers } from 'next/headers'
import { isApiRateLimited, recordApiRequest } from '@/lib/api-rate-limit'
import { clientIpFromHeaders } from '@/lib/security/client-ip'

// Limit pokusů o přihlášení do klientského prostoru (Z2). Supabase volá náš
// server, takže jeho vlastní limity vidí jen IP Vercelu: jeden útočník by tak
// mohl zkoušet hesla bez omezení, nebo naopak vyčerpat limit všem klientům
// najednou. Počítá se proto jako ve Workspace (R-154): na IP člověka (proti
// zahlcení) a na e-mail (proti zkoušení hesla jednoho účtu z mnoha adres).
//
// Počítadlo je tabulka `api_requests` jako u ostatních limitů prostoru. E-mail
// do ní nejde čitelně, jen jako HMAC. Výpadek počítadla přihlášení neblokuje.

export type AuthLimit = { endpoint: string; max: number; windowMinutes: number }

export const AUTH_LIMITS = {
  /** Přihlášení heslem z jedné IP. */
  passwordPerIp: { endpoint: 'klient-auth-pass-ip', max: 20, windowMinutes: 10 },
  /** Přihlášení, odkaz na nové heslo a založení přístupu na jeden e-mail. */
  perEmail: { endpoint: 'klient-auth-email', max: 10, windowMinutes: 10 },
  /** Odkaz na nové heslo z jedné IP (Supabase posílá e-mail, limit e-mailů má celý projekt). */
  resetPerIp: { endpoint: 'klient-auth-reset-ip', max: 10, windowMinutes: 10 },
  /** Založení přístupu z pozvánky z jedné IP. */
  signupPerIp: { endpoint: 'klient-auth-signup-ip', max: 5, windowMinutes: 60 },
} satisfies Record<string, AuthLimit>

/** Klíč e-mailu pro počítadlo: HMAC s pepřem pozvánek, čitelně se nic neukládá. */
export function emailLimitKey(email: string): string {
  const value = email.trim().toLowerCase()
  const pepper = process.env.PORTAL_INVITE_PEPPER || process.env.AGENT_KEY_PEPPER
  const digest = pepper
    ? createHmac('sha256', pepper).update(`klient-auth:${value}`).digest('hex')
    : createHash('sha256').update(`klient-auth:${value}`).digest('hex')
  return `e:${digest.slice(0, 40)}`
}

async function hit(limit: AuthLimit, key: string): Promise<boolean> {
  if (await isApiRateLimited(limit.endpoint, key, limit.windowMinutes, limit.max)) return true
  await recordApiRequest(limit.endpoint, key)
  return false
}

/**
 * Započítá pokus. `true` = moc pokusů, odmítnout ještě před voláním Supabase.
 * Počítá se každý pokus, i úspěšný — jinak by šlo mezi zkoušení cizích hesel
 * vkládat přihlášení vlastním účtem.
 */
export async function tooManyAuthAttempts(ipLimit: AuthLimit, email?: string): Promise<boolean> {
  try {
    if (await hit(ipLimit, clientIpFromHeaders(await headers()))) return true
    return email ? await hit(AUTH_LIMITS.perEmail, emailLimitKey(email)) : false
  } catch (err) {
    // Výpadek počítadla nesmí zablokovat přihlášení; Supabase má vlastní limity.
    console.error('[klient/auth] počítadlo pokusů selhalo:', err instanceof Error ? err.name : 'unknown')
    return false
  }
}
