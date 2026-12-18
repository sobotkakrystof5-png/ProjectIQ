import Link from 'next/link'
import { ArrowRight, Receipt } from 'lucide-react'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { countPendingCostDocuments } from '@/lib/admin/cost-docs/documents'
import { cn } from '@/lib/utils'

/**
 * Doklady k nákladům na Dnes (R-202, NA01): jeden řádek, jen když nějaký
 * doklad čeká Ke kontrole. Načítá se zvlášť, ať nezdrží zbytek Dnes.
 */
export async function CostDocsTodayCard() {
  return <CostDocsTodayRow count={await countPendingCostDocuments()} />
}

export function CostDocsTodayRow({ count }: { count: number }) {
  if (count === 0) return null
  const text = count === 1 ? '1 doklad čeká na kontrolu' : count <= 4 ? `${count} doklady čekají na kontrolu` : `${count} dokladů čeká na kontrolu`
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <Receipt size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Náklady
      </h2>
      <Link
        href="/dashboard/naklady"
        className="-mx-2 mt-3 flex min-h-11 items-center justify-between gap-3 rounded-chip px-2 py-1.5 text-sm text-ink hover:bg-navy-50"
      >
        <span>{text}</span>
        <ArrowRight size={16} strokeWidth={1.5} className="shrink-0 text-quiet" aria-hidden="true" />
      </Link>
    </Card>
  )
}
