import { timingSafeEqual } from 'crypto'
import { isIP } from 'node:net'
import type { NextRequest } from 'next/server'
import { clientIpFromHeaders } from '@/lib/security/client-ip'

// Constant-time comparison guards against timing attacks on the API key check.
function constantTimeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false

  return timingSafeEqual(a, b)
}

export function verifyApiKey(req: NextRequest, envVarName: string, headerName = 'x-api-key'): boolean {
  const expected = process.env[envVarName]
  if (!expected) return false

  const provided = req.headers.get(headerName)
  if (!provided) return false

  return constantTimeMatch(provided, expected)
}

// Cron endpoints authenticate via `Authorization: Bearer <CRON_SECRET>` (Vercel Cron's
// native format). Fails closed: a missing CRON_SECRET means no request is authorized,
// never "allow everything through".
export function verifyCronSecret(req: NextRequest): boolean {
  return verifyBearerApiKey(req, 'CRON_SECRET')
}

// Sdílené s cronem — externí systémy jako vizeon-lead-agent posílají klíč
// v `Authorization: Bearer <klíč>` místo `x-api-key`.
export function verifyBearerApiKey(req: NextRequest, envVarName: string): boolean {
  const expected = process.env[envVarName]
  if (!expected) return false

  const auth = req.headers.get('authorization')
  if (!auth?.startsWith('Bearer ')) return false
  const provided = auth.slice('Bearer '.length)

  return constantTimeMatch(provided, expected)
}

/** IP klienta (ověřená jako IP), nebo `unknown`. Sdílená logika: `lib/security/client-ip.ts`. */
export function getClientIp(req: NextRequest): string {
  return clientIpFromHeaders(req.headers)
}

/**
 * IP pro rate limit. Volá-li server webu (rezervace s ověřeným volnem,
 * kontaktní formulář, newsletter), spojení má výstupní IP Vercelu a limit by se
 * dělil mezi všechny návštěvníky. S **platným** klíčem se proto počítá IP
 * návštěvníka z `x-visitor-ip` (jen skutečná IPv4/IPv6); bez klíče se hlavička
 * nebere vůbec, ať si ji útočník nemůže střídat. Bez hlavičky IP spojení.
 */
export function visitorRateIp(req: NextRequest, keyOk: boolean): string {
  if (keyOk) {
    const visitor = req.headers.get('x-visitor-ip')?.trim()
    if (visitor && visitor.length <= 45 && isIP(visitor) !== 0) return visitor
  }
  return getClientIp(req)
}
