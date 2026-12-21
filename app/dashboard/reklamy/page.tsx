import type { Metadata } from 'next'
import { AdsScreen } from '@/components/admin/ads/views'
import { requireAdminPage } from '@/lib/auth'

export const metadata: Metadata = { title: 'Reklamy' }
export const dynamic = 'force-dynamic'
// Připojení účtu Mety stáhne 120 dní historie v témže požadavku (RK05).
export const maxDuration = 60

/** Reklamy (R-206): Přehled a Kampaně z Mety, jen ke čtení. Obrazovky jsou v components/admin/ads/views.tsx. */
export default async function AdsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  return <AdsScreen params={await searchParams} />
}
