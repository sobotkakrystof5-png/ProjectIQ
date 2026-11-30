import 'server-only'
import { randomBytes } from 'crypto'
import { hashWithPepper, isInviteConfigured } from './invite'

/**
 * Odběr kalendáře klienta přes tajný odkaz (KP22, R-162, návrh N3).
 *
 * Kalendářová aplikace (Google, Apple, Outlook) nemá přihlášení do prostoru,
 * zná jen adresu. Odkaz proto nese 256 bitů náhody a v databázi je jen jeho
 * HMAC otisk (stejný pepř jako u pozvánek, jiná doména): z uniklé databáze se
 * odkaz sestavit nedá. Jeden odkaz na člena; nový ho nahradí, vypnutí ho smaže.
 * Vlastník odkazu ho vidí jen v okamžiku vytvoření.
 */

export const FEED_TOKEN_RE = /^zkal_[A-Za-z0-9_-]{43}$/

/** Bez pepře (stejného jako u pozvánek) odkaz nejde vytvořit ani ověřit. */
export const isFeedConfigured = (): boolean => isInviteConfigured()

export function hashFeedToken(token: string): string {
  return hashWithPepper('kalendar', token)
}

export function generateFeedToken(): { token: string; hash: string } {
  const token = `zkal_${randomBytes(32).toString('base64url')}`
  return { token, hash: hashFeedToken(token) }
}

/** Z přijaté části adresy (`…/<token>` nebo `…/<token>.ics`) vytáhne token, jinak `null`. */
export function parseFeedToken(segment: string): string | null {
  const token = segment.endsWith('.ics') ? segment.slice(0, -4) : segment
  return FEED_TOKEN_RE.test(token) ? token : null
}

export function feedAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || '').replace(/\/+$/, '')
}

/** Adresa odběru pro prohlížeč a pro Apple Kalendář (`webcal://`). */
export function feedUrls(token: string): { https: string; webcal: string } {
  const https = `${feedAppUrl()}/api/public/klient-kalendar/${token}.ics`
  return { https, webcal: https.replace(/^https?:\/\//, 'webcal://') }
}
