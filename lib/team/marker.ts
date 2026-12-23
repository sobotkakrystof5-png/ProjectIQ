// Značka „účet týmu" v app_metadata JWT (R-214, TM02). Bez závislostí, čte ji proxy.
// Nastavuje ji jen server klíčem service role (lib/supabase/team-marker.ts).

export const TEAM_APP_METADATA_KEY = 'zakaziq_team'

/** Nese claims značku týmu? */
export function hasTeamMarker(claims: Record<string, unknown> | null | undefined): boolean {
  const meta = claims?.app_metadata
  return typeof meta === 'object' && meta !== null && (meta as Record<string, unknown>)[TEAM_APP_METADATA_KEY] === true
}
