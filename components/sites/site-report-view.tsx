import { formatPct, scoreLevel } from '@/lib/admin/sites/charts'
import { WORK_KIND_LABEL, articlesLine, formatMinutes } from '@/lib/admin/sites/model'
import { periodName, type SiteReportData } from '@/lib/admin/sites/report-model'
import { cn } from '@/lib/utils'

/**
 * Měsíční zpráva o webu (R-213, SW04). Jedno zobrazení pro náhled v adminu,
 * veřejný odkaz `/zprava/<token>` i klientský prostor. Jen zmrazená čísla
 * a text, všechno jako text (React escapuje), žádné HTML z databáze.
 */

const czDate = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}. ${iso.slice(0, 4)}`
const czDay = (iso: string) => `${Number(iso.slice(8, 10))}. ${Number(iso.slice(5, 7))}.`

function Tile({ label, value, hint, alert }: { label: string; value: string; hint?: string; alert?: boolean }) {
  return (
    <div className="rounded-chip border border-navy-100 bg-surface px-4 py-3">
      <p className="text-xs text-quiet">{label}</p>
      <p className={cn('mt-1 font-num text-xl font-semibold', alert ? 'text-danger' : 'text-ink')}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-quiet">{hint}</p>}
    </div>
  )
}

function uptimeHint(d: SiteReportData): string {
  if (d.uptime.total === 0) return 'Za tento měsíc nejsou kontroly.'
  if (d.incidents.count === 0) return 'Bez výpadku.'
  const times = d.incidents.count === 1 ? '1 výpadek' : `${d.incidents.count} ${d.incidents.count <= 4 ? 'výpadky' : 'výpadků'}`
  return `${times}, celkem ${formatMinutes(d.incidents.minutes)}.`
}

export function SiteReportView({
  data,
  intro,
  className,
  heading = 'h2',
}: {
  data: SiteReportData
  intro: string
  className?: string
  /** `h1` jen na samostatné stránce `/zprava`; jinde je zpráva pod nadpisem stránky. */
  heading?: 'h1' | 'h2'
}) {
  const Title = heading
  const Sub = heading === 'h1' ? 'h2' : 'h3'
  const speed = data.pagespeed
  const level = scoreLevel(speed?.mobile ?? null)
  const leads = data.leads ? data.leads.poptavky + data.leads.objednavky : null
  return (
    <article className={cn('flex flex-col gap-6', className)}>
      <header>
        <p className={heading === 'h1' ? 'text-[16px] font-semibold text-ink first-letter:uppercase' : 'font-num text-xs uppercase tracking-[0.12em] text-quiet'}>{periodName(data.period)}</p>
        <Title
          className={cn(
            'mt-1 text-[28px] leading-tight text-ink sm:text-4xl',
            // Veřejná zpráva je pod značkou VIZEON, v prostoru klienta platí Dílky.
            heading === 'h1' ? 'font-vizeon font-medium tracking-[-0.01em]' : 'font-semibold tracking-[-0.02em]',
          )}
        >
          Váš web <span className="[overflow-wrap:anywhere]">{data.domain || data.siteName}</span>
        </Title>
      </header>

      {intro.trim() && <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{intro.trim()}</p>}

      <section aria-label="Čísla za měsíc" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Tile label="Web byl dostupný" value={formatPct(data.uptime.pct)} hint={uptimeHint(data)} alert={data.incidents.count > 0 && (data.uptime.pct ?? 100) < 99} />
        <Tile
          label="Rychlost na telefonu"
          value={speed?.mobile != null ? `${speed.mobile} ze 100` : '—'}
          hint={
            speed?.mobile == null
              ? 'Zatím neměřeno.'
              : `${level === 'good' ? 'Rychlý' : level === 'mid' ? 'Průměrný' : 'Pomalý'}${speed.desktop != null ? ` · na počítači ${speed.desktop} ze 100` : ''}`
          }
        />
        {leads !== null && (
          <Tile
            label="Poptávky z webu"
            value={String(leads)}
            hint={data.leads && data.leads.objednavky > 0 ? `${data.leads.poptavky} poptávek, ${data.leads.objednavky} objednávek` : 'Odeslané formuláře z webu.'}
          />
        )}
        <Tile
          label="Certifikát SSL"
          value={data.sslValidTo ? 'Platí' : '—'}
          hint={[data.sslValidTo && `Do ${czDate(data.sslValidTo)}`, data.domainValidTo && `doména do ${czDate(data.domainValidTo)}`]
            .filter(Boolean)
            .join(', ')}
        />
      </section>

      <section aria-label="Co jsme na webu udělali">
        <Sub className="text-lg font-semibold text-ink">
          Co jsme na webu udělali
        </Sub>
        {data.work.length === 0 ? (
          <p className="mt-2 text-sm text-quiet">Tento měsíc nebylo potřeba nic měnit. Web jsme hlídali.</p>
        ) : (
          <ul className="mt-3 divide-y divide-navy-100 rounded-box border border-navy-100 bg-surface">
            {data.work.map((w, i) => (
              <li key={`${w.doneOn}-${i}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="w-16 shrink-0 whitespace-nowrap font-num text-quiet">{czDay(w.doneOn)}</span>
                <span className="min-w-0 flex-1 text-ink">{w.text}</span>
                <span className="shrink-0 text-xs text-quiet">{WORK_KIND_LABEL[w.kind]}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm text-quiet">
          Tento měsíc: úpravy {formatMinutes(data.minutes)} z {formatMinutes(data.includedMinutes)} v ceně,{' '}
          {articlesLine(data.articles, data.includedArticles)}.
        </p>
      </section>
    </article>
  )
}
