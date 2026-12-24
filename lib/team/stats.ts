import 'server-only'
import { teamDb } from './db'
import { EMPTY_STATS, toStats, type TeamStats } from './stats-model'

// Čísla a novinky pro člověka z týmu (R-214, TM09). Bez migrace 203 prázdno,
// Přehled jede dál.

const missing = (err: unknown) => ['42883', '42P01', '3F000'].includes((err as { code?: string })?.code ?? '')

export async function loadTeamStats(memberId: string): Promise<TeamStats> {
  try {
    return toStats((await teamDb({ memberId })`SELECT * FROM team.my_stats()`)[0])
  } catch (err) {
    if (missing(err)) return EMPTY_STATS
    throw err
  }
}

export type TeamNews = { id: string; title: string; body: string; tag: string; link: string | null; publishedAt: string }

export async function loadTeamNews(memberId: string, limit = 20): Promise<TeamNews[]> {
  try {
    const rows = await teamDb({ memberId })`SELECT * FROM team.news(${limit})`
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title ?? ''),
      body: String(r.body ?? ''),
      tag: String(r.tag ?? 'new'),
      link: typeof r.link_url === 'string' && r.link_url.startsWith('https://') ? r.link_url : null,
      publishedAt: new Date(r.published_at as string).toISOString(),
    }))
  } catch (err) {
    // 42703: databáze bez migrace 182 (publikum novinek) novinky pro tým nemá.
    if (missing(err) || (err as { code?: string })?.code === '42703') return []
    throw err
  }
}
