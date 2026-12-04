import type { Metadata } from 'next'
import { ColdCallingScreen } from '@/components/admin/cold/views'
import { requireAdminPage } from '@/lib/auth'

export const metadata: Metadata = { title: 'Cold calling' }
export const dynamic = 'force-dynamic'

/** Cold calling (R-179): Volat, Firmy, Importy. Obrazovky jsou v components/admin/cold/views.tsx. */
export default async function ColdCallingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  return <ColdCallingScreen params={await searchParams} />
}
