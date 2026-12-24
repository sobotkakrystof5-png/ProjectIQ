import 'server-only'
import {
  buildAuthRequest,
  exchangeCode,
  GoogleNotConnectedError,
  googleConfigured,
  refreshAccess,
  revokeSealed,
  type Fetch,
} from '@/lib/admin/google/oauth'
import { teamDb } from './db'

// Google účet člověka z týmu (R-214, TM08, D-T7, D-T13). Stejný klient OAuth
// a oprávnění jako u Kryštofa (`calendar.events`, Internal pod vizeon.cz,
// takže jen účty @vizeon.cz). Obnovovací token je zašifrovaný klíčem
// GOOGLE_TOKEN_KEY a v databázi ho čte jen funkce team.my_google() pro
// přihlášeného člověka — token jednoho nejde použít pro druhého.

export const TEAM_GOOGLE_CALLBACK = '/api/tym/google/callback'

export function teamGoogleRedirect(origin: string): string {
  return `${origin}${TEAM_GOOGLE_CALLBACK}`
}

export function newTeamAuthRequest(origin: string) {
  return buildAuthRequest(teamGoogleRedirect(origin))
}

export type TeamGoogleStatus =
  | { configured: false }
  | { configured: true; connected: false }
  | { configured: true; connected: true; email: string | null; connectedAt: string }

type Stored = { email: string | null; refresh: string; scope: string; connectedAt: string }

const missing = (err: unknown) => ['42883', '42P01', '3F000'].includes((err as { code?: string })?.code ?? '')

async function loadStored(memberId: string): Promise<Stored | null> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.my_google()`
    const r = rows[0]
    if (!r || typeof r.refresh_token !== 'string') return null
    return {
      email: typeof r.email === 'string' ? r.email : null,
      refresh: r.refresh_token,
      scope: String(r.scope ?? ''),
      connectedAt: new Date(r.connected_at as string).toISOString(),
    }
  } catch (err) {
    if (missing(err)) return null
    throw err
  }
}

export async function teamGoogleStatus(memberId: string): Promise<TeamGoogleStatus> {
  if (!googleConfigured()) return { configured: false }
  const stored = await loadStored(memberId)
  return stored ? { configured: true, connected: true, email: stored.email, connectedAt: stored.connectedAt } : { configured: true, connected: false }
}

/** Přístupové tokeny v paměti procesu, zvlášť pro každého člověka. */
const cache = new Map<string, { token: string; expiresAt: number }>()

export async function completeTeamAuth(memberId: string, code: string, verifier: string, origin: string, fetchImpl: Fetch = fetch) {
  const t = await exchangeCode(code, verifier, teamGoogleRedirect(origin), fetchImpl)
  await teamDb({ memberId })`SELECT team.save_google(${t.email}, ${t.refreshSealed}, ${t.scope})`
  cache.set(memberId, { token: t.accessToken, expiresAt: Date.now() + (t.expiresIn - 60) * 1000 })
  return { email: t.email }
}

/** Přístupový token člověka. Odvolaný token propojení zahodí (člověk propojí znovu). */
export async function teamAccessToken(memberId: string, fetchImpl: Fetch = fetch): Promise<string> {
  const hit = cache.get(memberId)
  if (hit && hit.expiresAt > Date.now()) return hit.token
  const stored = await loadStored(memberId)
  if (!stored) throw new GoogleNotConnectedError('Google účet není propojený. Propojte ho v Profilu.')
  try {
    const t = await refreshAccess(stored.refresh, fetchImpl)
    cache.set(memberId, { token: t.token, expiresAt: Date.now() + (t.expiresIn - 60) * 1000 })
    return t.token
  } catch (err) {
    if ((err as { googleError?: string }).googleError === 'invalid_grant') {
      cache.delete(memberId)
      await teamDb({ memberId })`SELECT team.forget_google()`
      throw new GoogleNotConnectedError('Propojení s Googlem vypršelo. Propojte účet v Profilu znovu.')
    }
    throw err
  }
}

export async function disconnectTeamGoogle(memberId: string, fetchImpl: Fetch = fetch): Promise<void> {
  const stored = await loadStored(memberId)
  if (stored) await revokeSealed(stored.refresh, fetchImpl)
  cache.delete(memberId)
  await teamDb({ memberId })`SELECT team.forget_google()`
}

/** Jen pro testy. */
export function resetTeamGoogleCacheForTests(): void {
  cache.clear()
}
