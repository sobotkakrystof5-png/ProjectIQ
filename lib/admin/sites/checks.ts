import 'server-only'
import https from 'node:https'
import tls from 'node:tls'
import { isIP } from 'node:net'
import { assertPublicHttpsUrl, dnsResolver, UrlGuardError, type Resolver } from '@/lib/project-media/url-guard'

/**
 * Kontroly webů ve správě (R-211, SW02): dostupnost, SSL a doména.
 *
 * Adresu zadal admin, ale kontrola ji otevírá ze serveru, takže jde přes SSRF
 * stráž (`assertPublicHttpsUrl`): jen https na výchozím portu, jen veřejné IP.
 * Spojení jde na **ověřenou** IP (pinning), takže druhý dotaz do DNS nic
 * nezmění, a přesměrování se nesleduje: 3xx znamená „web běží“ a jeho cíl se
 * nikdy neotevře. Limit 10 s na jednu kontrolu.
 *
 * Doména přes RDAP: `.cz` z rdap.nic.cz, ostatní podle seznamu IANA. Na RDAP
 * jde jen název domény v cestě k pevnému serveru registru.
 */

export const CHECK_TIMEOUT_MS = 10_000
const USER_AGENT = 'ZakazIQ-sprava/1.0'

export type UptimeResult = { ok: boolean; status: number | null; ms: number; cause: string | null }

/** Jeden požadavek na ověřenou IP. Vrací stavový kód; chyba sítě nebo limit = výjimka. */
export type Probe = (target: { url: URL; address: string }, method: 'HEAD' | 'GET', timeoutMs: number) => Promise<number>

export class ProbeTimeout extends Error {
  constructor() {
    super('timeout')
    this.name = 'ProbeTimeout'
  }
}

const CERT_ERRORS = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|HOSTNAME|altnames/i

/** Výchozí sonda: `https.request` na ověřenou IP, SNI a Host podle názvu, bez přesměrování a bez těla. */
export const httpsProbe: Probe = (target, method, timeoutMs) =>
  new Promise<number>((resolve, reject) => {
    const family = isIP(target.address) === 6 ? 6 : 4
    const hostname = target.url.hostname
    const req = https.request(
      {
        host: hostname,
        servername: isIP(hostname) ? undefined : hostname,
        port: 443,
        method,
        path: `${target.url.pathname || '/'}${target.url.search}`,
        headers: { 'user-agent': USER_AGENT, accept: '*/*' },
        agent: false,
        // Pinning: spojení jen na IP, kterou stráž ověřila jako veřejnou.
        lookup: ((_host: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) => {
          if (options?.all) cb(null, [{ address: target.address, family }])
          else cb(null, target.address, family)
        }) as never,
      },
      (res) => {
        clearTimeout(timer)
        resolve(res.statusCode ?? 0)
        res.destroy()
      },
    )
    const timer = setTimeout(() => req.destroy(new ProbeTimeout()), timeoutMs)
    req.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    req.end()
  })

function failureCause(err: unknown): string {
  if (err instanceof ProbeTimeout) return `Web neodpověděl do ${CHECK_TIMEOUT_MS / 1000} s`
  const code = (err as { code?: string })?.code ?? ''
  const message = (err as Error)?.message ?? ''
  if (CERT_ERRORS.test(code) || CERT_ERRORS.test(message)) return 'Neplatný certifikát SSL'
  if (code === 'ECONNREFUSED') return 'Server odmítl spojení'
  if (code === 'ECONNRESET') return 'Server spojení přerušil'
  return 'Web neodpovídá'
}

export type CheckDeps = {
  resolve?: Resolver
  probe?: Probe
  readCert?: (target: { hostname: string; address: string }, timeoutMs: number) => Promise<CertInfo>
  fetch?: typeof fetch
  now?: () => number
}

/**
 * Dostupnost: HEAD, při 405 nebo 501 ještě GET. Běží = 2xx nebo 3xx.
 * Adresa, která vede do vnitřní sítě, se vůbec neotevře.
 */
export async function checkUptime(rawUrl: string, deps: CheckDeps = {}): Promise<UptimeResult & { address: string | null }> {
  const now = deps.now ?? Date.now
  const started = now()
  let target
  try {
    target = await assertPublicHttpsUrl(rawUrl, deps.resolve ?? dnsResolver)
  } catch (err) {
    const cause =
      err instanceof UrlGuardError
        ? err.code === 'unresolved'
          ? 'Adresa webu se nepřeložila (DNS)'
          : err.code === 'private'
            ? 'Adresa vede do vnitřní sítě, nekontroluje se'
            : 'Adresa webu není platná'
        : 'Adresa webu není platná'
    return { ok: false, status: null, ms: Math.max(0, now() - started), cause, address: null }
  }
  const address = target.addresses[0]
  const probe = deps.probe ?? httpsProbe
  try {
    let status = await probe({ url: target.url, address }, 'HEAD', CHECK_TIMEOUT_MS)
    if (status === 405 || status === 501) status = await probe({ url: target.url, address }, 'GET', CHECK_TIMEOUT_MS)
    const ok = status >= 200 && status < 400
    return { ok, status, ms: Math.max(0, now() - started), cause: ok ? null : `Web vrací chybu ${status}`, address }
  } catch (err) {
    return { ok: false, status: null, ms: Math.max(0, now() - started), cause: failureCause(err), address }
  }
}

// ─── SSL ─────────────────────────────────────────────────────────────────────

export type CertInfo = { validTo: string | null; valid: boolean }

/** Platnost certifikátu přes TLS (i neplatného, ať je vidět, kdy vypršel). */
export const readCertExpiry = (target: { hostname: string; address: string }, timeoutMs: number): Promise<CertInfo> =>
  new Promise<CertInfo>((resolve, reject) => {
    const socket = tls.connect({
      host: target.address,
      port: 443,
      servername: isIP(target.hostname) ? undefined : target.hostname,
      rejectUnauthorized: false,
    })
    const timer = setTimeout(() => socket.destroy(new ProbeTimeout()), timeoutMs)
    socket.once('secureConnect', () => {
      clearTimeout(timer)
      const cert = socket.getPeerCertificate()
      const validTo = cert?.valid_to ? isoDate(new Date(cert.valid_to)) : null
      const valid = socket.authorized
      socket.end()
      resolve({ validTo, valid })
    })
    socket.once('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })

function isoDate(d: Date): string | null {
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
}

export async function checkSsl(rawUrl: string, deps: CheckDeps = {}): Promise<CertInfo & { ok: boolean }> {
  try {
    const target = await assertPublicHttpsUrl(rawUrl, deps.resolve ?? dnsResolver)
    const info = await (deps.readCert ?? readCertExpiry)({ hostname: target.hostname, address: target.addresses[0] }, CHECK_TIMEOUT_MS)
    return { ...info, ok: info.validTo !== null }
  } catch {
    return { validTo: null, valid: false, ok: false }
  }
}

// ─── Doména (RDAP) ───────────────────────────────────────────────────────────

/** Domény druhého řádu, pod kterými se registruje (zjednodušeně, pro běžné weby klientů). */
const SECOND_LEVEL = new Set(['co.uk', 'org.uk', 'com.au', 'net.au', 'co.at', 'or.at', 'com.pl', 'net.pl', 'org.pl'])

/** „shop.kavarna.cz" → „kavarna.cz", „x.co.uk" → „x.co.uk". */
export function registrableDomain(domain: string): string {
  const parts = domain.toLowerCase().replace(/\.$/, '').split('.')
  if (parts.length <= 2) return parts.join('.')
  const lastTwo = parts.slice(-2).join('.')
  return SECOND_LEVEL.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo
}

const IANA_BOOTSTRAP = 'https://data.iana.org/rdap/dns.json'
let bootstrap: { at: number; map: Map<string, string> } | null = null

/** Jen pro testy. */
export function resetRdapBootstrapForTests(): void {
  bootstrap = null
}

async function rdapBase(tld: string, fetchImpl: typeof fetch): Promise<string | null> {
  if (tld === 'cz') return 'https://rdap.nic.cz/'
  if (!bootstrap || Date.now() - bootstrap.at > 24 * 3600_000) {
    const res = await fetchImpl(IANA_BOOTSTRAP, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS), cache: 'no-store' })
    if (!res.ok) return null
    const json = (await res.json()) as { services?: [string[], string[]][] }
    const map = new Map<string, string>()
    for (const [tlds, urls] of json.services ?? []) {
      const url = urls.find((u) => u.startsWith('https://'))
      if (url) for (const t of tlds) map.set(t.toLowerCase(), url.endsWith('/') ? url : `${url}/`)
    }
    bootstrap = { at: Date.now(), map }
  }
  return bootstrap.map.get(tld) ?? null
}

/** Datum vypršení domény z RDAP, nebo `null`, když ho registr neřekne. */
export async function checkDomain(domain: string, deps: CheckDeps = {}): Promise<{ validTo: string | null; ok: boolean }> {
  const fetchImpl = deps.fetch ?? fetch
  const name = registrableDomain(domain)
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) return { validTo: null, ok: false }
  try {
    const base = await rdapBase(name.split('.').pop() ?? '', fetchImpl)
    if (!base) return { validTo: null, ok: false }
    const res = await fetchImpl(`${base}domain/${encodeURIComponent(name)}`, {
      headers: { accept: 'application/rdap+json, application/json' },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      cache: 'no-store',
    })
    if (!res.ok) return { validTo: null, ok: false }
    const json = (await res.json()) as { events?: { eventAction?: string; eventDate?: string }[] }
    const event = (json.events ?? []).find((e) => e.eventAction === 'expiration' && typeof e.eventDate === 'string')
    const validTo = event?.eventDate ? isoDate(new Date(event.eventDate)) : null
    return { validTo, ok: validTo !== null }
  } catch {
    return { validTo: null, ok: false }
  }
}

// ─── Varování před koncem ─────────────────────────────────────────────────────

/** Dny do konce (záporné = už vypršelo). */
export function daysUntil(validTo: string, today: string): number {
  return Math.round((Date.parse(`${validTo}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

/** Úroveň varování: 30 a 7 dní předem (D-SW6), `null` = zatím nic. */
export function expiryLevel(validTo: string | null, today: string): 30 | 7 | null {
  if (!validTo) return null
  const days = daysUntil(validTo, today)
  if (days <= 7) return 7
  if (days <= 30) return 30
  return null
}

// ─── PageSpeed (SW03, D-SW8) ─────────────────────────────────────────────────

/** Google PageSpeed Insights. Klíč jde v adrese (tak to API chce), proto se adresa nikdy nevypisuje. */
const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed'
/** Měření v Lighthouse trvá desítky sekund; obě strategie běží souběžně. */
export const PAGESPEED_TIMEOUT_MS = 40_000
/** Po úspěchu znovu za týden, po chybě za den (ať se nezahltí limit u nefunkčního webu). */
export const PAGESPEED_EVERY_MS = 7 * 86_400_000
export const PAGESPEED_RETRY_MS = 86_400_000

export type PageSpeedScore = {
  /** Skóre výkonu 0–100. */
  score: number | null
  lcpMs: number | null
  cls: number | null
  /** INP z dat skutečných návštěvníků (Chrome UX Report); malé weby ho nemají. */
  inpMs: number | null
}

export type PageSpeedRun = {
  ok: boolean
  mobile: PageSpeedScore | null
  desktop: PageSpeedScore | null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

/** Odpověď PSI → čísla. `null`, když v ní není skóre (chyba měření, nedostupný web). */
export function parsePageSpeed(json: unknown): PageSpeedScore | null {
  if (!json || typeof json !== 'object') return null
  const j = json as {
    lighthouseResult?: {
      runtimeError?: { code?: string }
      categories?: { performance?: { score?: unknown } }
      audits?: Record<string, { numericValue?: unknown } | undefined>
    }
    loadingExperience?: { metrics?: Record<string, { percentile?: unknown } | undefined> }
    originLoadingExperience?: { metrics?: Record<string, { percentile?: unknown } | undefined> }
  }
  const lh = j.lighthouseResult
  if (!lh || (lh.runtimeError?.code && lh.runtimeError.code !== 'NO_ERROR')) return null
  const raw = num(lh.categories?.performance?.score)
  if (raw === null || raw > 1) return null
  const inp =
    num(j.loadingExperience?.metrics?.INTERACTION_TO_NEXT_PAINT?.percentile) ??
    num(j.originLoadingExperience?.metrics?.INTERACTION_TO_NEXT_PAINT?.percentile)
  const lcp = num(lh.audits?.['largest-contentful-paint']?.numericValue)
  const cls = num(lh.audits?.['cumulative-layout-shift']?.numericValue)
  return {
    score: Math.round(raw * 100),
    lcpMs: lcp === null ? null : Math.round(lcp),
    cls: cls === null ? null : Math.round(cls * 1000) / 1000,
    inpMs: inp === null ? null : Math.round(inp),
  }
}

/** Klíč PageSpeed z prostředí; bez něj se měření přeskočí. */
export function pagespeedKey(): string | null {
  const key = process.env.PAGESPEED_API_KEY?.trim()
  return key ? key : null
}

/**
 * Změří web na telefonu i počítači. Adresa musí být https (u webu ve správě
 * vždy je); stránku stahuje Google, ne náš server. Chyba sítě nebo API = `ok: false`
 * bez textu chyby, ať se klíč z adresy nikam nedostane.
 */
export async function checkPageSpeed(
  rawUrl: string,
  key: string,
  deps: Pick<CheckDeps, 'fetch'> = {},
): Promise<PageSpeedRun> {
  let target: URL
  try {
    target = new URL(rawUrl)
  } catch {
    return { ok: false, mobile: null, desktop: null }
  }
  if (target.protocol !== 'https:') return { ok: false, mobile: null, desktop: null }
  const fetchImpl = deps.fetch ?? fetch
  const one = async (strategy: 'mobile' | 'desktop'): Promise<PageSpeedScore | null> => {
    const q = new URLSearchParams({ url: target.toString(), strategy, category: 'performance', key })
    try {
      const res = await fetchImpl(`${PSI_ENDPOINT}?${q.toString()}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(PAGESPEED_TIMEOUT_MS),
        cache: 'no-store',
      })
      if (!res.ok) return null
      return parsePageSpeed(await res.json())
    } catch {
      return null
    }
  }
  const [mobile, desktop] = await Promise.all([one('mobile'), one('desktop')])
  return { ok: mobile !== null || desktop !== null, mobile, desktop }
}
