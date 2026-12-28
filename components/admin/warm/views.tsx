import Link from 'next/link'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, type AdminColumn } from '@/components/admin/data-table'
import { TableSearch } from '@/components/admin/table-search'
import { ColdFilters } from '@/components/admin/cold/filters'
import { MeetingOutcomeCard } from '@/components/admin/cold/meeting-outcome-card'
import { AddAllFromHovory, AddWarmPerson } from '@/components/admin/warm/add-person'
import { WarmCallMode } from '@/components/admin/warm/call-mode'
import { WarmListActions } from '@/components/admin/warm/lists-bar'
import { WarmOverview } from '@/components/admin/warm/overview'
import { WarmPersonRoute } from '@/components/admin/warm/person-panel'
import { parseTableParams, tableHref, tableLinks } from '@/lib/admin-table'
import { COLD_OUTCOME_LABELS, formatColdWhen } from '@/lib/admin/cold/model'
import { COLD_DEFAULT_PERIOD, COLD_PERIODS, COLD_PERIOD_LABELS, parseColdPeriod } from '@/lib/admin/cold/metrics'
import { loadWarmMeetingsToConfirm } from '@/lib/admin/warm/calls'
import { WARM_PATH } from '@/lib/admin/warm/links'
import { isWarmActive, WARM_STATUS_LABELS, type WarmStatus } from '@/lib/admin/warm/model'
import {
  loadWarmPeople,
  loadWarmPerson,
  loadWarmQueue,
  NO_LIST,
  parseWarmGroup,
  WARM_SORT,
  type WarmGroup,
  type WarmList,
  type WarmPerson,
} from '@/lib/admin/warm/people'
import { loadWarmOverview } from '@/lib/admin/warm/overview'
import { pragueToday } from '@/lib/ws/time'
import { cn } from '@/lib/utils'

/**
 * Obrazovky Warm Calls (R-219). Pohled je v adrese (`?pohled=`): Lidé (výchozí,
 * se seznamy a panelem člověka `?clovek=`), Volat a Přehled. Přihlášení hlídá
 * stránka `app/dashboard/warm-calls/page.tsx`, tady už ne.
 */

type View = 'lide' | 'volat' | 'prehled'
type Params = Record<string, string | string[] | undefined>

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuidOrNull = (v: string | undefined): string | null => (v && UUID.test(v) ? v : null)
const listFilter = (v: string | undefined): string | null => (v === NO_LIST ? NO_LIST : uuidOrNull(v))

function queryOf(params: Params, drop: string[] = []): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(params)) {
    const value = one(v)
    if (value !== undefined && !drop.includes(k)) out[k] = value
  }
  return out
}

const STATUS_BADGE: Record<WarmStatus, 'neutral' | 'confirmed' | 'strong' | 'danger' | 'outline'> = {
  new: 'outline',
  no_answer: 'neutral',
  callback: 'confirmed',
  later: 'neutral',
  meeting: 'strong',
  won: 'strong',
  not_interested: 'neutral',
  no_point: 'neutral',
  do_not_call: 'danger',
  gave_up: 'neutral',
}

const GROUP_LABELS: Record<WarmGroup, string> = { aktivni: 'K zavolání', uspech: 'Schůzky a klienti', uzavreni: 'Uzavření' }

const MISSING = (
  <EmptyState
    size="large"
    title="Warm Calls čekají na nastavení"
    description="V databázi chybí tabulky Warm Calls (migrace 213). Po jejím spuštění tu uvidíte všechny, kterým chcete zavolat znovu."
  />
)

const START = (
  <Button asChild>
    <Link href={`${WARM_PATH}?pohled=volat`}>Začít volat</Link>
  </Button>
)

function viewNav(view: View) {
  const items: { key: View; label: string; href: string }[] = [
    { key: 'lide', label: 'Lidé', href: WARM_PATH },
    { key: 'volat', label: 'Volat', href: `${WARM_PATH}?pohled=volat` },
    { key: 'prehled', label: 'Přehled', href: `${WARM_PATH}?pohled=prehled` },
  ]
  return <PillNav label="Pohledy Warm Calls" variant="segmented" className="w-fit" items={items.map((i) => ({ ...i, active: i.key === view }))} />
}

async function MeetingOutcomes({ nowIso }: { nowIso: string }) {
  const items = await loadWarmMeetingsToConfirm(new Date(nowIso))
  return items.length > 0 ? <MeetingOutcomeCard items={items} nowIso={nowIso} kind="warm" /> : null
}

export async function WarmCallsScreen({ params }: { params: Params }) {
  const nowIso = new Date().toISOString()
  const view = one(params.pohled)
  if (view === 'volat') return <CallView params={params} nowIso={nowIso} />
  if (view === 'prehled') return <OverviewView params={params} nowIso={nowIso} />
  return <PeopleView params={params} nowIso={nowIso} />
}

const listOptions = (lists: WarmList[]) => [...lists.map((l) => ({ value: l.id, label: l.name })), { value: NO_LIST, label: 'Bez seznamu' }]

// ── Volat ────────────────────────────────────────────────────────────────────

async function CallView({ params, nowIso }: { params: Params; nowIso: string }) {
  const list = listFilter(one(params.seznam))
  const pinnedId = uuidOrNull(one(params.clovek))
  const [data, person] = await Promise.all([loadWarmQueue(list, new Date(nowIso)), pinnedId ? loadWarmPerson(pinnedId) : null])
  const pinned = person && person.phone && isWarmActive(person.status) ? person : null
  return (
    <PageShell width="default">
      <PageHeader title="Warm Calls" subtitle="Jeden člověk po druhém. Výsledek jedním klikem, Zpět v upozornění." subtitleFont="sans" />
      {viewNav('volat')}
      <MeetingOutcomes nowIso={nowIso} />
      {!data.available ? (
        MISSING
      ) : (
        <WarmCallMode
          queue={data.queue}
          remaining={data.remaining}
          callers={data.callers}
          lists={data.lists}
          nowIso={nowIso}
          pinned={pinned}
          filters={
            data.lists.length > 0 ? (
              <ColdFilters
                basePath={WARM_PATH}
                query={{ ...queryOf(params, ['clovek']), pohled: 'volat' }}
                filters={[{ param: 'seznam', label: 'Seznam', all: 'Všichni', options: listOptions(data.lists), value: list }]}
              />
            ) : null
          }
        />
      )}
    </PageShell>
  )
}

// ── Přehled ──────────────────────────────────────────────────────────────────

async function OverviewView({ params, nowIso }: { params: Params; nowIso: string }) {
  const period = parseColdPeriod(one(params.obdobi))
  const list = uuidOrNull(one(params.seznam))
  const data = await loadWarmOverview(period, list, new Date(nowIso))
  const base = { ...queryOf(params, ['clovek']), pohled: 'prehled' }
  return (
    <PageShell width="table">
      <PageHeader
        title="Warm Calls"
        subtitle="Kolik lidí se dovoláte, kolik z nich domluví schůzku a jak si vedou proti studeným hovorům."
        subtitleFont="sans"
        action={data.available && data.total > 0 ? START : undefined}
      />
      {viewNav('prehled')}
      {!data.available ? (
        MISSING
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <PillNav
              label="Období přehledu"
              items={COLD_PERIODS.map((p) => ({
                key: p,
                label: COLD_PERIOD_LABELS[p],
                href: tableHref(WARM_PATH, base, { obdobi: p === COLD_DEFAULT_PERIOD ? undefined : p }),
                active: p === period,
              }))}
            />
            <ColdFilters
              basePath={WARM_PATH}
              query={base}
              filters={[{ param: 'seznam', label: 'Seznam', all: 'Všechny seznamy', options: data.lists, value: list }]}
            />
          </div>
          {data.total > 0 && (
            <p className="text-sm text-quiet">
              Lidí ve Warm Calls celkem <span className="font-num text-ink">{data.total}</span>, za tohle období přibylo{' '}
              <span className="font-num text-ink">{data.added}</span>.
            </p>
          )}
          <WarmOverview data={data} />
        </>
      )}
    </PageShell>
  )
}

// ── Lidé ─────────────────────────────────────────────────────────────────────

async function PeopleView({ params, nowIso }: { params: Params; nowIso: string }) {
  const now = new Date(nowIso)
  const list = listFilter(one(params.seznam))
  const group = parseWarmGroup(one(params.stav))
  const q = one(params.q)?.trim().slice(0, 100) || null
  const table = parseTableParams(params, { allowed: WARM_SORT, defaultSort: 'dalsi', pageSize: 50, tiebreak: 'w.id' })
  const personId = uuidOrNull(one(params.clovek))
  const [data, person] = await Promise.all([loadWarmPeople(table, { list, group, q }), personId ? loadWarmPerson(personId) : null])
  const base = queryOf(params, ['clovek', 'pohled'])

  const columns: AdminColumn<WarmPerson>[] = [
    {
      key: 'jmeno',
      header: 'Jméno',
      sortable: true,
      defaultDir: 'asc',
      mobile: 'title',
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold text-ink">{r.company}</span>
          {(r.contactName || (r.listName && !list)) && (
            <span className="text-sm font-normal text-quiet">{[r.contactName, list ? null : r.listName].filter(Boolean).join(' · ')}</span>
          )}
        </span>
      ),
    },
    { key: 'stav', header: 'Stav', mobile: 'badge', cell: (r) => <Badge variant={STATUS_BADGE[r.status]}>{WARM_STATUS_LABELS[r.status]}</Badge> },
    {
      key: 'mluvili',
      header: 'Naposledy jste mluvili',
      sortable: true,
      cell: (r) =>
        r.lastTalkAt ? <span className="font-num whitespace-nowrap">{formatColdWhen(r.lastTalkAt, now)}</span> : <span className="text-quiet">zatím ne</span>,
    },
    {
      key: 'vysledek',
      header: 'Poslední hovor',
      cell: (r) => {
        const last = r.calls[0]
        if (!last) return <span className="text-quiet">—</span>
        return (
          <span className="flex max-w-[22rem] flex-col">
            <span>{COLD_OUTCOME_LABELS[last.outcome]}</span>
            {last.note && <span className="line-clamp-2 text-sm text-quiet">{last.note}</span>}
          </span>
        )
      },
    },
    {
      key: 'dalsi',
      header: group === 'uspech' ? 'Schůzka' : 'Další hovor',
      sortable: group !== 'uspech',
      defaultDir: 'asc',
      align: 'right',
      cell: (r) => {
        const at = group === 'uspech' ? r.meetingAt : group === 'aktivni' ? r.dueAt : null
        if (!at) return <span className="text-quiet">{group === 'aktivni' ? (r.status === 'later' ? 'bez termínu' : 'kdykoli') : '—'}</span>
        const late = group === 'aktivni' && new Date(at) <= now
        return <span className={cn('font-num whitespace-nowrap', late && 'font-semibold text-navy-700')}>{formatColdWhen(at, now)}</span>
      },
    },
    { key: 'hovory', header: 'Warm hovory', sortable: true, align: 'right', cell: (r) => <span className="font-num">{r.attempts}</span> },
  ]

  if (!data.available) {
    return (
      <PageShell width="table">
        <PageHeader title="Warm Calls" subtitle="Lidé, kteří o vás už vědí a stojí za další hovor." subtitleFont="sans" />
        {MISSING}
      </PageShell>
    )
  }

  const lists = data.lists.map((l) => ({ id: l.id, name: l.name }))
  const current = lists.find((l) => l.id === list) ?? null
  const add = (variant: 'primary' | 'outline') => (
    <AddWarmPerson key={list ?? 'vse'} lists={lists} listId={current?.id ?? null} today={pragueToday(now)} variant={variant} />
  )
  const listHref = (value: string | null) => tableHref(WARM_PATH, base, { seznam: value ?? undefined })

  return (
    <PageShell width="table">
      <PageHeader
        title="Warm Calls"
        subtitle="Lidé, kteří o vás už vědí a stojí za další hovor. U každého vidíte, kdy jste spolu mluvili a co bude dál."
        subtitleFont="sans"
        action={
          data.all > 0 ? (
            <div className="flex flex-wrap gap-2">
              {add('outline')}
              {START}
            </div>
          ) : undefined
        }
      />
      {viewNav('lide')}
      <MeetingOutcomes nowIso={nowIso} />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <PillNav
          label="Seznamy"
          className="min-w-0"
          items={[
            { key: 'vse', label: 'Všichni', href: listHref(null), active: list === null, count: data.active },
            ...data.lists.map((l) => ({ key: l.id, label: l.name, href: listHref(l.id), active: list === l.id, count: l.active })),
            ...(data.lists.length > 0 ? [{ key: NO_LIST, label: 'Bez seznamu', href: listHref(NO_LIST), active: list === NO_LIST, count: data.withoutList }] : []),
          ]}
        />
        <WarmListActions key={list ?? 'vse'} current={current} />
      </div>

      <DataTable
        rows={data.rows}
        columns={columns}
        rowKey={(r) => r.id}
        href={(r) => tableHref(WARM_PATH, base, { clovek: r.id })}
        sort={{ params: table, links: tableLinks(WARM_PATH, base) }}
        page={{ params: table, total: data.total, links: tableLinks(WARM_PATH, base) }}
        empty={
          data.all === 0
            ? {
                title: 'Přidejte první lidi, kterým chcete zavolat znovu',
                description: 'Přibudou sami, když v cold callingu dáte Warm call. Můžete je taky přidat ručně nebo převzít z Hovorů.',
                action: (
                  <div className="flex flex-wrap gap-2">
                    {add('primary')}
                    <AddAllFromHovory count={data.fromHovory} listId={current?.id ?? null} listName={current?.name ?? null} />
                  </div>
                ),
              }
            : current && !q && group === 'aktivni'
              ? { title: 'V seznamu zatím nikdo není', description: 'Přidejte sem člověka, nebo sem někoho přesuňte v jeho panelu.', action: add('primary') }
              : { title: q ? 'Nikoho takového tu nemáte' : 'Tady zatím nikdo není', description: 'Zkuste jiný seznam, stav nebo hledaný text.' }
        }
        toolbar={
          data.all > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <TableSearch action={WARM_PATH} searchParams={base} placeholder="Jméno nebo telefon" />
              <PillNav
                label="Stav"
                items={(['aktivni', 'uspech', 'uzavreni'] as const).map((g) => ({
                  key: g,
                  label: GROUP_LABELS[g],
                  href: tableHref(WARM_PATH, base, { stav: g === 'aktivni' ? undefined : g }),
                  active: g === group,
                  count: data.groups[g],
                }))}
              />
            </div>
          ) : undefined
        }
      />
      {data.all > 0 && data.fromHovory > 0 && (
        <div>
          <AddAllFromHovory count={data.fromHovory} listId={current?.id ?? null} listName={current?.name ?? null} />
        </div>
      )}
      {person && <WarmPersonRoute key={person.id} person={person} lists={lists} nowIso={nowIso} closeHref={tableHref(WARM_PATH, base, {})} />}
    </PageShell>
  )
}
