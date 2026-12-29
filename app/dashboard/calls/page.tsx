import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { Pagination } from '@/components/admin/pagination'
import LeadsTable from '@/components/LeadsTable'
import { AgentLeadsStrip } from '@/components/admin/agent-leads-strip'
import { OutreachQueue } from '@/components/admin/outreach-queue'
import ProjectCalculator from '@/components/ProjectCalculator'
import { SmartCalendar } from '@/components/SmartCalendar'
import { LEAD_SORT, loadCallsScreen } from '@/lib/admin/leads'
import { NewsletterPicker, PickAll } from '@/components/admin/newsletter/transfer'
import { loadNewsletterMarks } from '@/lib/admin/newsletter/contacts'
import { loadAgentLeads } from '@/lib/admin/agent-leads'
import { countOutreachQueue, loadOutreachQueue } from '@/lib/admin/outreach'
import { googleStatus } from '@/lib/admin/google/oauth'
import { vizeonMailConfigured } from '@/lib/admin/vizeon-mail'
import { loadCalendarWindow } from '@/lib/admin/calendar'
import { windowFor } from '@/lib/admin/calendar-window'
import { getPragueTodayISO } from '@/lib/prague-time'
import { flipDir, parseTableParams, tableHref, tableLinks } from '@/lib/admin-table'

// Hovory (AD07): řazení, stránka i pohled jsou v adrese, takže přežijí
// reload i tlačítko Zpět. Poznámky se k řádku tahají jen jako náhled,
// celé až po rozbalení kontaktu.
//
// Pohled `?pohled=kalendar` (R-110) ukáže týdenní kalendář s plánovanými
// hovory, schůzkami a konzultacemi — tentýž, co je v sekci Kalendář.
// Hovor naplánovaný v tabulce (příští akce) je v kalendáři hned vidět.

const PATH = '/dashboard/calls'

export default async function CallsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireAdminPage()
  const searchParams = await props.searchParams
  const focusLead = Array.isArray(searchParams.lead) ? searchParams.lead[0] : searchParams.lead
  const waiting = searchParams.pohled === 'cekani'
  const calendarView = searchParams.pohled === 'kalendar'
  // Firmy od AI asistenta z Growth OS (R-112): komu zavolat a proč.
  const assistantView = searchParams.pohled === 'asistent'

  const params = parseTableParams(searchParams, {
    allowed: LEAD_SORT,
    defaultSort: 'pridano',
    pageSize: 50,
    tiebreak: 'l.created_at',
  })
  const today = getPragueTodayISO()
  const calendarRange = windowFor(today)
  // AI leady z vizeon-lead-agent visí v pruhu nad výpisem (AD16) — dosud se
  // jen ukládaly a nikdo je neviděl. Počty v záložkách potřebuje i pohled
  // kalendáře, proto se výpis čte vždy; kalendář jen na své záložce.
  const now = new Date()
  const [screen, agentLeads, calendar, outreach, outreachCount, google] = await Promise.all([
    loadCallsScreen(params, waiting),
    calendarView || assistantView ? null : loadAgentLeads(),
    calendarView ? loadCalendarWindow(calendarRange) : null,
    assistantView ? loadOutreachQueue(now) : null,
    // null = migrace 114 ještě neběžela, záložka se neukáže.
    countOutreachQueue(),
    // Schůzku s Google Meet jde poslat z tabulky Hovorů i z fronty od asistenta.
    calendarView ? null : googleStatus(),
  ])
  const links = tableLinks(PATH, searchParams)
  // Převod do Newsletteru (R-222): kdo z vypsaných už v něm je.
  const listed = assistantView ? (outreach?.rows ?? []) : calendarView ? [] : screen.rows
  const marks = listed.length > 0 ? await loadNewsletterMarks(listed.map((r) => r.email ?? null)) : null

  // Funkce se do klientské komponenty poslat nedá, proto se odkazy na řazení
  // spočítají tady: kliknutí na seřazený sloupec otočí směr, jinak se použije
  // výchozí směr sloupce.
  const sortLinks = Object.fromEntries(
    Object.entries(LEAD_SORT).map(([key, column]) => [
      key,
      links.sortHref(key, params.sortKey === key ? flipDir(params.dir) : (column.dir ?? 'desc')),
    ]),
  )

  return (
    <PageShell width={calendarView ? 'wide' : 'table'} className="gap-10">
      <div className="flex flex-col gap-5">
        <PageHeader
          title="Hovory"
          subtitle={
            screen.overdue > 0
              ? `${screen.overdue} ${screen.overdue === 1 ? 'kontakt má' : 'kontaktů má'} příští akci po termínu.`
              : 'Kontakty, se kterými jednáte. Po dohodě z nich jedním klikem uděláte zakázku.'
          }
          subtitleFont="sans"
        />

        <PillNav
          label="Pohled"
          variant="segmented"
          items={[
            {
              key: 'hovory',
              label: 'Hovory',
              href: tableHref(PATH, searchParams, { pohled: null, page: null }),
              active: !waiting && !calendarView && !assistantView,
              count: screen.active,
            },
            {
              key: 'cekani',
              label: 'Čekání na odpověď',
              href: tableHref(PATH, searchParams, { pohled: 'cekani', page: null }),
              active: waiting,
              count: screen.waiting,
            },
            ...(outreachCount !== null
              ? [
                  {
                    key: 'asistent',
                    label: 'Od asistenta',
                    href: tableHref(PATH, searchParams, { pohled: 'asistent', page: null }),
                    active: assistantView,
                    count: outreachCount,
                  },
                ]
              : []),
            {
              key: 'kalendar',
              label: 'Kalendář',
              href: tableHref(PATH, searchParams, { pohled: 'kalendar', page: null }),
              active: calendarView,
            },
          ]}
        />

        {calendar ? (
          <SmartCalendar initial={calendar} initialRange={calendarRange} today={today} defaultView="week" />
        ) : assistantView ? (
          outreach?.available ? (
            <NewsletterPicker key="asistent" from="ai-asistent" marks={marks}>
            <PickAll rows={outreach.rows} label="Vybrat do newsletteru všechny s e-mailem" />
            <OutreachQueue
              rows={outreach.rows}
              nowIso={now.toISOString()}
              meeting={{
                google: google?.configured === true && google.connected,
                mail: vizeonMailConfigured(),
              }}
            />
            </NewsletterPicker>
          ) : (
            <p className="text-sm text-quiet">Hovory od asistenta se ukážou, až databáze dostane migraci 114.</p>
          )
        ) : (
          <>
            {agentLeads && <AgentLeadsStrip rows={agentLeads.rows} total={agentLeads.total} />}

            <NewsletterPicker key={waiting ? 'cekani' : 'hovory'} from="hovory" marks={marks}>
            <PickAll rows={screen.rows.map((r) => ({ id: r.id, email: r.email ?? null }))} label="Vybrat do newsletteru všechny s e-mailem" />
            <LeadsTable
              // Po změně řazení nebo stránky se vykreslí nové řádky, ne ty
              // zapamatované z předchozí stránky.
              key={`${params.sortKey}-${params.dir}-${params.page}-${waiting ? 'cekani' : 'hovory'}`}
              initialLeads={screen.rows}
              waiting={waiting}
              sortKey={params.sortKey}
              dir={params.dir}
              sortLinks={sortLinks}
              focusLeadId={focusLead}
              meeting={{
                google: google?.configured === true && google.connected,
                mail: vizeonMailConfigured(),
              }}
            />
            </NewsletterPicker>

            <Pagination params={params} total={screen.total} links={links} />
          </>
        )}
      </div>

      {!calendarView && !assistantView && (
        <div className="border-t border-navy-100 pt-10">
          <ProjectCalculator />
        </div>
      )}
    </PageShell>
  )
}
