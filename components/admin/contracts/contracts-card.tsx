import Link from 'next/link'
import { FilePlus2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/admin/card'
import { contractsFor, isContractsReady } from '@/lib/admin/contracts/store'
import { KIND_LABELS, STATUS_LABELS, formatCzDate } from '@/lib/admin/contracts/model'
import { CONTRACT_STATUS_TONE, toneVariant } from '@/lib/admin-status'

/**
 * Smlouvy u zakázky nebo kontaktu (R-205, SM05): seznam a „Připravit smlouvu“.
 * Vlastní dotaz v Suspense, ať nebrzdí zbytek stránky; bez migrace 190 se nekreslí.
 */
export async function ContractsCard({ projectId, contactId }: { projectId?: string; contactId?: string }) {
  if (!(await isContractsReady())) return null
  const items = await contractsFor({ projectId, contactId }).catch(() => [])
  const param = projectId ? `zakazka=${projectId}` : `kontakt=${contactId}`
  const newHref = `/dashboard/smlouvy?nova=1&${param}`

  return (
    <Card id="smlouvy">
      <CardHead
        title="Smlouvy"
        hint={items.length === 0 ? 'Zatím žádná. Smlouvu předvyplním z údajů, které tu už jsou.' : undefined}
        action={
          <Link href={newHref} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
            <FilePlus2 size={16} strokeWidth={1.5} aria-hidden />
            Připravit smlouvu
          </Link>
        }
      />
      {items.length > 0 && (
        <ul className="-mx-2 divide-y divide-navy-100">
          {items.map((c) => (
            <li key={c.id}>
              <Link href={`/dashboard/smlouvy/${c.id}`} className="flex min-h-11 items-center gap-3 rounded-tiny px-2 py-2.5 hover:bg-navy-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{c.title}</span>
                  <span className="block truncate text-xs text-quiet">
                    {KIND_LABELS[c.kind]}
                    {c.number ? ` · ${c.number}` : ''}
                    {c.validTo ? ` · do ${formatCzDate(c.validTo)}` : ''}
                  </span>
                </span>
                <Badge variant={toneVariant(CONTRACT_STATUS_TONE[c.status])}>{STATUS_LABELS[c.status]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
