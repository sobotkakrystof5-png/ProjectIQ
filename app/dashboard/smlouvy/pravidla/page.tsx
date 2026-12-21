import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { EmptyState } from '@/components/ws/brand'
import { RulesEditor } from '@/components/admin/contracts/rules-editor'
import { RuleSuggestions } from '@/components/admin/contracts/rule-suggestions'
import { requireAdminPage } from '@/lib/auth'
import { loadRules } from '@/lib/admin/contracts/store'
import { loadRuleSuggestions } from '@/lib/admin/contracts/learn'

export const metadata: Metadata = { title: 'Pravidla smluv' }
export const dynamic = 'force-dynamic'

/** Pravidla smluv (R-205, plán oddíl 3): co AI čte před každým vyplněním a úpravou. */
export default async function ContractRulesPage() {
  await requireAdminPage()
  const [rules, suggestions] = await Promise.all([loadRules(), loadRuleSuggestions()])
  return (
    <PageShell width="default">
      <Link
        href="/dashboard/smlouvy"
        className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-quiet transition-colors hover:text-ink"
      >
        <ArrowLeft size={15} strokeWidth={1.75} aria-hidden />
        Smlouvy
      </Link>
      <PageHeader
        title="Pravidla smluv"
        subtitle="Vaše obchodní podmínky. AI je čte před každým vyplněním a úpravou smlouvy a nic mimo ně nevymýšlí."
        subtitleFont="sans"
      />
      {!rules.available ? (
        <EmptyState
          size="large"
          title="Pravidla čekají na nastavení"
          description="V databázi chybí tabulky smluv (migrace 190). Po jejím spuštění tu půjde Pravidla psát a ukládat."
        />
      ) : (
        <>
          {suggestions.length > 0 && <RuleSuggestions suggestions={suggestions} />}
          <RulesEditor initialBody={rules.current?.body ?? rules.defaultBody} versions={rules.versions} />
        </>
      )}
    </PageShell>
  )
}
