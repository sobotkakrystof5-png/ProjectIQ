import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { EmptyState } from '@/components/ws/brand'
import { Card } from '@/components/admin/card'
import { SiteForm, type SiteFormContact } from '@/components/admin/sites/site-form'
import { requireAdminPage } from '@/lib/auth'
import { adminDb } from '@/lib/admin/db'
import { isSitesReady, loadSitePrefill } from '@/lib/admin/sites/queries'

export const metadata: Metadata = { title: 'Přidat web do správy' }
export const dynamic = 'force-dynamic'

/**
 * Nový web ve správě (R-210): ručně, ze zakázky (`?zakazka=`, „Převést do správy")
 * nebo z karty kontaktu (`?kontakt=`). Ze zakázky se předvyplní adresa, klient
 * a název; když už web ve správě je, stránka na něj odkáže místo druhého záznamu.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function NewSitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  const sp = await searchParams
  const projectId = one(sp.zakazka)
  const contactParam = one(sp.kontakt)
  if (projectId && !UUID_RE.test(projectId)) notFound()
  if (contactParam && !UUID_RE.test(contactParam)) notFound()

  const back = (
    <Link href="/dashboard/sprava" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm text-quiet transition-colors hover:text-ink">
      <ArrowLeft size={14} strokeWidth={1.5} aria-hidden />
      Zpět na Správu webů
    </Link>
  )

  if (!(await isSitesReady())) {
    return (
      <PageShell width="narrow">
        <div>{back}</div>
        <EmptyState
          size="large"
          title="Správa webů čeká na nastavení"
          description="V databázi chybí tabulky Správy webů (migrace 192 a 193). Po jejím spuštění tu web převezmete do správy."
        />
      </PageShell>
    )
  }

  const prefill = projectId ? await loadSitePrefill(projectId) : null
  if (projectId && !prefill) notFound()

  let contact: SiteFormContact | undefined
  if (prefill) {
    contact = { id: prefill.contactId, name: prefill.contactName, email: prefill.contactEmail, phone: prefill.contactPhone }
  } else if (contactParam) {
    const rows = await adminDb<{ id: string; name: string; email: string | null; phone: string | null }>`
      SELECT c.id::text, coalesce(nullif(c.company, ''), c.display_name) AS name, c.email, c.phone
        FROM contacts c WHERE c.id = (SELECT coalesce(merged_into, id) FROM contacts WHERE id = ${contactParam}::uuid)`
    const row = rows[0]
    if (!row) notFound()
    contact = { id: row.id, name: row.name, email: row.email ?? '', phone: row.phone ?? '' }
  }

  return (
    <PageShell width="narrow">
      <div>
        {back}
        <PageHeader
          title={prefill ? 'Převést do správy' : 'Přidat web do správy'}
          subtitleFont="sans"
          subtitle={
            prefill
              ? 'Údaje jsou ze zakázky. Zkontrolujte adresu a tarif.'
              : 'Web, o který se budete starat. Tarif je předvyplněný podle vašich Pravidel.'
          }
        />
      </div>

      {prefill?.existingSiteId ? (
        <EmptyState
          title="Tahle zakázka už web ve správě má"
          description="Druhý záznam nezakládám. Otevřete ten, který už je."
          action={
            <Link
              href={`/dashboard/sprava/${prefill.existingSiteId}`}
              className="inline-flex min-h-11 items-center rounded-full bg-navy-700 px-5 text-[15px] font-semibold text-white hover:bg-navy-800"
            >
              Otevřít web ve správě
            </Link>
          }
        />
      ) : (
        <Card>
          <SiteForm
            mode="new"
            contact={contact}
            projectId={prefill?.projectId ?? null}
            projectLabel={prefill?.projectLabel ?? null}
            initial={prefill ? { name: prefill.name, url: prefill.url } : contact ? { name: contact.name } : undefined}
          />
        </Card>
      )}
    </PageShell>
  )
}
