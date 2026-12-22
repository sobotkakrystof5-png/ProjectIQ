import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageShell } from '@/components/ws/app/page-header'
import { SITE_TABS, SiteDetailView, type SiteTab } from '@/components/admin/sites/site-detail'
import { requireAdminPage } from '@/lib/auth'
import { getSite } from '@/lib/admin/sites/queries'
import { pagespeedKey } from '@/lib/admin/sites/checks'
import { listSiteReports } from '@/lib/admin/sites/reports'
import { getPragueTodayISO } from '@/lib/prague-time'

export const metadata: Metadata = { title: 'Web ve správě' }
export const dynamic = 'force-dynamic'

/** Detail webu ve správě (R-210, SW01). Vykreslení je v `components/admin/sites/site-detail.tsx`. */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function SitePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireAdminPage()
  const { id } = await params
  if (!UUID_RE.test(id)) notFound()
  const sp = await searchParams
  const rawTab = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab
  const tab: SiteTab = (SITE_TABS as readonly string[]).includes(rawTab ?? '') ? (rawTab as SiteTab) : 'prehled'
  const today = getPragueTodayISO()
  const site = await getSite(id, today.slice(0, 7))
  if (!site) notFound()
  const reports = tab === 'zpravy' ? await listSiteReports(id) : null

  return (
    <PageShell width="default">
      <SiteDetailView site={site} tab={tab} today={today} nowMs={Date.now()} pagespeedOn={pagespeedKey() !== null} reports={reports} />
    </PageShell>
  )
}
