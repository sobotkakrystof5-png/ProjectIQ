import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { Card } from '@/components/admin/card'
import { ChatLive } from '@/components/chat/chat-live'
import { TeamActivityFeed } from '@/components/admin/team/activity-feed'
import { TeamActivityFilters } from '@/components/admin/team/activity-filters'
import { requireAdminPage } from '@/lib/auth'
import { isTeamReady } from '@/lib/admin/team/service'
import { loadActivityPage, parseActivityFilter } from '@/lib/admin/team/activity'

export const metadata: Metadata = { title: 'Co se děje v týmu' }
export const dynamic = 'force-dynamic'

/**
 * Co se děje (R-214, TM06): všechno, co lidé z týmu udělali, od nejnovějšího.
 * Filtr v adrese, obnova bez načtení stránky po 5 s (ChatLive + ETag).
 */
export default async function TeamActivityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireAdminPage()
  const filter = parseActivityFilter(await searchParams)
  const ready = await isTeamReady()
  const page = ready ? await loadActivityPage(filter) : { items: [], members: [], projects: [] }
  const filtered = Boolean(filter.memberId || filter.projectId || filter.kind)

  return (
    <PageShell width="default">
      <Link
        href="/dashboard/tym"
        className="-ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-medium text-navy-700 hover:underline"
      >
        <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
        Tým
      </Link>
      <PageHeader
        title="Co se děje"
        subtitle="Zápisy práce, odevzdané úkoly a zprávy klientům od lidí z týmu. Nové se objeví samy."
        subtitleFont="sans"
      />
      <ChatLive stateUrl="/api/tym-aktivita/stav" unread={0} intervalMs={5_000} />

      <Card>
        <TeamActivityFilters members={page.members} projects={page.projects} value={filter} />
        <div className="mt-6">
          <TeamActivityFeed
            items={page.items}
            emptyText={filtered ? 'S tímhle filtrem tu nic není.' : undefined}
          />
        </div>
        {page.items.length >= 100 && (
          <p className="mt-4 text-sm text-quiet">Ukazuji posledních 100 událostí. Starší najdete filtrem podle člověka nebo zakázky.</p>
        )}
      </Card>
    </PageShell>
  )
}
