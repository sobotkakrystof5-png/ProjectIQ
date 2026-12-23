import 'server-only'
import { createHmac, randomBytes } from 'crypto'

// Pozvánky do týmu (R-214, TM01). Kód je jen v odkazu v e-mailu, v DB je
// HMAC-SHA256 s pepřem TEAM_INVITE_PEPPER (min. 32 znaků; bez něj pozvánky
// nejdou vytvořit ani uplatnit). Jednorázový, platí TEAM_INVITE_VALID_DAYS dní
// a jen pro e-mail, na který zní (team.redeem_invite v migraci 195).

export const TEAM_INVITE_VALID_DAYS = 7
import { TEAM_INVITE_PATH } from './paths'
export { TEAM_INVITE_PATH }
const CODE_RE = /^zt_[A-Za-z0-9]{32}$/
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

export class TeamInviteConfigError extends Error {
  constructor() {
    super('Chybí TEAM_INVITE_PEPPER (min. 32 znaků) — pozvánky do týmu nejdou vytvořit ani uplatnit.')
  }
}

function pepper(): string {
  const value = process.env.TEAM_INVITE_PEPPER ?? ''
  if (value.length < 32) throw new TeamInviteConfigError()
  return value
}

export const isTeamInviteConfigured = (): boolean => (process.env.TEAM_INVITE_PEPPER ?? '').length >= 32

export const isTeamInviteCodeShape = (code: string): boolean => CODE_RE.test(code)

/** Vlastní doména v HMAC, ať se otisk nikdy nerovná jinému otisku stejným pepřem. */
export function hashTeamInviteCode(code: string): string {
  return createHmac('sha256', pepper()).update(`team-invite:${code}`).digest('hex')
}

export function generateTeamInviteCode(): { code: string; hash: string } {
  let token = ''
  while (token.length < 32) {
    for (const byte of randomBytes(64)) {
      if (byte < 248 && token.length < 32) token += ALPHABET[byte % 62]
    }
  }
  const code = `zt_${token}`
  return { code, hash: hashTeamInviteCode(code) }
}

export const teamInviteExpiry = (now: Date = new Date()): Date =>
  new Date(now.getTime() + TEAM_INVITE_VALID_DAYS * 86_400_000)

export function teamInviteUrl(base: string, code: string): string {
  return `${base.replace(/\/+$/, '')}${TEAM_INVITE_PATH}/${code}`
}
