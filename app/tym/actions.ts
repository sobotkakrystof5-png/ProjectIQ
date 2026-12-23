'use server'

import QRCode from 'qrcode'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { teamDb, teamSystem } from '@/lib/team/db'
import { getTeamIdentity, getTeamState } from '@/lib/team/context'
import { hashTeamInviteCode, isTeamInviteCodeShape, TeamInviteConfigError } from '@/lib/team/invite'
import { TEAM_AUTH_LIMITS, tooManyCodeAttempts, tooManyTeamAttempts } from '@/lib/team/auth-limits'
import {
  TEAM_AUTH_CALLBACK_PATH,
  TEAM_HOME_PATH,
  TEAM_INVITE_PATH,
  TEAM_MFA_PATH,
  TEAM_NEW_PASSWORD_PATH,
  TEAM_SIGN_IN_PATH,
  safeTeamNext,
} from '@/lib/team/paths'
import { isAdminUser, supabaseConfigured } from '@/lib/supabase/config'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { TEAM_INVITE_METADATA_KEY, teamInviteEmailByHash } from '@/lib/supabase/signup-hook'
import { markTeamAccount } from '@/lib/supabase/team-marker'

// Přihlášení, pozvánka a ověřovací aplikace prostoru Tým (R-214, TM02).
// Všechno běží na serveru, prohlížeč na Supabase nesahá a CSP se nemění.
// Hlášky schválně neříkají, co přesně bylo špatně (neznámý e-mail × heslo ×
// cizí účet), aby nešlo zkoušet, co existuje.

export type TeamAuthOutcome = { ok: true; next: string } | { ok: false; error: string }
export type TeamTotpSetup = { factorId: string; qr: string; secret: string }
type Result<T> = { ok: true; data: T } | { ok: false; error: string }

const WRONG = 'Nesprávný e-mail nebo heslo.'
const BROKEN = 'Přihlášení teď nefunguje. Zkuste to prosím za chvíli.'
const SLOW_DOWN = 'Moc pokusů za sebou. Počkejte chvíli a zkuste to znovu.'
const INVALID_INVITE = 'Pozvánka už neplatí. Napište Kryštofovi a pošle vám novou.'
const WEAK = 'Heslo je moc snadné. Zkuste delší nebo méně obvyklé.'
const CODE_WRONG = 'Kód nesouhlasí. Opište ten, který aplikace ukazuje teď.'

const emailSchema = z.string().trim().toLowerCase().email().max(320)
const passwordSchema = z
  .string()
  .min(12, 'Heslo musí mít aspoň 12 znaků.')
  .max(200, 'Heslo může mít nejvýše 200 znaků.')
const codeSchema = z.string().trim().regex(/^\d{6}$/)
const factorSchema = z.string().trim().uuid()

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || '').replace(/\/+$/, '')
}

const mfaPath = (next: string) => `${TEAM_MFA_PATH}?next=${encodeURIComponent(safeTeamNext(next))}`

async function isActiveMember(userId: string, email: string): Promise<boolean> {
  const rows = await teamSystem<{ member_id: string }>`SELECT member_id FROM team.member_lookup(${userId}, ${email})`
  return rows.length > 0
}

/**
 * Heslo. Admin a kdokoli bez aktivního členství v týmu nesmí v prostoru nechat
 * session ani na chvíli. Druhý krok (ověřovací aplikace) je vždy, D-T10.
 */
export async function signInTeam(email: string, password: string, next: string): Promise<TeamAuthOutcome> {
  if (!supabaseConfigured()) return { ok: false, error: BROKEN }
  const e = emailSchema.safeParse(email)
  if (!e.success || typeof password !== 'string' || password.length === 0 || password.length > 200) {
    return { ok: false, error: WRONG }
  }
  if (await tooManyTeamAttempts(TEAM_AUTH_LIMITS.passwordPerIp, e.data)) return { ok: false, error: SLOW_DOWN }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.auth.signInWithPassword({ email: e.data, password })
  if (error || !data.user) return { ok: false, error: error?.status === 429 ? SLOW_DOWN : WRONG }

  let member = false
  if (!isAdminUser(data.user.email, data.user.id)) {
    try {
      member = await isActiveMember(data.user.id, e.data)
    } catch (err) {
      console.error('[tym] ověření členství selhalo:', err instanceof Error ? err.name : 'unknown')
      await supabase.auth.signOut({ scope: 'local' })
      return { ok: false, error: BROKEN }
    }
  }
  if (!member) {
    await supabase.auth.signOut({ scope: 'local' })
    return { ok: false, error: WRONG }
  }
  return { ok: true, next: mfaPath(next) }
}

/** Uplatní pozvánku, označí účet jako tým a obnoví session (ať značka je v tokenu). */
async function redeemAndMark(hash: string, userId: string, email: string): Promise<string | null> {
  let memberId: string | null = null
  try {
    const rows = await teamSystem<{ m: string | null }>`SELECT team.redeem_invite(${hash}, ${userId}, ${email}) AS m`
    memberId = rows[0]?.m ?? null
  } catch (err) {
    console.error('[tym] uplatnění pozvánky selhalo:', err instanceof Error ? err.name : 'unknown')
    return null
  }
  if (!memberId) return null
  try {
    if ((await markTeamAccount(userId)) === 'set') {
      const supabase = await createSupabaseServerClient()
      await supabase.auth.refreshSession()
    }
  } catch (err) {
    // Značka je jen druhá pojistka (proxy). Přístup k datům hlídá členství.
    console.error('[tym] značka účtu týmu se nenastavila:', err instanceof Error ? err.message : 'unknown')
  }
  return memberId
}

/**
 * Založí přístup z pozvánky: e-mail je ten, na který pozvánka zní (nikdy
 * z formuláře), heslo si člověk zvolí. Hook Supabase účet pustí jen s otiskem
 * platné pozvánky do týmu; pak se pozvánka hned uplatní a jde se na ověřovací aplikaci.
 */
export async function createTeamAccountFromInvite(code: string, password: string): Promise<TeamAuthOutcome> {
  if (!supabaseConfigured()) return { ok: false, error: BROKEN }
  if (!isTeamInviteCodeShape(code)) return { ok: false, error: INVALID_INVITE }
  const p = passwordSchema.safeParse(password)
  if (!p.success) return { ok: false, error: p.error.issues[0].message }

  let hash: string
  let email: string | null
  try {
    hash = hashTeamInviteCode(code)
    email = await teamInviteEmailByHash(hash)
  } catch (err) {
    if (!(err instanceof TeamInviteConfigError)) {
      console.error('[tym] ověření pozvánky selhalo:', err instanceof Error ? err.name : 'unknown')
    }
    return { ok: false, error: BROKEN }
  }
  if (!email) return { ok: false, error: INVALID_INVITE }
  if (await tooManyTeamAttempts(TEAM_AUTH_LIMITS.signupPerIp, email)) return { ok: false, error: SLOW_DOWN }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.auth.signUp({
    email,
    password: p.data,
    options: { data: { [TEAM_INVITE_METADATA_KEY]: hash } },
  })
  if (error) {
    if (error.code === 'user_already_exists') {
      return { ok: false, error: 'Tenhle e-mail už účet má. Přihlaste se a pozvánku přijměte.' }
    }
    if (error.code === 'weak_password') return { ok: false, error: WEAK }
    if (error.status === 429) return { ok: false, error: SLOW_DOWN }
    console.error('[tym] založení přístupu selhalo:', error.code ?? error.name)
    return { ok: false, error: BROKEN }
  }
  if (!data.user || !data.session) {
    return { ok: false, error: 'Poslali jsme vám e-mail s potvrzením. Po potvrzení se přihlaste a pozvánku přijměte.' }
  }

  const memberId = await redeemAndMark(hash, data.user.id, email)
  await supabase.auth.updateUser({ data: { [TEAM_INVITE_METADATA_KEY]: null } }).catch(() => undefined)
  if (!memberId) return { ok: false, error: INVALID_INVITE }
  return { ok: true, next: mfaPath(TEAM_HOME_PATH) }
}

/** Přihlášený člověk přijme pozvánku. E-mail se bere ze session, ne z formuláře. */
export async function acceptTeamInvite(code: string): Promise<never> {
  const identity = await getTeamIdentity()
  if (!identity) redirect(`${TEAM_SIGN_IN_PATH}?next=${encodeURIComponent(`${TEAM_INVITE_PATH}/${code}`)}`)
  if (identity.admin || !isTeamInviteCodeShape(code) || !identity.email) redirect(`${TEAM_INVITE_PATH}/neplatna`)
  let memberId: string | null = null
  try {
    memberId = await redeemAndMark(hashTeamInviteCode(code), identity.userId, identity.email)
  } catch (err) {
    if (!(err instanceof TeamInviteConfigError)) {
      console.error('[tym] uplatnění pozvánky selhalo:', err instanceof Error ? err.name : 'unknown')
    }
  }
  redirect(memberId ? mfaPath(TEAM_HOME_PATH) : `${TEAM_INVITE_PATH}/neplatna`)
}

export async function signOutTeam(): Promise<never> {
  if (supabaseConfigured()) {
    const supabase = await createSupabaseServerClient()
    await supabase.auth.signOut({ scope: 'local' })
  }
  redirect(TEAM_SIGN_IN_PATH)
}

/**
 * Odkaz na nové heslo. Odpověď je vždy stejná, ať e-mail existuje, nebo ne.
 * Admin si heslo tudy neobnoví. E-mail posílá Supabase (vlastní SMTP).
 */
export async function requestTeamPasswordReset(email: string): Promise<TeamAuthOutcome> {
  if (!supabaseConfigured()) return { ok: false, error: BROKEN }
  const e = emailSchema.safeParse(email)
  if (!e.success) return { ok: false, error: 'Zadejte prosím platný e-mail.' }
  if (await tooManyTeamAttempts(TEAM_AUTH_LIMITS.resetPerIp, e.data)) return { ok: false, error: SLOW_DOWN }
  if (!isAdminUser(e.data, null)) {
    const supabase = await createSupabaseServerClient()
    const redirectTo = `${appUrl()}${TEAM_AUTH_CALLBACK_PATH}?next=${encodeURIComponent(TEAM_NEW_PASSWORD_PATH)}`
    const { error } = await supabase.auth.resetPasswordForEmail(e.data, { redirectTo })
    if (error?.status === 429) return { ok: false, error: SLOW_DOWN }
    if (error) console.error('[tym] odkaz na nové heslo selhal:', error.code ?? error.name)
  }
  return { ok: true, next: TEAM_SIGN_IN_PATH }
}

/** Nové heslo (z odkazu i z Profilu). Chce plné přihlášení včetně ověřovací aplikace. */
export async function setTeamPassword(password: string): Promise<TeamAuthOutcome> {
  const state = await getTeamState()
  if (state.kind !== 'ok') return { ok: false, error: 'Nejdřív se přihlaste i kódem z aplikace.' }
  const p = passwordSchema.safeParse(password)
  if (!p.success) return { ok: false, error: p.error.issues[0].message }
  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.auth.updateUser({ password: p.data })
  if (error) {
    if (error.code === 'weak_password') return { ok: false, error: WEAK }
    if (error.code === 'same_password') return { ok: false, error: 'Nové heslo musí být jiné než to staré.' }
    return { ok: false, error: BROKEN }
  }
  await teamDb({ memberId: state.ctx.memberId })`SELECT team.log('profile.password_changed', NULL, '{}'::jsonb)`.catch(
    () => undefined,
  )
  return { ok: true, next: TEAM_HOME_PATH }
}

// ------------------------------------------------------------ Ověřovací aplikace (D-T10)

/**
 * Nový nepotvrzený faktor s QR kódem. Smí ho založit člověk, který aplikaci ještě
 * nemá (první přihlášení), nebo plně přihlášený (výměna telefonu v Profilu).
 * QR kreslí balíček `qrcode` (R-064) jako `data:` URL, CSP se nemění.
 */
export async function startTeamTotp(): Promise<Result<TeamTotpSetup>> {
  const state = await getTeamState()
  if (state.kind !== 'ok' && state.kind !== 'needs-mfa') return { ok: false, error: BROKEN }
  const supabase = await createSupabaseServerClient()
  const { data: existing } = await supabase.auth.mfa.listFactors()
  // Kdo aplikaci už má, musí nejdřív projít kódem (ne založit druhou místo něj).
  if (state.kind === 'needs-mfa' && (existing?.totp?.length ?? 0) > 0) return { ok: false, error: BROKEN }
  for (const factor of existing?.all ?? []) {
    if (factor.factor_type === 'totp' && factor.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: factor.id })
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `ZakazIQ Tým ${new Date().toISOString().slice(0, 16)}`,
    issuer: 'ZakazIQ Tým',
  })
  if (error || !data?.totp?.uri) return { ok: false, error: 'Nepovedlo se to. Zkuste to prosím znovu.' }
  const qr = await QRCode.toDataURL(data.totp.uri, { margin: 1, width: 240 })
  return { ok: true, data: { factorId: data.id, qr, secret: data.totp.secret } }
}

/** Potvrdí nový faktor kódem. Při výměně telefonu pak smaže ty staré. */
export async function confirmTeamTotp(factorId: string, code: string, next: string): Promise<TeamAuthOutcome> {
  const state = await getTeamState()
  if (state.kind !== 'ok' && state.kind !== 'needs-mfa') return { ok: false, error: BROKEN }
  const id = factorSchema.safeParse(factorId)
  const c = codeSchema.safeParse(code)
  if (!id.success) return { ok: false, error: BROKEN }
  if (!c.success) return { ok: false, error: 'Kód má šest číslic.' }
  if (await tooManyCodeAttempts(state.kind === 'ok' ? state.ctx.userId : state.identity.userId)) {
    return { ok: false, error: SLOW_DOWN }
  }
  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id.data, code: c.data })
  if (error) return { ok: false, error: error.status === 429 ? SLOW_DOWN : CODE_WRONG }

  const { data: factors } = await supabase.auth.mfa.listFactors()
  for (const f of factors?.totp ?? []) {
    if (f.id !== id.data) await supabase.auth.mfa.unenroll({ factorId: f.id })
  }
  const memberId = state.kind === 'ok' ? state.ctx.memberId : state.member.memberId
  await teamDb({ memberId })`SELECT team.log('mfa.enrolled', NULL, '{}'::jsonb)`.catch(() => undefined)
  return { ok: true, next: safeTeamNext(next) }
}

/** Kód z aplikace při přihlášení. */
export async function verifyTeamCode(code: string, next: string): Promise<TeamAuthOutcome> {
  const state = await getTeamState()
  if (state.kind === 'ok') return { ok: true, next: safeTeamNext(next) }
  if (state.kind !== 'needs-mfa') return { ok: false, error: BROKEN }
  const c = codeSchema.safeParse(code)
  if (!c.success) return { ok: false, error: 'Kód má šest číslic.' }
  if (await tooManyCodeAttempts(state.identity.userId)) return { ok: false, error: SLOW_DOWN }
  const supabase = await createSupabaseServerClient()
  const { data: factors } = await supabase.auth.mfa.listFactors()
  const factor = factors?.totp?.[0]
  if (!factor) return { ok: false, error: BROKEN }
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: c.data })
  if (error) return { ok: false, error: error.status === 429 ? SLOW_DOWN : CODE_WRONG }
  await teamDb({ memberId: state.member.memberId })`SELECT team.log('auth.signed_in', NULL, '{}'::jsonb)`.catch(
    () => undefined,
  )
  return { ok: true, next: safeTeamNext(next) }
}
