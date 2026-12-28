import { Suspense } from 'react'
import { requireAdminPage } from '@/lib/auth'
import { PageHeader, PageShell } from '@/components/ws/app/page-header'
import Link from 'next/link'
import { ArrowRight, CalendarClock, CalendarDays, FileWarning, MessageSquarePlus, PauseCircle, ClipboardCheck, Wallet } from 'lucide-react'
import { SmartCalendar } from '@/components/SmartCalendar'
import { loadCalendarWindow } from '@/lib/admin/calendar'
import { windowFor } from '@/lib/admin/calendar-window'
import { getPragueTodayISO } from '@/lib/prague-time'
import { loadTodayScreen } from '@/lib/admin-today-queries'
import { isTodayEmpty, pickFocus, daysBetween, type MonthMoney } from '@/lib/admin-today'
import { cn, formatDate } from '@/lib/utils'
import { BASE_CURRENCY, foreignLabel, formatMoney } from '@/lib/money-currency'
import { Card, SECTION_LABEL } from '@/components/admin/card'
import { EmptyState } from '@/components/ws/brand'
import { VoiceTodayCard } from '@/components/admin/voice/today-card'
import { UpcomingList } from '@/components/admin/today/upcoming-list'
import { whatsappConfigured } from '@/lib/admin/whatsapp-api'
import { WorkTodayCard } from '@/components/admin/process/today-card'
import { SummaryTodayCard } from '@/components/admin/client-summary/today-card'
import { ColdTodayCard } from '@/components/admin/cold/today-card'
import { WarmTodayCard } from '@/components/admin/warm/today-card'
import { AdsTodayCard } from '@/components/admin/ads/today-card'
import { SitesTodayCard } from '@/components/admin/sites/today-card'
import { CostDocsTodayCard } from '@/components/admin/costs/today-card'
import { BriefingTodayCard } from '@/components/admin/today/briefing-card'
import { DiaryTodayCard } from '@/components/admin/diary/today-card'
import { TeamTodayCard } from '@/components/admin/team/today-card'

// Dnes (KP02): co je teď potřeba udělat. Jedna hlavní věc nahoře, zbytek pod ní.
// Seznam všech zakázek je na /dashboard/zakazky. Vpravo peníze za tenhle měsíc
// (AD03) — čísla ze stejných dotazů jako Finance › Podnikání.

export const dynamic = 'force-dynamic'

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'mb-3 flex items-center gap-2')}>
        <span className="text-navy-500">{icon}</span>
        {title}
      </h2>
      {children}
    </Card>
  )
}

const rowClass = 'flex min-h-[44px] items-center justify-between gap-3 rounded-chip px-3 py-2 text-sm hover:bg-navy-50'

const formatCZK = (amount: number): string => formatMoney(amount, BASE_CURRENCY)

const invoicesLabel = (count: number): string =>
  count === 1 ? '1 faktura' : count >= 2 && count <= 4 ? `${count} faktury` : `${count} faktur`

/** Peníze za tenhle měsíc. Informace, ne akce — proto bez tlačítka. */
function MonthMoneyPanel({ money, now }: { money: MonthMoney; now: Date }) {
  const monthName = new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric' }).format(now)
  return (
    <Card className="min-w-0 p-5">
      <h2 className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
        <span className="text-navy-500">
          <Wallet size={16} strokeWidth={1.5} aria-hidden="true" />
        </span>
        Jak se daří tenhle měsíc
      </h2>
      <p className="mt-0.5 text-xs text-quiet">{monthName}</p>

      <p className="mt-4 font-num text-2xl font-semibold leading-none text-ink">{formatCZK(money.income)}</p>
      <p className="mt-1.5 text-xs text-quiet">
        přišlo na účet, z toho přiznaných{' '}
        <span className="font-num text-ink">{formatCZK(money.declaredIncome)}</span>
      </p>
      {money.foreignIncome.length > 0 && (
        <p className="mt-1 text-xs text-quiet">
          Mimo součet <span className="font-num text-ink">{foreignLabel(money.foreignIncome)}</span> — jiná měna se
          ke korunám nepřičítá.
        </p>
      )}

      <dl className="mt-4 space-y-2 border-t border-navy-100 pt-3 text-sm">
        <div className="flex items-start justify-between gap-3">
          <dt className="text-quiet">Nezaplacené faktury</dt>
          <dd className="text-right">
            {money.unpaidInvoices.length === 0 ? (
              <span className="text-quiet">Všechno zaplacené</span>
            ) : (
              money.unpaidInvoices.map((line) => (
                <span key={line.currency} className="block">
                  <span className="font-num text-ink">{formatMoney(line.amount, line.currency)}</span>
                  <span className="block text-xs text-quiet">
                    {invoicesLabel(line.count)}
                    {line.overdue > 0 && <span className="text-danger"> · {line.overdue} po splatnosti</span>}
                  </span>
                </span>
              ))
            )}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-quiet">Daň a odvody za {money.year}</dt>
          <dd className="font-num text-ink">{formatCZK(money.levies)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-quiet">Měsíčně odkládat</dt>
          <dd className="font-num text-ink">{formatCZK(money.monthlyReserve)}</dd>
        </div>
      </dl>

      <p className="mt-3 text-xs text-quiet">
        Odhad z přiznaných příjmů za celý rok ({formatCZK(money.yearDeclaredIncome)}).
        {!money.ratesMatchYear && ` Sazby jsou za rok ${money.ratesYear}.`}
      </p>

      <Link
        href="/dashboard/finance?tab=podnikani"
        className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-700 hover:text-navy-900"
      >
        Otevřít Finance a daně
        <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </Card>
  )
}

export default async function TodayPage() {
  await requireAdminPage()
  // Věci k vyřízení i peníze jedou v jedné dávce; kalendář (R-110) má vlastní
  // dotazy z `lib/admin/calendar.ts` a běží souběžně, ne po nich.
  const today = getPragueTodayISO()
  const calendarRange = windowFor(today)
  const [{ data, money, voice }, calendar] = await Promise.all([loadTodayScreen(), loadCalendarWindow(calendarRange)])
  const now = new Date()
  const focus = pickFocus(data, now)
  const empty = isTodayEmpty(data)

  return (
    <PageShell width="wide">
      <PageHeader title="Dnes" subtitle={formatDate(now.toISOString())} />

      {/* Ranní přehled (R-190): totéž co e-mail v 7:00, vlastní dotaz, nezdrží zbytek Dnes. */}
      <Suspense fallback={null}>
        <BriefingTodayCard nowIso={now.toISOString()} />
      </Suspense>

      {focus ? (
        <Link
          href={focus.href}
          className="group block rounded-panel bg-navy-800 p-6 text-white transition-colors hover:bg-navy-900"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-navy-200">Nejdřív tohle</p>
          <p className="mt-2 text-xl font-semibold leading-snug">{focus.title}</p>
          <p className="mt-1 text-sm text-navy-200">{focus.detail}</p>
          <span className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-chip bg-signal px-4 text-sm font-semibold text-signal-ink">
            {focus.cta}
            <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
          </span>
        </Link>
      ) : (
        <EmptyState
          title="Všechno je vyřízené"
          description="Žádný požadavek, hlášení ani faktura po splatnosti nečeká."
          action={
            <Link
              href="/dashboard/zakazky"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-input px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-navy-50"
            >
              Projít zakázky
            </Link>
          }
        />
      )}

      {/*
        `min-w-0` je tu kvůli telefonu: položka mřížky má výchozí
        `min-width: auto`, takže se sloupec nesmí zúžit pod šířku obsahu
        a dlouhý název zakázky roztáhl stránku o 53 px přes okno (AD17).
      */}
      <div className={cn('grid min-w-0 gap-4', !empty && 'lg:grid-cols-3')}>
        {!empty && (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-1">
            {data.requests.length > 0 && (
              <Section title="Požadavky klientů" icon={<MessageSquarePlus size={16} strokeWidth={1.5} aria-hidden="true" />}>
                <ul>
                  {data.requests.slice(0, 5).map((r) => (
                    <li key={r.id}>
                      <Link href={r.href} className={rowClass}>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ink">{r.clientName}</span>
                          {r.summary && <span className="block truncate text-xs text-quiet">{r.summary}</span>}
                        </span>
                        <span className="shrink-0 font-num text-xs text-quiet">{formatDate(r.createdAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {data.drafts.length > 0 && (
              <Section title="Hlášení ke schválení" icon={<ClipboardCheck size={16} strokeWidth={1.5} aria-hidden="true" />}>
                <ul>
                  {data.drafts.slice(0, 5).map((d) => (
                    <li key={d.projectId}>
                      <Link href={d.href} className={rowClass}>
                        <span className="truncate font-medium text-ink">{d.clientName}</span>
                        <span className="shrink-0 text-xs text-quiet">
                          <span className="font-num">{d.count}×</span>{' '}
                          {d.sensitive > 0 ? `(${d.sensitive} k úpravě)` : ''}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {data.overdueInvoices.length > 0 && (
              <Section title="Faktury po splatnosti" icon={<FileWarning size={16} strokeWidth={1.5} aria-hidden="true" />}>
                <ul>
                  {data.overdueInvoices.slice(0, 5).map((i) => (
                    <li key={i.id}>
                      <Link href="/dashboard/faktury" className={rowClass}>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ink">{i.number}</span>
                          <span className="block truncate text-xs text-quiet">
                            {i.clientName ?? 'Bez jména'} · {daysBetween(i.dueOn, now)} dní po splatnosti
                          </span>
                        </span>
                        <span className="shrink-0 font-num text-xs text-ink">{formatMoney(i.amount, i.currency)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {data.upcoming.length > 0 && (
              <Section title="Nejbližší schůzky a hovory" icon={<CalendarClock size={16} strokeWidth={1.5} aria-hidden="true" />}>
                <UpcomingList events={data.upcoming} whatsappApi={whatsappConfigured()} />
              </Section>
            )}

            {data.stale.length > 0 && (
              <Section title="Zakázky bez pohybu" icon={<PauseCircle size={16} strokeWidth={1.5} aria-hidden="true" />}>
                <ul>
                  {data.stale.map((s) => (
                    <li key={s.id}>
                      <Link href={s.href} className={rowClass}>
                        <span className="truncate font-medium text-ink">{s.clientName}</span>
                        <span className="shrink-0 text-xs text-quiet"><span className="font-num">{daysBetween(s.updatedAt, now)}</span> dní</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-4 lg:self-start">
          {/* Efektivita (R-189): dnešní priority z deníku, večer Naplánovat zítřek. */}
          <Suspense fallback={null}>
            <DiaryTodayCard nowIso={now.toISOString()} />
          </Suspense>
          <MonthMoneyPanel money={money} now={now} />
          {/* Proces (KP20): vlastní dotaz, nezdrží zbytek Dnes. */}
          <Suspense fallback={null}>
            <WorkTodayCard />
          </Suspense>
          {/* Shrnutí schůzek klientům (KP21): co čeká na napsání nebo odeslání. */}
          <Suspense fallback={null}>
            <SummaryTodayCard />
          </Suspense>
          {/* Úkoly týmu ke kontrole a po termínu (R-214, TM04). */}
          <Suspense fallback={null}>
            <TeamTodayCard />
          </Suspense>
          {/* Cold calling (R-179, CC05): Zavolat znovu na dnešek a Proběhla schůzka?. */}
          <Suspense fallback={null}>
            <ColdTodayCard nowIso={now.toISOString()} />
          </Suspense>
          {/* Warm Calls (R-219): komu dnes zavolat znovu. */}
          <Suspense fallback={null}>
            <WarmTodayCard nowIso={now.toISOString()} />
          </Suspense>
          {/* Reklamy (R-206, RK03): upozornění, vyhodnocení změn a změny bez „proč". */}
          <Suspense fallback={null}>
            <AdsTodayCard nowIso={now.toISOString()} />
          </Suspense>
          {/* Správa webů (R-211): jen když web nejde nebo končí SSL či doména. */}
          <Suspense fallback={null}>
            <SitesTodayCard nowIso={now.toISOString()} today={today} />
          </Suspense>
          <Suspense fallback={null}>
            <CostDocsTodayCard />
          </Suspense>
          {voice && <VoiceTodayCard voice={voice} />}
        </div>
      </div>

      {/* Kalendář na Dnes (R-110): stejný jako v sekci Kalendář, jen začíná týdnem. */}
      <section aria-labelledby="dnes-kalendar" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="dnes-kalendar" className={cn(SECTION_LABEL, 'flex items-center gap-2')}>
            <span className="text-navy-500">
              <CalendarDays size={16} strokeWidth={1.5} aria-hidden="true" />
            </span>
            Kalendář
          </h2>
          <Link
            href="/dashboard/calendar"
            className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-700 hover:text-navy-900"
          >
            Otevřít celý kalendář
            <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </div>
        <SmartCalendar initial={calendar} initialRange={calendarRange} today={today} defaultView="week" />
      </section>
    </PageShell>
  )
}
