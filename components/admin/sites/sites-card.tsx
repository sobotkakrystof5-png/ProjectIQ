import Link from 'next/link'
import { Globe } from 'lucide-react'
import { Card, CardHead } from '@/components/admin/card'
import { isSitesReady, sitesFor } from '@/lib/admin/sites/queries'
import { SiteStatusBadge, displayUrl, priceLine } from './site-bits'

/**
 * Weby ve správě u kontaktu a u zakázky (R-210, D-SW2). Vlastní dotaz
 * v Suspense, ať nebrzdí zbytek stránky; bez migrací 192 a 193 se nekreslí.
 * U zakázky bez webu ve správě nabídne „Převést do správy".
 */
export async function SitesCard({ contactId, projectId }: { contactId?: string; projectId?: string }) {
  if (!(await isSitesReady())) return null
  const items = await sitesFor({ contactId, projectId }).catch(() => [])
  const live = items.some((s) => s.status !== 'ended')
  const newHref = projectId ? `/dashboard/sprava/novy?zakazka=${projectId}` : `/dashboard/sprava/novy?kontakt=${contactId}`
  const action =
    projectId && live ? null : (
      <Link href={newHref} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
        <Globe size={16} strokeWidth={1.5} aria-hidden />
        {projectId ? 'Převést do správy' : 'Přidat web do správy'}
      </Link>
    )

  return (
    <Card id="sprava">
      <CardHead
        title="Weby ve správě"
        hint={
          items.length === 0
            ? projectId
              ? 'Až bude web hotový, převeďte ho do správy. Adresu a klienta předvyplním.'
              : 'Klient zatím nemá web ve správě.'
            : undefined
        }
        action={action ?? undefined}
      />
      {items.length > 0 && (
        <ul className="-mx-2 divide-y divide-navy-100">
          {items.map((s) => (
            <li key={s.id}>
              <Link href={`/dashboard/sprava/${s.id}`} className="flex min-h-11 items-center gap-3 rounded-tiny px-2 py-2.5 hover:bg-navy-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{s.name}</span>
                  <span className="block truncate text-xs text-quiet">
                    {displayUrl(s.url)} · <span className="font-num">{priceLine(s)}</span>
                  </span>
                </span>
                <SiteStatusBadge status={s.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
