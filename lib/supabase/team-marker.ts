import 'server-only'
import { TEAM_APP_METADATA_KEY } from '@/lib/team/marker'

/**
 * Značka „účet týmu" v `app_metadata` účtu Supabase (R-214, TM02).
 *
 * Proxy podle ní pošle člověka z týmu z `/klient` a `/w` zpátky do `/tym`, aniž
 * by se ptala databáze. `app_metadata` (na rozdíl od `user_metadata`) smí měnit
 * jen server klíčem `SUPABASE_SERVICE_ROLE_KEY`, takže si ji nikdo nepodvrhne
 * ani nesmaže. Dostane se do JWT až po obnovení session.
 *
 * Je to jen druhá pojistka: o přístupu k datům rozhoduje členství v `team.members`
 * (`requireTeam()`), klientský prostor a Workspace chtějí vlastní členství.
 * Bez klíče se nic nenastaví (lokální vývoj) a vrací se `skipped`.
 */


const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type TeamMarkerResult = 'set' | 'skipped'

export async function markTeamAccount(userId: string, fetchImpl: typeof fetch = fetch): Promise<TeamMarkerResult> {
  const url = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  if (!UUID_RE.test(userId) || !url.startsWith('https://') || !key) return 'skipped'
  const res = await fetchImpl(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_metadata: { [TEAM_APP_METADATA_KEY]: true } }),
  })
  if (!res.ok) throw new Error(`supabase-admin:${res.status}`)
  return 'set'
}
