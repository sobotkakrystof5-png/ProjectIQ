import type { Metadata } from 'next'
import { ProcessBoardView } from '@/components/admin/process/board-view'
import { requireAdminPage } from '@/lib/auth'
import { loadWorkBoard } from '@/lib/admin/work-time'

export const metadata: Metadata = { title: 'Proces' }
export const dynamic = 'force-dynamic'

/** Práce › Proces (KP20, R-162). Data jedním kolem, zobrazení v components/admin/process/board-view.tsx. */
export default async function ProcessBoardPage({ searchParams }: { searchParams: Promise<{ klient?: string }> }) {
  await requireAdminPage()
  const [board, sp] = await Promise.all([loadWorkBoard(), searchParams])
  return <ProcessBoardView board={board} klient={sp.klient} now={new Date()} />
}
