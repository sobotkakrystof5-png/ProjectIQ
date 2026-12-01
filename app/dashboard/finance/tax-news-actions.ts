'use server'

import { revalidatePath } from 'next/cache'
import { requireAuth } from '@/lib/auth'
import { sql } from '@/lib/db'
import { syncTaxNews } from '@/lib/tax-news'

/**
 * Novinky z legislativy pro blok ve Financích.
 *
 * Data plní týdenní cron (`/api/cron/tax-news`); tyhle akce jen čtou
 * a odbavují přečtené. Všechno pod `requireAuth()` — je to interní
 * přehled, ne veřejný feed.
 */

/** Kolik novinek se v bloku drží. Starší už nikdo nečte a jen prodlužují stránku. */

export async function markTaxNewsRead(id: string): Promise<void> {
  await requireAuth()

  await sql`UPDATE tax_news SET read = true WHERE id = ${id}`
  revalidatePath('/dashboard/finance')
}

export async function markAllTaxNewsRead(): Promise<void> {
  await requireAuth()

  await sql`UPDATE tax_news SET read = true WHERE read = false`
  revalidatePath('/dashboard/finance')
}

/**
 * Ruční stažení mimo týdenní cron — po prvním nasazení je tabulka prázdná
 * a čekat na pondělí by znamenalo dívat se týden na prázdný blok.
 *
 * Bezpečné opakovat: stejná idempotentní cesta jako cron.
 */
export async function refreshTaxNews(): Promise<{ inserted: number; error?: string }> {
  await requireAuth()

  try {
    const result = await syncTaxNews()
    revalidatePath('/dashboard/finance')

    return {
      inserted: result.inserted,
      ...(result.failedFeeds.length > 0
        ? { error: `Nepodařilo se stáhnout: ${result.failedFeeds.join(', ')}` }
        : {}),
    }
  } catch (err) {
    console.error('[tax-news] Ruční stažení selhalo:', err)
    return { inserted: 0, error: 'Novinky se nepodařilo stáhnout. Zkus to za chvíli.' }
  }
}
