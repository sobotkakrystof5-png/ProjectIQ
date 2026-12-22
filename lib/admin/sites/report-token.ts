import 'server-only'
import { createHash, randomBytes } from 'node:crypto'

/** Token odkazu `/zprava/<token>` měsíční zprávy (R-213). */

/** 32 náhodných bajtů jako base64url (43 znaků). V databázi jen otisk. */
export function newReportToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: reportTokenHash(token) }
}

export const REPORT_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

export function reportTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function reportUrl(token: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.zakaziq.cz').replace(/\/+$/, '')
  return `${base}/zprava/${token}`
}

