import 'server-only'
import { requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'
import type { TaxNewsSource } from '@/lib/types'

export interface TaxNewsItem {
  id: string
  source: TaxNewsSource
  title: string
  link: string
  published_at: string | null
  summary: string | null
  read: boolean
}

export interface TaxNewsData {
  items: TaxNewsItem[]
  unreadCount: number
  /** Kdy naposledy cron něco zapsal — když je null, ještě neproběhl */
  lastSyncedAt: string | null
}

const NEWS_LIMIT = 12

export async function getTaxNews(): Promise<TaxNewsData> {
  await requireAuth()

  // Nepřečtené napřed; uvnitř obou skupin od nejnovější. `published_at` může
  // chybět (feed datum neuvedl) — takové položky patří na konec, ne nahoru,
  // proto NULLS LAST místo tichého záskoku za nejnovější.
  const [rows, meta] = await Promise.all([
    sql`
      SELECT id::text, source, title, link,
             published_at::text AS published_at, summary, read
      FROM tax_news
      ORDER BY read ASC, published_at DESC NULLS LAST, created_at DESC
      LIMIT ${NEWS_LIMIT}
    `,
    sql`
      SELECT COUNT(*) FILTER (WHERE read = false)::int AS unread,
             MAX(created_at)::text AS last_synced
      FROM tax_news
    `,
  ])

  return {
    items: rows as TaxNewsItem[],
    unreadCount: (meta[0]?.unread as number) ?? 0,
    lastSyncedAt: (meta[0]?.last_synced as string | null) ?? null,
  }
}
