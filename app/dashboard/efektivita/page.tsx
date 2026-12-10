import type { Metadata } from 'next'
import { DiaryScreen } from '@/components/admin/diary/diary-screen'
import { requireAdminPage } from '@/lib/auth'

export const metadata: Metadata = { title: 'Efektivita' }
export const dynamic = 'force-dynamic'

/** Efektivita (R-189): deník a úkolníček. Obrazovka je v components/admin/diary/diary-screen.tsx. */
export default async function DiaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  return <DiaryScreen params={await searchParams} />
}
