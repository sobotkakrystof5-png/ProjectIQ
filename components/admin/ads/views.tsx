import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { Badge } from '@/components/ui/badge'
import { ColdFilters } from '@/components/admin/cold/filters'
import { AdsOverview } from '@/components/admin/ads/overview'
import { AdsCampaignTree } from '@/components/admin/ads/campaign-tree'
import { AdsEntityPanel } from '@/components/admin/ads/entity-panel'
import { AdsCreativeGrid } from '@/components/admin/ads/creatives'
import { AdsLeads } from '@/components/admin/ads/leads'
import { AdsAlertsCard } from '@/components/admin/ads/alerts-card'
import { AdsJournal } from '@/components/admin/ads/journal'
import { AdsSettingsForm } from '@/components/admin/ads/settings-form'
import { AdsLeadSourcesPanel } from '@/components/admin/ads/lead-sources'
import { loadAdsLeadSources } from '@/lib/admin/ads/lead-sources'
import { DeleteDemoAdsButton, LoadDemoAdsButton, SyncAdsButton } from '@/components/admin/ads/demo-controls'
import { money } from '@/components/admin/ads/bits'
import { AdsSettings } from '@/components/admin/ads/settings'
import { AdsAnalyses } from '@/components/admin/ads/analyses'
import { AdsClientReports } from '@/components/admin/ads/client-reports'
import { AdsCapiSettings } from '@/components/admin/ads/capi-settings'
import { listClientProjects, loadClientReportsScreen } from '@/lib/admin/ads/client-reports'
import { isReportMonth } from '@/lib/admin/ads/client-report-model'
import { loadCapiStatus } from '@/lib/admin/ads/capi'
import { loadAdsAnalyses } from '@/lib/admin/ads/analyses'
import { loadAdsContext } from '@/lib/admin/ads/context'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { demoAllowed } from '@/lib/admin/ads/demo-source'
import { metaConfigured } from '@/lib/admin/ads/meta-config'
import { loadAdsSettings } from '@/lib/admin/ads/accounts'
import {
  ADS_DEFAULT_PERIOD,
  ADS_PERIOD_LABELS,
  ADS_PERIODS,
  adsItemParam,
  adsRanges,
  parseAdsItem,
  parseAdsPeriod,
  type AdsLevel,
  type AdsPeriod,
} from '@/lib/admin/ads/model'
import { CREATIVE_SORT_LABELS, CREATIVE_SORTS, parseCreativeSort } from '@/lib/admin/ads/creatives'
import {
  loadAdsCampaigns,
  loadAdsCreatives,
  loadAdsEntity,
  loadAdsLeads,
  loadAdsOverview,
  type AdsAccountRow,
  type AdsEntityDetail,
  type AdsStatusFilter,
} from '@/lib/admin/ads/load'
import type { AdsTreeCampaign } from '@/lib/admin/ads/metrics'
import { loadAdsAlerts, loadAdsJournal, loadAdsSettingsScreen, type AdsAlertView } from '@/lib/admin/ads/journal-load'
import { tableHref } from '@/lib/admin-table'
import { formatDateTime } from '@/lib/utils'

/**
 * Obrazovky Reklam (R-205, plán docs/admin/REKLAMY-PLAN.md). Pohledy v adrese
 * (`?pohled=`): Přehled (výchozí), Kampaně, Reklamy, Leady, Rozbory od AI (RK04),
 * Deník a poznatky (RK03), Klienti (zprávy o reklamách pro klienty, RK07) a Nastavení
 * (účty Mety z RK05 se zakázkou klienta z RK07, cíle a upozornění z RK03, Conversions API z RK07).
 * Přihlášení hlídá stránka `app/dashboard/reklamy/page.tsx`.
 */

const PATH = '/dashboard/reklamy'
type View = 'prehled' | 'kampane' | 'reklamy' | 'leady' | 'rozbory' | 'denik' | 'klienti' | 'nastaveni'
const VIEWS: readonly View[] = ['prehled', 'kampane', 'reklamy', 'leady', 'rozbory', 'denik', 'klienti', 'nastaveni']
type Params = Record<string, string | string[] | undefined>

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuidOrNull = (v: string | undefined): string | null => (v && UUID.test(v) ? v : null)

function queryOf(params: Params, drop: string[] = []): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(params ?? {})) {
    const value = one(v)
    if (value !== undefined && !drop.includes(k)) out[k] = value
  }
  return out
}

function viewNav(view: View, base: Record<string, string>) {
  const items: { key: View; label: string }[] = [
    { key: 'prehled', label: 'Přehled' },
    { key: 'kampane', label: 'Kampaně' },
    { key: 'reklamy', label: 'Reklamy' },
    { key: 'leady', label: 'Leady' },
    { key: 'rozbory', label: 'Rozbory' },
    { key: 'denik', label: 'Deník' },
    { key: 'klienti', label: 'Klienti' },
    { key: 'nastaveni', label: 'Nastavení' },
  ]
  return (
    <PillNav
      label="Pohledy reklam"
      variant="segmented"
      items={items.map((i) => ({
        key: i.key,
        label: i.label,
        href: tableHref(PATH, base, { pohled: i.key === 'prehled' ? undefined : i.key, polozka: undefined, stav: undefined, razeni: undefined, mesic: undefined }),
        active: i.key === view,
      }))}
    />
  )
}

function periodNav(period: AdsPeriod, base: Record<string, string>) {
  return (
    <PillNav
      label="Období"
      items={ADS_PERIODS.map((p) => ({
        key: p,
        label: ADS_PERIOD_LABELS[p],
        href: tableHref(PATH, base, { obdobi: p === ADS_DEFAULT_PERIOD ? undefined : p }),
        active: p === period,
      }))}
    />
  )
}

const MISSING = (
  <EmptyState
    size="large"
    title="Reklamy čekají na nastavení"
    description="V databázi chybí tabulky reklam (migrace 188). Po jejím spuštění tu půjde připojit reklamní účet."
  />
)

function NoAccount({ settingsHref }: { settingsHref: string }) {
  const demo = demoAllowed()
  const meta = metaConfigured()
  return (
    <EmptyState
      size="large"
      title="Zatím tu není žádný reklamní účet"
      description={
        meta
          ? 'Po připojení účtu Meta tu uvidíte útratu, výsledky a kolik stál každý lead.'
          : demo
            ? 'Až se připojí účet Meta, uvidíte tu útratu, výsledky a kolik stál každý lead. Do té doby si sekci vyzkoušejte na vymyšleném účtu.'
            : 'Až se připojí účet Meta, uvidíte tu útratu, výsledky a kolik stál každý lead. Připojení k Metě čeká na nastavení.'
      }
      action={
        meta ? (
          <Button asChild variant="inverse">
            <Link href={settingsHref}>Připojit reklamní účet</Link>
          </Button>
        ) : demo ? (
          <LoadDemoAdsButton variant="inverse" />
        ) : undefined
      }
    />
  )
}

const syncLabel = (a: AdsAccountRow): string | null =>
  a.syncError ? 'Poslední synchronizace se nepovedla' : a.lastSyncedAt ? `Aktualizováno ${formatDateTime(a.lastSyncedAt)}` : null

function DemoNotice() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-chip border border-dashed border-navy-200 bg-navy-50 px-4 py-2">
      <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
        <Badge variant="outline">Ukázková data</Badge>
        Vymyšlený účet na vyzkoušení. Čísla nejsou skutečná.
      </p>
      <DeleteDemoAdsButton />
    </div>
  )
}

function accountFilter(accounts: AdsAccountRow[], account: AdsAccountRow | null, base: Record<string, string>) {
  if (accounts.length < 2) return null
  return (
    <ColdFilters
      basePath={PATH}
      query={base}
      filters={[
        {
          param: 'ucet',
          label: 'Účet',
          all: accounts[0].name,
          options: accounts.slice(1).map((a) => ({ value: a.id, label: a.isDemo ? `${a.name}` : a.name })),
          value: account && account.id !== accounts[0].id ? account.id : null,
        },
      ]}
    />
  )
}

/** Adresy panelu pro všechny položky stromu (připraví server, klient je jen použije). */
function treeHrefs(tree: AdsTreeCampaign[], base: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  const add = (level: AdsLevel, ext: string) => {
    out[`${level}:${ext}`] = tableHref(PATH, base, { polozka: adsItemParam(level, ext) })
  }
  for (const c of tree) {
    add('campaign', c.info.externalId)
    for (const s of c.adsets) {
      add('adset', s.info.externalId)
      for (const a of s.ads) add('ad', a.info.externalId)
    }
  }
  return out
}

function detailHrefs(detail: AdsEntityDetail, base: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  const add = (level: AdsLevel, ext: string) => {
    out[`${level}:${ext}`] = tableHref(PATH, base, { polozka: adsItemParam(level, ext) })
  }
  if (detail.campaign) add('campaign', detail.campaign.externalId)
  if (detail.adset) add('adset', detail.adset.externalId)
  for (const c of detail.children) add(c.level, c.externalId)
  return out
}

export async function AdsScreen({ params }: { params: Params }) {
  const rawView = one(params.pohled)
  const view: View = (VIEWS as readonly string[]).includes(rawView ?? '') ? (rawView as View) : 'prehled'
  const sort = parseCreativeSort(one(params.razeni))
  const period = parseAdsPeriod(one(params.obdobi))
  const accountId = uuidOrNull(one(params.ucet))
  const item = parseAdsItem(one(params.polozka))
  const filter: AdsStatusFilter = one(params.stav) === 'vse' ? 'all' : 'running'
  const base = queryOf(params, ['polozka'])
  const now = new Date()
  const { today } = adsRanges(period, now)

  if (view === 'nastaveni') {
    const [settings, goals, sources, capi] = await Promise.all([
      loadAdsSettings(),
      loadAdsSettingsScreen(accountId),
      loadAdsLeadSources(accountId),
      loadCapiStatus(),
    ])
    const projects = settings.available && settings.accounts.some((a) => a.owner === 'client') ? await listClientProjects() : []
    return (
      <PageShell width="table">
        <PageHeader
          title="Reklamy"
          subtitle="Které reklamní účty se načítají, podle jakých cílů se reklamy hlídají a odkud se berou leady. Aplikace v Metě nic nemění, jen čte."
          subtitleFont="sans"
        />
        {viewNav(view, base)}
        {settings.available ? <AdsSettings data={settings} projects={projects} /> : MISSING}
        {goals.available && goals.account && <AdsSettingsForm settings={goals.settings} currency={goals.account.currency} />}
        {sources.available && <AdsLeadSourcesPanel data={sources} />}
        {capi && <AdsCapiSettings status={capi} />}
      </PageShell>
    )
  }

  if (view === 'rozbory') return <AnalysesScreen params={params} period={period} accountId={accountId} now={now} />
  if (view === 'klienti') return <ClientsScreen params={params} accountId={accountId} now={now} />

  // Přehled si upozornění načte souběžně se svými čísly (jedno kolo navíc, ne po sobě).
  const [data, alerts] = await Promise.all([
    view === 'kampane'
      ? loadAdsCampaigns(period, accountId, filter, now)
      : view === 'reklamy'
        ? loadAdsCreatives(period, accountId, sort, now)
        : view === 'leady'
          ? loadAdsLeads(period, accountId, now)
          : view === 'denik'
            ? loadAdsJournal(accountId, now)
            : loadAdsOverview(period, accountId, now),
    view === 'prehled' ? loadAdsAlerts(accountId, now) : Promise.resolve([] as AdsAlertView[]),
  ])
  const account = data.available ? data.account : null
  const detail = account && item ? await loadAdsEntity(account.id, item.level, item.externalId, period, now) : null

  const header = (
    <PageHeader
      title="Reklamy"
      subtitle={
        view === 'kampane'
          ? 'Kampaně, sady reklam a reklamy s čísly za vybrané období. Změny děláte v Ads Manageru, tady je vidíte.'
          : view === 'reklamy'
            ? 'Které reklamy fungují a které už lidi přestaly zajímat.'
            : view === 'leady'
              ? 'Kdo přišel z reklam a kam došel: schůzka, zakázka, zaplaceno.'
              : view === 'denik'
                ? 'Co se v reklamách změnilo, proč a jak to dopadlo.'
                : 'Kolik reklamy stojí, co přinášejí a jak se to vyvíjí.'
      }
      subtitleFont="sans"
      action={
        account && (account.isDemo ? demoAllowed() : metaConfigured()) ? <SyncAdsButton lastSyncedLabel={syncLabel(account)} /> : undefined
      }
    />
  )

  if (!data.available) {
    return (
      <PageShell width="table">
        {header}
        {MISSING}
      </PageShell>
    )
  }
  if (!account) {
    return (
      <PageShell width="table">
        {header}
        {viewNav(view, base)}
        <NoAccount settingsHref={tableHref(PATH, base, { pohled: 'nastaveni' })} />
      </PageShell>
    )
  }

  const withPeriod = view !== 'denik'
  const accountPicker = accountFilter(data.accounts, account, base)
  const toolbar =
    withPeriod || accountPicker ? (
      <div className="flex flex-wrap items-end justify-between gap-3">
        {withPeriod ? periodNav(period, base) : <span />}
        {accountPicker}
      </div>
    ) : null
  const panelHref = (level: AdsLevel, ext: string) => tableHref(PATH, base, { polozka: adsItemParam(level, ext) })
  const alertHref = (a: AdsAlertView): string | null =>
    a.level === 'lead'
      ? tableHref(PATH, base, { pohled: 'leady', polozka: undefined })
      : a.level === 'account'
        ? a.rule.startsWith('budget')
          ? tableHref(PATH, base, { pohled: 'nastaveni', polozka: undefined })
          : null
        : panelHref(a.level, a.externalId)

  return (
    <PageShell width="table">
      {header}
      {viewNav(view, base)}
      {account.isDemo && <DemoNotice />}
      {account.syncError && !account.isDemo && (
        <p role="alert" className="rounded-chip border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger">
          Poslední synchronizace se nepovedla, čísla můžou být starší. Podrobnosti jsou v Nastavení.
        </p>
      )}
      {toolbar}

      {view === 'prehled' && <AdsAlertsCard alerts={alerts} currency={account.currency} hrefFor={alertHref} />}

      {view === 'denik' && 'entries' in data ? (
        <AdsJournal data={data} itemHref={(e) => (e.level !== 'account' && e.name ? panelHref(e.level, e.externalId) : null)} />
      ) : view === 'prehled' && 'hasCampaigns' in data ? (
        !data.hasCampaigns ? (
          <EmptyState title="V účtu zatím nic neběží" description="Jakmile v Ads Manageru spustíte první kampaň, objeví se tu její čísla po další synchronizaci." />
        ) : (
          <AdsOverview
            data={data}
            itemHref={(ext) => tableHref(PATH, base, { polozka: adsItemParam('campaign', ext) })}
            leadsHref={tableHref(PATH, base, { pohled: 'leady' })}
          />
        )
      ) : view === 'reklamy' && 'cards' in data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PillNav
              label="Řadit podle"
              items={CREATIVE_SORTS.map((s) => ({
                key: s,
                label: CREATIVE_SORT_LABELS[s],
                href: tableHref(PATH, base, { razeni: s === 'cena' ? undefined : s }),
                active: s === sort,
              }))}
            />
            {data.hidden > 0 && <p className="text-sm text-quiet">Reklamy bez útraty v období jsou schované ({data.hidden}).</p>}
          </div>
          {data.cards.length === 0 ? (
            <EmptyState title="V tomhle období žádná reklama neběžela" description="Zkuste delší období, nebo spusťte reklamu v Ads Manageru." />
          ) : (
            <AdsCreativeGrid
              cards={data.cards}
              currency={account.currency}
              hrefs={Object.fromEntries(data.cards.map((c) => [`ad:${c.externalId}`, tableHref(PATH, base, { polozka: adsItemParam('ad', c.externalId) })]))}
              selected={item ? adsItemParam(item.level, item.externalId) : null}
            />
          )}
        </>
      ) : view === 'leady' && 'leads' in data ? (
        <AdsLeads data={data} />
      ) : 'tree' in data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PillNav
              label="Které kampaně ukázat"
              items={[
                { key: 'bezici', label: 'Běžící a s útratou', href: tableHref(PATH, base, { stav: undefined }), active: filter === 'running' },
                { key: 'vse', label: 'Všechny', href: tableHref(PATH, base, { stav: 'vse' }), active: filter === 'all' },
              ]}
            />
            <p className="font-num text-sm text-quiet">
              Celkem {money(data.totals.spend, account.currency)} za {ADS_PERIOD_LABELS[period].toLocaleLowerCase('cs')}
            </p>
          </div>
          {data.tree.length === 0 ? (
            <EmptyState
              title={data.hidden > 0 ? 'Teď žádná kampaň neběží' : 'V účtu zatím nic neběží'}
              description={
                data.hidden > 0
                  ? `Pozastavených nebo skončených kampaní je ${data.hidden}. Ukážete je přepnutím na Všechny.`
                  : 'Jakmile v Ads Manageru spustíte první kampaň, objeví se tu.'
              }
            />
          ) : (
            <>
              <AdsCampaignTree tree={data.tree} crm={data.crm} currency={account.currency} hrefs={treeHrefs(data.tree, base)} selected={item ? adsItemParam(item.level, item.externalId) : null} />
              {data.hidden > 0 && filter === 'running' && (
                <p className="text-sm text-quiet">Pozastavené kampaně bez útraty v období jsou schované ({data.hidden}).</p>
              )}
            </>
          )}
        </>
      ) : null}

      {detail && (
        <AdsEntityPanel
          key={`${detail.level}:${detail.externalId}`}
          detail={detail}
          today={today}
          closeHref={tableHref(PATH, base, {})}
          itemHref={detailHrefs(detail, base)}
          journalHref={tableHref(PATH, base, { pohled: 'denik', polozka: undefined })}
        />
      )}
    </PageShell>
  )
}

/** Pohled Rozbory (RK04): podklady pro Claude, vložení rozboru a doporučení. */
async function AnalysesScreen({ params, period, accountId, now }: { params: Params; period: AdsPeriod; accountId: string | null; now: Date }) {
  const base = queryOf(params, ['polozka'])
  const [screen, ctx] = await Promise.all([loadAdsAnalyses(accountId), loadAdsContext(accountId, { period, now })])
  const header = (
    <PageHeader
      title="Reklamy"
      subtitle="Rozbory od AI a doporučení, co v reklamách změnit. Rozhodujete vy, změny děláte v Ads Manageru."
      subtitleFont="sans"
    />
  )
  if (!screen.available) {
    return (
      <PageShell width="table">
        {header}
        {MISSING}
      </PageShell>
    )
  }
  const account = screen.account
  if (!account) {
    return (
      <PageShell width="table">
        {header}
        {viewNav('rozbory', base)}
        <NoAccount settingsHref={tableHref(PATH, base, { pohled: 'nastaveni' })} />
      </PageShell>
    )
  }
  const context = ctx.available && ctx.account && ctx.account.id === account.id
    ? { text: ctx.text, hash: ctx.hash, from: ctx.from, to: ctx.to, aiContext: ctx.settings.aiContext }
    : null
  const targetHref = (level: string, ext: string): string | null =>
    level === 'campaign' || level === 'adset' || level === 'ad'
      ? tableHref(PATH, base, { pohled: level === 'ad' ? 'reklamy' : 'kampane', polozka: adsItemParam(level, ext), stav: 'vse' })
      : null
  return (
    <PageShell width="table">
      {header}
      {viewNav('rozbory', base)}
      {account.isDemo && <DemoNotice />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        {periodNav(period, base)}
        {accountFilter(screen.accounts, account, base)}
      </div>
      <AdsAnalyses accountId={account.id} reviews={screen.reviews} context={context} targetHref={targetHref} />
    </PageShell>
  )
}

/** Pohled Klienti (RK07): měsíční zprávy o reklamách pro klienty. */
async function ClientsScreen({ params, accountId, now }: { params: Params; accountId: string | null; now: Date }) {
  const base = queryOf(params, ['polozka'])
  const rawMonth = one(params.mesic)
  const screen = await loadClientReportsScreen(accountId, isReportMonth(rawMonth) ? rawMonth : null, now)
  return (
    <PageShell width="table">
      <PageHeader
        title="Reklamy"
        subtitle="Reklamy, které spravujete klientům. Každý měsíc jim tu připravíte krátkou zprávu do jejich prostoru."
        subtitleFont="sans"
      />
      {viewNav('klienti', base)}
      {!screen.available ? (
        MISSING_CLIENTS
      ) : (
        <AdsClientReports
          data={screen}
          monthHref={(m) => tableHref(PATH, base, { mesic: m })}
          accountHref={(id) => tableHref(PATH, base, { ucet: id, mesic: undefined })}
          settingsHref={tableHref(PATH, base, { pohled: 'nastaveni', ucet: undefined, mesic: undefined })}
          projectHref={(id) => `/dashboard/${id}`}
        />
      )}
    </PageShell>
  )
}

const MISSING_CLIENTS = (
  <EmptyState
    size="large"
    title="Zprávy pro klienty čekají na nastavení"
    description="V databázi chybí tabulka zpráv (migrace 189). Po jejím spuštění tu půjde připravit zprávu o reklamách pro klienta."
  />
)
