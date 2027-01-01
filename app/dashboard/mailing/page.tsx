import Link from 'next/link'
import { requireAdminPage } from '@/lib/auth'
import { Card } from '@/components/admin/card'
import { MailingOverviewView } from '@/components/admin/mailing/overview'
import { PeopleTable } from '@/components/admin/mailing/people-table'
import { Button } from '@/components/ui/button'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav, Toolbar } from '@/components/ws/app/toolbar'
import { parseTableParams } from '@/lib/admin-table'
import { SEGMENT_KEYS } from '@/lib/admin/mailing/model'
import { PEOPLE_SORT, PEOPLE_VIEWS, isMailingReady, loadOverview, loadPeople, type PeopleView } from '@/lib/admin/mailing/store'

// E-mailové vlny (R-216): co odešlo, co to přineslo, rekordy a komu jde psát.

const PATH = '/dashboard/mailing'
export const dynamic = 'force-dynamic'

export default async function MailingPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage()
  const searchParams = await props.searchParams
  if (!(await isMailingReady())) {
    return (
      <PageShell>
        <PageHeader title="E-maily" />
        <Card><p className="text-sm text-quiet">Stránka se ukáže, až databáze dostane migrace 208 a 214.</p></Card>
      </PageShell>
    )
  }
  const one = (key: string) => (Array.isArray(searchParams[key]) ? searchParams[key][0] : searchParams[key])
  const people = one('pohled') === 'lide'
  return (
    <PageShell>
      <PageHeader
        title="E-maily"
        subtitle="Vlny e-mailů lidem, kteří s nimi souhlasili, a co z nich vzešlo."
        subtitleFont="sans"
        action={<Button asChild><Link href={`${PATH}/nova`}>Nová vlna</Link></Button>}
      />
      <Toolbar>
        <PillNav
          label="Pohled"
          variant="segmented"
          items={[
            { key: 'vlny', label: 'Vlny a čísla', href: PATH, active: !people },
            { key: 'lide', label: 'Lidé', href: `${PATH}?pohled=lide`, active: people },
          ]}
        />
      </Toolbar>
      {people ? await peopleTable(searchParams, one) : <MailingOverviewView data={await loadOverview()} />}
    </PageShell>
  )
}

async function peopleTable(searchParams: Record<string, string | string[] | undefined>, one: (key: string) => string | undefined) {
  const view: PeopleView = PEOPLE_VIEWS.find((v) => v === one('stav')) ?? 'posilat'
  const segment = SEGMENT_KEYS.find((k) => k === one('skupina')) ?? null
  const params = parseTableParams(searchParams, { allowed: PEOPLE_SORT, defaultSort: 'poslano', pageSize: 50, tiebreak: 'x.email' })
  return <PeopleTable data={await loadPeople(view, segment, one('q') ?? '', params)} view={view} segment={segment} params={params} searchParams={searchParams} />
}
