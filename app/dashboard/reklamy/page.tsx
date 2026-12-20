import type { Metadata } from 'next'
import { AdsScreen } from '@/components/admin/ads/views'
import { requireAdminPage } from '@/lib/auth'

export const metadata: Metadata = { title: 'Reklamy' }
export const dynamic = 'force-dynamic'

/** Reklamy (R-205): Přehled a Kampaně z Mety, jen ke čtení. Obrazovky jsou v components/admin/ads/views.tsx. */
export default async function AdsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  return <AdsScreen params={await searchParams} />
}
