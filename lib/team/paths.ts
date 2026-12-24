// Cesty prostoru Tým (R-214, TM02). Bez závislostí, aby je šlo importovat v proxy.ts.

export const TEAM_HOME_PATH = '/tym'
export const TEAM_PROJECTS_PATH = '/tym/zakazky'
export const TEAM_PROFILE_PATH = '/tym/profil'
/** Úkoly od Kryštofa (TM04). */
export const TEAM_TASKS_PATH = '/tym/ukoly'
/** Chat s klienty přidělených zakázek (TM03). */
export const TEAM_MESSAGES_PATH = '/tym/zpravy'
/** Kalendář a harmonogram (TM07). */
export const TEAM_CALENDAR_PATH = '/tym/kalendar'
/** Hovory s klienty (TM07). */
export const TEAM_CALLS_PATH = '/tym/hovory'
/** Novinky pro tým a oznámení od Kryštofa (TM09). */
export const TEAM_NEWS_PATH = '/tym/novinky'
/** Zvonek: upozornění na zprávy od klientů (TM03). */
export const TEAM_NOTIFICATIONS_PATH = '/tym/upozorneni'
export const TEAM_SIGN_IN_PATH = '/tym/prihlaseni'
export const TEAM_INVITE_PATH = '/tym/pozvanka'
export const TEAM_FORGOT_PATH = '/tym/zapomenute-heslo'
/** Sem vede odkaz z e-mailu se změnou hesla (výměna kódu za session). */
export const TEAM_AUTH_CALLBACK_PATH = '/tym/auth/potvrzeni'
/** Nové heslo — chce session z odkazu, proto není veřejné. */
export const TEAM_NEW_PASSWORD_PATH = '/tym/nove-heslo'
/** Ověřovací aplikace: zapnutí při prvním přihlášení, jinak kód (D-T10). */
export const TEAM_MFA_PATH = '/tym/overeni'
export const TEAM_NO_ACCESS_PATH = '/tym/bez-pristupu'

/** Stránky /tym dostupné bez přihlášení (pozvánka si přihlášení řeší sama). */
export const TEAM_PUBLIC_PATHS = [
  TEAM_SIGN_IN_PATH,
  TEAM_INVITE_PATH,
  TEAM_FORGOT_PATH,
  TEAM_AUTH_CALLBACK_PATH,
  TEAM_NO_ACCESS_PATH,
] as const

/**
 * Kam po přihlášení. Jen cesta uvnitř `/tym`; cokoli jiného (cizí doména,
 * `//host`, zpětné lomítko) by byl otevřený redirect, tak se vrací přehled.
 */
export function safeTeamNext(next: unknown): string {
  if (typeof next !== 'string' || next.length > 300) return TEAM_HOME_PATH
  if (!/^\/tym(?:[/?#]|$)/.test(next) || next.includes('\\') || next.includes('//')) return TEAM_HOME_PATH
  return next
}

/** `/x` sedí na `/x` a `/x/…`, ne na `/xy`. Kopie z lib/security/csp.ts kvůli nulovým závislostem. */
function hasPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

export const isTeamPath = (pathname: string): boolean => hasPrefix(pathname, TEAM_HOME_PATH)
export const isTeamPublicPath = (pathname: string): boolean => TEAM_PUBLIC_PATHS.some((p) => hasPrefix(pathname, p))

/** Prostory, kam člověk z týmu nesmí (plán oddíl 4): klientský prostor a Workspace. */
const CLOSED_FOR_TEAM = ['/klient', '/w', '/api/ws'] as const
export const isClosedForTeam = (pathname: string): boolean => CLOSED_FOR_TEAM.some((p) => hasPrefix(pathname, p))

export type ProxySession = {
  userId: string | null
  /** Session patří adminovi (ADMIN_EMAIL, R-001). */
  admin: boolean
  /** Účet nese značku týmu v app_metadata (nastaví ji jen server, lib/supabase/team-marker.ts). */
  team: boolean
}

/**
 * Rozhodnutí proxy pro `/tym` a pro prostory zavřené týmu. `null` = pustit dál
 * (o oprávnění rozhodne `requireTeam()` / `requireClient()` / `requireWorkspace()`),
 * jinak přesměrování nebo 403 (API). Čistá funkce kvůli testům.
 *
 * - `/tym` bez přihlášení → přihlášení (veřejné stránky výjimkou), admin → `/dashboard`.
 * - `/klient` a `/w` s účtem týmu → `/tym` (admin výjimkou, ten značku nemá).
 * - `/dashboard` hlídá dál `checkAdminSession` (účet týmu není admin).
 */
export type TeamProxyDecision = null | { redirect: string } | { status: 403 }

export function teamProxyDecision(pathname: string, search: string, s: ProxySession): TeamProxyDecision {
  if (isTeamPath(pathname)) {
    if (isTeamPublicPath(pathname)) return null
    if (!s.userId) return { redirect: `${TEAM_SIGN_IN_PATH}?next=${encodeURIComponent(`${pathname}${search}`)}` }
    if (s.admin) return { redirect: '/dashboard' }
    return null
  }
  if (isClosedForTeam(pathname) && s.userId && s.team && !s.admin) {
    return pathname.startsWith('/api/') ? { status: 403 } : { redirect: TEAM_HOME_PATH }
  }
  return null
}

/** Nadpis levého panelu přihlašovacích stránek týmu (místo sloganu Workspace). */
export const TEAM_AUTH_HEADING = { lead: 'Každá zakázka', accent: 'na jednom místě.' } as const
