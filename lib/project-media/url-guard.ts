import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/**
 * Ochrana před SSRF u snímků živé verze (KP23, R-162, DECISIONS #070).
 *
 * Server otevírá adresu, kterou zadal admin — a stejně tak adresy, na které
 * ta stránka přesměruje nebo které načítá. Proto se nesmí dostat k ničemu
 * uvnitř: jen `https`, jen výchozí port, bez přihlašovacích údajů a jen
 * adresy, které po DNS ukazují na veřejné IP (IPv4 i IPv6, včetně IPv4
 * zabalené v IPv6). Kontroluje se každý požadavek stránky, ne jen první.
 */

export class UrlGuardError extends Error {
  constructor(
    readonly code: 'invalid' | 'scheme' | 'credentials' | 'port' | 'private' | 'unresolved',
    message: string,
  ) {
    super(message)
    this.name = 'UrlGuardError'
  }
}

/** Veřejná IPv4: žádná soukromá, místní, sdílená (CGNAT), dokumentační ani vyhrazená rozsahy. */
export function isPublicIpv4(ip: string): boolean {
  if (isIP(ip) !== 4) return false
  const [a, b, c] = ip.split('.').map(Number)
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false // tento počítač, soukromá, loopback, multicast a vyhrazené
  if (a === 100 && b >= 64 && b <= 127) return false // CGNAT
  if (a === 169 && b === 254) return false // link-local včetně metadat cloudu
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 168) return false
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false // IETF a dokumentace
  if (a === 192 && b === 88 && c === 99) return false // 6to4 relay
  if (a === 198 && (b === 18 || b === 19)) return false // měření
  if (a === 198 && b === 51 && c === 100) return false
  if (a === 203 && b === 0 && c === 113) return false
  return true
}

/** IPv6 jako osm 16bitových skupin; `null` = není to platná adresa. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.split('%')[0].toLowerCase()
  if (isIP(text) !== 6) return null
  // Zabalená IPv4 na konci (::ffff:1.2.3.4) se převede na dvě skupiny.
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (tail) {
    const [a, b, c, d] = tail[1].split('.').map(Number)
    text = text.slice(0, -tail[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [head, rest, ...extra] = text.split('::')
  if (extra.length > 0) return null
  const left = head ? head.split(':') : []
  const right = rest === undefined ? [] : rest ? rest.split(':') : []
  if (rest === undefined && left.length !== 8) return null
  const missing = 8 - left.length - right.length
  if (missing < 0 || (rest !== undefined && missing < 1)) return null
  const groups = [...left, ...Array(rest === undefined ? 0 : missing).fill('0'), ...right].map((g) => parseInt(g || '0', 16))
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null
}

const v4FromGroups = (hi: number, lo: number): string => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`

/** Veřejná IPv6: jen globální unicast; vnořená IPv4 musí být veřejná taky. */
export function isPublicIpv6(ip: string): boolean {
  const g = ipv6Groups(ip)
  if (!g) return false
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g
  if (g.every((x) => x === 0)) return false // ::
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) return false // ::1
  // IPv4 zabalená v IPv6: ::ffff:a.b.c.d, ::a.b.c.d (zastaralé), 64:ff9b::/96 (NAT64)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) return isPublicIpv4(v4FromGroups(g6, g7))
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return isPublicIpv4(v4FromGroups(g6, g7))
  if ((g0 & 0xe000) !== 0x2000) return false // všechno mimo 2000::/3 (soukromé fc00::/7, link-local fe80::/10, multicast…)
  if (g0 === 0x2001 && g1 === 0) return false // Teredo
  if (g0 === 0x2001 && g1 === 0xdb8) return false // dokumentace
  if (g0 === 0x2002) return false // 6to4
  return true
}

export const isPublicIp = (ip: string): boolean => (isIP(ip) === 4 ? isPublicIpv4(ip) : isIP(ip) === 6 ? isPublicIpv6(ip) : false)

export type Resolver = (hostname: string) => Promise<string[]>

/** Všechny adresy názvu (IPv4 i IPv6); chyba DNS = prázdný seznam. */
export const dnsResolver: Resolver = async (hostname) => {
  try {
    return (await lookup(hostname, { all: true })).map((a) => a.address)
  } catch {
    return []
  }
}

/**
 * Ověří název hostitele: IP v adrese musí být veřejná, název se přeloží
 * a **všechny** adresy musí být veřejné (jedna soukromá stačí k odmítnutí).
 * Vrací veřejné adresy.
 */
export async function assertPublicHost(hostname: string, resolve: Resolver = dnsResolver): Promise<string[]> {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
  if (!host) throw new UrlGuardError('invalid', 'Adresa webu není platná.')
  if (isIP(host)) {
    if (!isPublicIp(host)) throw new UrlGuardError('private', 'Tahle adresa vede dovnitř sítě, snímek se nedělá.')
    return [host]
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.')) {
    throw new UrlGuardError('private', 'Tahle adresa vede dovnitř sítě, snímek se nedělá.')
  }
  const addresses = await resolve(host)
  if (addresses.length === 0) throw new UrlGuardError('unresolved', 'Adresa webu neodpovídá. Zkontrolujte, že web běží.')
  if (addresses.some((a) => !isPublicIp(a))) throw new UrlGuardError('private', 'Tahle adresa vede dovnitř sítě, snímek se nedělá.')
  return addresses
}

export interface PublicTarget {
  url: URL
  hostname: string
  addresses: string[]
}

/** Adresa webu pro snímek: jen https na výchozím portu, bez přihlašovacích údajů, jen veřejná. */
export async function assertPublicHttpsUrl(raw: string, resolve: Resolver = dnsResolver): Promise<PublicTarget> {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new UrlGuardError('invalid', 'Adresa webu není platná.')
  }
  if (url.protocol !== 'https:') throw new UrlGuardError('scheme', 'Snímek jde udělat jen u webu na https://.')
  if (url.username || url.password) throw new UrlGuardError('credentials', 'Adresa nesmí obsahovat přihlašovací údaje.')
  if (url.port && url.port !== '443') throw new UrlGuardError('port', 'Snímek jde udělat jen u webu na běžném portu.')
  const addresses = await assertPublicHost(url.hostname, resolve)
  return { url, hostname: url.hostname.replace(/^\[|\]$/g, '').toLowerCase(), addresses }
}
