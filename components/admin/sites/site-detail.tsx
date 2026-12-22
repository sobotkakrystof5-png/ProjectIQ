import Link from 'next/link'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { PageHeader } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { EmptyState } from '@/components/ws/brand'
import { Card, CardHead, SECTION_LABEL } from '@/components/admin/card'
import { InvoiceBadge, SiteStatusBadge, displayUrl, priceLine } from './site-bits'
import { CreateRecurringButton, SiteEditToggle, SiteStatusActions } from './site-actions'
import { WorkLogForm, WorkLogList } from './work-log'
import { MonitorCard } from './monitor-card'
import { PageSpeedCard, UptimeCard, WebLeadsCard } from './charts'
import { ReportsPanel } from './reports-panel'
import type { SiteReport } from '@/lib/admin/sites/reports'
import { previousPeriod } from '@/lib/admin/sites/report-model'
import type { SiteDetail } from '@/lib/admin/sites/queries'
import { BILLING_LABEL, articlesLine, formatMinutes } from '@/lib/admin/sites/model'
import { periodLabel } from '@/lib/admin/invoice-draft-schema'
import { cn } from '@/lib/utils'

/**
 * Detail webu ve správě (R-210, SW01): Přehled (tarif proti práci v měsíci,
 * klient, zakázka), Deník prací a Platby (pravidelná faktura a koncepty).
 * Grafy dostupnosti a PageSpeed přibudou v SW02 a SW03, zprávy v SW04.
 */

export const SITE_TABS = ['prehled', 'denik', 'zpravy', 'platby'] as const
export type SiteTab = (typeof SITE_TABS)[number]
const TAB_LABEL: Record<SiteTab, string> = { prehled: 'Přehled', denik: 'Deník prací', zpravy: 'Zprávy', platby: 'Platby' }

function czDate(iso: string | null): string {
  if (!iso) return '—'
  return `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}. ${iso.slice(0, 4)}`
}

function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : value > 0 ? 100 : 0
  return (
    <div className="h-2 overflow-hidden rounded-full bg-navy-50" role="img" aria-label={label}>
      <div className={cn('h-full rounded-full', value > max ? 'bg-navy-900' : 'bg-navy-700')} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function SiteDetailView({
  site,
  tab,
  today,
  nowMs,
  pagespeedOn = false,
  reports = null,
}: {
  site: SiteDetail
  tab: SiteTab
  today: string
  nowMs: number
  /** Je nastavený klíč PageSpeed? */
  pagespeedOn?: boolean
  /** Záložka Zprávy: zprávy a komu jdou; `null` = migrace 194 chybí nebo jiná záložka. */
  reports?: { reports: SiteReport[]; recipient: string | null } | null
}) {
  const base = `/dashboard/sprava/${site.id}`
  const overMinutes = site.monthMinutes > site.includedMinutes
  const overArticles = site.monthArticles > site.includedArticles

  return (
    <>
      <div>
        <Link href="/dashboard/sprava" className="mb-4 inline-flex min-h-11 items-center gap-1.5 text-sm text-quiet transition-colors hover:text-ink">
          <ArrowLeft size={14} strokeWidth={1.5} aria-hidden />
          Zpět na Správu webů
        </Link>
        <PageHeader
          title={site.name}
          subtitleFont="sans"
          subtitle={
            <span className="flex flex-wrap items-center gap-2">
              <SiteStatusBadge status={site.status} />
              {site.url ? (
                <a
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 text-navy-700 underline-offset-4 hover:underline"
                >
                  {displayUrl(site.url)}
                  <ExternalLink size={14} strokeWidth={1.5} aria-hidden />
                  <span className="sr-only">(otevře se v novém okně)</span>
                </a>
              ) : (
                <span>{displayUrl(null)}</span>
              )}
            </span>
          }
          action={<SiteStatusActions siteId={site.id} status={site.status} />}
        />
      </div>

      <nav aria-label="Související" className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-quiet">
        <Link href={`/dashboard/kontakty/${site.contactId}`} className="inline-flex min-h-11 items-center text-navy-700 underline-offset-4 hover:underline">
          Klient: {site.contactName}
        </Link>
        {site.projectId && (
          <Link href={`/dashboard/${site.projectId}`} className="inline-flex min-h-11 items-center text-navy-700 underline-offset-4 hover:underline">
            Zakázka: {site.projectLabel}
          </Link>
        )}
      </nav>

      <PillNav
        label="Části webu"
        items={SITE_TABS.map((t) => ({ key: t, label: TAB_LABEL[t], href: t === 'prehled' ? base : `${base}?tab=${t}`, active: t === tab }))}
      />

      {tab === 'prehled' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <MonitorCard site={site} today={today} nowMs={nowMs} />
          <UptimeCard rows={site.uptimeRows} today={today} active={site.status === 'active'} />
          <Card>
            <CardHead
              title={`Tento měsíc · ${periodLabel(today.slice(0, 7))}`}
              hint={site.status === 'active' ? 'Co jste udělali proti tomu, co je v ceně tarifu.' : 'Práce se počítá jen u webu ve správě.'}
            />
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-ink">Úpravy</span>
                  <span className={cn('font-num text-sm', overMinutes ? 'font-semibold text-ink' : 'text-quiet')}>
                    {formatMinutes(site.monthMinutes)} z {formatMinutes(site.includedMinutes)}
                  </span>
                </div>
                <Meter value={site.monthMinutes} max={site.includedMinutes} label={`Úpravy ${formatMinutes(site.monthMinutes)} z ${formatMinutes(site.includedMinutes)}`} />
                {overMinutes && (
                  <p className="text-xs text-ink">Nad rámec tarifu {formatMinutes(site.monthMinutes - site.includedMinutes)}.</p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-ink">Články</span>
                  <span className={cn('font-num text-sm', overArticles ? 'font-semibold text-ink' : 'text-quiet')}>
                    {articlesLine(site.monthArticles, site.includedArticles)}
                  </span>
                </div>
                <Meter value={site.monthArticles} max={site.includedArticles} label={`Články ${articlesLine(site.monthArticles, site.includedArticles)}`} />
              </div>
              <Link href={`${base}?tab=denik`} className="inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
                Zapsat práci do deníku
              </Link>
            </div>
          </Card>

          <Card>
            <CardHead title="Tarif a údaje" />
            <dl className="grid grid-cols-[auto,1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="text-quiet">Cena</dt>
              <dd className="font-num text-ink">{priceLine(site)}</dd>
              <dt className="text-quiet">Platba</dt>
              <dd className="text-ink">{BILLING_LABEL[site.billing]}</dd>
              <dt className="text-quiet">Správa od</dt>
              <dd className="font-num text-ink">{czDate(site.startedOn)}</dd>
              {site.endedOn && (
                <>
                  <dt className="text-quiet">Ukončená</dt>
                  <dd className="font-num text-ink">{czDate(site.endedOn)}</dd>
                </>
              )}
              <dt className="text-quiet">Zprávy a faktury</dt>
              <dd className="break-all text-ink">{site.reportEmail || site.contactEmail || 'E-mail chybí'}</dd>
              {site.note && (
                <>
                  <dt className="text-quiet">Poznámka</dt>
                  <dd className="whitespace-pre-line text-ink">{site.note}</dd>
                </>
              )}
            </dl>
            <div className="mt-5">
              <SiteEditToggle
                siteId={site.id}
                pending={site.status === 'pending'}
                initial={{
                  name: site.name,
                  url: site.url ?? '',
                  monthlyPrice: site.monthlyPrice,
                  billing: site.billing,
                  includedMinutes: site.includedMinutes,
                  includedArticles: site.includedArticles,
                  startedOn: site.startedOn ?? '',
                  note: site.note,
                  reportEmail: site.reportEmail ?? '',
                }}
              />
            </div>
          </Card>
          <PageSpeedCard site={site} configured={pagespeedOn} />
          <WebLeadsCard site={site} />
        </div>
      )}

      {tab === 'denik' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,2fr),minmax(0,3fr)]">
          <Card>
            <CardHead title="Zapsat práci" hint="Klient uvidí záznamy v měsíční zprávě, pokud je neskryjete." />
            <WorkLogForm siteId={site.id} today={today} />
          </Card>
          <Card>
            <CardHead title="Co jste udělali" hint="Posledních 13 měsíců." />
            {site.work.length === 0 ? (
              <p className="text-sm text-quiet">Zatím nic. První záznam zapíšete vlevo.</p>
            ) : (
              <WorkLogList siteId={site.id} entries={site.work} />
            )}
          </Card>
        </div>
      )}

      {tab === 'zpravy' &&
        (reports ? (
          <ReportsPanel
            siteId={site.id}
            reports={reports.reports}
            recipient={reports.recipient}
            lastPeriod={previousPeriod(today)}
            canPrepare={site.status === 'active' && !reports.reports.some((x) => x.period === previousPeriod(today))}
          />
        ) : (
          <Card>
            <p className="text-sm text-quiet">Zprávy čekají na nastavení databáze (migrace 194).</p>
          </Card>
        ))}

      {tab === 'platby' && (
        <Card>
          <CardHead
            title="Pravidelná faktura"
            hint={
              site.recurring
                ? `${site.billing === 'yearly' ? 'Jednou za rok' : 'Každý měsíc'} od ${site.recurring.dayOfMonth}. dne přijde koncept ke schválení${site.recurring.active ? '.' : '. Teď je vypnutá, protože web není ve správě.'}`
                : 'Web zatím pravidelnou fakturu nemá. Koncepty pak chodí ke schválení ve Fakturách, nic neodejde samo.'
            }
            action={
              site.recurring ? (
                <Link href="/dashboard/faktury/pravidelne" className="inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline-offset-4 hover:underline">
                  Upravit odběratele
                </Link>
              ) : undefined
            }
          />
          {!site.recurring ? (
            <CreateRecurringButton siteId={site.id} />
          ) : site.invoices.length === 0 ? (
            <EmptyState title="Zatím žádná faktura" description="První koncept se připraví v den, kdy správa začala." />
          ) : (
            <>
              <h3 className={cn(SECTION_LABEL, 'mb-2')}>Faktury správy</h3>
              <ul className="divide-y divide-navy-100">
                {site.invoices.map((inv) => (
                  <li key={inv.draftId}>
                    <Link
                      href={inv.invoiceId ? `/dashboard/faktury/${inv.invoiceId}` : '/dashboard/faktury'}
                      className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 rounded-tiny px-2 py-2.5 hover:bg-navy-50"
                    >
                      <span className="min-w-0 flex-1 text-sm text-ink">
                        {inv.period ? periodLabel(inv.period) : 'Bez období'}
                        {inv.invoiceNumber ? <span className="font-num text-quiet"> · {inv.invoiceNumber}</span> : null}
                      </span>
                      {inv.amount !== null && <span className="font-num text-sm text-ink">{inv.amount.toLocaleString('cs-CZ')} Kč</span>}
                      <InvoiceBadge state={inv.state} />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}
    </>
  )
}
