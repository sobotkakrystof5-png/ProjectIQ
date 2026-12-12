import { requireAdminPage } from '@/lib/auth'
import { Calculator } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import { PillNav } from '@/components/ws/app/toolbar'
import { CompoundCalculator } from '@/components/CompoundCalculator'
import { IncomeExpenseSection } from './IncomeExpenseSection'
import { FinanceHealthSection } from './FinanceHealthSection'
import { ScenarioSection } from './ScenarioSection'
import { BusinessSection } from './BusinessSection'
import { BusinessCalculator } from './BusinessCalculator'
import { getBusinessOverview } from '@/lib/admin/business-overview'
import { loadVatSplitForYear } from '@/lib/admin/invoice-vat'
import { getTransactions, getRecurringCashFlow, getFinanceHealthOverview, getMonthSummary, getAllTimeSummary, getBusinessIncome } from '@/lib/admin/finance-queries'
import { getCosts } from '@/lib/admin/cost-queries'
import { getInvoices, getInvoiceProjectOptions } from '@/lib/admin/invoice-queries'
import { getTaxNews } from '@/lib/admin/tax-news-queries'
import { getPragueTodayISO } from '@/lib/prague-time'
import { loadBusinessPaymentsPanel } from '@/lib/admin/project-payments'
import { loadRemindersOverview } from '@/lib/admin/invoice-reminders/store'
import { RemindersSection } from './RemindersSection'

type Tab = 'osobni' | 'podnikani' | 'pripominky'

const TABS: { key: Tab; label: string }[] = [
  { key: 'osobni', label: 'Osobní' },
  { key: 'podnikani', label: 'Podnikání' },
  // Připomínky splatnosti faktur den předem (R-194).
  { key: 'pripominky', label: 'Připomínky' },
]

export default async function FinancePage(
  props: {
    searchParams: Promise<{ month?: string; tab?: string; year?: string }>
  }
) {
  await requireAdminPage()
  const searchParams = await props.searchParams
  // Záložka žije v URL, ne ve state — odkaz na Podnikání se dá poslat
  // i uložit a přežije reload.
  const tab: Tab =
    searchParams.tab === 'podnikani' ? 'podnikani' : searchParams.tab === 'pripominky' ? 'pripominky' : 'osobni'
  const currentMonth = searchParams.month ?? new Date().toISOString().slice(0, 7)
  const year = Number(searchParams.year) || new Date().getFullYear()

  // Opakované transakce se **nezakládají při čtení** (AD08). GET nemá
  // zapisovat a prefetch odkazu by generování spustil, i když stránku
  // nikdo neotevře. Dělá to denní cron `/api/cron/send-reminders`
  // a tlačítko „Vygenerovat opakované" v Příjmech a výdajích.
  // Data se tahají jen pro zobrazenou záložku — ta druhá by jinak platila
  // za dotazy, které nikdo neuvidí.
  const [transactions, healthOverview, costs, recurringItems, monthSummary, allTimeSummary] =
    tab === 'osobni'
      ? await Promise.all([
          getTransactions(currentMonth),
          getFinanceHealthOverview(),
          getCosts(),
          getRecurringCashFlow(),
          getMonthSummary(currentMonth),
          getAllTimeSummary(),
        ])
      : [null, null, null, null, null, null]

  // Výkonnost podnikání (dřív rozcestník /hub/byznys, AD03) patří k Podnikání:
  // jsou to stejné peníze, jen celková a ne daňová optika.
  const [businessIncome, invoices, projectOptions, taxNews, businessOverview, businessPayments, vatSplit] =
    tab === 'podnikani'
      ? await Promise.all([
          getBusinessIncome(year), getInvoices(year), getInvoiceProjectOptions(), getTaxNews(),
          getBusinessOverview(), loadBusinessPaymentsPanel(year),
          // Klienti podle DPH (R-182) — jen přehled, do daní nevstupuje.
          loadVatSplitForYear(year),
        ])
      : [null, null, null, null, null, null, null]

  const reminders = tab === 'pripominky' ? await loadRemindersOverview() : null

  return (
    <PageShell width="wide" className="gap-8">
      <PageHeader
        title="Finance"
        subtitle={
          tab === 'osobni'
            ? 'Přehled majetku, cash flow a investiční kalkulačky.'
            : tab === 'podnikani'
              ? 'Přiznané a nepřiznané příjmy, daně a odvody.'
              : 'Klient dostane den před splatností e-mail s fakturou.'
        }
        subtitleFont="sans"
      />

      <PillNav
        label="Část financí"
        variant="segmented"
        items={TABS.map(({ key, label }) => ({
          key,
          label,
          href:
            key === 'osobni'
              ? `/dashboard/finance?month=${currentMonth}`
              : key === 'podnikani'
                ? `/dashboard/finance?tab=podnikani&year=${year}`
                : '/dashboard/finance?tab=pripominky',
          active: tab === key,
        }))}
        className="self-start"
      />

      {reminders && <RemindersSection data={reminders} />}

      {businessIncome && (
        <>
          <BusinessSection
            summary={businessIncome}
            invoices={invoices!}
            projectOptions={projectOptions!}
            taxNews={taxNews!}
            payments={businessPayments!}
            vatSplit={vatSplit}
            todayIso={getPragueTodayISO()}
          />
          <div className="border-t border-navy-100 pt-6">
            <BusinessCalculator overview={businessOverview!} />
          </div>
        </>
      )}

      {tab === 'osobni' && (
        <>
      {/* Jak si stojíš */}
      <FinanceHealthSection overview={healthOverview!} />

      {/* Příjmy & Výdaje (sjednocené) */}
      <IncomeExpenseSection
        todayIso={getPragueTodayISO()}
        transactions={transactions!}
        currentMonth={currentMonth}
        recurringItems={recurringItems!}
        costs={costs!}
        summary={monthSummary!}
      />

      {/* Co kdyby analýza */}
      <ScenarioSection summary={monthSummary!} overview={healthOverview!} allTime={allTimeSummary!} />

      {/* Investice (mimo cash flow) */}
      <div className="space-y-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <Calculator size={16} strokeWidth={1.5} className="text-navy-500" aria-hidden="true" />
          Investice (mimo cash flow)
        </h2>
        <CompoundCalculator />
      </div>
        </>
      )}
    </PageShell>
  )
}
