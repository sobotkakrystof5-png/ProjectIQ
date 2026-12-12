import Link from 'next/link'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead } from '@/components/admin/card'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { TableSearch } from '@/components/admin/table-search'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ImportWizard } from '@/components/admin/cold/import-wizard'
import { AddColdFirm } from '@/components/admin/cold/add-firm'
import { CallMode } from '@/components/admin/cold/call-mode'
import { ColdMeetingOutcomes } from '@/components/admin/cold/meeting-outcomes'
import { ColdOverview } from '@/components/admin/cold/overview'
import { ColdAdjustmentsCard } from '@/components/admin/cold/adjustments-card'
import { ColdProgressSection } from '@/components/admin/cold/progress/progress-section'
import { ColdVsAi } from '@/components/admin/cold/vs-ai'
import { SameIndustries } from '@/components/admin/cold/same-industries'
import { loadSameIndustries } from '@/lib/admin/cold/industry-aliases'
import { loadColdOverview } from '@/lib/admin/cold/overview'
import { COLD_DEFAULT_PERIOD, COLD_PERIODS, COLD_PERIOD_LABELS, parseColdPeriod } from '@/lib/admin/cold/metrics'
import { ColdFilters, type ColdFilterDef } from '@/components/admin/cold/filters'
import { FirmPanelRoute } from '@/components/admin/cold/firm-panel-route'
import { HistoryDay, HistoryDays, callAgainHref } from '@/components/admin/cold/history-views'
import { loadColdDay, loadColdHistory } from '@/lib/admin/cold/history'
import { loadColdImports, type ColdListRow } from '@/lib/admin/cold/lists'
import { ListIndustryFill } from '@/components/admin/cold/list-industry'
import { loadColdQueue } from '@/lib/admin/cold/queue'
import { loadColdSnapshots } from '@/lib/admin/cold/progress-load'
import { COLD_FIRM_SORT, loadColdFirms, loadColdLead, loadColdLeadByCall, type ColdFirmRow } from '@/lib/admin/cold/firms'
import { loadColdLater, type ColdLaterLead } from '@/lib/admin/cold/later'
import { ReturnLaterButton } from '@/components/admin/cold/later-return'
import { COLD_STATUSES, COLD_STATUS_LABELS, formatColdWhen, isColdStatus, type ColdStatus } from '@/lib/admin/cold/model'
import { parseTableParams, tableHref, tableLinks, type SearchParamsLike } from '@/lib/admin-table'
import { formatDate } from '@/lib/utils'
import { formatPhone } from '@/lib/contacts/href'
import { isIsoDate, pragueToday } from '@/lib/ws/time'

/**
 * Obrazovky cold callingu (R-179, plán docs/admin/COLDCALLING-PLAN.md). Pohledy v adrese
 * (`?pohled=`): Přehled (výchozí, když jsou firmy; CC04), Volat, Zavolat jindy (R-187), Firmy, Historie (složky po dnech) a Importy.
 * Přihlášení hlídá stránka `app/dashboard/cold-calling/page.tsx`, tady už ne.
 */

const PATH = '/dashboard/cold-calling'
type View = 'prehled' | 'volat' | 'jindy' | 'firmy' | 'historie' | 'importy'

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuidOrNull = (v: string | undefined): string | null => (v && UUID.test(v) ? v : null)
/** Klíč oboru jde do SQL jen jako parametr; tady jen délka. */
const keyOrNull = (v: string | undefined): string | null => (v && v.length <= 80 ? v : null)

const STATUS_BADGE: Record<ColdStatus, 'neutral' | 'confirmed' | 'strong' | 'danger' | 'outline'> = {
  new: 'outline',
  no_answer: 'neutral',
  callback: 'confirmed',
  later: 'neutral',
  warm: 'strong',
  meeting: 'strong',
  won: 'strong',
  not_interested: 'neutral',
  no_point: 'neutral',
  bad_number: 'neutral',
  do_not_call: 'danger',
  gave_up: 'neutral',
}

const listColumns: AdminColumn<ColdListRow>[] = [
  { key: 'name', header: 'Seznam', mobile: 'title', cell: (r) => <span className="font-semibold text-ink">{r.name}</span> },
  {
    key: 'industry',
    header: 'Obor',
    cell: (r) =>
      r.withoutIndustry > 0 ? (
        <span>
          {r.defaultIndustry ?? <span className="text-quiet">podle sloupce</span>}
          <span className="ml-2 text-xs text-quiet">{r.withoutIndustry} bez oboru</span>
        </span>
      ) : (
        r.defaultIndustry ?? <span className="text-quiet">podle sloupce</span>
      ),
  },
  { key: 'imported', header: 'Přidáno', align: 'right', cell: (r) => <span className="font-num">{r.importedCount}</span> },
  { key: 'untouched', header: 'Ještě nevoláno', align: 'right', cell: (r) => <span className="font-num">{r.untouched}</span> },
  { key: 'skipped', header: 'Přeskočeno', align: 'right', cell: (r) => <span className="font-num text-quiet">{r.skippedCount}</span> },
  { key: 'created', header: 'Nahráno', align: 'right', cell: (r) => <span className="font-num">{formatDate(r.createdAt)}</span> },
]

const UPLOAD_LINK = (
  <Button asChild>
    <Link href={`${PATH}?pohled=importy&novy=1`}>Nahrát seznam</Link>
  </Button>
)

/** Prázdný stav: nahrát seznam, nebo přidat jednu firmu ručně. */
const FIRST_ACTIONS = (
  <div className="flex flex-wrap gap-2">
    {UPLOAD_LINK}
    <AddColdFirm variant="outline" />
  </div>
)

const START_LINK = (
  <Button asChild>
    <Link href={`${PATH}?pohled=volat`}>Začít volat</Link>
  </Button>
)

function viewNav(view: View) {
  const items: { key: View; label: string }[] = [
    { key: 'prehled', label: 'Přehled' },
    { key: 'volat', label: 'Volat' },
    { key: 'jindy', label: 'Zavolat jindy' },
    { key: 'firmy', label: 'Firmy' },
    { key: 'historie', label: 'Historie' },
    { key: 'importy', label: 'Importy' },
  ]
  return (
    <PillNav
      label="Pohledy cold callingu"
      variant="segmented"
      items={items.map((i) => ({ key: i.key, label: i.label, href: `${PATH}?pohled=${i.key}`, active: i.key === view }))}
    />
  )
}

const MISSING = (
  <EmptyState
    size="large"
    title="Cold calling čeká na nastavení"
    description="V databázi chybí tabulky cold callingu (migrace 165). Po jejím spuštění tu půjde nahrát první seznam."
  />
)

/** Parametry adresy bez otevřené firmy (filtry a řazení zůstanou). */
function queryOf(params: SearchParamsLike, drop: string[] = []): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(params ?? {})) {
    const value = one(v)
    if (value !== undefined && !drop.includes(k)) out[k] = value
  }
  return out
}

type Params = Record<string, string | string[] | undefined>

export async function ColdCallingScreen({ params }: { params: Params }) {
  const requested = one(params.pohled)
  const nowIso = new Date().toISOString()

  if (requested === 'firmy') return <FirmsView params={params} nowIso={nowIso} />
  if (requested === 'jindy') return <LaterView params={params} nowIso={nowIso} />
  if (requested === 'importy') return <ImportsView creating={one(params.novy) === '1'} />
  if (requested === 'historie') return <HistoryView params={params} nowIso={nowIso} />
  if (requested !== 'volat') return <OverviewView params={params} />

  const filters = { industry: keyOrNull(one(params.obor)), list: uuidOrNull(one(params.seznam)) }
  // „Zavolat znovu" z Historie nebo Firem: firma jde na řadu první (Nevolat ne).
  const pinnedId = uuidOrNull(one(params.firma))
  const [data, snapshots, pinnedLead] = await Promise.all([
    loadColdQueue(filters, new Date(nowIso)),
    loadColdSnapshots(new Date(nowIso)),
    pinnedId ? loadColdLead(pinnedId) : null,
  ])
  const pinned = pinnedLead && pinnedLead.status !== 'do_not_call' ? { ...pinnedLead, calls: pinnedLead.calls.slice(0, 5) } : null
  return (
    <PageShell width="default">
      <PageHeader title="Cold calling" subtitle="Jedna firma po druhé. Výsledek jedním klikem, Zpět v upozornění." subtitleFont="sans" />
      {viewNav('volat')}
      <ColdMeetingOutcomes nowIso={nowIso} />
      {!data.available ? (
        MISSING
      ) : data.totalLeads === 0 ? (
        <EmptyState
          size="large"
          title="Nahrajte první seznam firem"
          description="Stačí CSV s hlavičkou, třeba: Firma; Telefon; E-mail; Web; Obor; Město. Telefon je povinný. Jednu firmu přidáte i ručně."
          action={FIRST_ACTIONS}
        />
      ) : (
        <CallMode
          queue={data.queue}
          remaining={data.remaining}
          callers={data.callers}
          nowIso={nowIso}
          snapshots={snapshots}
          pinned={pinned}
          filters={
            <ColdFilters
              basePath={PATH}
              query={{ ...queryOf(params), pohled: 'volat' }}
              filters={[
                { param: 'obor', label: 'Obor', all: 'Všechny obory', options: data.industries, value: filters.industry },
                { param: 'seznam', label: 'Seznam', all: 'Všechny seznamy', options: data.lists, value: filters.list },
              ]}
            />
          }
        />
      )}
    </PageShell>
  )
}

const PERIOD_NAV_LABEL = 'Období přehledu'

export async function OverviewView({ params }: { params: Params }) {
  const period = parseColdPeriod(one(params.obdobi))
  const filter = { caller: uuidOrNull(one(params.volajici)), list: uuidOrNull(one(params.seznam)) }
  const data = await loadColdOverview(period, filter, new Date(), COLD_PERIOD_LABELS[period].toLocaleLowerCase('cs'))
  // Bez jediné firmy není co počítat: rovnou Importy s prázdným stavem.
  if (data.available && data.totalLeads === 0) return <ImportsView creating={false} />
  const base = queryOf(params)

  return (
    <PageShell width="table">
      <PageHeader
        title="Cold calling"
        subtitle="Jak se vám daří proti dennímu cíli, kolik hovorů vede ke schůzce a ke klientovi a kdy volat."
        subtitleFont="sans"
        action={data.available ? START_LINK : undefined}
      />
      {viewNav('prehled')}
      {!data.available ? (
        MISSING
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <PillNav
              label={PERIOD_NAV_LABEL}
              items={COLD_PERIODS.map((p) => ({
                key: p,
                label: COLD_PERIOD_LABELS[p],
                href: tableHref(PATH, { ...base, pohled: 'prehled' }, { obdobi: p === COLD_DEFAULT_PERIOD ? undefined : p }),
                active: p === period,
              }))}
            />
            <ColdFilters
              basePath={PATH}
              query={{ ...base, pohled: 'prehled' }}
              filters={[
                ...(data.callers.length > 1
                  ? [{ param: 'volajici', label: 'Volající', all: 'Všichni', options: data.callers, value: filter.caller }]
                  : []),
                { param: 'seznam', label: 'Seznam', all: 'Všechny seznamy', options: data.lists, value: filter.list },
              ]}
            />
          </div>
          <ColdProgressSection
            progress={data.progress}
            insights={data.insights}
            analysisPrompt={data.analysisPrompt}
            goalCaller={data.goalCaller}
            goalCallerName={data.callers.length > 1 ? (data.callers.find((c) => c.value === data.goalCaller?.id)?.label ?? null) : null}
            periodLabel={COLD_PERIOD_LABELS[period].toLocaleLowerCase('cs')}
          />
          <ColdAdjustmentsCard
            adjustments={data.adjustments}
            callers={data.callers}
            callerNames={data.callerNames}
            today={data.progress.today}
          />
          <h2 className="-mb-2 text-lg font-semibold text-ink">Cesta ke schůzce a klientovi · {COLD_PERIOD_LABELS[period].toLocaleLowerCase('cs')}</h2>
          <ColdOverview metrics={data.metrics} truncated={data.truncated} />
          {data.ai && data.ai.ai.calls > 0 && (
            <ColdVsAi human={data.metrics.totals} ai={data.ai} filtered={Boolean(filter.caller || filter.list)} />
          )}
        </>
      )}
    </PageShell>
  )
}

export async function FirmsView({ params, nowIso }: { params: Params; nowIso: string }) {
  const now = new Date(nowIso)
  const status = one(params.stav)
  const q = one(params.q)?.trim().slice(0, 100) || null
  const filters = {
    industry: keyOrNull(one(params.obor)),
    list: uuidOrNull(one(params.seznam)),
    status: isColdStatus(status) ? status : null,
    caller: uuidOrNull(one(params.volajici)),
    q,
  }
  const table = parseTableParams(params, { allowed: COLD_FIRM_SORT, defaultSort: 'pridano', pageSize: 50, tiebreak: 'l.id' })
  const firmId = uuidOrNull(one(params.firma))
  const [data, detail] = await Promise.all([loadColdFirms(table, filters), firmId ? loadColdLead(firmId) : null])
  const base = queryOf(params, ['firma'])
  const rowHref = (r: ColdFirmRow) => tableHref(PATH, base, { firma: r.id })

  const columns: AdminColumn<ColdFirmRow>[] = [
    {
      key: 'firma',
      header: 'Firma',
      sortable: true,
      mobile: 'title',
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{r.company}</span>
          {(r.city || r.contactName) && <span className="text-sm text-quiet">{[r.contactName, r.city].filter(Boolean).join(' · ')}</span>}
        </span>
      ),
    },
    { key: 'stav', header: 'Stav', sortable: true, mobile: 'badge', cell: (r) => <Badge variant={STATUS_BADGE[r.status]}>{COLD_STATUS_LABELS[r.status]}</Badge> },
    { key: 'obor', header: 'Obor', cell: (r) => r.industry ?? <span className="text-quiet">—</span> },
    { key: 'telefon', header: 'Telefon', cell: (r) => <span className="font-num whitespace-nowrap">{formatPhone(r.phone) ?? r.phone}</span> },
    { key: 'pokusy', header: 'Hovory', sortable: true, align: 'right', cell: (r) => <span className="font-num">{r.attempts}</span> },
    {
      key: 'posledni',
      header: 'Poslední hovor',
      sortable: true,
      align: 'right',
      cell: (r) => (r.lastCallAt ? <span className="font-num">{formatColdWhen(r.lastCallAt, now)}</span> : <span className="text-quiet">—</span>),
    },
    {
      key: 'pristi',
      header: 'Další hovor',
      sortable: true,
      align: 'right',
      cell: (r) =>
        r.nextCallAt && (r.status === 'callback' || r.status === 'no_answer') ? (
          <span className="font-num">{formatColdWhen(r.nextCallAt, now)}</span>
        ) : (
          <span className="text-quiet">—</span>
        ),
    },
  ]

  return (
    <PageShell width="table">
      <PageHeader
        title="Cold calling"
        subtitle="Všechny obvolávané firmy. Klikněte na firmu pro historii hovorů, stav a doplnění údajů."
        subtitleFont="sans"
        action={
          data.available && data.totalLeads > 0 ? (
            <div className="flex flex-wrap gap-2">
              <AddColdFirm variant="outline" />
              {START_LINK}
            </div>
          ) : undefined
        }
      />
      {viewNav('firmy')}
      {!data.available ? (
        MISSING
      ) : (
        <>
          <DataTable
            rows={data.rows}
            columns={columns}
            rowKey={(r) => r.id}
            href={rowHref}
            sort={{ params: table, links: tableLinks(PATH, base) }}
            page={{ params: table, total: data.total, links: tableLinks(PATH, base) }}
            empty={
              data.totalLeads === 0
                ? { title: 'Nahrajte první seznam firem', description: 'Firmy přibudou importem seznamu, nebo je přidáte ručně.', action: FIRST_ACTIONS }
                : { title: 'Tomuhle filtru nic neodpovídá', description: 'Zkuste jiný obor, stav nebo hledaný text.' }
            }
            toolbar={
              <div className="flex flex-col gap-3">
                <TableSearch action={PATH} searchParams={base} placeholder="Hledat firmu, jméno, město nebo telefon" />
                <ColdFilters
                  basePath={PATH}
                  query={base}
                  filters={
                    [
                      { param: 'obor', label: 'Obor', all: 'Všechny obory', options: data.industries, value: filters.industry },
                      { param: 'seznam', label: 'Seznam', all: 'Všechny seznamy', options: data.lists, value: filters.list },
                      {
                        param: 'stav',
                        label: 'Stav',
                        all: 'Všechny stavy',
                        options: COLD_STATUSES.map((s) => ({ value: s, label: COLD_STATUS_LABELS[s] })),
                        value: filters.status,
                      },
                      ...(data.callers.length > 1
                        ? [{ param: 'volajici', label: 'Volající', all: 'Všichni', options: data.callers, value: filters.caller }]
                        : []),
                    ] satisfies ColdFilterDef[]
                  }
                />
              </div>
            }
          />
          {detail && (
            <FirmPanelRoute key={detail.id} lead={detail} nowIso={nowIso} closeHref={tableHref(PATH, base, {})} callAgainHref={callAgainHref(detail.id)} />
          )}
        </>
      )}
    </PageShell>
  )
}

export async function HistoryView({ params, nowIso }: { params: Params; nowIso: string }) {
  const day = one(params.den)
  const header = (
    <PageHeader
      title="Cold calling"
      subtitle="Každý den má svou složku, v ní seznamy, které jste volali, a jednotlivé hovory. Klikněte na hovor a vraťte se k němu."
      subtitleFont="sans"
    />
  )

  if (isIsoDate(day)) {
    const callId = uuidOrNull(one(params.hovor))
    const [data, lead] = await Promise.all([loadColdDay(day), callId ? loadColdLeadByCall(callId) : null])
    return (
      <PageShell width="table">
        {header}
        {viewNav('historie')}
        {!data.available ? (
          MISSING
        ) : (
          <HistoryDay
            day={day}
            totals={data.totals}
            folders={data.folders}
            prevDay={data.prevDay}
            nextDay={data.nextDay}
            activeCallId={lead ? callId : null}
            lead={lead}
            nowIso={nowIso}
          />
        )}
      </PageShell>
    )
  }

  const before = one(params.pred)
  const pred = isIsoDate(before) && before <= pragueToday(new Date(nowIso)) ? before : null
  const data = await loadColdHistory(pred)
  return (
    <PageShell width="table">
      {header}
      {viewNav('historie')}
      {!data.available ? (
        MISSING
      ) : (
        <HistoryDays days={data.days} olderBefore={data.olderBefore} newerHref={pred ? `${PATH}?pohled=historie` : null} nowIso={nowIso} />
      )}
    </PageShell>
  )
}

/** Kolik nejdéle čekajících firem vrátí jedno tlačítko nad výpisem. */
const RETURN_BATCH = 10

export async function LaterView({ params, nowIso }: { params: Params; nowIso: string }) {
  const now = new Date(nowIso)
  const firmId = uuidOrNull(one(params.firma))
  const [data, detail] = await Promise.all([loadColdLater(), firmId ? loadColdLead(firmId) : null])
  const base = { pohled: 'jindy' }
  const rowHref = (r: ColdLaterLead) => tableHref(PATH, base, { firma: r.id })

  const columns: AdminColumn<ColdLaterLead>[] = [
    {
      key: 'firma',
      header: 'Firma',
      mobile: 'title',
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{r.company}</span>
          {(r.industry || r.city) && <span className="text-sm text-quiet">{[r.industry, r.city].filter(Boolean).join(' · ')}</span>}
        </span>
      ),
    },
    { key: 'telefon', header: 'Telefon', cell: (r) => <span className="font-num whitespace-nowrap">{formatPhone(r.phone) ?? r.phone}</span> },
    {
      key: 'od',
      header: 'Čeká od',
      cell: (r) => (r.lastCallAt ? <span className="font-num whitespace-nowrap">{formatColdWhen(r.lastCallAt, now)}</span> : <span className="text-quiet">—</span>),
    },
    {
      key: 'poznamka',
      header: 'Poznámka z hovoru',
      cell: (r) => (r.calls[0]?.note ? <span className="line-clamp-2 text-sm">{r.calls[0].note}</span> : <span className="text-quiet">—</span>),
    },
    {
      key: 'akce',
      header: 'Do fronty',
      align: 'right',
      cell: (r) => <ReturnLaterButton ids={[r.id]} label="Vrátit" />,
    },
  ]

  return (
    <PageShell width="table">
      <PageHeader
        title="Cold calling"
        subtitle="Firmy, kterým máte zavolat jindy. Do fronty je vracíte sami, přijdou na řadu mezi domluvenými hovory."
        subtitleFont="sans"
        action={data.available && data.total > 0 ? START_LINK : undefined}
      />
      {viewNav('jindy')}
      {!data.available ? (
        MISSING
      ) : (
        <>
          <DataTable
            rows={data.rows}
            columns={columns}
            rowKey={(r) => r.id}
            href={rowHref}
            empty={{
              title: 'Nikdo nečeká',
              description: 'Když u hovoru vyberete Zavolat jindy, firma se objeví tady. Do fronty ji pak vrátíte, až se vám to hodí.',
            }}
            toolbar={
              data.total > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-quiet">
                    Čeká <span className="font-num text-ink">{data.total}</span> {data.total === 1 ? 'firma' : data.total <= 4 ? 'firmy' : 'firem'}, nejdéle čekající nahoře.
                  </p>
                  <ReturnLaterButton
                    count={RETURN_BATCH}
                    label={data.total <= RETURN_BATCH ? 'Vrátit všechny do fronty' : `Vrátit ${RETURN_BATCH} nejdéle čekajících`}
                    variant="primary"
                  />
                </div>
              ) : undefined
            }
          />
          {detail && <FirmPanelRoute key={detail.id} lead={detail} nowIso={nowIso} closeHref={tableHref(PATH, base, {})} />}
        </>
      )}
    </PageShell>
  )
}

export async function ImportsView({ creating }: { creating: boolean }) {
  const [data, same] = await Promise.all([loadColdImports(), loadSameIndustries()])
  return (
    <PageShell width="table">
      <PageHeader
        title="Cold calling"
        subtitle="Seznamy firem k obvolání. Do Hovorů jde jen ten, kdo má zájem nebo domluvenou schůzku."
        subtitleFont="sans"
        action={
          data.available && !creating ? (
            <div className="flex flex-wrap gap-2">
              <AddColdFirm variant="outline" />
              {UPLOAD_LINK}
            </div>
          ) : undefined
        }
      />
      {data.available && data.totalLeads > 0 && viewNav('importy')}

      {!data.available ? (
        MISSING
      ) : (
        <>
          {creating && (
            <Card>
              <CardHead title="Nový seznam" hint="Soubor CSV, nebo tabulka zkopírovaná z Excelu či Google Sheets. Před nahráním uvidíte, co přibude." />
              <div className="mt-5">
                <ImportWizard industries={data.industries} />
              </div>
              <div className="mt-4">
                <Link href={`${PATH}?pohled=importy`} className="text-sm font-semibold text-navy-700 underline-offset-4 hover:underline dark:text-navy-200">
                  Zrušit
                </Link>
              </div>
            </Card>
          )}

          {(data.lists.length > 0 || !creating) && (
            <DataTable
              rows={data.lists}
              columns={listColumns}
              rowKey={(r) => r.id}
              href={(r) => `${PATH}?pohled=firmy&seznam=${r.id}`}
              empty={{
                title: 'Nahrajte první seznam firem',
                description: 'Stačí CSV s hlavičkou, třeba: Firma; Telefon; E-mail; Web; Obor; Město. Telefon je povinný. Jednu firmu přidáte i ručně.',
                action: FIRST_ACTIONS,
              }}
              toolbar={
                data.totalLeads > 0 ? (
                  <p className="text-sm text-quiet">
                    Celkem <span className="font-num text-ink">{data.totalLeads}</span> firem ve všech seznamech.
                  </p>
                ) : undefined
              }
            />
          )}

          {!creating && <ListIndustryFill lists={data.lists} industries={data.industries} />}

          {data.totalLeads > 0 && <SameIndustries aliases={same.aliases} names={same.names} />}
        </>
      )}
    </PageShell>
  )
}
