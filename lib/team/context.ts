import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { isAdminUser, supabaseConfigured } from '@/lib/supabase/config'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { sessionTooOld } from '@/lib/supabase/session-age'
import { teamSystem } from './db'
import { TEAM_MFA_PATH, TEAM_NO_ACCESS_PATH, TEAM_SIGN_IN_PATH } from './paths'

// Kdo je přihlášený v prostoru Tým (R-214, TM02). Supabase řekne, kdo je člověk;
// jestli smí dovnitř, řekne tabulka team.members (funkce member_lookup: účet,
// e-mail z tokenu a stav aktivní). Bez aktivního členství není přístup, i když je
// session platná; admin do /tym nesmí vůbec. Druhý faktor je povinný (D-T10):
// bez session aal2 jen stránka /tym/overeni. memberId se nikdy nebere z URL ani
// z formuláře a databáze ho stejně ověří znovu (team.current_member).

export interface TeamIdentity {
  userId: string
  email: string | null
  /** `aal2` = session prošla i ověřovací aplikací. */
  aal: string | null
  admin: boolean
  /** Starší než strop session (12 h od přihlášení, R-106). */
  tooOld: boolean
}

export interface TeamMember {
  memberId: string
  name: string
  chatName: string | null
}

export interface TeamContext extends TeamMember {
  userId: string
  email: string
}

export type TeamState =
  | { kind: 'anon' }
  | { kind: 'admin' }
  | { kind: 'expired'; identity: TeamIdentity }
  | { kind: 'no-member'; identity: TeamIdentity }
  | { kind: 'needs-mfa'; identity: TeamIdentity; member: TeamMember }
  | { kind: 'ok'; ctx: TeamContext }

/**
 * Čisté rozhodnutí o přístupu (kvůli testům). Pořadí je důležité: admin se
 * odmítne dřív, než se kohokoli hledá v databázi, a bez aktivního členství
 * se nedostane nikdo ani k ověřovací aplikaci.
 */
export function decideTeamState(identity: TeamIdentity | null, member: TeamMember | null): TeamState {
  if (!identity) return { kind: 'anon' }
  if (identity.admin) return { kind: 'admin' }
  if (identity.tooOld) return { kind: 'expired', identity }
  if (!member || !identity.email) return { kind: 'no-member', identity }
  if (identity.aal !== 'aal2') return { kind: 'needs-mfa', identity, member }
  return { kind: 'ok', ctx: { ...member, userId: identity.userId, email: identity.email } }
}

/**
 * Přihlášený člověk podle podepsaného tokenu. `getClaims()` ověří podpis
 * (ES256) lokálně; `getSession()` by jen přečetl cookie a věřit se mu nesmí.
 */
export const getTeamIdentity = cache(async (): Promise<TeamIdentity | null> => {
  if (!supabaseConfigured()) return null
  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.auth.getClaims()
  const claims = error ? null : data?.claims
  const userId = typeof claims?.sub === 'string' ? claims.sub : ''
  if (!claims || !userId) return null
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null
  return {
    userId,
    email,
    aal: typeof claims.aal === 'string' ? claims.aal : null,
    admin: isAdminUser(email, userId),
    tooOld: sessionTooOld(claims as Record<string, unknown>),
  }
})

type LookupRow = { member_id: string; name: string; chat_name: string | null }

/** Aktivní člověk z týmu podle účtu a e-mailu z tokenu (vypnutý = nikdo). */
async function lookupMember(identity: TeamIdentity): Promise<TeamMember | null> {
  if (!identity.email || identity.admin) return null
  const rows = await teamSystem<LookupRow>`SELECT * FROM team.member_lookup(${identity.userId}, ${identity.email})`
  const row = rows[0]
  return row ? { memberId: row.member_id, name: row.name, chatName: row.chat_name } : null
}

export const getTeamState = cache(async (): Promise<TeamState> => {
  const identity = await getTeamIdentity()
  const member = identity && !identity.admin && !identity.tooOld ? await lookupMember(identity) : null
  return decideTeamState(identity, member)
})

/** Plně přihlášený člověk z týmu (členství + druhý faktor), jinak `null`. Pro akce a API. */
export async function getTeamContext(): Promise<TeamContext | null> {
  const state = await getTeamState()
  return state.kind === 'ok' ? state.ctx : null
}

/** Kam poslat podle stavu (null = smí dál). */
export function teamRedirectFor(state: TeamState, next?: string): string | null {
  const back = next ? `?next=${encodeURIComponent(next)}` : ''
  switch (state.kind) {
    case 'anon':
    case 'expired':
      return `${TEAM_SIGN_IN_PATH}${back}`
    case 'admin':
      return '/dashboard'
    case 'no-member':
      return TEAM_NO_ACCESS_PATH
    case 'needs-mfa':
      return `${TEAM_MFA_PATH}${back}`
    case 'ok':
      return null
  }
}

/**
 * Pro každou stránku `/tym` mimo přihlášení. Vypnutý člověk (D-T11) skončí při
 * dalším kliknutí na „bez přístupu", protože member_lookup ho nenajde.
 */
export async function requireTeam(next?: string): Promise<TeamContext> {
  const state = await getTeamState()
  const to = teamRedirectFor(state, next)
  if (to || state.kind !== 'ok') redirect(to ?? TEAM_SIGN_IN_PATH)
  return state.ctx
}
