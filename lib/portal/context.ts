import 'server-only'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { supabaseConfigured } from '@/lib/supabase/config'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { portalDb, portalSystem } from './db'
import { PORTAL_NO_ACCESS_PATH, PORTAL_SIGN_IN_PATH, PORTAL_SPACES_PATH } from './paths'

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
  /** Kolika firem je člověk členem (Z2); od dvou se ukazuje přepínač. */
  spaceCount: number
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
 * Vybraná firma, když je člověk členem víc prostorů (Z2). V cookie je jen id
 * klienta; platí, jen když je mezi členstvími z databáze — cizí id z cookie
 * nic neotevře, prostě se vezme první prostor.
 */
export const PORTAL_SPACE_COOKIE = 'zk_klient_prostor'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Členství podle účtu **a** e-mailu z tokenu (R-161, migrace 146): do prostoru se
 * přihlásí jen adresa, na kterou přišla pozvánka. Bez e-mailu v tokenu nic.
 * Databáze bez migrace 146 nemá dvouparametrovou funkci (`42883`), pak platí
 * dosavadní hledání jen podle účtu, ať nasazení kódu před migrací nic nerozbije.
 * Řazení od nejstaršího členství (funkce ho drží v ORDER BY).
 */
async function lookupMembers(userId: string, email: string | null): Promise<MemberRow[]> {
  if (!email) return []
  try {
    return await portalSystem<MemberRow>`SELECT * FROM portal.member_lookup(${userId}, ${email})`
  } catch (err) {
    if ((err as { code?: string }).code !== '42883') throw err
    return await portalSystem<MemberRow>`SELECT * FROM portal.member_lookup(${userId})`
  }
}

const getMemberships = cache(async (): Promise<{ identity: PortalIdentity; rows: MemberRow[] } | null> => {
  const identity = await getPortalIdentity()
  if (!identity) return null
  return { identity, rows: await lookupMembers(identity.userId, identity.email) }
})

/** Id vybraného prostoru z cookie, jen ve správném tvaru. */
async function chosenClientId(): Promise<string | null> {
  const value = (await cookies()).get(PORTAL_SPACE_COOKIE)?.value ?? ''
  return UUID_RE.test(value) ? value.toLowerCase() : null
}

/** Který řádek členství platí: vybraný v cookie, jinak nejstarší. Čistá funkce kvůli testům. */
export function pickMembership<T extends { client_id: string }>(rows: T[], chosen: string | null): T | undefined {
  return (chosen ? rows.find((r) => r.client_id.toLowerCase() === chosen) : undefined) ?? rows[0]
}

export const getPortalContext = cache(async (): Promise<PortalContext | null> => {
  const m = await getMemberships()
  if (!m) return null
  const row = pickMembership(m.rows, await chosenClientId())
  if (!row) return null
  return {
    userId: m.identity.userId,
    clientId: row.client_id,
    memberId: row.member_id,
    role: row.role === 'owner' ? 'owner' : 'member',
    clientName: row.client_name,
    spaceCount: m.rows.length,
  }
})

export type PortalSpace = { clientId: string; clientName: string; current: boolean }

/** Všechny prostory přihlášeného člověka (pro přepínač). */
export async function listPortalSpaces(): Promise<PortalSpace[]> {
  const [m, ctx] = await Promise.all([getMemberships(), getPortalContext()])
  if (!m || !ctx) return []
  return m.rows.map((r) => ({ clientId: r.client_id, clientName: r.client_name, current: r.client_id === ctx.clientId }))
}

/** Vybral si člověk firmu sám (platná cookie s jeho prostorem)? */
export async function hasChosenSpace(): Promise<boolean> {
  const chosen = await chosenClientId()
  return chosen ? isOwnSpace(chosen) : false
}

/** Patří prostor přihlášenému člověku? Jen pak se smí vybrat. */
export async function isOwnSpace(clientId: string): Promise<boolean> {
  if (!UUID_RE.test(clientId)) return false
  const m = await getMemberships()
  return Boolean(m?.rows.some((r) => r.client_id.toLowerCase() === clientId.toLowerCase()))
}

/** Zapamatuje vybraný prostor. Volat jen ze server action nebo route handleru a jen s ověřeným id. */
export async function rememberPortalSpace(clientId: string): Promise<void> {
  ;(await cookies()).set(PORTAL_SPACE_COOKIE, clientId.toLowerCase(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  })
}

/**
 * Ve kterém z mých **ostatních** prostorů je zakázka (odkaz z e-mailu může vést
 * do jiné firmy, než je zrovna vybraná). Ptá se pod RLS každého prostoru zvlášť,
 * takže cizí zakázku nenajde nikdy.
 */
export async function otherSpaceOfProject(projectId: string): Promise<string | null> {
  if (!UUID_RE.test(projectId)) return null
  const [m, ctx] = await Promise.all([getMemberships(), getPortalContext()])
  if (!m || m.rows.length < 2) return null
  for (const r of m.rows) {
    if (r.client_id === ctx?.clientId) continue
    const found = await portalDb({ clientId: r.client_id })`SELECT 1 FROM portal.projects WHERE id = ${projectId}`
    if (found.length) return r.client_id
  }
  return null
}

/** Přihlášený člen firmy, jinak přesměrování na přihlášení / „bez přístupu“. */
export async function requireClient(): Promise<PortalContext> {
  const identity = await getPortalIdentity()
  if (!identity) redirect(PORTAL_SIGN_IN_PATH)
  const ctx = await getPortalContext()
  if (!ctx) redirect(PORTAL_NO_ACCESS_PATH)
  return ctx
}

/**
 * Zakázka v právě vybrané firmě není. Kdo je ve víc prostorech, zkusí se ostatní
 * (route `/klient/prostor/zakazka/[id]`, ta prostor sama přepne); jinak 404.
 */
export function notFoundOrOtherSpace(ctx: PortalContext, projectId: string, back: string): never {
  if (ctx.spaceCount > 1) redirect(`${PORTAL_SPACES_PATH}/zakazka/${projectId}?next=${encodeURIComponent(back)}`)
  notFound()
}
