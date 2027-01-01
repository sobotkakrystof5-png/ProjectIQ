import type { Metadata } from 'next'
import { WarmCallsScreen } from '@/components/admin/warm/views'
import { requireAdminPage } from '@/lib/auth'

export const metadata: Metadata = { title: 'Warm Calls' }
export const dynamic = 'force-dynamic'

/** Warm Calls (R-219): Lidé, Volat, Přehled. Obrazovky jsou v components/admin/warm/views.tsx. */
export default async function WarmCallsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  return <WarmCallsScreen params={await searchParams} />
}
