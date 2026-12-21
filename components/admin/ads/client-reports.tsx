import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/admin/card'
import { EmptyState } from '@/components/ws/brand'
import { AdsReport } from '@/components/client-ads/ads-report'
import { ClientReportDraft, UnpublishClientReportButton } from '@/components/admin/ads/client-report-controls'
import { reportMonthLabel } from '@/lib/admin/ads/client-report-model'
import type { ClientReportsScreen } from '@/lib/admin/ads/client-reports'
import { cn, formatDateTime } from '@/lib/utils'

/**
 * Reklamy › Klienti (R-205, RK07): účty klientů, měsíce a zpráva o reklamách.
 * Koncept je živý náhled z čísel Mety, zveřejněná zpráva je zmrazený snímek,
 * který klient vidí v detailu projektu ve svém prostoru.
 */

type Ready = Extract<ClientReportsScreen, { available: true }>

const STATE_LABEL = { published: 'Zveřejněná', draft: 'Rozepsaná', none: 'Nepřipravená' } as const

export function AdsClientReports({
  data,
  monthHref,
  accountHref,
  settingsHref,
  projectHref,
}: {
  data: Ready
  monthHref: (month: string) => string
  accountHref: (id: string) => string
  settingsHref: string
  projectHref: (id: string) => string
}) {
  if (data.accounts.length === 0 || !data.account) {
    return (
      <EmptyState
        title="Zatím žádný účet klienta"
        description="Když spravujete reklamy klientovi, připojte jeho reklamní účet v Nastavení, u „Čí je účet“ zvolte Klient a vyberte jeho zakázku. Tady pak každý měsíc připravíte zprávu, kterou klient uvidí ve svém prostoru."
        action={
          <Button asChild variant="inverse">
            <Link href={settingsHref}>Otevřít Nastavení</Link>
          </Button>
        }
      />
    )
  }
  const account = data.account
  const label = data.month ? reportMonthLabel(data.month) : null

  return (
    <div className="flex flex-col gap-4">
      {data.accounts.length > 1 && (
        <nav aria-label="Účty klientů" className="flex flex-wrap gap-2">
          {data.accounts.map((a) => (
            <Link
              key={a.id}
              href={accountHref(a.id)}
              aria-current={a.id === account.id ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center rounded-chip border px-4 text-sm',
                a.id === account.id ? 'border-navy-700 bg-navy-700 text-white' : 'border-navy-100 text-ink hover:border-navy-300',
              )}
            >
              {a.projectLabel ?? a.name}
            </Link>
          ))}
        </nav>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{account.projectLabel ?? 'Účet bez zakázky'}</p>
          <p className="font-num text-xs text-quiet">
            {account.name} · {account.currency}
          </p>
        </div>
        {account.projectId && (
          <Link href={projectHref(account.projectId)} className="inline-flex min-h-11 items-center text-sm font-medium text-navy-700 hover:text-navy-900">
            Detail zakázky
          </Link>
        )}
      </div>

      {!account.projectId ? (
        <EmptyState
          title="Účet není u žádné zakázky"
          description="Zprávu jde poslat jen klientovi, jehož zakázku u účtu vyberete. Udělejte to v Nastavení u účtu."
          action={
            <Button asChild variant="inverse">
              <Link href={settingsHref}>Vybrat zakázku</Link>
            </Button>
          }
        />
      ) : data.months.length === 0 ? (
        <EmptyState title="Zatím žádný ukončený měsíc" description="První zprávu půjde připravit, až skončí první měsíc, ve kterém se účet načítal." />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <nav aria-label="Měsíce" className="min-w-0">
            <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {data.months.map((m) => (
                <li key={m.month} className="shrink-0">
                  <Link
                    href={monthHref(m.month)}
                    aria-current={m.month === data.month ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center justify-between gap-3 rounded-chip border px-3 py-2 text-sm',
                      m.month === data.month ? 'border-navy-700 bg-navy-50' : 'border-navy-100 hover:border-navy-300',
                    )}
                  >
                    <span className="text-ink first-letter:uppercase">{m.label}</span>
                    <Badge variant={m.state === 'published' ? 'confirmed' : m.state === 'draft' ? 'outline' : 'neutral'}>{STATE_LABEL[m.state]}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <Card className="min-w-0">
            {data.preview && data.month && label ? (
              <div className="flex flex-col gap-5">
                <AdsReport data={data.preview} note={data.report?.status === 'published' ? data.report.note : null} noteLabel="Slovo od vás" headingLevel="h2" />
                {data.report?.status === 'published' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-navy-100 pt-4">
                    <p className="text-sm text-quiet">
                      Zveřejněno {data.report.publishedAt ? formatDateTime(data.report.publishedAt) : ''}
                      {account.inPortal ? '. Klient ji vidí v detailu projektu.' : '. Zakázka zatím není v klientském prostoru.'}
                    </p>
                    <UnpublishClientReportButton id={data.report.id} monthLabel={label} />
                  </div>
                ) : (
                  <div className="border-t border-navy-100 pt-4">
                    <p className="mb-3 text-sm text-quiet">Náhled z aktuálních čísel. Klient ho uvidí až po zveřejnění.</p>
                    <ClientReportDraft
                      key={`${account.id}:${data.month}`}
                      accountId={account.id}
                      month={data.month}
                      monthLabel={label}
                      note={data.report?.note ?? ''}
                      inPortal={account.inPortal}
                    />
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-quiet">Vyberte měsíc.</p>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
