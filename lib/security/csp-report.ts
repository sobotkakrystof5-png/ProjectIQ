// Hlášení porušení CSP (SP04). Prohlížeč posílá dva tvary:
//   - `report-uri` (starší): `application/csp-report`, tělo `{ "csp-report": { … } }`
//     s klíči jako `document-uri`, `effective-directive`, `blocked-uri`;
//   - `report-to` (Reporting API): `application/reports+json`, tělo je pole
//     `[{ type: "csp-violation", body: { documentURL, effectiveDirective, blockedURL } }]`.
// Z obojího se uloží jen agregát: direktiva, zdroj zkrácený na origin nebo
// klíčové slovo, cesta bez dotazu a s nahrazenými id. Nic, co by šlo spojit
// s člověkem (IP, User-Agent, celé URL s tokenem), se neukládá ani nevypisuje.

/** Cesta, na kterou CSP posílá hlášení (`report-uri` i `Reporting-Endpoints`). */
export const CSP_REPORT_PATH = '/api/public/csp-report'

/** Název koncového bodu pro `report-to` a hlavičku `Reporting-Endpoints`. */
export const CSP_REPORT_GROUP = 'csp-endpoint'

/** Strop těla jednoho požadavku s hlášeními. */
export const CSP_REPORT_MAX_BODY = 16 * 1024

/** Nejvíc hlášení z jednoho požadavku (Reporting API je posílá v dávkách). */
export const MAX_REPORTS_PER_REQUEST = 20

export type CspViolation = {
  directive: string
  source: string
  path: string
  disposition: 'enforce' | 'report'
}

const KEYWORD_SOURCES = new Set(['inline', 'eval', 'self', 'data', 'blob', 'wasm-eval', 'trusted-types-policy', 'trusted-types-sink'])

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)

/** `script-src-elem 'nonce-…'` → `script-src-elem`. Jen malá písmena a pomlčky. */
export function normalizeDirective(raw: string | null): string | null {
  const first = raw?.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  return /^[a-z-]{1,40}$/.test(first) ? first : null
}

/**
 * Blokovaný zdroj jako origin (`https://cdn.example.com`) nebo klíčové slovo
 * (`inline`, `eval`, `data`…). Cesta a dotaz cizího URL se zahazují — mohl by
 * v nich být token nebo e-mail.
 */
export function normalizeSource(raw: string | null): string {
  if (!raw) return 'neznámý'
  const value = raw.trim().toLowerCase()
  if (KEYWORD_SOURCES.has(value)) return value
  if (value.startsWith('data:')) return 'data'
  if (value.startsWith('blob:')) return 'blob'
  try {
    const url = new URL(raw)
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'wss:' || url.protocol === 'ws:') {
      return url.origin.slice(0, 120)
    }
    return url.protocol.replace(/:$/, '').slice(0, 40) || 'neznámý'
  } catch {
    return /^[a-z-]{1,40}$/.test(value) ? value : 'neznámý'
  }
}

/** Úsek cesty, který vypadá jako id nebo token, se nahradí `:id`. */
function isIdLike(segment: string): boolean {
  if (/^\d+$/.test(segment)) return true
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return true
  if (segment.length >= 16) return true
  // Krátký token s číslicemi i písmeny (kód pozvánky apod.).
  return segment.length >= 8 && /\d/.test(segment) && /[a-z]/i.test(segment) && !segment.includes('-')
}

/** Stránka, na které porušení nastalo: jen cesta naší domény, bez dotazu, id jako `:id`. */
export function normalizePath(raw: string | null): string {
  if (!raw) return '/'
  let pathname: string
  try {
    pathname = new URL(raw, 'https://www.zakaziq.cz').pathname
  } catch {
    return '/'
  }
  const parts = pathname
    .split('/')
    .filter(Boolean)
    .slice(0, 6)
    .map((s) => {
      let seg = s
      try {
        seg = decodeURIComponent(s)
      } catch {
        // nechat, jak je
      }
      return isIdLike(seg) ? ':id' : seg.replace(/[^\p{L}\p{N}._-]/gu, '').slice(0, 40) || ':id'
    })
  return (`/${parts.join('/')}`).slice(0, 120)
}

/** Rozšíření prohlížeče vkládají vlastní skripty a styly — to není chyba webu, neukládá se. */
const EXTENSION_SOURCE = /^(chrome|moz|safari|safari-web|ms-browser)-extension$/

const keep = (v: CspViolation | null): v is CspViolation => v !== null && !EXTENSION_SOURCE.test(v.source)

function fromLegacy(body: Record<string, unknown>): CspViolation | null {
  const directive = normalizeDirective(str(body['effective-directive']) ?? str(body['violated-directive']))
  if (!directive) return null
  return {
    directive,
    source: normalizeSource(str(body['blocked-uri'])),
    path: normalizePath(str(body['document-uri'])),
    disposition: body.disposition === 'report' ? 'report' : 'enforce',
  }
}

function fromReportingApi(body: Record<string, unknown>): CspViolation | null {
  const directive = normalizeDirective(str(body.effectiveDirective) ?? str(body.violatedDirective))
  if (!directive) return null
  return {
    directive,
    source: normalizeSource(str(body.blockedURL)),
    path: normalizePath(str(body.documentURL)),
    disposition: body.disposition === 'report' ? 'report' : 'enforce',
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Rozebere tělo hlášení v obou tvarech. Neznámý tvar = prázdný seznam. */
export function parseCspReports(payload: unknown): CspViolation[] {
  const out: CspViolation[] = []
  if (Array.isArray(payload)) {
    for (const item of payload.slice(0, MAX_REPORTS_PER_REQUEST)) {
      if (!isObject(item) || item.type !== 'csp-violation' || !isObject(item.body)) continue
      const v = fromReportingApi(item.body)
      if (keep(v)) out.push(v)
    }
    return out
  }
  if (isObject(payload) && isObject(payload['csp-report'])) {
    const v = fromLegacy(payload['csp-report'])
    if (keep(v)) out.push(v)
  }
  return out
}
