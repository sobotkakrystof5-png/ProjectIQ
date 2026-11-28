import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { supabaseConfigured } from '@/lib/supabase/config'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { portalSystem } from './db'
import { PORTAL_NO_ACCESS_PATH, PORTAL_SIGN_IN_PATH } from './paths'

// Kdo je přihlášený klient (KP05, od R-107 přes Supabase Auth). Supabase řekne,
// kdo je člověk; které firmě patří, řekne tabulka portal.members (funkce
// member_lookup, od R-161 i podle e-mailu z pozvánky). Bez členství není
// přístup, i když je session platná — to platí i pro admina, který je ve
// stejném projektu Supabase. clientId se nikdy nebere z URL ani z formuláře.

export interface PortalContext {
  userId: string
  clientId: string
  memberId: string
  role: 'owner' | 'member'
  clientName: string
}

export type PortalIdentity = { userId: string; email: string | null }

/**
 * Přihlášený člověk podle podepsaného tokenu. `getClaims()` ověří podpis
 * (ES256) lokálně; `getSession()` by jen přečetl cookie a věřit se mu nesmí.
 */
export const getPortalIdentity = cache(async (): Promise<PortalIdentity | null> => {
  if (!supabaseConfigured()) return null
  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.auth.getClaims()
  const claims = error ? null : data?.claims
  const userId = typeof claims?.sub === 'string' ? claims.sub : ''
  if (!userId) return null
  return { userId, email: typeof claims?.email === 'string' ? claims.email : null }
})

type MemberRow = { client_id: string; member_id: string; role: string; client_name: string }

/**
 * Člen podle účtu **a** e-mailu z tokenu (R-161, migrace 146): do prostoru se
 * přihlásí jen adresa, na kterou přišla pozvánka. Bez e-mailu v tokenu nic.
 * Databáze bez migrace 146 nemá dvouparametrovou funkci (`42883`), pak platí
 * dosavadní hledání jen podle účtu, ať nasazení kódu před migrací nic nerozbije.
 */
async function lookupMember(userId: string, email: string | null): Promise<MemberRow | undefined> {
  if (!email) return undefined
  try {
    const rows = await portalSystem<MemberRow>`SELECT * FROM portal.member_lookup(${userId}, ${email})`
    return rows[0]
  } catch (err) {
    if ((err as { code?: string }).code !== '42883') throw err
    const rows = await portalSystem<MemberRow>`SELECT * FROM portal.member_lookup(${userId})`
    return rows[0]
  }
}

export const getPortalContext = cache(async (): Promise<PortalContext | null> => {
  const identity = await getPortalIdentity()
  if (!identity) return null
  const row = await lookupMember(identity.userId, identity.email)
  if (!row) return null
  return {
    userId: identity.userId,
    clientId: row.client_id,
    memberId: row.member_id,
    role: row.role === 'owner' ? 'owner' : 'member',
    clientName: row.client_name,
  }
})

/** Přihlášený člen firmy, jinak přesměrování na přihlášení / „bez přístupu“. */
export async function requireClient(): Promise<PortalContext> {
  const identity = await getPortalIdentity()
  if (!identity) redirect(PORTAL_SIGN_IN_PATH)
  const ctx = await getPortalContext()
  if (!ctx) redirect(PORTAL_NO_ACCESS_PATH)
  return ctx
}
