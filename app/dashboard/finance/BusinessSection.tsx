import Link from 'next/link'
import { Briefcase, FileCheck2, EyeOff, AlertCircle } from 'lucide-react'
import TaxCalculator from '@/components/TaxCalculator'
import { InvoiceArchive } from '@/components/InvoiceArchive'
import { TaxDeadlines } from '@/components/TaxDeadlines'
import { TaxNewsBlock } from '@/components/TaxNewsBlock'
import type { BusinessIncomeSummary, IncomeLine } from '@/lib/admin/finance-queries'
import type { InvoiceArchiveData, InvoiceProjectOption } from '@/lib/admin/invoice-queries'
import type { TaxNewsData } from '@/lib/admin/tax-news-queries'
import { BASE_CURRENCY, formatMoney } from '@/lib/money-currency'
import type { BusinessPaymentsPanel } from '@/lib/admin/project-payments'
import { BusinessIncomeForm } from './BusinessIncomeForm'
import { VatPanel } from '@/components/admin/invoices/vat-panel'
import type { VatSplit } from '@/lib/admin/invoice-vat'

function formatAmount(amount: number) {
  return formatMoney(amount, BASE_CURRENCY)
}

function projectsLabel(count: number) {
  if (count === 1) return '1 zakázka'
  if (count >= 2 && count <= 4) return `${count} zakázky`
  return `${count} zakázek`
}

function LineCard({
  line,
  title,
  subtitle,
  tone,
  icon,
}: {
  line: IncomeLine
  title: string
  subtitle: string
  tone: 'declared' | 'undeclared'
  icon: React.ReactNode
}) {
  const declared = tone === 'declared'

  return (
    <div
      className={`rounded-chip border p-4 ${
        declared ? 'border-navy-200 bg-navy-50' : 'border-navy-100 bg-surface'
      }`}
    >
      <div className="flex items-center gap-2 mb-3">
        {icon}
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{title}</p>
          <p className="text-xs text-quiet leading-snug">{subtitle}</p>
        </div>
      </div>

      <p
        className={`text-2xl font-bold tabular-nums leading-none ${
          declared ? 'text-navy-900' : 'text-ink'
        }`}
      >
        {formatAmount(line.income)}
      </p>

      <div className="mt-3 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-quiet">Zakázky v příjmech</span>
          <span className="font-medium text-ink tabular-nums">
            {projectsLabel(line.projectCount)}
            {line.transactionCount !== line.projectCount && (
              <span className="text-quiet font-normal"> · {line.transactionCount} transakcí</span>
            )}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-quiet">Z toho zálohy</span>
          <span className="font-medium text-ink tabular-nums">{formatAmount(line.deposits)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-quiet">Nezaplacené zakázky</span>
          <span
            className={`font-medium tabular-nums ${
              line.outstanding > 0 ? 'text-signal-ink' : 'text-quiet'
            }`}
          >
            {formatAmount(line.outstanding)}
          </span>
        </div>
      </div>
    </div>
  )
}

/**
 * Přehled podnikání: příjmy rozdělené na přiznanou a nepřiznanou linii
 * a daňová kalkulačka nad přiznanou linií.
 *
 * Rok se bere podle data zaplacení, ne podle vystavení faktury — daňová
 * evidence jede na hotovostním principu.
 */
export function BusinessSection({
  summary,
  invoices,
  projectOptions,
  taxNews,
  todayIso,
  payments,
  vatSplit,
}: {
  /** Klienti podle DPH za rok (R-182); `null` = migrace 168 ještě neproběhla. */
  vatSplit: VatSplit | null
  /** Ruční příjmy a zálohy (R-110). */
  payments: BusinessPaymentsPanel
  summary: BusinessIncomeSummary
  invoices: InvoiceArchiveData
  projectOptions: InvoiceProjectOption[]
  taxNews: TaxNewsData
  /** Dnešek v Praze, spočítaný na serveru — klient by v jiné timezone posunul odpočty */
  todayIso: string
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-chip bg-navy-700">
            <Briefcase size={15} strokeWidth={1.5} className="text-white" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Příjmy z podnikání</h2>
            <p className="text-xs text-quiet">Podle data zaplacení, ne vystavení faktury</p>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {summary.availableYears.map(y => (
            <Link
              key={y}
              href={`/dashboard/finance?tab=podnikani&year=${y}`}
              scroll={false}
              className={`px-3 py-1.5 text-sm rounded-chip transition-colors ${
                y === summary.year
                  ? 'bg-navy-700 font-semibold text-white'
                  : 'text-quiet hover:bg-muted border border-navy-100'
              }`}
            >
              {y}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <LineCard
          line={summary.declared}
          title="Přiznané"
          subtitle="Fakturováno na IČO — jde do přiznání"
          tone="declared"
          icon={<FileCheck2 size={16} className="shrink-0 text-navy-500" strokeWidth={1.5} />}
        />
        <LineCard
          line={summary.undeclared}
          title="Nepřiznané"
          subtitle="Mimo daňový základ"
          tone="undeclared"
          icon={<EyeOff size={16} className="text-quiet shrink-0" strokeWidth={1.5} />}
        />
      </div>

      <div className="flex items-start gap-2 rounded-chip border border-navy-100 bg-navy-50/60 px-3 py-2 text-xs text-quiet">
        <AlertCircle size={13} className="shrink-0 mt-0.5" strokeWidth={1.5} />
        <span>
          Celkový příjem za {summary.year}: <strong className="text-ink">{formatAmount(summary.total)}</strong>{' '}
          — součet obou linií v korunách. Do daní níže vstupuje jen přiznaná část.
          {summary.declared.outstanding + summary.undeclared.outstanding > 0 &&
            ' Nezaplacené zakázky se počítají napříč roky: dokud peníze nedorazí, nepatří žádnému.'}
        </span>
      </div>

      {/* Cizí měna stojí vedle korun, ne v nich: kurz nikde neukládáme, takže
          převod by byl vymyšlené číslo (R-048). Do daní nevstupuje. */}
      {summary.foreign.length > 0 && (
        <div className="flex items-start gap-2 rounded-chip border border-dashed border-signal-line bg-signal-bg px-3 py-2 text-xs text-signal-ink">
          <AlertCircle size={13} className="mt-0.5 shrink-0" strokeWidth={1.5} />
          <span>
            Navíc v jiné měně:{' '}
            <strong>{summary.foreign.map((f) => formatMoney(f.amount, f.currency)).join(' · ')}</strong>. Ke korunám se
            to nepřičítá a v odhadu daně to není — přepočet si udělejte kurzem ke dni platby.
          </span>
        </div>
      )}

      {/* Ruční zápis: zálohy k zakázce i jednorázové příjmy (R-110). */}
      <BusinessIncomeForm panel={payments} todayIso={todayIso} />

      {/* Archiv faktur je podsekce přiznané linie — faktura je doklad k příjmu,
          který do téhle linie spadá. Samostatná stránka by ten vztah rozbila. */}
      <div className="border-t border-navy-100 pt-6">
        <InvoiceArchive
          data={invoices}
          todayIso={todayIso}
          projects={projectOptions}
          description="Doklady k přiznané linii. Zdanitelný příjem vzniká datem zaplacení, ne vystavení."
        />
      </div>

      {/* Plátci a neplátci DPH (R-182): jen přehled. Daň se počítá ze všech
          přiznaných příjmů — kdyby se brala jen část podle klientů, přiznání
          by nesedělo. Dlaždice vedou do Faktur s filtrem roku a DPH. */}
      {vatSplit && (
        <div className="border-t border-navy-100 pt-6">
          <VatPanel
            split={vatSplit}
            active="vse"
            title={`Klienti podle DPH · faktury vystavené v roce ${summary.year}`}
            hrefFor={(filter) =>
              filter === 'vse'
                ? `/dashboard/faktury?rok=${summary.year}`
                : `/dashboard/faktury?rok=${summary.year}&dph=${filter}`
            }
            note="Jen přehled podle faktur, bez stornovaných. Daň níže se počítá ze všech přiznaných příjmů bez ohledu na to, jestli je klient plátce. Plátce označíte u kontaktu nebo v detailu faktury."
          />
        </div>
      )}

      <div className="border-t border-navy-100 pt-6">
        <TaxCalculator defaultIncome={summary.declared.income} year={summary.year} />
      </div>

      {/* Termíny a novinky jdou až za čísla: napřed kolik, pak dokdy a co je nového. */}
      <div className="border-t border-navy-100 pt-6">
        <TaxDeadlines todayIso={todayIso} />
      </div>

      <div className="border-t border-navy-100 pt-6">
        <TaxNewsBlock data={taxNews} />
      </div>
    </div>
  )
}
