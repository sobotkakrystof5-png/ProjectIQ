import { Badge } from '@/components/ui/badge'
import { SITE_INVOICE_TONE, SITE_STATUS_TONE, toneVariant } from '@/lib/admin-status'
import { SITE_STATUS_LABEL, articlesLine, formatMinutes, type SiteStatus } from '@/lib/admin/sites/model'
import { periodLabel } from '@/lib/admin/invoice-draft-schema'
import type { InvoiceState, SiteSummary } from '@/lib/admin/sites/queries'
import { cn } from '@/lib/utils'

/** Drobnosti Správy webů sdílené výpisem, detailem a kartami (R-210). */

export function SiteStatusBadge({ status }: { status: SiteStatus }) {
  return <Badge variant={toneVariant(SITE_STATUS_TONE[status])}>{SITE_STATUS_LABEL[status]}</Badge>
}

export const INVOICE_STATE_LABEL: Record<InvoiceState, string> = {
  draft: 'čeká na schválení',
  issued: 'vystavená',
  paid: 'zaplacená',
  dismissed: 'zahozená',
}

export function InvoiceBadge({ state }: { state: InvoiceState }) {
  return <Badge variant={toneVariant(SITE_INVOICE_TONE[state])}>{INVOICE_STATE_LABEL[state]}</Badge>
}

export function priceLine(site: Pick<SiteSummary, 'monthlyPrice' | 'billing'>): string {
  const monthly = `${site.monthlyPrice.toLocaleString('cs-CZ')} Kč měsíčně`
  return site.billing === 'yearly' ? `${monthly}, platí ročně` : monthly
}

/** Práce v měsíci proti tarifu: „35 min z 1 h · 1 ze 4 článků". Nad rámec tučně. */
export function UsageLine({ site, className }: { site: SiteSummary; className?: string }) {
  const overMinutes = site.monthMinutes > site.includedMinutes
  const overArticles = site.monthArticles > site.includedArticles
  return (
    <span className={cn('font-num text-xs text-quiet', className)}>
      <span className={cn(overMinutes && 'font-semibold text-ink')}>
        {formatMinutes(site.monthMinutes)} z {formatMinutes(site.includedMinutes)}
      </span>
      {' · '}
      <span className={cn(overArticles && 'font-semibold text-ink')}>{articlesLine(site.monthArticles, site.includedArticles)}</span>
    </span>
  )
}

export function lastInvoiceText(site: SiteSummary): string | null {
  if (!site.lastInvoice) return null
  return `Faktura ${periodLabel(site.lastInvoice.period)}: ${INVOICE_STATE_LABEL[site.lastInvoice.state]}`
}

/** Adresa bez https:// pro zobrazení. */
export function displayUrl(url: string | null): string {
  return url ? url.replace(/^https:\/\//, '') : 'Adresa zatím není'
}

/** Čas v Praze „14:20" z ISO. */
export function pragueTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit' })
}

/** Datum „3. 1. 2027" z `YYYY-MM-DD`. */
export function czDay(iso: string): string {
  return `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}. ${iso.slice(0, 4)}`
}

/** Jak dlouho web nejde: „40 min", „2 h 5 min". */
export function downFor(since: string, nowMs: number): string {
  return formatMinutes(Math.max(1, Math.round((nowMs - Date.parse(since)) / 60_000)))
}

function daysBetween(validTo: string, today: string): number {
  return Math.round((Date.parse(`${validTo}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

/**
 * Štítek hlídání (R-211): výpadek `danger`, SSL nebo doména do 7 dní `signal`
 * (R-091, R-103). Když je všechno v pořádku, nekreslí se nic.
 */
export function MonitorBadge({ site, today, nowMs }: { site: SiteSummary; today: string; nowMs: number }) {
  if (site.status !== 'active') return null
  if (site.downSince) return <Badge variant={toneVariant('danger')}>Nejde {downFor(site.downSince, nowMs)}</Badge>
  if (site.sslValidTo && daysBetween(site.sslValidTo, today) <= 7) {
    return <Badge variant={toneVariant('signal')}>SSL do {czDay(site.sslValidTo).slice(0, -5)}</Badge>
  }
  if (site.domainValidTo && daysBetween(site.domainValidTo, today) <= 7) {
    return <Badge variant={toneVariant('signal')}>Doména do {czDay(site.domainValidTo).slice(0, -5)}</Badge>
  }
  return null
}
